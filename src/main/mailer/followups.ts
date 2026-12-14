import type Database from 'better-sqlite3'
import {
  listApplications,
  type ApplicationRecord
} from '../db/repositories/applications'
import { getSetting } from '../db/repositories/settings'

export interface SentEmailSummary {
  id: number
  toEmail: string
  subject: string
  sentAt: string | null
}

export interface DueFollowUp {
  application: ApplicationRecord
  jobId: number
  jobTitle: string
  company: string
  jobUrl: string
  email: SentEmailSummary | null
  toEmail: string | null
  subject: string
  dueAt: string
}

interface JobRow {
  title: string
  company: string
  url: string
}

interface EmailRow {
  id: number
  to_email: string
  subject: string
  sent_at: string | null
}

const DAY_MS = 24 * 60 * 60 * 1000
export const DEFAULT_FOLLOW_UP_DAYS = 5

export function resolveFollowUpDays(raw: string | null): number {
  if (raw === null) return DEFAULT_FOLLOW_UP_DAYS
  const parsed = Number.parseInt(raw, 10)
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : DEFAULT_FOLLOW_UP_DAYS
}

export function buildFollowUpSubject(
  originalSubject: string | null | undefined,
  jobTitle: string
): string {
  const subject = originalSubject?.trim()
  if (!subject) return `Re: Application for ${jobTitle}`
  return /^re:\s*/i.test(subject) ? subject : `Re: ${subject}`
}

function latestSentEmail(
  db: Database.Database,
  application: ApplicationRecord
): SentEmailSummary | null {
  const row = db
    .prepare(
      `SELECT id, to_email, subject, sent_at FROM emails
       WHERE status = 'sent'
         AND (application_id = ? OR (application_id IS NULL AND job_id = ?))
       ORDER BY sent_at DESC, id DESC
       LIMIT 1`
    )
    .get(application.id, application.jobId) as EmailRow | undefined
  if (!row) return null
  return {
    id: row.id,
    toEmail: row.to_email,
    subject: row.subject,
    sentAt: row.sent_at
  }
}

/**
 * Applications still in `applied` whose follow-up date has arrived. The due
 * date is the explicit `follow_up_at` when set, otherwise
 * `applied_at + followup.days` (default 5).
 */
export function dueFollowUps(
  db: Database.Database,
  now: Date | string = new Date()
): DueFollowUp[] {
  const nowMs = (typeof now === 'string' ? new Date(now) : now).getTime()
  if (!Number.isFinite(nowMs)) return []

  const days = resolveFollowUpDays(getSetting(db, 'followup.days'))
  const due: DueFollowUp[] = []

  for (const application of listApplications(db, 'applied')) {
    const dueAtMs = application.followUpAt
      ? Date.parse(application.followUpAt)
      : Date.parse(application.appliedAt) + days * DAY_MS
    if (!Number.isFinite(dueAtMs) || nowMs < dueAtMs) continue

    const job = db
      .prepare('SELECT title, company, url FROM jobs WHERE id = ?')
      .get(application.jobId) as JobRow | undefined
    if (!job) continue

    const email = latestSentEmail(db, application)
    due.push({
      application,
      jobId: application.jobId,
      jobTitle: job.title,
      company: job.company,
      jobUrl: job.url,
      email,
      toEmail: email?.toEmail ?? null,
      subject: buildFollowUpSubject(email?.subject, job.title),
      dueAt: new Date(dueAtMs).toISOString()
    })
  }

  return due.sort(
    (a, b) => a.dueAt.localeCompare(b.dueAt) || a.application.id - b.application.id
  )
}

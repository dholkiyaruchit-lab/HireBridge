import type Database from 'better-sqlite3'
import { basename } from 'node:path'
import { getSetting } from '../db/repositories/settings'
import {
  createSmtpTransport,
  normalizeAppPassword,
  type MailTransport
} from './smtp'

export { normalizeAppPassword, type MailTransport }

const DEFAULT_DAILY_CAP = 30
const MAX_DAILY_CAP = 50
const DAY_MS = 24 * 60 * 60 * 1000
const DUPLICATE_WINDOW_MS = 7 * DAY_MS

export type MailerErrorCode =
  | 'no_password'
  | 'cap_exceeded'
  | 'duplicate_send'
  | 'send_failed'

export class MailerError extends Error {
  constructor(
    readonly code: MailerErrorCode,
    message: string
  ) {
    super(message)
    this.name = 'MailerError'
  }
}

export class CapExceededError extends MailerError {
  constructor(message: string) {
    super('cap_exceeded', message)
    this.name = 'CapExceededError'
  }
}

export class DuplicateSendError extends MailerError {
  constructor(message: string) {
    super('duplicate_send', message)
    this.name = 'DuplicateSendError'
  }
}

export interface MailerSendInput {
  to: string
  subject: string
  body: string
  attachmentPath?: string
}

export interface MailerSendOptions {
  jobId?: number
  contactId?: number
  applicationId?: number
  resumeId?: number
}

export interface Mailer {
  testConnection(): Promise<{ ok: true } | { ok: false; error: string }>
  send(input: MailerSendInput, opts?: MailerSendOptions): Promise<{ messageId: string }>
}

export interface MailerConfig {
  db: Database.Database
  user: string
  getAppPassword: () => Promise<string | null>
  transport?: MailTransport
}

export function resolveDailyCap(raw: string | null): number {
  const parsed = raw === null ? Number.NaN : Number.parseInt(raw, 10)
  if (!Number.isFinite(parsed) || parsed < 1) return DEFAULT_DAILY_CAP
  return Math.min(parsed, MAX_DAILY_CAP)
}

function isoBefore(now: number, windowMs: number): string {
  return new Date(now - windowMs).toISOString()
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function createMailer(config: MailerConfig): Mailer {
  const { db, user } = config
  let transport: MailTransport | undefined = config.transport

  async function readPassword(): Promise<string> {
    const raw = await config.getAppPassword()
    const password = raw ? normalizeAppPassword(raw) : ''
    if (!password) {
      throw new MailerError(
        'no_password',
        'Gmail App Password is missing. Add it in Settings, then test the connection again.'
      )
    }
    return password
  }

  async function getTransport(): Promise<MailTransport> {
    if (transport) return transport
    const appPassword = await readPassword()
    transport = createSmtpTransport({ user, appPassword })
    return transport
  }

  function record(
    input: MailerSendInput,
    values: {
      status: 'sent' | 'failed'
      messageId: string | null
      sentAt: string | null
      error: string | null
    },
    related: {
      jobId: number | null
      contactId?: number
      applicationId?: number
      resumeId?: number
    }
  ): number {
    const result = db
      .prepare(
        `INSERT INTO emails (
           job_id, application_id, contact_id, to_email, subject, body,
           attached_resume_id, status, message_id, sent_at, error
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        related.jobId,
        related.applicationId ?? null,
        related.contactId ?? null,
        input.to,
        input.subject,
        input.body,
        related.resumeId ?? null,
        values.status,
        values.messageId,
        values.sentAt,
        values.error
      )
    return Number(result.lastInsertRowid)
  }

  function assertWithinDailyCap(now: number): void {
    const cap = resolveDailyCap(getSetting(db, 'email.dailyCap'))
    const row = db
      .prepare(
        `SELECT COUNT(*) AS total FROM emails
         WHERE status = 'sent' AND sent_at IS NOT NULL AND sent_at >= ?`
      )
      .get(isoBefore(now, DAY_MS)) as { total: number }

    if (row.total >= cap) {
      throw new CapExceededError(
        `Daily email cap reached (${cap} in the last 24 hours). Raise it in Settings (max ${MAX_DAILY_CAP}) or try again tomorrow.`
      )
    }
  }

  function assertNotDuplicate(to: string, jobId: number | null, now: number): void {
    if (jobId === null) return
    const row = db
      .prepare(
        `SELECT id FROM emails
         WHERE job_id = ? AND lower(to_email) = lower(?)
           AND status = 'sent' AND sent_at IS NOT NULL AND sent_at >= ?
         LIMIT 1`
      )
      .get(jobId, to, isoBefore(now, DUPLICATE_WINDOW_MS))

    if (row) {
      throw new DuplicateSendError(
        `Already emailed ${to} about this job in the last 7 days. To nudge them again, wait a week or use a follow-up in Applications.`
      )
    }
  }

  return {
    async testConnection() {
      try {
        await readPassword()
        await getTransport().then((active) => active.verify())
        return { ok: true }
      } catch (error) {
        return { ok: false, error: describeError(error) }
      }
    },

    async send(input, opts = {}) {
      const now = Date.now()
      const jobId = opts.jobId ?? null
      const related = {
        jobId,
        contactId: opts.contactId,
        applicationId: opts.applicationId,
        resumeId: opts.resumeId
      }

      assertWithinDailyCap(now)
      assertNotDuplicate(input.to, jobId, now)

      const attachments = input.attachmentPath
        ? [{ filename: basename(input.attachmentPath), path: input.attachmentPath }]
        : undefined

      try {
        const active = await getTransport()
        const { messageId } = await active.sendMail({
          from: user,
          to: input.to,
          subject: input.subject,
          text: input.body,
          attachments
        })

        const sentAt = new Date().toISOString()
        const emailId = record(
          input,
          { status: 'sent', messageId, sentAt, error: null },
          related
        )
        if (emailId <= 0) throw new Error('Failed to record the sent email')
        return { messageId }
      } catch (error) {
        if (
          error instanceof CapExceededError ||
          error instanceof DuplicateSendError
        ) {
          throw error
        }
        record(
          input,
          { status: 'failed', messageId: null, sentAt: null, error: describeError(error) },
          related
        )
        throw new MailerError(
          'send_failed',
          `Could not send the email: ${describeError(error)}`
        )
      }
    }
  }
}

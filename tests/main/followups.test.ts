import { afterEach, describe, expect, test } from 'vitest'
import { openDatabase } from '../../src/main/db/database'
import { createApplication } from '../../src/main/db/repositories/applications'
import { setSetting } from '../../src/main/db/repositories/settings'
import { dueFollowUps } from '../../src/main/mailer/followups'
import { insertNormalizedJobs, normalizeJob } from '../../src/main/sources/normalize'

let database: ReturnType<typeof openDatabase> | undefined

afterEach(() => {
  database?.close()
  database = undefined
})

const NOW = '2026-12-20T12:00:00.000Z'

function seedJob(url: string, title = 'Frontend Developer'): number {
  const db = database!
  const job = normalizeJob(
    { title, company: 'Acme', url, description: 'Build React apps.' },
    'test'
  )
  insertNormalizedJobs(db, 'test', [job])
  return (db.prepare('SELECT id FROM jobs WHERE url = ?').get(url) as { id: number }).id
}

function seedSentEmail(
  jobId: number,
  overrides: { to?: string; subject?: string; sentAt?: string } = {}
): void {
  database!.prepare(
    `INSERT INTO emails (job_id, to_email, subject, body, status, message_id, sent_at)
     VALUES (?, ?, ?, 'Body', 'sent', ?, ?)`
  ).run(
    jobId,
    overrides.to ?? 'hr@acme.example',
    overrides.subject ?? 'Application for Frontend Developer',
    `msg-${Math.random()}`,
    overrides.sentAt ?? '2026-12-14T10:00:00.000Z'
  )
}

describe('dueFollowUps', () => {
  test('flags applied jobs past the default 5-day window with a Re: draft', () => {
    database = openDatabase(':memory:')
    const jobId = seedJob('https://acme.example/jobs/due')
    const application = createApplication(database, {
      jobId,
      appliedAt: '2026-12-14T12:00:00.000Z'
    })
    seedSentEmail(jobId)

    const due = dueFollowUps(database, NOW)

    expect(due).toHaveLength(1)
    expect(due[0]).toMatchObject({
      application: { id: application.id },
      jobId,
      jobTitle: 'Frontend Developer',
      toEmail: 'hr@acme.example',
      subject: 'Re: Application for Frontend Developer',
      dueAt: '2026-12-19T12:00:00.000Z'
    })
  })

  test('not due before 5 days', () => {
    database = openDatabase(':memory:')
    const jobId = seedJob('https://acme.example/jobs/boundary')
    createApplication(database, { jobId, appliedAt: '2026-12-16T12:00:00.000Z' })

    expect(dueFollowUps(database, NOW)).toEqual([])
  })

  test('boundary: exactly 5 days after appliedAt is due', () => {
    database = openDatabase(':memory:')
    const jobId = seedJob('https://acme.example/jobs/exact')
    createApplication(database, { jobId, appliedAt: '2026-12-15T12:00:00.000Z' })

    expect(dueFollowUps(database, '2026-12-20T12:00:00.000Z')).toHaveLength(1)
    expect(dueFollowUps(database, '2026-12-20T11:59:59.000Z')).toEqual([])
  })

  test('only still-applied applications are due', () => {
    database = openDatabase(':memory:')
    const jobId = seedJob('https://acme.example/jobs/replied')
    createApplication(database, {
      jobId,
      status: 'replied',
      appliedAt: '2026-12-10T12:00:00.000Z'
    })

    expect(dueFollowUps(database, NOW)).toEqual([])
  })

  test('explicit followUpAt overrides the default window', () => {
    database = openDatabase(':memory:')
    const futureJob = seedJob(
      'https://acme.example/jobs/future-followup',
      'Future Role'
    )
    const pastJob = seedJob('https://acme.example/jobs/past-followup', 'Past Role')
    createApplication(database, {
      jobId: futureJob,
      appliedAt: '2026-12-01T12:00:00.000Z',
      followUpAt: '2026-12-25T12:00:00.000Z'
    })
    createApplication(database, {
      jobId: pastJob,
      appliedAt: '2026-12-19T12:00:00.000Z',
      followUpAt: '2026-12-20T09:00:00.000Z'
    })

    const due = dueFollowUps(database, NOW)
    expect(due.map((entry) => entry.jobId)).toEqual([pastJob])
  })

  test('followup.days setting changes the window', () => {
    database = openDatabase(':memory:')
    const jobId = seedJob('https://acme.example/jobs/window')
    createApplication(database, { jobId, appliedAt: '2026-12-14T12:00:00.000Z' })

    setSetting(database, 'followup.days', '10')
    expect(dueFollowUps(database, NOW)).toEqual([])

    setSetting(database, 'followup.days', '2')
    expect(dueFollowUps(database, NOW)).toHaveLength(1)
  })

  test('uses the latest sent email and keeps an existing Re: prefix', () => {
    database = openDatabase(':memory:')
    const jobId = seedJob('https://acme.example/jobs/latest')
    createApplication(database, { jobId, appliedAt: '2026-12-14T12:00:00.000Z' })
    seedSentEmail(jobId, {
      to: 'old@acme.example',
      subject: 'Application for Frontend Developer',
      sentAt: '2026-12-14T10:00:00.000Z'
    })
    seedSentEmail(jobId, {
      to: 'hr@acme.example',
      subject: 'Re: Application for Frontend Developer',
      sentAt: '2026-12-16T10:00:00.000Z'
    })

    const due = dueFollowUps(database, NOW)
    expect(due[0]).toMatchObject({
      toEmail: 'hr@acme.example',
      subject: 'Re: Application for Frontend Developer'
    })
  })

  test('falls back to a Re: application subject when no sent email exists', () => {
    database = openDatabase(':memory:')
    const jobId = seedJob('https://acme.example/jobs/manual')
    createApplication(database, { jobId, appliedAt: '2026-12-14T12:00:00.000Z' })

    const due = dueFollowUps(database, NOW)
    expect(due).toHaveLength(1)
    expect(due[0]?.email).toBeNull()
    expect(due[0]?.toEmail).toBeNull()
    expect(due[0]?.subject).toBe('Re: Application for Frontend Developer')
  })
})

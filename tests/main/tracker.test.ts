import { afterEach, describe, expect, test } from 'vitest'
import { openDatabase } from '../../src/main/db/database'
import {
  createApplication,
  getApplicationByJobId,
  listApplications,
  updateApplication,
  updateApplicationStatus
} from '../../src/main/db/repositories/applications'
import { insertNormalizedJobs, normalizeJob } from '../../src/main/sources/normalize'

let database: ReturnType<typeof openDatabase> | undefined

afterEach(() => {
  database?.close()
  database = undefined
})

function seedJob(url: string, applyMethod?: string, title = 'Frontend Developer'): number {
  const db = database!
  const job = normalizeJob(
    {
      title,
      company: 'Acme',
      url,
      applyUrl:
        applyMethod === 'external' ? 'https://acme.example/apply' : undefined,
      applyMethod,
      description: 'Build React apps.'
    },
    'test'
  )
  insertNormalizedJobs(db, 'test', [job])
  return (db.prepare('SELECT id FROM jobs WHERE url = ?').get(url) as { id: number }).id
}

describe('applications repository', () => {
  test('creates applications, defaults to applied, and is idempotent per job', () => {
    database = openDatabase(':memory:')
    const jobId = seedJob('https://acme.example/jobs/1')

    const created = createApplication(database, {
      jobId,
      notes: 'Applied on the portal',
      appliedAt: '2026-12-14T09:00:00.000Z'
    })
    expect(created).toMatchObject({
      jobId,
      status: 'applied',
      appliedAt: '2026-12-14T09:00:00.000Z',
      notes: 'Applied on the portal',
      followUpAt: null
    })

    const again = createApplication(database, { jobId, status: 'replied' })
    expect(again.id).toBe(created.id)
    expect(again.status).toBe('applied')
    expect(listApplications(database)).toHaveLength(1)
    expect(getApplicationByJobId(database, jobId)?.id).toBe(created.id)
  })

  test('manually applied external jobs appear in the tracker list', () => {
    database = openDatabase(':memory:')
    const jobId = seedJob('https://acme.example/jobs/external', 'external')

    createApplication(database, { jobId, status: 'applied' })

    const listed = listApplications(database)
    expect(listed).toHaveLength(1)
    expect(listed[0]).toMatchObject({ jobId, status: 'applied' })
  })

  test('status transitions and patches update the record', () => {
    database = openDatabase(':memory:')
    const jobId = seedJob('https://acme.example/jobs/2')
    const created = createApplication(database, {
      jobId,
      appliedAt: '2026-12-14T09:00:00.000Z'
    })

    const replied = updateApplicationStatus(database, created.id, 'replied')
    expect(replied.status).toBe('replied')
    expect(replied.appliedAt).toBe('2026-12-14T09:00:00.000Z')

    const patched = updateApplication(database, created.id, {
      status: 'interview',
      notes: 'Interview on Friday',
      followUpAt: '2026-12-21T09:00:00.000Z'
    })
    expect(patched).toMatchObject({
      status: 'interview',
      notes: 'Interview on Friday',
      followUpAt: '2026-12-21T09:00:00.000Z'
    })
  })

  test('listApplications filters by status, newest first', () => {
    database = openDatabase(':memory:')
    const first = seedJob('https://acme.example/jobs/a', undefined, 'Developer A')
    const second = seedJob('https://acme.example/jobs/b', undefined, 'Developer B')
    createApplication(database, { jobId: first, appliedAt: '2026-12-10T09:00:00.000Z' })
    const secondApp = createApplication(database, {
      jobId: second,
      appliedAt: '2026-12-13T09:00:00.000Z'
    })
    updateApplicationStatus(database, secondApp.id, 'offer')

    expect(listApplications(database).map((app) => app.jobId)).toEqual([second, first])
    expect(listApplications(database, 'offer').map((app) => app.id)).toEqual([secondApp.id])
    expect(listApplications(database, 'applied').map((app) => app.jobId)).toEqual([first])
  })

  test('rejects unknown jobs, applications, and statuses', () => {
    database = openDatabase(':memory:')
    const db = database
    const jobId = seedJob('https://acme.example/jobs/3')

    expect(() => createApplication(db, { jobId: 999 })).toThrow(/job not found/i)
    expect(() => updateApplicationStatus(db, 999, 'applied')).toThrow(
      /application not found/i
    )
    expect(() =>
      createApplication(db, {
        jobId,
        status: 'hired' as never
      })
    ).toThrow(/invalid.*status/i)
  })
})

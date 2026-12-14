import type Database from 'better-sqlite3'
import type { Application } from '../../../shared/ipc'

export type ApplicationRecord = Application
export type ApplicationStatus = Application['status']

export interface CreateApplicationInput {
  jobId: number
  status?: ApplicationStatus
  notes?: string
  appliedAt?: string | Date
  followUpAt?: string | Date | null
}

export interface UpdateApplicationInput {
  status?: ApplicationStatus
  notes?: string
  followUpAt?: string | Date | null
}

interface ApplicationRow {
  id: number
  job_id: number
  status: ApplicationStatus
  applied_at: string
  follow_up_at: string | null
  notes: string
}

const COLUMNS = 'id, job_id, status, applied_at, follow_up_at, notes'

const STATUSES = new Set<ApplicationStatus>([
  'applied',
  'replied',
  'interview',
  'offer',
  'rejected',
  'withdrawn'
])

function toRecord(row: ApplicationRow): ApplicationRecord {
  return {
    id: row.id,
    jobId: row.job_id,
    status: row.status,
    appliedAt: row.applied_at,
    followUpAt: row.follow_up_at,
    notes: row.notes
  }
}

function assertValidStatus(status: string): asserts status is ApplicationStatus {
  if (!STATUSES.has(status as ApplicationStatus)) {
    throw new Error(`Invalid application status: ${status}`)
  }
}

function toTimestamp(value: string | Date | null | undefined): string | null {
  if (value === undefined || value === null) return null
  return value instanceof Date ? value.toISOString() : value
}

function getRow(db: Database.Database, id: number): ApplicationRow | undefined {
  return db.prepare(`SELECT ${COLUMNS} FROM applications WHERE id = ?`).get(id) as
    | ApplicationRow
    | undefined
}

export function listApplications(
  db: Database.Database,
  status?: ApplicationStatus
): ApplicationRecord[] {
  if (status !== undefined) assertValidStatus(status)
  const rows = (
    status === undefined
      ? db
          .prepare(
            `SELECT ${COLUMNS} FROM applications ORDER BY applied_at DESC, id DESC`
          )
          .all()
      : db
          .prepare(
            `SELECT ${COLUMNS} FROM applications WHERE status = ?
             ORDER BY applied_at DESC, id DESC`
          )
          .all(status)
  ) as ApplicationRow[]
  return rows.map(toRecord)
}

export function getApplication(
  db: Database.Database,
  id: number
): ApplicationRecord | null {
  const row = getRow(db, id)
  return row ? toRecord(row) : null
}

export function getApplicationByJobId(
  db: Database.Database,
  jobId: number
): ApplicationRecord | null {
  const row = db
    .prepare(`SELECT ${COLUMNS} FROM applications WHERE job_id = ?`)
    .get(jobId) as ApplicationRow | undefined
  return row ? toRecord(row) : null
}

/** Creates the tracker row for a job; repeat calls return the existing row. */
export function createApplication(
  db: Database.Database,
  input: CreateApplicationInput
): ApplicationRecord {
  const job = db.prepare('SELECT id FROM jobs WHERE id = ?').get(input.jobId)
  if (!job) throw new Error(`Job not found: ${input.jobId}`)

  const status = input.status ?? 'applied'
  assertValidStatus(status)
  const appliedAt = toTimestamp(input.appliedAt) ?? new Date().toISOString()

  db.prepare(
    `INSERT INTO applications (job_id, status, applied_at, follow_up_at, notes)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (job_id) DO NOTHING`
  ).run(
    input.jobId,
    status,
    appliedAt,
    toTimestamp(input.followUpAt),
    input.notes ?? ''
  )

  const created = getApplicationByJobId(db, input.jobId)
  if (!created) throw new Error('Application could not be created.')
  return created
}

export function updateApplication(
  db: Database.Database,
  id: number,
  patch: UpdateApplicationInput
): ApplicationRecord {
  const existing = getRow(db, id)
  if (!existing) throw new Error(`Application not found: ${id}`)

  const status = patch.status ?? existing.status
  assertValidStatus(status)
  const followUpAt =
    patch.followUpAt === undefined
      ? existing.follow_up_at
      : toTimestamp(patch.followUpAt)
  const notes = patch.notes ?? existing.notes

  db.prepare(
    'UPDATE applications SET status = ?, notes = ?, follow_up_at = ? WHERE id = ?'
  ).run(status, notes, followUpAt, id)

  const updated = getRow(db, id)
  if (!updated) throw new Error(`Application not found: ${id}`)
  return toRecord(updated)
}

export function updateApplicationStatus(
  db: Database.Database,
  id: number,
  status: ApplicationStatus,
  patch?: Omit<UpdateApplicationInput, 'status'>
): ApplicationRecord {
  return updateApplication(db, id, { ...patch, status })
}

import type Database from 'better-sqlite3'
import type { Contact } from '../../../shared/ipc'
import { isValidEmailAddress } from '../../contacts/emails'

export type ContactRecord = Contact

export interface AddContactInput {
  jobId: number
  email: string
  name?: string | null
  role?: string | null
  source: string
  confidence?: number
}

export interface UpsertContactInput {
  email: string
  name?: string | null
  role?: string | null
  source: string
  confidence?: number
}

interface ContactRow {
  id: number
  job_id: number
  name: string | null
  email: string
  role: string | null
  source: string
  confidence: number
}

const COLUMNS = 'id, job_id, name, email, role, source, confidence'

function toRecord(row: ContactRow): ContactRecord {
  return {
    id: row.id,
    jobId: row.job_id,
    name: row.name,
    email: row.email,
    role: row.role,
    source: row.source,
    confidence: row.confidence
  }
}

function cleanNullableText(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? ''
  return trimmed ? trimmed : null
}

function cleanConfidence(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return 0
  return Math.max(0, Math.min(1, value))
}

function normalizeEmail(value: string): string {
  const email = value.trim().toLowerCase()
  if (!isValidEmailAddress(email)) {
    throw new Error(`Invalid email address: ${value}`)
  }
  return email
}

function assertJobExists(db: Database.Database, jobId: number): void {
  const job = db.prepare('SELECT id FROM jobs WHERE id = ?').get(jobId)
  if (!job) throw new Error(`Job not found: ${jobId}`)
}

function getByJobAndEmail(
  db: Database.Database,
  jobId: number,
  email: string
): ContactRecord | null {
  const row = db
    .prepare(
      `SELECT ${COLUMNS} FROM contacts WHERE job_id = ? AND LOWER(email) = ? LIMIT 1`
    )
    .get(jobId, email) as ContactRow | undefined
  return row ? toRecord(row) : null
}

export function listContacts(db: Database.Database, jobId: number): ContactRecord[] {
  const rows = db
    .prepare(
      `SELECT ${COLUMNS} FROM contacts WHERE job_id = ?
       ORDER BY confidence DESC, email ASC, id ASC`
    )
    .all(jobId) as ContactRow[]
  return rows.map(toRecord)
}

export function addContact(
  db: Database.Database,
  input: AddContactInput
): ContactRecord {
  assertJobExists(db, input.jobId)
  const email = normalizeEmail(input.email)
  const source = input.source.trim()
  if (!source) throw new Error('Contact source is required.')

  if (getByJobAndEmail(db, input.jobId, email)) {
    throw new Error(`Contact already exists for this job: ${email}`)
  }

  const result = db
    .prepare(
      `INSERT INTO contacts (job_id, name, email, role, source, confidence)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(
      input.jobId,
      cleanNullableText(input.name),
      email,
      cleanNullableText(input.role),
      source,
      cleanConfidence(input.confidence)
    )

  const row = db
    .prepare(`SELECT ${COLUMNS} FROM contacts WHERE id = ?`)
    .get(result.lastInsertRowid) as ContactRow
  return toRecord(row)
}

export function upsertContacts(
  db: Database.Database,
  jobId: number,
  contacts: UpsertContactInput[]
): ContactRecord[] {
  assertJobExists(db, jobId)

  const upsert = db.transaction((batch: UpsertContactInput[]) => {
    const results: ContactRecord[] = []

    for (const input of batch) {
      const email = normalizeEmail(input.email)
      const source = input.source.trim()
      if (!source) throw new Error('Contact source is required.')
      const confidence = cleanConfidence(input.confidence)

      db.prepare(
        `INSERT INTO contacts (job_id, name, email, role, source, confidence)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (job_id, email) DO UPDATE SET
           name = COALESCE(NULLIF(excluded.name, ''), contacts.name),
           role = COALESCE(NULLIF(excluded.role, ''), contacts.role),
           source = CASE
             WHEN excluded.confidence >= contacts.confidence
             THEN excluded.source
             ELSE contacts.source
           END,
           confidence = MAX(contacts.confidence, excluded.confidence)`
      ).run(
        jobId,
        cleanNullableText(input.name),
        email,
        cleanNullableText(input.role),
        source,
        confidence
      )

      const record = getByJobAndEmail(db, jobId, email)
      if (record) results.push(record)
    }

    return results
  })

  return upsert(contacts)
}

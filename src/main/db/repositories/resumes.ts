import type Database from 'better-sqlite3'
import { deleteAtsReportsForResume } from './ats'

export interface ResumeRecord {
  id: number
  name: string
  filePath: string
  isDefault: boolean
  createdAt: string
}

export interface ResumeWithText extends ResumeRecord {
  text: string
}

interface ResumeRow {
  id: number
  name: string
  file_path: string
  extracted_text: string
  is_default: number
  created_at: string
}

const METADATA_COLUMNS = 'id, name, file_path, is_default, created_at'

function toRecord(row: ResumeRow): ResumeRecord {
  return {
    id: row.id,
    name: row.name,
    filePath: row.file_path,
    isDefault: row.is_default === 1,
    createdAt: row.created_at
  }
}

function toRecordWithText(row: ResumeRow): ResumeWithText {
  return { ...toRecord(row), text: row.extracted_text }
}

export interface ImportResumeInput {
  name: string
  filePath: string
  text: string
  makeDefault?: boolean
}

export function importResume(
  db: Database.Database,
  input: ImportResumeInput
): ResumeRecord {
  const insert = db.transaction(() => {
    const count = (
      db.prepare('SELECT COUNT(*) AS total FROM resumes').get() as { total: number }
    ).total
    const makeDefault = input.makeDefault === true || count === 0
    const previousDefault = makeDefault
      ? (db.prepare('SELECT id FROM resumes WHERE is_default = 1 LIMIT 1').get() as
          | { id: number }
          | undefined)
      : undefined
    if (makeDefault) db.prepare('UPDATE resumes SET is_default = 0').run()

    const result = db
      .prepare(
        'INSERT INTO resumes (name, file_path, extracted_text, is_default) VALUES (?, ?, ?, ?)'
      )
      .run(input.name, input.filePath, input.text, makeDefault ? 1 : 0)

    const newId = Number(result.lastInsertRowid)
    if (makeDefault && previousDefault && previousDefault.id !== newId) {
      deleteAtsReportsForResume(db, previousDefault.id)
    }

    const row = db
      .prepare(`SELECT ${METADATA_COLUMNS} FROM resumes WHERE id = ?`)
      .get(result.lastInsertRowid) as ResumeRow
    return toRecord(row)
  })

  return insert()
}

export function listResumes(db: Database.Database): ResumeRecord[] {
  const rows = db
    .prepare(
      `SELECT ${METADATA_COLUMNS} FROM resumes ORDER BY is_default DESC, created_at DESC, id DESC`
    )
    .all() as ResumeRow[]
  return rows.map(toRecord)
}

export function getResume(db: Database.Database, id: number): ResumeWithText | null {
  const row = db
    .prepare(`SELECT ${METADATA_COLUMNS}, extracted_text FROM resumes WHERE id = ?`)
    .get(id) as ResumeRow | undefined
  return row ? toRecordWithText(row) : null
}

export function getDefaultResume(db: Database.Database): ResumeWithText | null {
  const row = db
    .prepare(
      `SELECT ${METADATA_COLUMNS}, extracted_text FROM resumes WHERE is_default = 1 LIMIT 1`
    )
    .get() as ResumeRow | undefined
  return row ? toRecordWithText(row) : null
}

export function setDefaultResume(db: Database.Database, id: number): void {
  const apply = db.transaction(() => {
    const exists = db.prepare('SELECT id FROM resumes WHERE id = ?').get(id)
    if (!exists) throw new Error(`Resume not found: ${id}`)
    const previousDefault = db
      .prepare('SELECT id FROM resumes WHERE is_default = 1 LIMIT 1')
      .get() as { id: number } | undefined
    db.prepare('UPDATE resumes SET is_default = 0 WHERE is_default = 1').run()
    db.prepare('UPDATE resumes SET is_default = 1 WHERE id = ?').run(id)
    // Changing the default invalidates cached scores: drop the old default's
    // reports and the new default's, so the board recomputes against the
    // newly selected resume.
    if (previousDefault) deleteAtsReportsForResume(db, previousDefault.id)
    deleteAtsReportsForResume(db, id)
  })
  apply()
}

export function removeResume(db: Database.Database, id: number): void {
  const remove = db.transaction(() => {
    const row = db.prepare('SELECT is_default FROM resumes WHERE id = ?').get(id) as
      | { is_default: number }
      | undefined
    if (!row) return

    db.prepare('DELETE FROM resumes WHERE id = ?').run(id)

    if (row.is_default === 1) {
      const next = db
        .prepare('SELECT id FROM resumes ORDER BY created_at DESC, id DESC LIMIT 1')
        .get() as { id: number } | undefined
      if (next) {
        db.prepare('UPDATE resumes SET is_default = 1 WHERE id = ?').run(next.id)
        // The promoted resume becomes the scoring default; clear its cache so
        // scores recompute against it (the deleted resume's rows cascade).
        deleteAtsReportsForResume(db, next.id)
      }
    }
  })
  remove()
}

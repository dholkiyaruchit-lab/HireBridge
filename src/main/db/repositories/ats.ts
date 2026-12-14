import type Database from 'better-sqlite3'
import type { AtsResult } from '../../../shared/ipc'
import { ATS_PROFILES, type AtsProfileId } from '../../ats/profiles'

export interface SaveAtsReportInput extends AtsResult {
  resumeId: number
  jobId?: number | null
  jdText: string
}

export interface AtsReportRecord {
  id: number
  resumeId: number
  jobId: number | null
  jdText: string
  profile: AtsProfileId
  result: AtsResult
  createdAt: string
}

interface AtsReportRow {
  id: number
  resume_id: number
  job_id: number | null
  jd_text: string
  ats_profile: string
  score_json: string
  created_at: string
}

const COLUMNS = 'id, resume_id, job_id, jd_text, ats_profile, score_json, created_at'
const PROFILE_IDS = new Set(Object.keys(ATS_PROFILES))

function parseResult(raw: string): AtsResult | null {
  try {
    const parsed = JSON.parse(raw) as AtsResult
    if (!parsed || typeof parsed !== 'object') return null
    if (typeof parsed.score !== 'number' || !Number.isFinite(parsed.score)) return null
    return {
      score: parsed.score,
      matchedKeywords: Array.isArray(parsed.matchedKeywords) ? parsed.matchedKeywords : [],
      missingKeywords: Array.isArray(parsed.missingKeywords) ? parsed.missingKeywords : [],
      checklist: Array.isArray(parsed.checklist) ? parsed.checklist : [],
      fixes: Array.isArray(parsed.fixes) ? parsed.fixes : [],
      profile: parsed.profile,
      profileLabel: parsed.profileLabel,
      cached: parsed.cached === true
    }
  } catch {
    return null
  }
}

function toRecord(row: AtsReportRow): AtsReportRecord | null {
  const result = parseResult(row.score_json)
  if (!result) return null
  return {
    id: row.id,
    resumeId: row.resume_id,
    jobId: row.job_id,
    jdText: row.jd_text,
    profile: result.profile,
    result,
    createdAt: row.created_at
  }
}

function getRowById(db: Database.Database, id: number): AtsReportRow | undefined {
  return db.prepare(`SELECT ${COLUMNS} FROM ats_reports WHERE id = ?`).get(id) as
    | AtsReportRow
    | undefined
}

export function saveAtsReport(
  db: Database.Database,
  input: SaveAtsReportInput
): AtsReportRecord {
  if (!Number.isInteger(input.resumeId) || input.resumeId <= 0) {
    throw new Error('Resume id must be a positive integer.')
  }
  const resume = db.prepare('SELECT id FROM resumes WHERE id = ?').get(input.resumeId)
  if (!resume) throw new Error(`Resume not found: ${input.resumeId}`)

  const jobId = input.jobId ?? null
  if (jobId !== null) {
    if (!Number.isInteger(jobId) || jobId <= 0) {
      throw new Error('Job id must be a positive integer.')
    }
    const job = db.prepare('SELECT id FROM jobs WHERE id = ?').get(jobId)
    if (!job) throw new Error(`Job not found: ${jobId}`)
  }

  if (typeof input.jdText !== 'string') {
    throw new Error('JD text is required.')
  }
  if (!Number.isFinite(input.score) || input.score < 0 || input.score > 100) {
    throw new Error('ATS score must be between 0 and 100.')
  }
  if (!PROFILE_IDS.has(input.profile)) {
    throw new Error(`Invalid ATS profile: ${input.profile}`)
  }

  const profile = ATS_PROFILES[input.profile]
  const result: AtsResult = {
    score: input.score,
    matchedKeywords: input.matchedKeywords ?? [],
    missingKeywords: input.missingKeywords ?? [],
    checklist: input.checklist ?? [],
    fixes: input.fixes ?? [],
    profile: input.profile,
    profileLabel: input.profileLabel?.trim() ? input.profileLabel : profile.label,
    cached: false
  }

  const inserted = db
    .prepare(
      `INSERT INTO ats_reports (resume_id, job_id, jd_text, ats_profile, score_json)
       VALUES (?, ?, ?, ?, ?)`
    )
    .run(input.resumeId, jobId, input.jdText, input.profile, JSON.stringify(result))

  const row = getRowById(db, Number(inserted.lastInsertRowid))
  const record = row ? toRecord(row) : null
  if (!record) throw new Error('ATS report could not be saved.')
  return record
}

export function getLatestAtsReport(
  db: Database.Database,
  resumeId: number,
  jobId: number
): AtsReportRecord | null {
  const row = db
    .prepare(
      `SELECT ${COLUMNS} FROM ats_reports
       WHERE resume_id = ? AND job_id = ?
       ORDER BY created_at DESC, id DESC
       LIMIT 1`
    )
    .get(resumeId, jobId) as AtsReportRow | undefined
  return row ? toRecord(row) : null
}

export function latestScoresForResume(
  db: Database.Database,
  resumeId: number
): Map<number, number> {
  const rows = db
    .prepare(
      `SELECT ${COLUMNS} FROM ats_reports
       WHERE resume_id = ? AND job_id IS NOT NULL
       ORDER BY created_at DESC, id DESC`
    )
    .all(resumeId) as AtsReportRow[]

  const scores = new Map<number, number>()
  for (const row of rows) {
    if (row.job_id === null || scores.has(row.job_id)) continue
    const result = parseResult(row.score_json)
    if (result) scores.set(row.job_id, result.score)
  }
  return scores
}

export function deleteAtsReportsForResume(
  db: Database.Database,
  resumeId: number
): number {
  const result = db
    .prepare('DELETE FROM ats_reports WHERE resume_id = ?')
    .run(resumeId)
  return result.changes
}

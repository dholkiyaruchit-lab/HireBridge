import type Database from 'better-sqlite3'
import type { Job as SharedJob, JobFilter } from '../../../shared/ipc'
import { detectAtsProfile, scoreResume } from '../../ats/engine'
import type { ApplyMethod, JobType } from '../../sources/types'
import {
  getLatestAtsReport,
  latestScoresForResume,
  saveAtsReport
} from './ats'
import { getDefaultResume, type ResumeWithText } from './resumes'

export interface JobListItem extends SharedJob {
  sourceId: string
}

export interface QueryJobsOptions {
  /** Max missing scores to compute in one query (default 50). */
  matchScoreBatchSize?: number
}

export const DEFAULT_MATCH_SCORE_BATCH_SIZE = 50

interface JobRow {
  id: number
  source_id: string
  title: string
  company: string
  company_domain: string | null
  location: string | null
  salary_text: string | null
  experience_text: string | null
  job_type: JobType
  apply_method: ApplyMethod
  apply_url: string | null
  description: string
  url: string
  posted_at: string | null
  saved_at: string | null
  hidden_at: string | null
}

const JOB_COLUMNS = `id, source_id, title, company, company_domain, location,
  salary_text, experience_text, job_type, apply_method, apply_url, description,
  url, posted_at, saved_at, hidden_at`

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`)
}

function toListItem(row: JobRow, matchScore: number | null): JobListItem {
  return {
    id: row.id,
    sourceId: row.source_id,
    title: row.title,
    company: row.company,
    companyDomain: row.company_domain,
    location: row.location,
    salaryText: row.salary_text,
    experienceText: row.experience_text,
    jobType: row.job_type,
    applyMethod: row.apply_method,
    applyUrl: row.apply_url,
    url: row.url,
    description: row.description,
    postedAt: row.posted_at,
    savedAt: row.saved_at,
    hiddenAt: row.hidden_at,
    matchScore
  }
}

function computeAndSaveScore(
  db: Database.Database,
  resume: ResumeWithText,
  row: JobRow
): number | null {
  try {
    const report = scoreResume({
      resumeText: resume.text,
      jdText: row.description,
      profile: detectAtsProfile(row.apply_url ?? row.url)
    })
    const saved = saveAtsReport(db, {
      ...report,
      resumeId: resume.id,
      jobId: row.id,
      jdText: row.description
    })
    return saved.result.score
  } catch {
    return null
  }
}

/**
 * Match-first jobs query. With a default resume, missing scores are computed
 * lazily in a bounded batch with the deterministic ATS engine and cached in
 * `ats_reports`; without one, scores stay null and jobs order by posted date.
 */
export function queryJobs(
  db: Database.Database,
  filter: JobFilter = {},
  options: QueryJobsOptions = {}
): JobListItem[] {
  const clauses: string[] = []
  const params: unknown[] = []

  const query = filter.query?.trim()
  if (query) {
    const term = `%${escapeLike(query.toLowerCase())}%`
    clauses.push(
      `(LOWER(title) LIKE ? ESCAPE '\\' OR LOWER(company) LIKE ? ESCAPE '\\' OR LOWER(location) LIKE ? ESCAPE '\\' OR LOWER(description) LIKE ? ESCAPE '\\')`
    )
    params.push(term, term, term, term)
  }

  const location = filter.location?.trim()
  if (location) {
    clauses.push(`LOWER(location) LIKE ? ESCAPE '\\'`)
    params.push(`%${escapeLike(location.toLowerCase())}%`)
  }

  const sources = [...new Set((filter.sources ?? []).map((source) => source.trim()))].filter(
    Boolean
  )
  if (sources.length > 0) {
    clauses.push(`source_id IN (${sources.map(() => '?').join(', ')})`)
    params.push(...sources)
  }

  if (filter.jobType) {
    clauses.push('job_type = ?')
    params.push(filter.jobType)
  }

  if (filter.savedOnly) clauses.push('saved_at IS NOT NULL')
  if (filter.includeHidden !== true) clauses.push('hidden_at IS NULL')

  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : ''
  const rows = db
    .prepare(
      `SELECT ${JOB_COLUMNS} FROM jobs ${where}
       ORDER BY posted_at DESC NULLS LAST, id DESC`
    )
    .all(...params) as JobRow[]

  const resume = getDefaultResume(db)
  const scores = resume ? latestScoresForResume(db, resume.id) : new Map<number, number>()

  if (resume) {
    const batchSize =
      options.matchScoreBatchSize !== undefined &&
      Number.isFinite(options.matchScoreBatchSize) &&
      options.matchScoreBatchSize >= 0
        ? Math.floor(options.matchScoreBatchSize)
        : DEFAULT_MATCH_SCORE_BATCH_SIZE

    const missing = rows.filter((row) => !scores.has(row.id)).slice(0, batchSize)
    for (const row of missing) {
      const score = computeAndSaveScore(db, resume, row)
      if (score !== null) scores.set(row.id, score)
    }
  }

  let items = rows.map((row) => toListItem(row, scores.get(row.id) ?? null))

  if (filter.minMatch !== undefined) {
    const minMatch = filter.minMatch
    items = items.filter((job) => job.matchScore !== null && job.matchScore >= minMatch)
  }

  items.sort((a, b) => {
    if (a.matchScore !== null && b.matchScore !== null && a.matchScore !== b.matchScore) {
      return b.matchScore - a.matchScore
    }
    if (a.matchScore !== null && b.matchScore === null) return -1
    if (a.matchScore === null && b.matchScore !== null) return 1

    const postedCmp = (b.postedAt ?? '').localeCompare(a.postedAt ?? '')
    if (postedCmp !== 0) return postedCmp
    return b.id - a.id
  })

  return items
}

export function getJobDetail(
  db: Database.Database,
  id: number
): JobListItem | null {
  const row = db
    .prepare(`SELECT ${JOB_COLUMNS} FROM jobs WHERE id = ?`)
    .get(id) as JobRow | undefined
  if (!row) return null

  const resume = getDefaultResume(db)
  let matchScore: number | null = null
  if (resume) {
    const cached = getLatestAtsReport(db, resume.id, row.id)
    matchScore = cached?.result.score ?? computeAndSaveScore(db, resume, row)
  }
  return toListItem(row, matchScore)
}

function timestamp(at: string | Date | undefined): string {
  if (typeof at === 'string') return at
  return (at ?? new Date()).toISOString()
}

export function markSaved(
  db: Database.Database,
  id: number,
  saved: boolean,
  at?: string | Date
): boolean {
  const result = db
    .prepare('UPDATE jobs SET saved_at = ? WHERE id = ?')
    .run(saved ? timestamp(at) : null, id)
  return result.changes > 0
}

export function markHidden(
  db: Database.Database,
  id: number,
  hidden: boolean,
  at?: string | Date
): boolean {
  const result = db
    .prepare('UPDATE jobs SET hidden_at = ? WHERE id = ?')
    .run(hidden ? timestamp(at) : null, id)
  return result.changes > 0
}

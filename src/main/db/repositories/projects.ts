import type Database from 'better-sqlite3'
import type { ProjectIdea } from '../../../shared/ipc'

export type ProjectIdeaRecord = ProjectIdea

export interface ProjectIdeaDetails {
  summary: string
  stack: string[]
  features: string[]
  resumeBullets: string[]
}

interface ProjectIdeaRow {
  id: number
  title: string
  details_json: string
}

const COLUMNS = 'id, title, details_json'

function parseDetails(raw: string): ProjectIdeaDetails {
  try {
    const parsed = JSON.parse(raw) as Partial<ProjectIdeaDetails>
    return {
      summary: typeof parsed.summary === 'string' ? parsed.summary : '',
      stack: Array.isArray(parsed.stack) ? parsed.stack.filter((v) => typeof v === 'string') : [],
      features: Array.isArray(parsed.features)
        ? parsed.features.filter((v) => typeof v === 'string')
        : [],
      resumeBullets: Array.isArray(parsed.resumeBullets)
        ? parsed.resumeBullets.filter((v) => typeof v === 'string')
        : []
    }
  } catch {
    return { summary: '', stack: [], features: [], resumeBullets: [] }
  }
}

function toRecord(row: ProjectIdeaRow): ProjectIdeaRecord {
  const details = parseDetails(row.details_json)
  return { id: row.id, title: row.title, ...details }
}

function getRow(db: Database.Database, id: number): ProjectIdeaRow | undefined {
  return db.prepare(`SELECT ${COLUMNS} FROM project_ideas WHERE id = ?`).get(id) as
    | ProjectIdeaRow
    | undefined
}

export function listProjectIdeas(
  db: Database.Database,
  jobId: number
): ProjectIdeaRecord[] {
  const rows = db
    .prepare(
      `SELECT ${COLUMNS} FROM project_ideas
       WHERE job_id = ? ORDER BY created_at DESC, id DESC`
    )
    .all(jobId) as ProjectIdeaRow[]
  return rows.map(toRecord)
}

export function saveProjectIdeas(
  db: Database.Database,
  jobId: number,
  ideas: ProjectIdea[],
  resumeId?: number | null
): ProjectIdeaRecord[] {
  const job = db.prepare('SELECT id FROM jobs WHERE id = ?').get(jobId)
  if (!job) throw new Error(`Job not found: ${jobId}`)

  const insert = db.transaction((batch: ProjectIdea[]) => {
    const saved: ProjectIdeaRecord[] = []
    for (const idea of batch) {
      const title = idea.title.trim()
      if (!title) throw new Error('Project idea title is required.')
      const details: ProjectIdeaDetails = {
        summary: idea.summary,
        stack: idea.stack,
        features: idea.features,
        resumeBullets: idea.resumeBullets
      }
      const result = db
        .prepare(
          `INSERT INTO project_ideas (job_id, resume_id, title, details_json)
           VALUES (?, ?, ?, ?)`
        )
        .run(jobId, resumeId ?? null, title, JSON.stringify(details))
      const row = getRow(db, Number(result.lastInsertRowid))
      if (row) saved.push(toRecord(row))
    }
    return saved
  })

  return insert(ideas)
}

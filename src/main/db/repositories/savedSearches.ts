import type Database from 'better-sqlite3'
import type { SavedSearchQuery } from '../../sources/types'
import { getSource } from './sources'

export interface SavedSearchRecord {
  id: number
  name: string
  sourceId: string
  query: SavedSearchQuery
  refreshMinutes: number
  lastRunAt: string | null
}

export interface UpsertSavedSearchInput {
  id?: number
  name: string
  sourceId: string
  query: SavedSearchQuery
  refreshMinutes?: number
}

interface SavedSearchRow {
  id: number
  name: string
  source_id: string
  query_json: string
  refresh_minutes: number
  last_run_at: string | null
}

const COLUMNS = 'id, name, source_id, query_json, refresh_minutes, last_run_at'

function parseQuery(raw: string): SavedSearchQuery {
  try {
    const parsed = JSON.parse(raw) as { keywords?: unknown; location?: unknown }
    const keywords = typeof parsed.keywords === 'string' ? parsed.keywords : ''
    const location =
      typeof parsed.location === 'string' && parsed.location.trim()
        ? parsed.location.trim()
        : undefined
    return location ? { keywords, location } : { keywords }
  } catch {
    return { keywords: '' }
  }
}

function toRecord(row: SavedSearchRow): SavedSearchRecord {
  return {
    id: row.id,
    name: row.name,
    sourceId: row.source_id,
    query: parseQuery(row.query_json),
    refreshMinutes: row.refresh_minutes,
    lastRunAt: row.last_run_at
  }
}

function getRow(db: Database.Database, id: number): SavedSearchRow | undefined {
  return db.prepare(`SELECT ${COLUMNS} FROM saved_searches WHERE id = ?`).get(id) as
    | SavedSearchRow
    | undefined
}

export function listSavedSearches(db: Database.Database): SavedSearchRecord[] {
  const rows = db
    .prepare(`SELECT ${COLUMNS} FROM saved_searches ORDER BY id ASC`)
    .all() as SavedSearchRow[]
  return rows.map(toRecord)
}

export function getSavedSearch(
  db: Database.Database,
  id: number
): SavedSearchRecord | null {
  const row = getRow(db, id)
  return row ? toRecord(row) : null
}

export function upsertSavedSearch(
  db: Database.Database,
  input: UpsertSavedSearchInput
): SavedSearchRecord {
  const name = input.name.trim()
  const sourceId = input.sourceId.trim()
  const keywords = input.query.keywords.trim()
  const location = input.query.location?.trim()
  const refreshMinutes = input.refreshMinutes ?? 60

  if (!name) throw new Error('Saved search name is required.')
  if (!sourceId) throw new Error('Source id is required.')
  if (!keywords) throw new Error('Search keywords are required.')
  if (!Number.isInteger(refreshMinutes) || refreshMinutes <= 0) {
    throw new Error('refreshMinutes must be a positive integer.')
  }
  if (!getSource(db, sourceId)) {
    throw new Error(`Source not found: ${sourceId}`)
  }
  if (input.id !== undefined && !getRow(db, input.id)) {
    throw new Error(`Saved search not found: ${input.id}`)
  }

  const query: SavedSearchQuery = location ? { keywords, location } : { keywords }

  if (input.id === undefined) {
    const result = db
      .prepare(
        'INSERT INTO saved_searches (name, source_id, query_json, refresh_minutes) VALUES (?, ?, ?, ?)'
      )
      .run(name, sourceId, JSON.stringify(query), refreshMinutes)
    const created = getSavedSearch(db, Number(result.lastInsertRowid))
    if (!created) throw new Error('Saved search could not be created.')
    return created
  }

  db.prepare(
    'UPDATE saved_searches SET name = ?, source_id = ?, query_json = ?, refresh_minutes = ? WHERE id = ?'
  ).run(name, sourceId, JSON.stringify(query), refreshMinutes, input.id)

  const updated = getSavedSearch(db, input.id)
  if (!updated) throw new Error(`Saved search not found: ${input.id}`)
  return updated
}

export function removeSavedSearch(db: Database.Database, id: number): boolean {
  const result = db.prepare('DELETE FROM saved_searches WHERE id = ?').run(id)
  return result.changes > 0
}

export function markSavedSearchRun(
  db: Database.Database,
  id: number,
  runAt: string
): boolean {
  const result = db
    .prepare('UPDATE saved_searches SET last_run_at = ? WHERE id = ?')
    .run(runAt, id)
  return result.changes > 0
}

export function listDueSavedSearches(
  db: Database.Database,
  now: Date | string
): SavedSearchRecord[] {
  const nowMs = (typeof now === 'string' ? new Date(now) : now).getTime()
  return listSavedSearches(db).filter((search) => {
    if (!search.lastRunAt) return true
    const lastRunMs = Date.parse(search.lastRunAt)
    if (!Number.isFinite(lastRunMs)) return true
    return nowMs - lastRunMs >= search.refreshMinutes * 60_000
  })
}

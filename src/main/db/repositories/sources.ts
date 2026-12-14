import type Database from 'better-sqlite3'
import { getSetting, setSetting } from './settings'

export type SourceHealth = 'healthy' | 'challenged' | 'disabled'

export interface JobSourceRecord {
  id: string
  source: string
  type: 'discover' | 'company'
  config: Record<string, unknown>
  enabled: boolean
  health: SourceHealth
  failureCount: number
  lastRunAt: string | null
}

export interface UpsertSourceInput {
  id: string
  source: string
  type: 'discover' | 'company'
  config?: Record<string, unknown>
  enabled?: boolean
}

interface SourceRow {
  id: string
  source: string
  type: 'discover' | 'company'
  config_json: string
  enabled: number
  health: SourceHealth
  failure_count: number
  last_run_at: string | null
}

const COLUMNS =
  'id, source, type, config_json, enabled, health, failure_count, last_run_at'

export const SOURCE_DAILY_CAP_SETTING = 'source.dailyCap'
const REQUEST_COUNTS_SETTING = 'source.requestCounts'
export const DEFAULT_SOURCE_DAILY_CAP = 50
export const SOURCE_FAILURE_LIMIT = 3

interface RequestCountEntry {
  day: string
  count: number
}

function parseConfig(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw) as unknown
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {}
  } catch {
    return {}
  }
}

function toRecord(row: SourceRow): JobSourceRecord {
  return {
    id: row.id,
    source: row.source,
    type: row.type,
    config: parseConfig(row.config_json),
    enabled: row.enabled === 1,
    health: row.health,
    failureCount: row.failure_count,
    lastRunAt: row.last_run_at
  }
}

function getRow(db: Database.Database, id: string): SourceRow | undefined {
  return db.prepare(`SELECT ${COLUMNS} FROM job_sources WHERE id = ?`).get(id) as
    | SourceRow
    | undefined
}

export function listSources(db: Database.Database): JobSourceRecord[] {
  const rows = db
    .prepare(`SELECT ${COLUMNS} FROM job_sources ORDER BY source ASC, id ASC`)
    .all() as SourceRow[]
  return rows.map(toRecord)
}

export function getSource(
  db: Database.Database,
  id: string
): JobSourceRecord | null {
  const row = getRow(db, id.trim())
  return row ? toRecord(row) : null
}

export function upsertSource(
  db: Database.Database,
  input: UpsertSourceInput
): JobSourceRecord {
  const id = input.id.trim()
  const source = input.source.trim()
  if (!id) throw new Error('Source id is required.')
  if (!source) throw new Error('Source name is required.')
  if (input.type !== 'discover' && input.type !== 'company') {
    throw new Error(`Invalid source type: ${input.type}`)
  }
  if (
    input.config !== undefined &&
    (typeof input.config !== 'object' || input.config === null || Array.isArray(input.config))
  ) {
    throw new Error('Source config must be an object.')
  }

  const run = db.transaction(() => {
    const existing = getRow(db, id)
    const enabled = input.enabled ?? existing?.enabled === 1
    const config = input.config ?? (existing ? parseConfig(existing.config_json) : {})

    db.prepare(
      `INSERT INTO job_sources (id, source, type, config_json, enabled, health, failure_count, last_run_at)
       VALUES (?, ?, ?, ?, ?, 'healthy', 0, NULL)
       ON CONFLICT (id) DO UPDATE SET
         source = excluded.source,
         type = excluded.type,
         config_json = excluded.config_json,
         enabled = excluded.enabled`
    ).run(id, source, input.type, JSON.stringify(config), enabled ? 1 : 0)

    // Manually re-enabling an auto-disabled source clears its failure slate;
    // ordinary config edits keep the current health state.
    if (enabled && existing?.health === 'disabled') {
      db.prepare(
        "UPDATE job_sources SET health = 'healthy', failure_count = 0 WHERE id = ?"
      ).run(id)
    }

    const row = getRow(db, id)
    if (!row) throw new Error(`Source not found: ${id}`)
    return toRecord(row)
  })

  return run()
}

export function markSourceSuccess(
  db: Database.Database,
  id: string,
  runAt: string
): void {
  db.prepare(
    "UPDATE job_sources SET health = 'healthy', failure_count = 0, last_run_at = ? WHERE id = ?"
  ).run(runAt, id)
}

export function markSourceFailure(
  db: Database.Database,
  id: string,
  runAt: string
): void {
  const run = db.transaction(() => {
    const row = getRow(db, id)
    if (!row) return
    const failureCount = row.failure_count + 1
    const health: SourceHealth =
      failureCount >= SOURCE_FAILURE_LIMIT
        ? 'disabled'
        : row.health === 'disabled'
          ? 'disabled'
          : row.health
    db.prepare(
      'UPDATE job_sources SET health = ?, failure_count = ?, last_run_at = ? WHERE id = ?'
    ).run(health, failureCount, runAt, id)
  })
  run()
}

export function markSourceChallenge(
  db: Database.Database,
  id: string,
  runAt: string
): void {
  const run = db.transaction(() => {
    const row = getRow(db, id)
    if (!row) return
    const failureCount = row.failure_count + 1
    const health: SourceHealth =
      failureCount >= SOURCE_FAILURE_LIMIT ? 'disabled' : 'challenged'
    db.prepare(
      'UPDATE job_sources SET health = ?, failure_count = ?, last_run_at = ? WHERE id = ?'
    ).run(health, failureCount, runAt, id)
  })
  run()
}

export function resetSourceHealth(db: Database.Database, id: string): void {
  db.prepare(
    "UPDATE job_sources SET health = 'healthy', failure_count = 0 WHERE id = ?"
  ).run(id)
}

export function getSourceDailyCap(db: Database.Database): number {
  const raw = getSetting(db, SOURCE_DAILY_CAP_SETTING)
  if (raw === null) return DEFAULT_SOURCE_DAILY_CAP
  const parsed = Number.parseInt(raw, 10)
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : DEFAULT_SOURCE_DAILY_CAP
}

function parseRequestCounts(
  db: Database.Database
): Record<string, RequestCountEntry> {
  const raw = getSetting(db, REQUEST_COUNTS_SETTING)
  if (!raw) return {}
  try {
    const parsed = JSON.parse(raw) as unknown
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, RequestCountEntry>)
      : {}
  } catch {
    return {}
  }
}

export function getSourceDailyRequestCount(
  db: Database.Database,
  sourceId: string,
  day: string
): number {
  const entry = parseRequestCounts(db)[sourceId]
  return entry?.day === day && Number.isFinite(entry.count) ? entry.count : 0
}

export function recordSourceRequest(
  db: Database.Database,
  sourceId: string,
  day: string
): number {
  const counts = parseRequestCounts(db)
  const current = counts[sourceId]?.day === day ? counts[sourceId].count : 0
  const next = (Number.isFinite(current) ? current : 0) + 1
  counts[sourceId] = { day, count: next }
  setSetting(db, REQUEST_COUNTS_SETTING, JSON.stringify(counts))
  return next
}

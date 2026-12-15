import type Database from 'better-sqlite3'
import type { RunResult } from '../../shared/ipc'
import {
  getSavedSearch,
  listDueSavedSearches,
  markSavedSearchRun
} from '../db/repositories/savedSearches'
import {
  getSource,
  getSourceDailyCap,
  getSourceDailyRequestCount,
  markSourceChallenge,
  markSourceFailure,
  markSourceSuccess,
  recordSourceRequest
} from '../db/repositories/sources'
import { isChallengeError } from '../sources/challenge'
import { insertNormalizedJobs } from '../sources/normalize'
import type { SourceRegistry } from '../sources/registry'
import type { JobSource } from '../sources/types'

export { ChallengeError } from '../sources/challenge'

export interface SchedulerRunCompleteInfo {
  savedSearchId: number
  sourceId: string
  result: RunResult
}

export type SchedulerRunCompleteHandler = (
  info: SchedulerRunCompleteInfo
) => void

export interface CreateSchedulerOptions {
  db: Database.Database
  sources: SourceRegistry | JobSource[] | ReadonlyMap<string, JobSource>
  now?: () => Date
  onRunComplete?: SchedulerRunCompleteHandler
  tickIntervalMs?: number
}

export interface Scheduler {
  start(): void
  stop(): void
  tick(): Promise<RunResult>
  runSearch(savedSearchId: number): Promise<RunResult>
}

const DEFAULT_TICK_INTERVAL_MS = 60_000

function toSourceMap(
  sources: CreateSchedulerOptions['sources']
): Map<string, JobSource> {
  if (Array.isArray(sources)) {
    return new Map(sources.map((source) => [source.id, source]))
  }
  if (sources instanceof Map) {
    return new Map(sources)
  }
  if (typeof (sources as SourceRegistry).list === 'function') {
    return new Map(
      (sources as SourceRegistry).list().map((source) => [source.id, source])
    )
  }
  return new Map(sources as ReadonlyMap<string, JobSource>)
}

function emptyResult(): RunResult {
  return { inserted: 0, skipped: 0, errors: [] }
}

function errorResult(message: string): RunResult {
  return { inserted: 0, skipped: 0, errors: [message] }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * In-session scheduler: saved searches only run while the app is open
 * (spec §6). Each attempt counts against the source's daily request cap and
 * updates the stored health state so `sources:list` can surface it.
 */
export function createScheduler(options: CreateSchedulerOptions): Scheduler {
  const { db, onRunComplete } = options
  const sourceMap = toSourceMap(options.sources)
  const now = options.now ?? (() => new Date())
  const tickIntervalMs =
    options.tickIntervalMs !== undefined &&
    Number.isFinite(options.tickIntervalMs) &&
    options.tickIntervalMs > 0
      ? options.tickIntervalMs
      : DEFAULT_TICK_INTERVAL_MS

  const activeSearchIds = new Set<number>()
  let tickInProgress = false
  let timer: ReturnType<typeof setInterval> | undefined

  function notify(info: SchedulerRunCompleteInfo): void {
    try {
      onRunComplete?.(info)
    } catch {
      // A broken listener must not break job ingestion.
    }
  }

  async function runSearch(savedSearchId: number): Promise<RunResult> {
    const search = getSavedSearch(db, savedSearchId)
    if (!search) return errorResult(`Saved search not found: ${savedSearchId}`)
    if (activeSearchIds.has(savedSearchId)) {
      return errorResult(`Saved search ${savedSearchId} is already running.`)
    }

    const sourceRecord = getSource(db, search.sourceId)
    if (!sourceRecord) {
      return errorResult(`Source not found: ${search.sourceId}`)
    }

    const source = sourceMap.get(search.sourceId)
    if (!source) {
      return errorResult(
        `Source implementation not registered: ${search.sourceId}`
      )
    }
    if (!sourceRecord.enabled) {
      return errorResult(`Source ${search.sourceId} is disabled.`)
    }
    if (sourceRecord.health === 'disabled') {
      return errorResult(
        `Source ${search.sourceId} is auto-disabled after repeated failures.`
      )
    }
    if (source.kind === 'company' && !source.fetchForCompany) {
      return errorResult(`Source ${search.sourceId} does not support company feeds.`)
    }
    if (!search.query.keywords.trim()) {
      return errorResult(`Saved search ${savedSearchId} has no keywords.`)
    }

    // Company feeds treat keywords as comma-separated company slugs.
    const companySlugs =
      source.kind === 'company'
        ? search.query.keywords
            .split(',')
            .map((slug) => slug.trim())
            .filter(Boolean)
        : []
    if (source.kind === 'company' && companySlugs.length === 0) {
      return errorResult(`Saved search ${savedSearchId} has no company slug.`)
    }

    const runAtDate = now()
    const runAt = runAtDate.toISOString()
    const day = runAt.slice(0, 10)
    const dailyCap = getSourceDailyCap(db)
    const requestsNeeded = companySlugs.length > 0 ? companySlugs.length : 1
    if (
      getSourceDailyRequestCount(db, search.sourceId, day) + requestsNeeded >
      dailyCap
    ) {
      return errorResult(
        `Daily request limit reached for source ${search.sourceId} (${dailyCap} requests).`
      )
    }

    activeSearchIds.add(savedSearchId)
    let result: RunResult = emptyResult()
    try {
      let insertedTotal = 0
      let skippedTotal = 0

      if (source.kind === 'company') {
        for (const slug of companySlugs) {
          recordSourceRequest(db, search.sourceId, day)
          const jobs = await source.fetchForCompany!(slug)
          if (!Array.isArray(jobs)) {
            throw new Error(`Source ${search.sourceId} returned invalid results.`)
          }
          const inserted = insertNormalizedJobs(db, search.sourceId, jobs)
          insertedTotal += inserted.inserted
          skippedTotal += inserted.skipped
        }
      } else {
        recordSourceRequest(db, search.sourceId, day)
        const jobs = await source.search(search.query)
        if (!Array.isArray(jobs)) {
          throw new Error(`Source ${search.sourceId} returned invalid results.`)
        }
        const inserted = insertNormalizedJobs(db, search.sourceId, jobs)
        insertedTotal = inserted.inserted
        skippedTotal = inserted.skipped
      }

      markSavedSearchRun(db, savedSearchId, runAt)
      markSourceSuccess(db, search.sourceId, runAt)
      result = { inserted: insertedTotal, skipped: skippedTotal, errors: [] }
    } catch (error) {
      markSavedSearchRun(db, savedSearchId, runAt)
      if (isChallengeError(error)) {
        markSourceChallenge(db, search.sourceId, runAt)
      } else {
        markSourceFailure(db, search.sourceId, runAt)
      }
      result = errorResult(errorMessage(error))
    } finally {
      activeSearchIds.delete(savedSearchId)
    }

    notify({ savedSearchId, sourceId: search.sourceId, result })
    return result
  }

  async function tick(): Promise<RunResult> {
    if (tickInProgress) return errorResult('Scheduler tick already running.')
    tickInProgress = true

    try {
      const aggregate = emptyResult()
      const due = listDueSavedSearches(db, now())

      for (const search of due) {
        const sourceRecord = getSource(db, search.sourceId)
        // Scheduled runs skip sources the user must untangle first
        // (disabled or sitting on a bot challenge). A manual runSearch can
        // still retry a challenged source after the user solves it.
        if (
          !sourceRecord ||
          !sourceRecord.enabled ||
          sourceRecord.health === 'disabled' ||
          sourceRecord.health === 'challenged'
        ) {
          continue
        }

        const result = await runSearch(search.id)
        aggregate.inserted += result.inserted
        aggregate.skipped += result.skipped
        aggregate.errors.push(...result.errors)
      }

      return aggregate
    } finally {
      tickInProgress = false
    }
  }

  function start(): void {
    if (timer) return
    void tick().catch(() => undefined)
    timer = setInterval(() => {
      void tick().catch(() => undefined)
    }, tickIntervalMs)
    ;(timer as { unref?: () => void }).unref?.()
  }

  function stop(): void {
    if (!timer) return
    clearInterval(timer)
    timer = undefined
  }

  return { start, stop, tick, runSearch }
}

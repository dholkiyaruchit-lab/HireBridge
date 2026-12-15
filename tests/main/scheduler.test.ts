import { afterEach, describe, expect, test, vi } from 'vitest'
import { openDatabase } from '../../src/main/db/database'
import {
  getSource,
  listSources,
  markSourceFailure,
  upsertSource
} from '../../src/main/db/repositories/sources'
import {
  getSavedSearch,
  listSavedSearches,
  markSavedSearchRun,
  upsertSavedSearch
} from '../../src/main/db/repositories/savedSearches'
import { setSetting } from '../../src/main/db/repositories/settings'
import { ChallengeError, createScheduler } from '../../src/main/scheduler/scheduler'
import { normalizeJob } from '../../src/main/sources/normalize'
import type {
  JobSource,
  NormalizedJob,
  SavedSearchQuery
} from '../../src/main/sources/types'

const START = '2026-12-14T12:00:00.000Z'

let database: ReturnType<typeof openDatabase> | undefined

afterEach(() => {
  vi.useRealTimers()
  database?.close()
  database = undefined
})

function makeJob(n: number): NormalizedJob {
  return normalizeJob(
    {
      externalId: `job-${n}`,
      title: `Fresher Developer ${n}`,
      company: 'Acme',
      location: 'Ahmedabad',
      url: `https://acme.example/jobs/${n}`,
      description: 'Build TypeScript apps.'
    },
    'fake'
  )
}

class FakeSource implements JobSource {
  readonly kind = 'discover' as const
  calls = 0
  queries: SavedSearchQuery[] = []
  impl: () => NormalizedJob[] = () => []

  constructor(readonly id = 'fake') {}

  async search(query: SavedSearchQuery): Promise<NormalizedJob[]> {
    this.calls += 1
    this.queries.push(query)
    return this.impl()
  }
}

function setup(sourceId = 'fake') {
  database = openDatabase(':memory:')
  let current = new Date(START)

  upsertSource(database, {
    id: sourceId,
    source: sourceId,
    type: 'discover',
    enabled: true,
    config: {}
  })

  const search = upsertSavedSearch(database, {
    name: 'React fresher jobs',
    sourceId,
    query: { keywords: 'react', location: 'Ahmedabad' },
    refreshMinutes: 60
  })

  const source = new FakeSource(sourceId)
  const onRunComplete = vi.fn()
  const scheduler = createScheduler({
    db: database,
    sources: [source],
    now: () => new Date(current),
    onRunComplete
  })

  return {
    db: database,
    source,
    scheduler,
    search,
    onRunComplete,
    setNow(next: string | Date) {
      current = typeof next === 'string' ? new Date(next) : new Date(next)
    },
    advanceMinutes(minutes: number) {
      current = new Date(current.getTime() + minutes * 60_000)
    }
  }
}

describe('saved searches repository', () => {
  test('upserts, preserves lastRunAt on update, and removes', () => {
    const { db, search } = setup()

    markSavedSearchRun(db, search.id, START)
    const updated = upsertSavedSearch(db, {
      id: search.id,
      name: 'React jobs in Pune',
      sourceId: 'fake',
      query: { keywords: 'react developer', location: 'Pune' },
      refreshMinutes: 30
    })

    expect(updated).toMatchObject({
      id: search.id,
      name: 'React jobs in Pune',
      query: { keywords: 'react developer', location: 'Pune' },
      refreshMinutes: 30,
      lastRunAt: START
    })
    expect(listSavedSearches(db)).toHaveLength(1)
    expect(getSavedSearch(db, search.id)?.name).toBe('React jobs in Pune')
  })

  test('rejects unknown sources and invalid refresh intervals', () => {
    const { db } = setup()

    expect(() =>
      upsertSavedSearch(db, {
        name: 'Missing source',
        sourceId: 'missing',
        query: { keywords: 'react' }
      })
    ).toThrow(/source not found/i)

    expect(() =>
      upsertSavedSearch(db, {
        name: 'Bad interval',
        sourceId: 'fake',
        query: { keywords: 'react' },
        refreshMinutes: 0
      })
    ).toThrow(/refresh/i)
  })
})

describe('sources repository', () => {
  test('upsert defaults to disabled and enabling a disabled source resets health', () => {
    database = openDatabase(':memory:')

    const created = upsertSource(database, {
      id: 'adzuna',
      source: 'adzuna',
      type: 'discover',
      config: { country: 'in' }
    })
    expect(created).toMatchObject({
      id: 'adzuna',
      enabled: false,
      health: 'healthy',
      failureCount: 0,
      lastRunAt: null,
      config: { country: 'in' }
    })

    markSourceFailure(database, 'adzuna', START)
    markSourceFailure(database, 'adzuna', START)
    markSourceFailure(database, 'adzuna', START)
    expect(getSource(database, 'adzuna')).toMatchObject({
      health: 'disabled',
      failureCount: 3
    })

    const reenabled = upsertSource(database, {
      id: 'adzuna',
      source: 'adzuna',
      type: 'discover',
      enabled: true
    })
    expect(reenabled).toMatchObject({ enabled: true, health: 'healthy', failureCount: 0 })
    expect(listSources(database)[0]?.health).toBe('healthy')
  })
})

describe('scheduler tick', () => {
  test('runs due searches once per refresh interval and skips not-due searches', async () => {
    const { db, source, scheduler, search, onRunComplete, advanceMinutes } = setup()
    source.impl = () => [makeJob(source.calls)]

    const recent = upsertSavedSearch(db, {
      name: 'Recent search',
      sourceId: 'fake',
      query: { keywords: 'node' },
      refreshMinutes: 60
    })
    markSavedSearchRun(db, recent.id, '2026-12-14T12:30:00.000Z')

    const first = await scheduler.tick()
    expect(first).toEqual({ inserted: 1, skipped: 0, errors: [] })
    expect(source.calls).toBe(1)
    expect(source.queries[0]).toEqual({ keywords: 'react', location: 'Ahmedabad' })
    expect(getSavedSearch(db, search.id)?.lastRunAt).toBe(START)
    expect(getSource(db, 'fake')).toMatchObject({ health: 'healthy', failureCount: 0 })
    expect(onRunComplete).toHaveBeenCalledTimes(1)

    await scheduler.tick()
    advanceMinutes(59)
    await scheduler.tick()
    expect(source.calls).toBe(1)

    advanceMinutes(1)
    const second = await scheduler.tick()
    expect(second).toEqual({ inserted: 1, skipped: 0, errors: [] })
    expect(source.calls).toBe(2)
    expect(onRunComplete).toHaveBeenCalledTimes(2)

    const jobCount = db.prepare('SELECT COUNT(*) AS total FROM jobs').get() as {
      total: number
    }
    expect(jobCount.total).toBe(2)
  })

  test('manual runSearch ignores the schedule and reports duplicates as skipped', async () => {
    const { source, scheduler } = setup()
    source.impl = () => [makeJob(1)]

    await expect(scheduler.runSearch(1)).resolves.toEqual({
      inserted: 1,
      skipped: 0,
      errors: []
    })
    await expect(scheduler.runSearch(1)).resolves.toEqual({
      inserted: 0,
      skipped: 1,
      errors: []
    })
    expect(source.calls).toBe(2)
  })
})

describe('scheduler source health', () => {
  test('a challenge marks the source challenged; tick skips it and success restores healthy', async () => {
    const { db, source, scheduler, search, advanceMinutes } = setup()
    source.impl = () => {
      throw new ChallengeError('Complete the bot check, then try again.')
    }

    const result = await scheduler.runSearch(search.id)
    expect(result).toEqual({
      inserted: 0,
      skipped: 0,
      errors: ['Complete the bot check, then try again.']
    })
    expect(getSource(db, 'fake')).toMatchObject({
      health: 'challenged',
      failureCount: 1,
      lastRunAt: START
    })
    expect(listSources(db)[0]?.health).toBe('challenged')
    expect(getSavedSearch(db, search.id)?.lastRunAt).toBe(START)

    advanceMinutes(61)
    await scheduler.tick()
    expect(source.calls).toBe(1)

    source.impl = () => [makeJob(20)]
    await expect(scheduler.runSearch(search.id)).resolves.toMatchObject({
      inserted: 1,
      errors: []
    })
    expect(getSource(db, 'fake')).toMatchObject({ health: 'healthy', failureCount: 0 })
  })

  test('three consecutive failures disable the source and later runs do not call it', async () => {
    const { db, source, scheduler, search, advanceMinutes } = setup()
    source.impl = () => {
      throw new Error('Network down')
    }

    await scheduler.runSearch(search.id)
    expect(getSource(db, 'fake')).toMatchObject({ health: 'healthy', failureCount: 1 })

    await scheduler.runSearch(search.id)
    expect(getSource(db, 'fake')).toMatchObject({ health: 'healthy', failureCount: 2 })

    await scheduler.runSearch(search.id)
    expect(getSource(db, 'fake')).toMatchObject({ health: 'disabled', failureCount: 3 })

    const blocked = await scheduler.runSearch(search.id)
    expect(blocked.errors[0]).toMatch(/auto-disabled/i)
    expect(source.calls).toBe(3)

    advanceMinutes(61)
    await scheduler.tick()
    expect(source.calls).toBe(3)
  })

  test('success resets the consecutive failure count', async () => {
    const { db, source, scheduler, search } = setup()
    source.impl = () => {
      throw new Error('Temporary failure')
    }
    await scheduler.runSearch(search.id)
    expect(getSource(db, 'fake')?.failureCount).toBe(1)

    source.impl = () => [makeJob(30)]
    await scheduler.runSearch(search.id)
    expect(getSource(db, 'fake')).toMatchObject({ health: 'healthy', failureCount: 0 })
  })
})

describe('company feed saved searches', () => {
  test('treats keywords as comma-separated company slugs and fetches each feed', async () => {
    database = openDatabase(':memory:')
    const db = database
    upsertSource(db, {
      id: 'greenhouse',
      source: 'greenhouse',
      type: 'company',
      enabled: true,
      config: {}
    })
    const search = upsertSavedSearch(db, {
      name: 'Watchlist',
      sourceId: 'greenhouse',
      query: { keywords: 'acme, zeta-labs' },
      refreshMinutes: 60
    })

    const fetchCalls: string[] = []
    const companySource: JobSource = {
      id: 'greenhouse',
      kind: 'company',
      async search() {
        return []
      },
      async fetchForCompany(slug) {
        fetchCalls.push(slug)
        return [
          normalizeJob(
            {
              title: `${slug} engineer`,
              company: slug,
              url: `https://boards.greenhouse.io/${slug}/jobs/1`,
              description: 'Build things.'
            },
            'greenhouse'
          )
        ]
      }
    }
    const scheduler = createScheduler({ db, sources: [companySource] })

    const result = await scheduler.runSearch(search.id)

    expect(fetchCalls).toEqual(['acme', 'zeta-labs'])
    expect(result).toEqual({ inserted: 2, skipped: 0, errors: [] })
    const count = db.prepare('SELECT COUNT(*) AS total FROM jobs').get() as {
      total: number
    }
    expect(count.total).toBe(2)
  })
})

describe('scheduler guards', () => {
  test('enforces the per-source daily request cap from settings', async () => {
    const { db, source, scheduler, search, setNow } = setup()
    setSetting(db, 'source.dailyCap', '1')
    source.impl = () => [makeJob(source.calls)]

    await expect(scheduler.runSearch(search.id)).resolves.toMatchObject({ inserted: 1 })
    const capped = await scheduler.runSearch(search.id)
    expect(capped.errors[0]).toMatch(/daily request limit/i)
    expect(source.calls).toBe(1)

    setNow('2026-12-15T12:00:00.000Z')
    await expect(scheduler.runSearch(search.id)).resolves.toMatchObject({ inserted: 1 })
    expect(source.calls).toBe(2)
  })

  test('disabled sources and missing searches return errors without calling the source', async () => {
    const { db, source, scheduler, search } = setup()
    upsertSource(db, { id: 'fake', source: 'fake', type: 'discover', enabled: false })

    const disabled = await scheduler.runSearch(search.id)
    expect(disabled.errors[0]).toMatch(/disabled/i)
    expect(source.calls).toBe(0)

    await expect(scheduler.runSearch(999)).resolves.toMatchObject({
      inserted: 0,
      skipped: 0,
      errors: [expect.stringMatching(/not found/i)]
    })
  })

  test('start runs an initial tick and stop prevents later interval runs', async () => {
    const { source, scheduler, advanceMinutes } = setup()
    source.impl = () => [makeJob(source.calls)]

    vi.useFakeTimers()
    scheduler.start()
    scheduler.start()
    await vi.advanceTimersByTimeAsync(0)
    expect(source.calls).toBe(1)

    scheduler.stop()
    advanceMinutes(61)
    await vi.advanceTimersByTimeAsync(61 * 60_000)
    expect(source.calls).toBe(1)
  })
})

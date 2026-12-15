import { afterEach, describe, expect, test } from 'vitest'
import { openDatabase } from '../../src/main/db/database'
import { getSource, upsertSource } from '../../src/main/db/repositories/sources'
import { buildSources, seedDefaultSources } from '../../src/main/sources/bootstrap'

let database: ReturnType<typeof openDatabase> | undefined

afterEach(() => {
  database?.close()
  database = undefined
})

describe('buildSources', () => {
  test('registers keyless boards, company feeds, and experimental scrapers', async () => {
    database = openDatabase(':memory:')
    const { registry, browserManager } = await buildSources({
      db: database,
      profileDir: 'C:\\fake\\hirebridge-profile',
      getSecret: async () => null
    })

    const ids = registry.list().map((source) => source.id)
    expect(ids).toEqual(
      expect.arrayContaining([
        'remotive',
        'remoteok',
        'himalayas',
        'greenhouse',
        'lever',
        'ashby',
        'naukri',
        'internshala',
        'unstop'
      ])
    )
    expect(ids).not.toContain('adzuna')
    expect(ids).not.toContain('jooble')
    expect(managerLaunchCount(browserManager)).toBe(0)

    await browserManager.close()
  })

  test('registers Adzuna/Jooble only when their keys exist', async () => {
    database = openDatabase(':memory:')
    const secrets = new Map([
      ['adzuna.appId', 'my-id'],
      ['adzuna.appKey', 'my-key'],
      ['jooble.apiKey', 'jooble-key']
    ])
    const { registry, browserManager } = await buildSources({
      db: database,
      profileDir: 'C:\\fake\\hirebridge-profile',
      getSecret: async (key) => secrets.get(key) ?? null
    })

    expect(registry.get('adzuna')?.kind).toBe('discover')
    expect(registry.get('jooble')?.kind).toBe('discover')

    await browserManager.close()
  })
})

function managerLaunchCount(manager: { launchCount: number }): number {
  return manager.launchCount
}

describe('seedDefaultSources', () => {
  test('seeds keyless/company sources enabled and scrapers disabled, preserving user toggles', async () => {
    database = openDatabase(':memory:')
    const db = database
    const { registry, browserManager } = await buildSources({
      db,
      profileDir: 'C:\\fake\\hirebridge-profile',
      getSecret: async () => null
    })

    seedDefaultSources(db, registry.list())
    expect(getSource(db, 'remotive')).toMatchObject({ enabled: true, health: 'healthy' })
    expect(getSource(db, 'greenhouse')).toMatchObject({
      enabled: true,
      type: 'company'
    })
    expect(getSource(db, 'naukri')).toMatchObject({ enabled: false })
    expect(getSource(db, 'internshala')).toMatchObject({ enabled: false })
    expect(getSource(db, 'unstop')).toMatchObject({ enabled: false })

    // A user's later toggle survives the next startup seeding.
    upsertSource(db, {
      id: 'remotive',
      source: 'remotive',
      type: 'discover',
      enabled: false,
      config: { limit: 10 }
    })
    seedDefaultSources(db, registry.list())
    expect(getSource(db, 'remotive')).toMatchObject({
      enabled: false,
      config: { limit: 10 }
    })

    await browserManager.close()
  })
})

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, test } from 'vitest'
import { openDatabase } from '../../src/main/db/database'
import { getProfile, upsertProfile } from '../../src/main/db/repositories/profile'
import { getSetting, setSetting } from '../../src/main/db/repositories/settings'

let database: ReturnType<typeof openDatabase> | undefined

afterEach(() => {
  database?.close()
  database = undefined
})

describe('database', () => {
  test('applies the v1 schema and enables foreign keys', () => {
    database = openDatabase(':memory:')
    const tables = (
      database
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
        .all() as { name: string }[]
    ).map((row) => row.name)

    expect(tables).toEqual(
      expect.arrayContaining([
        'ai_calls',
        'applications',
        'ats_reports',
        'contacts',
        'email_templates',
        'emails',
        'job_sources',
        'jobs',
        'profile',
        'project_ideas',
        'resumes',
        'saved_searches',
        'settings'
      ])
    )
    expect(database.pragma('foreign_keys', { simple: true })).toBe(1)
  })

  test('migrations are idempotent on a file database', () => {
    const dir = mkdtempSync(join(tmpdir(), 'hirebridge-db-'))
    try {
      const file = join(dir, 'hirebridge.sqlite')
      const first = openDatabase(file)
      first.close()
      const second = openDatabase(file)
      const count = second
        .prepare('SELECT COUNT(*) AS total FROM schema_migrations')
        .get() as { total: number }
      expect(count.total).toBe(1)
      second.close()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('settings repo', () => {
  test('roundtrips and overwrites values', () => {
    database = openDatabase(':memory:')
    expect(getSetting(database, 'email.dailyCap')).toBeNull()
    setSetting(database, 'email.dailyCap', '30')
    expect(getSetting(database, 'email.dailyCap')).toBe('30')
    setSetting(database, 'email.dailyCap', '50')
    expect(getSetting(database, 'email.dailyCap')).toBe('50')
  })
})

describe('profile repo', () => {
  test('returns an empty profile, then upserts and merges', () => {
    database = openDatabase(':memory:')
    expect(getProfile(database)).toEqual({
      name: '',
      email: '',
      phone: '',
      links: '',
      headline: '',
      summary: ''
    })

    const saved = upsertProfile(database, {
      name: 'Ruchit',
      email: 'me@example.com',
      headline: 'Fresher developer'
    })
    expect(saved.name).toBe('Ruchit')
    expect(getProfile(database)).toMatchObject({
      name: 'Ruchit',
      email: 'me@example.com',
      headline: 'Fresher developer',
      phone: ''
    })

    upsertProfile(database, { name: 'Ruchit D' })
    expect(getProfile(database)).toMatchObject({ name: 'Ruchit D', email: 'me@example.com' })
  })
})

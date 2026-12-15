import type Database from 'better-sqlite3'
import {
  getSource,
  markSourceChallenge,
  resetSourceHealth,
  upsertSource
} from '../db/repositories/sources'
import { createBrowserManager, type BrowserManager } from './browser'
import { createAdzunaSource } from './adapters/adzuna'
import { createAshbySource } from './adapters/ashby'
import { createGreenhouseSource } from './adapters/greenhouse'
import { createHimalayasSource } from './adapters/himalayas'
import { createInternshalaSource } from './adapters/internshala'
import { createJoobleSource } from './adapters/jooble'
import { createLeverSource } from './adapters/lever'
import { createNaukriSource } from './adapters/naukri'
import { createRemoteOkSource } from './adapters/remoteok'
import { createRemotiveSource } from './adapters/remotive'
import { createUnstopSource } from './adapters/unstop'
import { createSourceRegistry, type SourceRegistry } from './registry'
import type { JobSource } from './types'

export interface BuildSourcesOptions {
  db: Database.Database
  profileDir: string
  getSecret: (key: string) => Promise<string | null>
}

export interface BuiltSources {
  registry: SourceRegistry
  browserManager: BrowserManager
}

/** Sources seeded enabled on first run. Scrapers stay opt-in (disabled). */
const DEFAULT_ENABLED_SOURCES = new Set([
  'remotive',
  'remoteok',
  'himalayas',
  'greenhouse',
  'lever',
  'ashby',
  'adzuna',
  'jooble'
])

/**
 * Builds the full v1 source registry: keyless boards and company feeds
 * always, BYOK boards when their keys exist in the secret store, and the
 * experimental scrapers over one shared Patchright session. Challenge
 * transitions are mirrored into the stored source health.
 */
export async function buildSources(
  options: BuildSourcesOptions
): Promise<BuiltSources> {
  const { db } = options
  const browserManager = createBrowserManager({
    profileDir: options.profileDir,
    onChallenge: (state) => {
      try {
        markSourceChallenge(db, state.sourceId, new Date().toISOString())
      } catch {
        // Source row may not exist yet during seeding; scheduler also records health.
      }
    },
    onChallengeResolved: (sourceId) => {
      try {
        resetSourceHealth(db, sourceId)
      } catch {
        // Ignore: scheduler records success health on the next run.
      }
    }
  })

  const sources: JobSource[] = [
    createRemotiveSource(),
    createRemoteOkSource(),
    createHimalayasSource(),
    createGreenhouseSource(),
    createLeverSource(),
    createAshbySource(),
    createNaukriSource({
      getPage: (url) => browserManager.getPage(url, { sourceId: 'naukri' })
    }),
    createInternshalaSource({
      getPage: (url) => browserManager.getPage(url, { sourceId: 'internshala' })
    }),
    createUnstopSource({
      getPage: (url) => browserManager.getPage(url, { sourceId: 'unstop' })
    })
  ]

  const adzunaAppId = await options.getSecret('adzuna.appId')
  const adzunaAppKey = await options.getSecret('adzuna.appKey')
  if (adzunaAppId && adzunaAppKey) {
    sources.push(createAdzunaSource({ appId: adzunaAppId, appKey: adzunaAppKey }))
  }

  const joobleApiKey = await options.getSecret('jooble.apiKey')
  if (joobleApiKey) {
    sources.push(createJoobleSource({ apiKey: joobleApiKey }))
  }

  return { registry: createSourceRegistry(sources), browserManager }
}

/** Inserts missing source rows with defaults; user toggles/config survive restarts. */
export function seedDefaultSources(db: Database.Database, sources: JobSource[]): void {
  for (const source of sources) {
    if (getSource(db, source.id)) continue
    upsertSource(db, {
      id: source.id,
      source: source.id,
      type: source.kind,
      enabled: DEFAULT_ENABLED_SOURCES.has(source.id),
      config: {}
    })
  }
}

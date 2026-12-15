import { useEffect, useState } from 'react'
import type { JobSourceInfo, SavedSearch } from '../../shared/ipc'
import { invoke } from '../lib/ipc'

const SOURCE_LABELS: Record<string, string> = {
  adzuna: 'Adzuna',
  jooble: 'Jooble',
  remotive: 'Remotive',
  remoteok: 'RemoteOK',
  himalayas: 'Himalayas',
  greenhouse: 'Greenhouse',
  lever: 'Lever',
  ashby: 'Ashby',
  naukri: 'Naukri',
  internshala: 'Internshala',
  unstop: 'Unstop'
}

const EXPERIMENTAL_SOURCES = new Set(['naukri', 'internshala', 'unstop'])

const REFRESH_OPTIONS = [
  { value: 15, label: '15 minutes' },
  { value: 30, label: '30 minutes' },
  { value: 60, label: 'Every hour' },
  { value: 180, label: '3 hours' },
  { value: 1440, label: 'Daily' }
]

const inputClass = 'w-full rounded-md border border-line px-3 py-2 text-sm transition-shadow focus:border-accent focus:outline-none focus:ring-2 focus:ring-[#0f766e]/25'
const labelClass = 'block text-xs font-medium text-slate-600'
const primaryButtonClass =
  'rounded-md bg-accent px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50'
const secondaryButtonClass =
  'rounded-md border border-line px-4 py-2 text-sm font-medium text-slate-700 hover:border-accent hover:text-accent disabled:opacity-50'

function sourceLabel(id: string): string {
  return SOURCE_LABELS[id] ?? id
}

function healthClass(health: JobSourceInfo['health']): string {
  if (health === 'healthy') return 'border-emerald-200 bg-emerald-50 text-emerald-700'
  if (health === 'challenged') return 'border-amber-200 bg-amber-50 text-amber-800'
  return 'border-rose-200 bg-rose-50 text-rose-700'
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export default function Sources(): React.JSX.Element {
  const [sources, setSources] = useState<JobSourceInfo[]>([])
  const [searches, setSearches] = useState<SavedSearch[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const [searchName, setSearchName] = useState('')
  const [searchSourceId, setSearchSourceId] = useState('')
  const [keywords, setKeywords] = useState('')
  const [location, setLocation] = useState('')
  const [refreshMinutes, setRefreshMinutes] = useState(60)

  const [adzunaAppId, setAdzunaAppId] = useState('')
  const [adzunaAppKey, setAdzunaAppKey] = useState('')
  const [joobleApiKey, setJoobleApiKey] = useState('')
  const [hunterApiKey, setHunterApiKey] = useState('')
  const [adzunaKeySaved, setAdzunaKeySaved] = useState(false)
  const [joobleKeySaved, setJoobleKeySaved] = useState(false)
  const [hunterKeySaved, setHunterKeySaved] = useState(false)

  useEffect(() => {
    let cancelled = false
    async function load(): Promise<void> {
      const [
        sourcesResult,
        searchesResult,
        adzunaKeyResult,
        joobleKeyResult,
        hunterKeyResult
      ] = await Promise.allSettled([
        invoke('sources:list', {}),
        invoke('savedSearches:list', {}),
        invoke('secrets:has', { key: 'adzuna.appKey' }),
        invoke('secrets:has', { key: 'jooble.apiKey' }),
        invoke('secrets:has', { key: 'hunter.apiKey' })
      ])
      if (cancelled) return

      if (sourcesResult.status === 'fulfilled') {
        setSources(sourcesResult.value)
        const firstDiscover =
          sourcesResult.value.find((source) => source.type === 'discover')?.id ?? ''
        setSearchSourceId((current) => current || firstDiscover)
      } else {
        setError(errorMessage(sourcesResult.reason))
      }
      if (searchesResult.status === 'fulfilled') setSearches(searchesResult.value)
      if (adzunaKeyResult.status === 'fulfilled') {
        setAdzunaKeySaved(adzunaKeyResult.value.has)
      }
      if (joobleKeyResult.status === 'fulfilled') {
        setJoobleKeySaved(joobleKeyResult.value.has)
      }
      if (hunterKeyResult.status === 'fulfilled') {
        setHunterKeySaved(hunterKeyResult.value.has)
      }
      setLoading(false)
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [])

  const discoverSources = sources
  const selectedSearchSource = sources.find((source) => source.id === searchSourceId)

  async function toggleSource(source: JobSourceInfo, enabled: boolean): Promise<void> {
    setError(null)
    try {
      const updated = await invoke('sources:upsert', {
        id: source.id,
        source: source.source,
        type: source.type,
        enabled
      })
      setSources((current) =>
        current.map((entry) => (entry.id === updated.id ? updated : entry))
      )
    } catch (toggleError) {
      setError(errorMessage(toggleError))
    }
  }

  async function saveAdzunaKeys(): Promise<void> {
    setError(null)
    try {
      if (adzunaAppId.trim()) {
        await invoke('secrets:set', { key: 'adzuna.appId', value: adzunaAppId.trim() })
      }
      if (adzunaAppKey.trim()) {
        await invoke('secrets:set', { key: 'adzuna.appKey', value: adzunaAppKey.trim() })
      }
      setAdzunaKeySaved(true)
      setNotice('Adzuna keys saved. Restart HireBridge to activate the source.')
    } catch (saveError) {
      setError(errorMessage(saveError))
    }
  }

  async function saveJoobleKey(): Promise<void> {
    setError(null)
    try {
      if (!joobleApiKey.trim()) return
      await invoke('secrets:set', { key: 'jooble.apiKey', value: joobleApiKey.trim() })
      setJoobleKeySaved(true)
      setNotice('Jooble key saved. Restart HireBridge to activate the source.')
    } catch (saveError) {
      setError(errorMessage(saveError))
    }
  }

  async function saveHunterKey(): Promise<void> {
    setError(null)
    try {
      if (!hunterApiKey.trim()) return
      await invoke('secrets:set', { key: 'hunter.apiKey', value: hunterApiKey.trim() })
      setHunterKeySaved(true)
      setNotice('Hunter.io key saved. It is used by Find contacts when needed.')
    } catch (saveError) {
      setError(errorMessage(saveError))
    }
  }

  async function addSearch(): Promise<void> {
    setError(null)
    if (!searchName.trim() || !keywords.trim() || !searchSourceId) {
      setError('Give the saved search a name, a source, and keywords first.')
      return
    }
    try {
      const created = await invoke('savedSearches:upsert', {
        name: searchName.trim(),
        sourceId: searchSourceId,
        query: {
          keywords: keywords.trim(),
          ...(location.trim() ? { location: location.trim() } : {})
        },
        refreshMinutes
      })
      setSearches((current) => [...current, created])
      setSearchName('')
      setKeywords('')
      setLocation('')
      setNotice(`Saved search "${created.name}" added.`)
    } catch (addError) {
      setError(errorMessage(addError))
    }
  }

  async function runSearch(search: SavedSearch): Promise<void> {
    setError(null)
    setNotice(null)
    try {
      const result = await invoke('savedSearches:run', { id: search.id })
      if (result.errors.length > 0) {
        setError(result.errors.join(' '))
      } else {
        setNotice(
          `Saved search run complete: ${result.inserted} new jobs, ${result.skipped} already existed.`
        )
      }
      const refreshed = await invoke('savedSearches:list', {})
      setSearches(refreshed)
    } catch (runError) {
      setError(errorMessage(runError))
    }
  }

  async function removeSearch(search: SavedSearch): Promise<void> {
    try {
      await invoke('savedSearches:remove', { id: search.id })
      setSearches((current) => current.filter((entry) => entry.id !== search.id))
    } catch (removeError) {
      setError(errorMessage(removeError))
    }
  }

  return (
    <section className="mx-auto w-full max-w-5xl space-y-5 p-8">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-ink">Sources</h1>
        <p className="mt-1 text-sm text-slate-500">
          Job sources and saved searches. Searches run automatically while HireBridge is
          open.
        </p>
      </div>

      {error && (
        <p
          role="alert"
          className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"
        >
          {error}
        </p>
      )}
      {notice && (
        <p
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900"
        >
          {notice}
        </p>
      )}

      {loading ? (
        <p role="status" className="py-10 text-center text-sm text-slate-500">
          Loading sources…
        </p>
      ) : (
        <>
          <div className="space-y-3">
            {sources.map((source) => (
              <div
                key={source.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-white p-4 shadow-card"
              >
                <div>
                  <p className="text-sm font-semibold text-ink">
                    {sourceLabel(source.id)}
                    {EXPERIMENTAL_SOURCES.has(source.id) && (
                      <span className="ml-2 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800">
                        Experimental
                      </span>
                    )}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {source.type === 'company' ? 'Company feed' : 'Search board'}
                    {source.lastRunAt ? ` · Last run ${source.lastRunAt.slice(0, 10)}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span
                    className={`rounded-full border px-2.5 py-1 text-xs font-medium capitalize ${healthClass(source.health)}`}
                  >
                    {source.health}
                  </span>
                  <label className="flex items-center gap-2 text-sm text-slate-700">
                    <input
                      type="checkbox"
                      aria-label={`Enable ${sourceLabel(source.id)}`}
                      checked={source.enabled}
                      onChange={(event) => void toggleSource(source, event.target.checked)}
                      className="h-4 w-4 accent-[#0f766e]"
                    />
                    Enabled
                  </label>
                </div>
              </div>
            ))}
          </div>

          <div className="grid gap-4 rounded-xl border border-line bg-white p-5 shadow-card md:grid-cols-2">
            <div>
              <h2 className="text-sm font-semibold text-ink">Adzuna API key</h2>
              <p className="mt-1 text-xs text-slate-500">
                Free key from Adzuna for Developers. {adzunaKeySaved ? 'Key saved.' : ''}
              </p>
              <div className="mt-3 space-y-2">
                <label className="block text-sm" htmlFor="adzuna-app-id">
                  <span className={`${labelClass} mb-1`}>Adzuna App ID</span>
                  <input
                    id="adzuna-app-id"
                    type="text"
                    value={adzunaAppId}
                    onChange={(event) => setAdzunaAppId(event.target.value)}
                    className={inputClass}
                  />
                </label>
                <label className="block text-sm" htmlFor="adzuna-app-key">
                  <span className={`${labelClass} mb-1`}>Adzuna App Key</span>
                  <input
                    id="adzuna-app-key"
                    type="password"
                    value={adzunaAppKey}
                    onChange={(event) => setAdzunaAppKey(event.target.value)}
                    className={inputClass}
                  />
                </label>
                <button
                  type="button"
                  onClick={() => void saveAdzunaKeys()}
                  disabled={!adzunaAppId.trim() && !adzunaAppKey.trim()}
                  className={secondaryButtonClass}
                >
                  Save Adzuna keys
                </button>
              </div>
            </div>

            <div>
              <h2 className="text-sm font-semibold text-ink">Jooble API key</h2>
              <p className="mt-1 text-xs text-slate-500">
                Free key from Jooble. {joobleKeySaved ? 'Key saved.' : ''}
              </p>
              <div className="mt-3 space-y-2">
                <label className="block text-sm" htmlFor="jooble-api-key">
                  <span className={`${labelClass} mb-1`}>Jooble API Key</span>
                  <input
                    id="jooble-api-key"
                    type="password"
                    value={joobleApiKey}
                    onChange={(event) => setJoobleApiKey(event.target.value)}
                    className={inputClass}
                  />
                </label>
                <button
                  type="button"
                  onClick={() => void saveJoobleKey()}
                  disabled={!joobleApiKey.trim()}
                  className={secondaryButtonClass}
                >
                  Save Jooble key
                </button>
              </div>
            </div>

            <div>
              <h2 className="text-sm font-semibold text-ink">Hunter.io API key</h2>
              <p className="mt-1 text-xs text-slate-500">
                Optional (free tier: 50 credits/month). Used by Find contacts when the
                JD and website have no email. {hunterKeySaved ? 'Key saved.' : ''}
              </p>
              <div className="mt-3 space-y-2">
                <label className="block text-sm" htmlFor="hunter-api-key">
                  <span className={`${labelClass} mb-1`}>Hunter.io API Key</span>
                  <input
                    id="hunter-api-key"
                    type="password"
                    value={hunterApiKey}
                    onChange={(event) => setHunterApiKey(event.target.value)}
                    className={inputClass}
                  />
                </label>
                <button
                  type="button"
                  onClick={() => void saveHunterKey()}
                  disabled={!hunterApiKey.trim()}
                  className={secondaryButtonClass}
                >
                  Save Hunter key
                </button>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-line bg-white p-5 shadow-card">
            <h2 className="text-base font-semibold text-ink">Saved searches</h2>

            <div className="mt-4 grid gap-4 md:grid-cols-2">
              <label className="block text-sm" htmlFor="saved-search-name">
                <span className={`${labelClass} mb-1`}>Search name</span>
                <input
                  id="saved-search-name"
                  type="text"
                  value={searchName}
                  onChange={(event) => setSearchName(event.target.value)}
                  placeholder="React fresher jobs"
                  className={inputClass}
                />
              </label>

              <label className="block text-sm" htmlFor="saved-search-source">
                <span className={`${labelClass} mb-1`}>Source</span>
                <select
                  id="saved-search-source"
                  value={searchSourceId}
                  onChange={(event) => setSearchSourceId(event.target.value)}
                  className={inputClass}
                >
                  {discoverSources.map((source) => (
                    <option key={source.id} value={source.id}>
                      {sourceLabel(source.id)}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block text-sm" htmlFor="saved-search-keywords">
                <span className={`${labelClass} mb-1`}>Keywords</span>
                <input
                  id="saved-search-keywords"
                  type="text"
                  value={keywords}
                  onChange={(event) => setKeywords(event.target.value)}
                  placeholder={
                    selectedSearchSource?.type === 'company'
                      ? 'acme, zeta-labs'
                      : 'react developer'
                  }
                  className={inputClass}
                />
                {selectedSearchSource?.type === 'company' && (
                  <span className="mt-1 block text-xs text-slate-400">
                    Company feed: enter company slugs separated by commas, e.g.
                    acme, zeta-labs.
                  </span>
                )}
              </label>

              <label className="block text-sm" htmlFor="saved-search-location">
                <span className={`${labelClass} mb-1`}>Location (optional)</span>
                <input
                  id="saved-search-location"
                  type="text"
                  value={location}
                  onChange={(event) => setLocation(event.target.value)}
                  placeholder="Ahmedabad, Remote…"
                  className={inputClass}
                />
              </label>

              <label className="block text-sm" htmlFor="saved-search-refresh">
                <span className={`${labelClass} mb-1`}>Refresh every</span>
                <select
                  id="saved-search-refresh"
                  value={refreshMinutes}
                  onChange={(event) => setRefreshMinutes(Number(event.target.value))}
                  className={inputClass}
                >
                  {REFRESH_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <button
              type="button"
              onClick={() => void addSearch()}
              className={`${primaryButtonClass} mt-4`}
            >
              Add saved search
            </button>

            <div className="mt-5 space-y-3">
              {searches.length === 0 ? (
                <p className="text-sm text-slate-500">
                  No saved searches yet. Add one above and run it to fill your Jobs board.
                </p>
              ) : (
                searches.map((search) => (
                  <div
                    key={search.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line px-4 py-3"
                  >
                    <div>
                      <p className="text-sm font-medium text-ink">{search.name}</p>
                      <p className="text-xs text-slate-500">
                        {sourceLabel(search.sourceId)} · “{search.query.keywords}”
                        {search.query.location ? ` · ${search.query.location}` : ''}
                        {` · every ${search.refreshMinutes} min`}
                        {search.lastRunAt ? ` · last run ${search.lastRunAt.slice(0, 10)}` : ''}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => void runSearch(search)}
                        className={primaryButtonClass}
                      >
                        Run now
                      </button>
                      <button
                        type="button"
                        onClick={() => void removeSearch(search)}
                        className={secondaryButtonClass}
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </>
      )}
    </section>
  )
}

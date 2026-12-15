// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { JobSourceInfo, SavedSearch } from '../../src/shared/ipc'
import Sources from '../../src/renderer/pages/Sources'

type Payload = Record<string, unknown>

function makeSource(overrides: Partial<JobSourceInfo> = {}): JobSourceInfo {
  return {
    id: 'remotive',
    source: 'remotive',
    type: 'discover',
    config: {},
    enabled: true,
    health: 'healthy',
    lastRunAt: null,
    ...overrides
  }
}

function makeSearch(overrides: Partial<SavedSearch> = {}): SavedSearch {
  return {
    id: 1,
    name: 'React fresher jobs',
    sourceId: 'remotive',
    query: { keywords: 'react', location: 'Remote' },
    refreshMinutes: 60,
    lastRunAt: null,
    ...overrides
  }
}

function installApi(
  overrides: Partial<Record<string, (payload: Payload) => unknown>> = {}
) {
  const calls: { channel: string; payload: Payload }[] = []
  let sources = [
    makeSource(),
    makeSource({ id: 'naukri', source: 'naukri', enabled: false })
  ]
  let searches = [makeSearch()]

  const invoke = vi.fn(async (channel: string, payload: Payload) => {
    calls.push({ channel, payload })
    const override = overrides[channel]
    if (override) return override(payload)
    switch (channel) {
      case 'sources:list':
        return sources
      case 'sources:upsert': {
        const next = {
          ...makeSource(),
          ...(payload as Partial<JobSourceInfo>),
          config: (payload as Partial<JobSourceInfo>).config ?? {},
          health: 'healthy' as const,
          lastRunAt: null
        }
        sources = sources.map((source) => (source.id === next.id ? next : source))
        return next
      }
      case 'savedSearches:list':
        return searches
      case 'savedSearches:upsert': {
        const created = makeSearch({
          id: 2,
          name: String(payload.name),
          sourceId: String(payload.sourceId),
          query: payload.query as SavedSearch['query'],
          refreshMinutes: (payload.refreshMinutes as number) ?? 60
        })
        searches = [...searches, created]
        return created
      }
      case 'savedSearches:run':
        return { inserted: 4, skipped: 1, errors: [] }
      case 'savedSearches:remove':
        searches = searches.filter((search) => search.id !== payload.id)
        return { ok: true }
      case 'secrets:has':
        return { has: false }
      case 'secrets:set':
        return { ok: true }
      default:
        throw new Error(`Unexpected IPC channel in test: ${channel}`)
    }
  })

  window.api = { invoke } as unknown as Window['api']
  return { calls, invoke }
}

function callsFor(calls: { channel: string; payload: Payload }[], channel: string) {
  return calls.filter((call) => call.channel === channel)
}

beforeEach(() => {
  document.body.innerHTML = ''
})

describe('sources page', () => {
  test('lists sources with health and toggles enabled via upsert', async () => {
    const user = userEvent.setup()
    const api = installApi()

    render(<Sources />)

    expect((await screen.findAllByText('Remotive')).length).toBeGreaterThan(0)
    expect(screen.getAllByText('Naukri').length).toBeGreaterThan(0)
    expect(screen.getByText(/experimental/i)).toBeInTheDocument()

    const toggle = screen.getByLabelText(/enable naukri/i)
    await user.click(toggle)

    await waitFor(() =>
      expect(callsFor(api.calls, 'sources:upsert')[0]?.payload).toMatchObject({
        id: 'naukri',
        enabled: true
      })
    )
  })

  test('creates a saved search and runs it now', async () => {
    const user = userEvent.setup()
    const api = installApi()

    render(<Sources />)
    await screen.findByText('React fresher jobs')

    await user.type(screen.getByLabelText(/search name/i), 'Python jobs')
    await user.type(screen.getByLabelText(/keywords/i), 'python developer')
    await user.click(screen.getByRole('button', { name: /add saved search/i }))

    await waitFor(() =>
      expect(callsFor(api.calls, 'savedSearches:upsert')[0]?.payload).toMatchObject({
        name: 'Python jobs',
        sourceId: 'remotive',
        query: { keywords: 'python developer' }
      })
    )

    await user.click(screen.getAllByRole('button', { name: /run now/i })[0]!)
    await waitFor(() =>
      expect(callsFor(api.calls, 'savedSearches:run')[0]?.payload).toEqual({ id: 1 })
    )
    expect(await screen.findByText(/4 new jobs/i)).toBeInTheDocument()
  })
})

import { describe, expect, test, vi } from 'vitest'
import {
  detectOpenCode,
  ensureOpenCodeServer
} from '../../src/main/ai/providers/opencode'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' }
  })
}

describe('detectOpenCode', () => {
  test('detects a healthy server and its default model', async () => {
    const seen: string[] = []
    const fetchFn = (async (url: string | URL | Request) => {
      const href = String(url)
      seen.push(href)
      if (href.endsWith('/global/health')) return jsonResponse({ healthy: true, version: '1.2.3' })
      if (href.endsWith('/provider')) {
        return jsonResponse({
          all: [{ id: 'openai', models: { 'gpt-test': { id: 'gpt-test' } } }],
          connected: ['openai'],
          default: { openai: 'gpt-test' }
        })
      }
      return jsonResponse({}, 404)
    }) as typeof fetch

    const result = await detectOpenCode({ fetchFn })

    expect(result).toMatchObject({
      detected: true,
      baseUrl: 'http://127.0.0.1:4096',
      model: 'openai/gpt-test'
    })
    expect(seen[0]).toContain('/global/health')
  })

  test('detects the server even when the provider list fails', async () => {
    const fetchFn = (async (url: string | URL | Request) => {
      const href = String(url)
      if (href.endsWith('/global/health')) return jsonResponse({ healthy: true, version: '1.0.0' })
      return jsonResponse({}, 500)
    }) as typeof fetch

    const result = await detectOpenCode({ fetchFn })

    expect(result.detected).toBe(true)
    expect(result.model).toBeNull()
  })

  test('reports not detected when the server is unreachable', async () => {
    const fetchFn = vi.fn(async () => {
      throw new TypeError('fetch failed')
    }) as unknown as typeof fetch

    const result = await detectOpenCode({ fetchFn })

    expect(result).toMatchObject({ detected: false, model: null })
  })
})

describe('ensureOpenCodeServer', () => {
  test('starts the server when none is running and then detects it', async () => {
    let serverUp = false
    const fetchFn = (async (url: string | URL | Request) => {
      const href = String(url)
      if (!serverUp) throw new TypeError('fetch failed')
      if (href.endsWith('/global/health')) return jsonResponse({ healthy: true, version: '1.0.0' })
      if (href.endsWith('/provider')) {
        return jsonResponse({
          all: [{ id: 'openai', models: { 'gpt-test': { id: 'gpt-test' } } }],
          connected: ['openai'],
          default: { openai: 'gpt-test' }
        })
      }
      return jsonResponse({}, 404)
    }) as typeof fetch
    const spawnServer = vi.fn(() => {
      serverUp = true
      return { kill: vi.fn() }
    })

    const result = await ensureOpenCodeServer({
      fetchFn,
      spawnServer,
      pollAttempts: 3,
      pollIntervalMs: 1,
      sleep: async () => undefined
    })

    expect(spawnServer).toHaveBeenCalledTimes(1)
    expect(result.started).toBe(true)
    expect(result.detection).toMatchObject({
      detected: true,
      model: 'openai/gpt-test'
    })
    expect(result.password.length).toBeGreaterThan(0)
  })

  test('reuses an already-running server without spawning another', async () => {
    const fetchFn = (async (url: string | URL | Request) => {
      const href = String(url)
      if (href.endsWith('/global/health')) return jsonResponse({ healthy: true, version: '1.0.0' })
      return jsonResponse({}, 404)
    }) as typeof fetch
    const spawnServer = vi.fn(() => ({ kill: vi.fn() }))

    const result = await ensureOpenCodeServer({
      fetchFn,
      spawnServer,
      password: 'pw',
      pollAttempts: 1,
      pollIntervalMs: 1,
      sleep: async () => undefined
    })

    expect(spawnServer).not.toHaveBeenCalled()
    expect(result.started).toBe(false)
    expect(result.detection.detected).toBe(true)
    expect(result.password).toBe('pw')
  })
})

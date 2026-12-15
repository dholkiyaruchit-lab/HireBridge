import { describe, expect, test, vi } from 'vitest'
import { createAIProvider } from '../../src/main/ai/registry'
import { AIError } from '../../src/main/ai/types'

interface FetchCall {
  url: string
  init: RequestInit
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' }
  })
}

describe('nvidia provider (registry)', () => {
  test('posts OpenAI-compatible chat to the NVIDIA integrate endpoint', async () => {
    const calls: FetchCall[] = []
    const fetchFn = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init: init ?? {} })
      return jsonResponse({
        choices: [{ message: { content: 'Hello from NIM' } }]
      })
    }) as typeof fetch

    const provider = createAIProvider(
      {
        provider: 'nvidia',
        apiKey: 'nvapi-test',
        model: 'meta/llama-3.3-70b-instruct'
      },
      { fetchFn }
    )
    const content = await provider.chat(
      [{ role: 'user', content: 'Say hello' }],
      { json: true, maxTokens: 64 }
    )

    expect(content).toBe('Hello from NIM')
    expect(provider.id).toBe('nvidia')
    expect(calls).toHaveLength(1)
    expect(calls[0]?.url).toBe('https://integrate.api.nvidia.com/v1/chat/completions')
    const headers = new Headers(calls[0]?.init.headers)
    expect(headers.get('authorization')).toBe('Bearer nvapi-test')
    const body = JSON.parse(String(calls[0]?.init.body))
    expect(body).toMatchObject({
      model: 'meta/llama-3.3-70b-instruct',
      response_format: { type: 'json_object' }
    })
  })
})

describe('opencode local provider (registry)', () => {
  test('creates a session and prompts the local OpenCode server', async () => {
    const calls: FetchCall[] = []
    const fetchFn = (async (url: string | URL | Request, init?: RequestInit) => {
      const href = String(url)
      calls.push({ url: href, init: init ?? {} })
      if (href.endsWith('/session')) return jsonResponse({ id: 'ses_1' })
      if (href.endsWith('/session/ses_1/message')) {
        return jsonResponse({
          info: { role: 'assistant' },
          parts: [{ type: 'text', text: 'pong' }]
        })
      }
      return jsonResponse({}, 404)
    }) as typeof fetch

    const provider = createAIProvider(
      { provider: 'opencode', model: 'openai/gpt-test', apiKey: 'server-pw' },
      { fetchFn }
    )
    const content = await provider.chat(
      [
        { role: 'system', content: 'Be brief.' },
        { role: 'user', content: 'Reply pong.' }
      ],
      { json: true }
    )

    expect(content).toBe('pong')
    expect(provider.id).toBe('opencode')
    expect(calls.map((call) => call.url)).toEqual([
      'http://127.0.0.1:4096/session',
      'http://127.0.0.1:4096/session/ses_1/message'
    ])

    const headers = new Headers(calls[0]?.init.headers)
    expect(headers.get('authorization')).toBe(
      `Basic ${Buffer.from('opencode:server-pw').toString('base64')}`
    )

    const messageBody = JSON.parse(String(calls[1]?.init.body))
    expect(messageBody.model).toEqual({
      providerID: 'openai',
      modelID: 'gpt-test'
    })
    expect(messageBody.parts[0].text).toContain('Be brief.')
    expect(messageBody.parts[0].text).toContain('Reply pong.')
  })

  test('unreachable server fails with an actionable network error', async () => {
    const fetchFn = vi.fn(async () => {
      throw new TypeError('fetch failed')
    }) as unknown as typeof fetch
    const provider = createAIProvider(
      { provider: 'opencode', model: '' },
      { fetchFn }
    )

    await expect(
      provider.chat([{ role: 'user', content: 'hi' }])
    ).rejects.toMatchObject({ code: 'network' })
    await expect(provider.chat([{ role: 'user', content: 'hi' }])).rejects.toThrow(
      /opencode serve/i
    )
    await expect(provider.chat([{ role: 'user', content: 'hi' }])).rejects.toBeInstanceOf(
      AIError
    )
  })
})

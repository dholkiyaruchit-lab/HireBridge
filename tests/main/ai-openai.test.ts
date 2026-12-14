import { describe, expect, test, vi } from 'vitest'
import { createOpenAIProvider } from '../../src/main/ai/providers/openai'
import { createOpenRouterProvider } from '../../src/main/ai/providers/openrouter'
import { createAIProvider } from '../../src/main/ai/registry'

type FetchArgs = { url: string; init: RequestInit }

function fakeFetch(
  body: string | object,
  status = 200,
  calls?: FetchArgs[]
): typeof fetch {
  return (async (url: string | URL | Request, init?: RequestInit) => {
    calls?.push({ url: String(url), init: init ?? {} })
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' }
    })
  }) as typeof fetch
}

describe('openai-compatible provider', () => {
  test('posts a chat completion and returns the message content', async () => {
    const calls: FetchArgs[] = []
    const provider = createOpenAIProvider({
      apiKey: 'sk-test',
      model: 'gpt-test',
      fetchFn: fakeFetch({ choices: [{ message: { content: 'Hello there' } }] }, 200, calls)
    })

    const content = await provider.chat(
      [
        { role: 'system', content: 'You write emails.' },
        { role: 'user', content: 'Write one.' }
      ],
      { json: true, maxTokens: 128 }
    )

    expect(content).toBe('Hello there')
    expect(provider.id).toBe('openai')
    expect(calls).toHaveLength(1)
    expect(calls[0]?.url).toBe('https://api.openai.com/v1/chat/completions')
    expect(calls[0]?.init.method).toBe('POST')

    const headers = new Headers(calls[0]?.init.headers)
    expect(headers.get('authorization')).toBe('Bearer sk-test')
    expect(headers.get('content-type')).toBe('application/json')

    const body = JSON.parse(String(calls[0]?.init.body))
    expect(body).toEqual({
      model: 'gpt-test',
      messages: [
        { role: 'system', content: 'You write emails.' },
        { role: 'user', content: 'Write one.' }
      ],
      max_tokens: 128,
      response_format: { type: 'json_object' }
    })
  })

  test('openrouter uses its own base url and id', async () => {
    const calls: FetchArgs[] = []
    const provider = createOpenRouterProvider({
      apiKey: 'or-test',
      model: 'openrouter/model',
      fetchFn: fakeFetch({ choices: [{ message: { content: 'ok' } }] }, 200, calls)
    })

    expect(await provider.chat([{ role: 'user', content: 'hi' }])).toBe('ok')
    expect(provider.id).toBe('openrouter')
    expect(calls[0]?.url).toBe('https://openrouter.ai/api/v1/chat/completions')
  })

  test('maps auth and rate-limit statuses', async () => {
    const unauthorized = createOpenAIProvider({
      apiKey: 'bad',
      model: 'm',
      fetchFn: fakeFetch('nope', 401)
    })
    await expect(unauthorized.chat([{ role: 'user', content: 'hi' }])).rejects.toMatchObject({
      name: 'AIError',
      code: 'auth'
    })

    const limited = createOpenAIProvider({
      apiKey: 'k',
      model: 'm',
      fetchFn: fakeFetch('slow down', 429)
    })
    await expect(limited.chat([{ role: 'user', content: 'hi' }])).rejects.toMatchObject({
      code: 'rate_limit'
    })
  })

  test('maps non-JSON, missing content, and network failures', async () => {
    const nonJson = createOpenAIProvider({
      apiKey: 'k',
      model: 'm',
      fetchFn: fakeFetch('this is not json')
    })
    await expect(nonJson.chat([{ role: 'user', content: 'hi' }])).rejects.toMatchObject({
      code: 'bad_response'
    })

    const empty = createOpenAIProvider({
      apiKey: 'k',
      model: 'm',
      fetchFn: fakeFetch({ choices: [] })
    })
    await expect(empty.chat([{ role: 'user', content: 'hi' }])).rejects.toMatchObject({
      code: 'bad_response'
    })

    const network = createOpenAIProvider({
      apiKey: 'k',
      model: 'm',
      fetchFn: vi.fn(async () => {
        throw new Error('socket closed')
      }) as unknown as typeof fetch
    })
    await expect(network.chat([{ role: 'user', content: 'hi' }])).rejects.toMatchObject({
      code: 'network'
    })
  })

  test('registry builds the requested provider', () => {
    const provider = createAIProvider(
      { provider: 'openai', apiKey: 'k', model: 'm' },
      { fetchFn: fakeFetch({ choices: [{ message: { content: 'x' } }] }) }
    )
    expect(provider.id).toBe('openai')
  })
})

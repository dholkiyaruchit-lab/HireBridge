import { describe, expect, test } from 'vitest'
import { createAnthropicProvider } from '../../src/main/ai/providers/anthropic'
import { createGeminiProvider } from '../../src/main/ai/providers/gemini'
import { createOllamaProvider } from '../../src/main/ai/providers/ollama'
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

describe('anthropic provider', () => {
  test('extracts the system prompt and joins text blocks', async () => {
    const calls: FetchArgs[] = []
    const provider = createAnthropicProvider({
      apiKey: 'sk-ant',
      model: 'claude-test',
      fetchFn: fakeFetch(
        {
          content: [
            { type: 'text', text: 'Hello ' },
            { type: 'text', text: 'there' }
          ]
        },
        200,
        calls
      )
    })

    const content = await provider.chat(
      [
        { role: 'system', content: 'Be brief.' },
        { role: 'user', content: 'Write an email.' }
      ],
      { maxTokens: 200 }
    )

    expect(content).toBe('Hello there')
    expect(provider.id).toBe('anthropic')
    expect(calls[0]?.url).toBe('https://api.anthropic.com/v1/messages')
    const headers = new Headers(calls[0]?.init.headers)
    expect(headers.get('x-api-key')).toBe('sk-ant')
    expect(headers.get('anthropic-version')).toBe('2023-06-01')

    const body = JSON.parse(String(calls[0]?.init.body))
    expect(body).toMatchObject({
      model: 'claude-test',
      max_tokens: 200,
      system: 'Be brief.',
      messages: [{ role: 'user', content: 'Write an email.' }]
    })
  })

  test('maps auth and bad responses', async () => {
    const unauthorized = createAnthropicProvider({
      apiKey: 'bad',
      model: 'm',
      fetchFn: fakeFetch('nope', 401)
    })
    await expect(unauthorized.chat([{ role: 'user', content: 'hi' }])).rejects.toMatchObject({
      code: 'auth'
    })

    const empty = createAnthropicProvider({
      apiKey: 'k',
      model: 'm',
      fetchFn: fakeFetch({ content: [] })
    })
    await expect(empty.chat([{ role: 'user', content: 'hi' }])).rejects.toMatchObject({
      code: 'bad_response'
    })
  })
})

describe('gemini provider', () => {
  test('maps contents, system instruction, and JSON mode', async () => {
    const calls: FetchArgs[] = []
    const provider = createGeminiProvider({
      apiKey: 'g-key',
      model: 'gemini-test',
      fetchFn: fakeFetch(
        {
          candidates: [{ content: { parts: [{ text: 'Hi ' }, { text: 'there' }] } }]
        },
        200,
        calls
      )
    })

    const content = await provider.chat(
      [
        { role: 'system', content: 'Be brief.' },
        { role: 'user', content: 'Write an email.' },
        { role: 'assistant', content: 'Draft.' }
      ],
      { json: true, maxTokens: 300 }
    )

    expect(content).toBe('Hi there')
    expect(provider.id).toBe('gemini')
    expect(calls[0]?.url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-test:generateContent?key=g-key'
    )

    const body = JSON.parse(String(calls[0]?.init.body))
    expect(body).toMatchObject({
      systemInstruction: { parts: [{ text: 'Be brief.' }] },
      contents: [
        { role: 'user', parts: [{ text: 'Write an email.' }] },
        { role: 'model', parts: [{ text: 'Draft.' }] }
      ],
      generationConfig: { maxOutputTokens: 300, responseMimeType: 'application/json' }
    })
  })

  test('maps rate limits', async () => {
    const limited = createGeminiProvider({
      apiKey: 'k',
      model: 'm',
      fetchFn: fakeFetch('slow', 429)
    })
    await expect(limited.chat([{ role: 'user', content: 'hi' }])).rejects.toMatchObject({
      code: 'rate_limit'
    })
  })
})

describe('ollama provider', () => {
  test('posts a local chat request with JSON format', async () => {
    const calls: FetchArgs[] = []
    const provider = createOllamaProvider({
      model: 'llama-test',
      fetchFn: fakeFetch({ message: { role: 'assistant', content: 'Local hello' } }, 200, calls)
    })

    const content = await provider.chat([{ role: 'user', content: 'hi' }], {
      json: true,
      maxTokens: 64
    })

    expect(content).toBe('Local hello')
    expect(provider.id).toBe('ollama')
    expect(calls[0]?.url).toBe('http://localhost:11434/api/chat')
    const body = JSON.parse(String(calls[0]?.init.body))
    expect(body).toMatchObject({
      model: 'llama-test',
      messages: [{ role: 'user', content: 'hi' }],
      stream: false,
      format: 'json',
      options: { num_predict: 64 }
    })
  })

  test('maps missing-model and connection failures', async () => {
    const missing = createOllamaProvider({
      model: 'missing',
      fetchFn: fakeFetch('model not found', 404)
    })
    await expect(missing.chat([{ role: 'user', content: 'hi' }])).rejects.toMatchObject({
      code: 'bad_response'
    })

    const offline = createOllamaProvider({
      model: 'm',
      fetchFn: (async () => {
        throw new Error('connect ECONNREFUSED')
      }) as unknown as typeof fetch
    })
    await expect(offline.chat([{ role: 'user', content: 'hi' }])).rejects.toMatchObject({
      code: 'network'
    })
  })
})

describe('ai registry', () => {
  test('builds every supported provider', () => {
    expect(
      createAIProvider({ provider: 'anthropic', apiKey: 'k', model: 'm' }).id
    ).toBe('anthropic')
    expect(createAIProvider({ provider: 'gemini', apiKey: 'k', model: 'm' }).id).toBe(
      'gemini'
    )
    expect(createAIProvider({ provider: 'ollama', model: 'm' }).id).toBe('ollama')
  })
})

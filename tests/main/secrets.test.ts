import { describe, expect, test } from 'vitest'
import { createMemorySecretStore } from '../../src/main/secrets/secretStore'

describe('memory secret store', () => {
  test('set, get, and delete a secret', async () => {
    const store = createMemorySecretStore()
    expect(await store.get('gmail.appPassword')).toBeNull()

    await store.set('gmail.appPassword', 'abcd efgh ijkl mnop')
    expect(await store.get('gmail.appPassword')).toBe('abcd efgh ijkl mnop')
    expect(await store.has('gmail.appPassword')).toBe(true)

    await store.delete('gmail.appPassword')
    expect(await store.get('gmail.appPassword')).toBeNull()
    expect(await store.has('gmail.appPassword')).toBe(false)
  })

  test('keeps namespaced keys independent', async () => {
    const store = createMemorySecretStore()
    await store.set('ai.openai.apiKey', 'openai-key')
    await store.set('data.adzuna.key', 'adzuna-key')
    await store.set('data.jooble.key', 'jooble-key')

    expect(await store.get('ai.openai.apiKey')).toBe('openai-key')
    expect(await store.get('data.adzuna.key')).toBe('adzuna-key')
    expect(await store.get('data.jooble.key')).toBe('jooble-key')
    expect(await store.get('data.hunter.key')).toBeNull()
  })

  test('overwrites without duplicating and isolates stores', async () => {
    const first = createMemorySecretStore()
    const second = createMemorySecretStore()
    await first.set('ai.gemini.apiKey', 'old')
    await first.set('ai.gemini.apiKey', 'new')

    expect(await first.get('ai.gemini.apiKey')).toBe('new')
    expect(await second.get('ai.gemini.apiKey')).toBeNull()
  })
})

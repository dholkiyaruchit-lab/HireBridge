import { afterEach, describe, expect, test } from 'vitest'
import { openDatabase } from '../../src/main/db/database'
import { registerRouter } from '../../src/main/ipc/router'
import { createMemorySecretStore } from '../../src/main/secrets/secretStore'
import { ipcContracts } from '../../src/shared/ipc'

let database: ReturnType<typeof openDatabase> | undefined

afterEach(() => {
  database?.close()
  database = undefined
})

function makeRouter() {
  database = openDatabase(':memory:')
  const secrets = createMemorySecretStore()
  const router = registerRouter(database, secrets, {
    appInfo: { name: 'Outreach', version: '0.1.0', platform: 'win32' }
  })
  return { router, database, secrets }
}

describe('typed ipc router', () => {
  test('rejects unknown channels', async () => {
    const { router } = makeRouter()
    await expect(router.handle('does-not-exist', {})).rejects.toMatchObject({
      code: 'unknown_channel'
    })
  })

  test('rejects invalid payloads with a field message', async () => {
    const { router } = makeRouter()
    await expect(router.handle('settings:set', { key: 'email.dailyCap' })).rejects.toMatchObject({
      code: 'invalid_payload'
    })
    await expect(router.handle('settings:set', { key: 'email.dailyCap' })).rejects.toThrow(/value/)
  })

  test('returns a typed response for app:info', async () => {
    const { router } = makeRouter()
    const info = await router.handle('app:info', {})
    expect(info).toEqual({ name: 'Outreach', version: '0.1.0', platform: 'win32' })
    expect(ipcContracts['app:info'].response.parse(info)).toEqual(info)
  })

  test('wires settings, profile, and secrets without exposing secret reads', async () => {
    const { router, secrets } = makeRouter()

    await router.handle('settings:set', { key: 'email.dailyCap', value: '30' })
    expect(await router.handle('settings:get', { key: 'email.dailyCap' })).toEqual({ value: '30' })

    await router.handle('profile:set', { name: 'Ruchit', email: 'me@example.com' })
    expect(await router.handle('profile:get', {})).toMatchObject({
      name: 'Ruchit',
      email: 'me@example.com'
    })

    await router.handle('secrets:set', { key: 'gmail.appPassword', value: 'abcd efgh' })
    expect(await router.handle('secrets:has', { key: 'gmail.appPassword' })).toEqual({ has: true })
    expect(await secrets.get('gmail.appPassword')).toBe('abcd efgh')

    await router.handle('secrets:delete', { key: 'gmail.appPassword' })
    expect(await router.handle('secrets:has', { key: 'gmail.appPassword' })).toEqual({ has: false })

    expect('secrets:get' in ipcContracts).toBe(false)
  })

  test('rejects unimplemented channels cleanly', async () => {
    const { router } = makeRouter()
    await expect(router.handle('emails:generate', { jobId: 1, resumeId: 1 })).rejects.toMatchObject({
      code: 'not_implemented'
    })
  })
})

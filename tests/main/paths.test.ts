import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import {
  resolveBrowserProfileDir,
  resolveLogDir,
  resolveStorageRoot,
  shouldEnableAutoUpdate
} from '../../src/main/storage/paths'

const execDir = join('C:', 'Apps', 'HireBridge')
const appDataDir = join('C:', 'Users', 'me', 'AppData', 'Roaming')

describe('resolveStorageRoot', () => {
  test('dev mode stores data under appData', () => {
    expect(
      resolveStorageRoot({ isPackaged: false, portableMarkerExists: false, execDir, appDataDir })
    ).toBe(join(appDataDir, 'HireBridge'))
  })

  test('packaged installer stores data under appData', () => {
    expect(
      resolveStorageRoot({ isPackaged: true, portableMarkerExists: false, execDir, appDataDir })
    ).toBe(join(appDataDir, 'HireBridge'))
  })

  test('portable marker stores data next to the executable', () => {
    expect(
      resolveStorageRoot({ isPackaged: true, portableMarkerExists: true, execDir, appDataDir })
    ).toBe(join(execDir, 'data'))
  })

  test('portable mode never resolves into appData', () => {
    const root = resolveStorageRoot({
      isPackaged: true,
      portableMarkerExists: true,
      execDir,
      appDataDir
    })
    expect(root.startsWith(appDataDir)).toBe(false)
  })
})

describe('shouldEnableAutoUpdate', () => {
  test('enabled only for packaged installer builds', () => {
    expect(shouldEnableAutoUpdate({ portable: false, isPackaged: true })).toBe(true)
  })

  test('never enabled for portable builds', () => {
    expect(shouldEnableAutoUpdate({ portable: true, isPackaged: true })).toBe(false)
    expect(shouldEnableAutoUpdate({ portable: true, isPackaged: false })).toBe(false)
  })

  test('never enabled in dev/unpackaged runs', () => {
    expect(shouldEnableAutoUpdate({ portable: false, isPackaged: false })).toBe(false)
  })
})

describe('storage subdirectories', () => {
  test('logs and browser profile live under the storage root', () => {
    const root = join('D:', 'HireBridge', 'data')
    expect(resolveLogDir(root)).toBe(join(root, 'logs'))
    expect(resolveBrowserProfileDir(root)).toBe(join(root, 'browser-profile'))
  })
})

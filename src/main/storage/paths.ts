import { join } from 'node:path'

export interface StorageRootOptions {
  isPackaged: boolean
  portableMarkerExists: boolean
  execDir: string
  appDataDir: string
}

/**
 * Installer builds keep data in %APPDATA%\HireBridge. Portable builds ship with
 * a `portable.marker` next to the executable and keep every byte in `data\`
 * beside it, so the folder can move on a USB stick without touching appData.
 */
export function resolveStorageRoot(options: StorageRootOptions): string {
  if (options.portableMarkerExists) return join(options.execDir, 'data')
  return join(options.appDataDir, 'HireBridge')
}

export function resolveLogDir(storageRoot: string): string {
  return join(storageRoot, 'logs')
}

export function resolveBrowserProfileDir(storageRoot: string): string {
  return join(storageRoot, 'browser-profile')
}

export interface AutoUpdateOptions {
  portable: boolean
  isPackaged: boolean
}

/**
 * Auto-update runs only for packaged installer builds. Portable builds keep
 * data beside the executable and must never self-update; dev runs are
 * unpackaged and electron-updater would fail there.
 */
export function shouldEnableAutoUpdate(options: AutoUpdateOptions): boolean {
  return options.isPackaged && !options.portable
}

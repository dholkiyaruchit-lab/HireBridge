import { join } from 'node:path'

export interface StorageRootOptions {
  isPackaged: boolean
  portableMarkerExists: boolean
  execDir: string
  appDataDir: string
}

/**
 * Installer builds keep data in %APPDATA%\Outreach. Portable builds ship with
 * a `portable.marker` next to the executable and keep every byte in `data\`
 * beside it, so the folder can move on a USB stick without touching appData.
 */
export function resolveStorageRoot(options: StorageRootOptions): string {
  if (options.portableMarkerExists) return join(options.execDir, 'data')
  return join(options.appDataDir, 'Outreach')
}

export function resolveLogDir(storageRoot: string): string {
  return join(storageRoot, 'logs')
}

export function resolveBrowserProfileDir(storageRoot: string): string {
  return join(storageRoot, 'browser-profile')
}

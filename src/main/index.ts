import { app, BrowserWindow, shell } from 'electron'
import { existsSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { APP_ID, APP_NAME } from '../shared/constants'
import { createLogger, type Logger } from './logging/logger'
import { resolveLogDir, resolveStorageRoot } from './storage/paths'

let logger: Logger | undefined
let mainWindow: BrowserWindow | null = null

function openExternal(url: string): void {
  if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
}

function createWindow(): void {
  const window = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 980,
    minHeight: 640,
    show: false,
    title: APP_NAME,
    backgroundColor: '#f7f8fa',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false
    }
  })

  window.on('ready-to-show', () => window.show())
  window.on('closed', () => {
    mainWindow = null
  })

  window.webContents.setWindowOpenHandler(({ url }) => {
    openExternal(url)
    return { action: 'deny' }
  })

  window.webContents.on('will-navigate', (event, url) => {
    const devUrl = process.env['ELECTRON_RENDERER_URL']
    if (devUrl && url.startsWith(devUrl)) return
    event.preventDefault()
    openExternal(url)
  })

  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (devUrl) void window.loadURL(devUrl)
  else void window.loadFile(join(__dirname, '../renderer/index.html'))

  mainWindow = window
}

const hasLock = app.requestSingleInstanceLock()

if (!hasLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
  })

  void app.whenReady().then(() => {
    app.setAppUserModelId(APP_ID)

    const execDir = dirname(process.execPath)
    const storageRoot = resolveStorageRoot({
      isPackaged: app.isPackaged,
      portableMarkerExists: existsSync(join(execDir, 'portable.marker')),
      execDir,
      appDataDir: app.getPath('appData')
    })
    mkdirSync(storageRoot, { recursive: true })

    logger = createLogger({ logDir: resolveLogDir(storageRoot) })
    logger.info('app starting', { name: APP_NAME, storageRoot })

    process.on('uncaughtException', (error) => {
      logger?.error('uncaught exception', { message: error.message, stack: error.stack })
    })

    createWindow()

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}

import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { existsSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type Database from 'better-sqlite3'
import { APP_ID, APP_NAME, IPC_INVOKE_CHANNEL } from '../shared/constants'
import { autoUpdater } from 'electron-updater'
import { openDatabase } from './db/database'
import { registerRouter } from './ipc/router'
import { createLogger, type Logger } from './logging/logger'
import {
  ensureOpenCodeServer,
  type ManagedServerProcess
} from './ai/providers/opencode'
import { createScheduler, type Scheduler } from './scheduler/scheduler'
import { findContactsForJob } from './contacts/find'
import { createKeytarSecretStore } from './secrets/secretStore'
import { buildSources, seedDefaultSources } from './sources/bootstrap'
import type { BrowserManager } from './sources/browser'
import {
  resolveBrowserProfileDir,
  resolveLogDir,
  resolveStorageRoot,
  shouldEnableAutoUpdate
} from './storage/paths'

let logger: Logger | undefined
let database: Database.Database | undefined
let scheduler: Scheduler | undefined
let browserManager: BrowserManager | undefined
let opencodeChild: ManagedServerProcess | undefined
let mainWindow: BrowserWindow | null = null

function openExternal(url: string): void {
  if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
}

function createWindow(): void {
  const devIconPath = join(__dirname, '../../build/icon.png')
  const window = new BrowserWindow({
    ...(existsSync(devIconPath) ? { icon: devIconPath } : {}),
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

  void app.whenReady().then(async () => {
    app.setAppUserModelId(APP_ID)

    const execDir = dirname(process.execPath)
    const portable = existsSync(join(execDir, 'portable.marker'))
    const storageRoot = resolveStorageRoot({
      isPackaged: app.isPackaged,
      portableMarkerExists: portable,
      execDir,
      appDataDir: app.getPath('appData')
    })
    mkdirSync(storageRoot, { recursive: true })

    logger = createLogger({ logDir: resolveLogDir(storageRoot) })
    logger.info('app starting', { name: APP_NAME, storageRoot })

    database = openDatabase(join(storageRoot, 'hirebridge.sqlite'))
    const secrets = createKeytarSecretStore()

    const built = await buildSources({
      db: database,
      profileDir: resolveBrowserProfileDir(storageRoot),
      getSecret: (key) => secrets.get(key)
    })
    browserManager = built.browserManager
    seedDefaultSources(database, built.registry.list())
    scheduler = createScheduler({ db: database, sources: built.registry })
    scheduler.start()

    // Start the local OpenCode server in the background when it is installed
    // but not running, so AI features can detect and use it automatically.
    void ensureOpenCodeServer({
      password: (await secrets.get('ai.apiKey')) ?? undefined
    })
      .then((result) => {
        opencodeChild = result.child
        if (result.detection.detected) {
          logger?.info('OpenCode server ready', {
            baseUrl: result.detection.baseUrl,
            model: result.detection.model,
            started: result.started
          })
        }
      })
      .catch(() => {
        // Detection/startup is best-effort; manual provider setup still works.
      })

    const router = registerRouter(database, secrets, {
      appInfo: { name: APP_NAME, version: app.getVersion(), platform: process.platform },
      scheduler,
      findContacts: (jobId) =>
        findContactsForJob(database!, jobId, {
          getPage: (url) => browserManager!.getPage(url, { sourceId: 'website-crawl' }),
          getHunterApiKey: () => secrets.get('hunter.apiKey')
        }),
      pickResumeFile: async () => {
        const options: Electron.OpenDialogOptions = {
          title: 'Choose a resume',
          properties: ['openFile'],
          filters: [{ name: 'Resume', extensions: ['pdf', 'docx', 'txt', 'md'] }]
        }
        const result = mainWindow
          ? await dialog.showOpenDialog(mainWindow, options)
          : await dialog.showOpenDialog(options)
        const [filePath] = result.filePaths
        return result.canceled || !filePath ? null : filePath
      }
    })
    ipcMain.handle(IPC_INVOKE_CHANNEL, (_event, channel: unknown, payload: unknown) => {
      if (typeof channel !== 'string') {
        return Promise.reject(new Error('IPC channel must be a string'))
      }
      return router.handle(channel, payload)
    })

    process.on('uncaughtException', (error) => {
      logger?.error('uncaught exception', { message: error.message, stack: error.stack })
    })

    createWindow()

    if (shouldEnableAutoUpdate({ portable, isPackaged: app.isPackaged })) {
      autoUpdater.autoDownload = true
      autoUpdater.on('update-downloaded', () => {
        logger?.info('update downloaded; installing on quit')
      })
      autoUpdater.on('error', (error) => {
        logger?.warn('auto-update check failed', { message: error.message })
      })
      void autoUpdater.checkForUpdates().catch((error: unknown) => {
        logger?.warn('auto-update check failed', {
          message: error instanceof Error ? error.message : String(error)
        })
      })
    } else {
      logger.info('auto-update disabled', { portable, isPackaged: app.isPackaged })
    }

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })

  app.on('will-quit', () => {
    opencodeChild?.kill()
    opencodeChild = undefined
    scheduler?.stop()
    scheduler = undefined
    void browserManager?.close()
    browserManager = undefined
    database?.close()
    database = undefined
  })
}

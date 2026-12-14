import { appendFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

export type LogMeta = Record<string, unknown>

export interface Logger {
  info(message: string, meta?: LogMeta): void
  warn(message: string, meta?: LogMeta): void
  error(message: string, meta?: LogMeta): void
}

type Level = 'INFO' | 'WARN' | 'ERROR'

function serializeMeta(meta: LogMeta): string {
  try {
    return JSON.stringify(meta)
  } catch {
    return '[unserializable meta]'
  }
}

export function createLogger(options: {
  logDir: string
  mirrorToConsole?: boolean
}): Logger {
  mkdirSync(options.logDir, { recursive: true })
  const filePath = join(options.logDir, 'hirebridge.log')
  const mirror = options.mirrorToConsole !== false

  function write(level: Level, message: string, meta?: LogMeta): void {
    let line = `${new Date().toISOString()} ${level} ${message}`
    if (meta) line += ` ${serializeMeta(meta)}`
    appendFileSync(filePath, `${line}\n`, 'utf8')
    if (!mirror) return
    if (level === 'ERROR') console.error(line)
    else if (level === 'WARN') console.warn(line)
    else console.log(line)
  }

  return {
    info: (message, meta) => write('INFO', message, meta),
    warn: (message, meta) => write('WARN', message, meta),
    error: (message, meta) => write('ERROR', message, meta)
  }
}

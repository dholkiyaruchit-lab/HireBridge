import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, test } from 'vitest'
import { APP_ID, APP_NAME } from '../../src/shared/constants'
import { createLogger } from '../../src/main/logging/logger'

describe('app identity', () => {
  test('uses the HireBridge name and id', () => {
    expect(APP_NAME).toBe('HireBridge')
    expect(APP_ID).toBe('com.hirebridge.app')
  })
})

describe('logger', () => {
  let logDir: string | undefined

  afterEach(() => {
    if (logDir) rmSync(logDir, { recursive: true, force: true })
  })

  test('writes levelled lines with metadata to its file', () => {
    logDir = mkdtempSync(join(tmpdir(), 'hirebridge-log-'))
    const logger = createLogger({ logDir, mirrorToConsole: false })

    logger.info('hello', { jobId: 7 })
    logger.warn('careful')

    const content = readFileSync(join(logDir, 'hirebridge.log'), 'utf8')
    expect(content).toContain('INFO hello')
    expect(content).toContain('"jobId":7')
    expect(content).toContain('WARN careful')
  })
})

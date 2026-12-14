import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, test } from 'vitest'
import { openDatabase } from '../../src/main/db/database'
import {
  getDefaultResume,
  importResume,
  listResumes,
  removeResume,
  setDefaultResume
} from '../../src/main/db/repositories/resumes'
import { ResumeParseError, parseResumeFile } from '../../src/main/resumes/parse'

const fixtures = join(process.cwd(), 'tests', 'fixtures', 'resumes')
let database: ReturnType<typeof openDatabase> | undefined
let tempDir: string | undefined

afterEach(() => {
  database?.close()
  database = undefined
  if (tempDir) rmSync(tempDir, { recursive: true, force: true })
  tempDir = undefined
})

describe('parseResumeFile', () => {
  test('parses plain text resumes', async () => {
    tempDir = mkdtempSync(join(tmpdir(), 'hirebridge-resume-'))
    const file = join(tempDir, 'resume.txt')
    writeFileSync(
      file,
      'Jane Fresher\nSkills: TypeScript, React, SQL\nProjects: job tracker\nEducation: B.Tech 2026\n'
    )

    const result = await parseResumeFile(file)
    expect(result.kind).toBe('txt')
    expect(result.text).toContain('TypeScript')
    expect(result.text.startsWith('Jane Fresher')).toBe(true)
  })

  test('parses DOCX resumes', async () => {
    const result = await parseResumeFile(join(fixtures, 'sample.docx'))
    expect(result.kind).toBe('docx')
    expect(result.text).toContain('TypeScript')
    expect(result.text).toContain('Electron')
  })

  test('parses text-based PDF resumes', async () => {
    const result = await parseResumeFile(join(fixtures, 'sample.pdf'))
    expect(result.kind).toBe('pdf')
    expect(result.text).toContain('Electron')
  })

  test('rejects scanned PDFs with an actionable empty_text error', async () => {
    const parsing = parseResumeFile(join(fixtures, 'blank.pdf'))
    await expect(parsing).rejects.toBeInstanceOf(ResumeParseError)
    await expect(parsing).rejects.toMatchObject({ code: 'empty_text' })
    await expect(parsing).rejects.toThrow(/scanned/i)
  })
})

describe('resume repository', () => {
  test('imports, promotes, switches, and removes defaults', () => {
    database = openDatabase(':memory:')
    const text = 'x'.repeat(80)

    const first = importResume(database, {
      name: 'First resume',
      filePath: 'C:\\resumes\\first.txt',
      text
    })
    expect(first.isDefault).toBe(true)

    const second = importResume(database, {
      name: 'Second resume',
      filePath: 'C:\\resumes\\second.txt',
      text,
      makeDefault: true
    })
    expect(second.isDefault).toBe(true)
    expect(listResumes(database).find((resume) => resume.id === first.id)?.isDefault).toBe(
      false
    )
    expect(getDefaultResume(database)?.id).toBe(second.id)

    setDefaultResume(database, first.id)
    expect(getDefaultResume(database)?.id).toBe(first.id)
    expect(getDefaultResume(database)?.text).toBe(text)

    removeResume(database, first.id)
    expect(listResumes(database)).toHaveLength(1)
    expect(getDefaultResume(database)?.id).toBe(second.id)
  })
})

import { readFileSync } from 'node:fs'
import { basename, extname } from 'node:path'
import mammoth from 'mammoth'

export type ResumeKind = 'pdf' | 'docx' | 'txt'
export type ResumeParseErrorCode = 'empty_text' | 'unsupported' | 'read_failed'

export class ResumeParseError extends Error {
  constructor(
    readonly code: ResumeParseErrorCode,
    message: string
  ) {
    super(message)
    this.name = 'ResumeParseError'
  }
}

const MIN_TEXT_LENGTH = 50

async function extractPdf(filePath: string): Promise<string> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const bytes = new Uint8Array(readFileSync(filePath))
  const task = pdfjs.getDocument({
    data: bytes,
    useSystemFonts: true,
    verbosity: 0
  })

  const document = await task.promise
  try {
    const pages: string[] = []
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      const page = await document.getPage(pageNumber)
      const content = await page.getTextContent()
      pages.push(
        content.items
          .map((item) => ('str' in item ? item.str : ''))
          .join(' ')
      )
    }
    return pages.join('\n')
  } finally {
    await task.destroy()
  }
}

async function extractDocx(filePath: string): Promise<string> {
  const result = await mammoth.extractRawText({ path: filePath })
  return result.value
}

/**
 * Reads a resume file into plain text. Scanned/image-only PDFs produce no
 * text, so they fail with a clear `empty_text` error instead of silently
 * continuing with an empty resume.
 */
export async function parseResumeFile(
  filePath: string
): Promise<{ text: string; kind: ResumeKind }> {
  const extension = extname(filePath).toLowerCase()

  let raw: string
  let kind: ResumeKind
  try {
    if (extension === '.pdf') {
      kind = 'pdf'
      raw = await extractPdf(filePath)
    } else if (extension === '.docx') {
      kind = 'docx'
      raw = await extractDocx(filePath)
    } else if (extension === '.txt' || extension === '.md') {
      kind = 'txt'
      raw = readFileSync(filePath, 'utf8')
    } else {
      throw new ResumeParseError(
        'unsupported',
        `Unsupported resume format "${extension || basename(filePath)}". Use PDF, DOCX, TXT, or MD.`
      )
    }
  } catch (error) {
    if (error instanceof ResumeParseError) throw error
    throw new ResumeParseError(
      'read_failed',
      `Could not read ${basename(filePath)}: ${
        error instanceof Error ? error.message : String(error)
      }`
    )
  }

  const text = raw.trim()
  if (text.length < MIN_TEXT_LENGTH) {
    throw new ResumeParseError(
      'empty_text',
      'No readable text found in this resume. If it is a scanned PDF, upload a text-based PDF or a DOCX instead.'
    )
  }

  return { text, kind }
}

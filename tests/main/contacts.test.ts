import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { openDatabase } from '../../src/main/db/database'
import {
  addContact,
  listContacts,
  upsertContacts
} from '../../src/main/db/repositories/contacts'
import { extractEmails } from '../../src/main/contacts/emails'
import { resolveCompanyDomain } from '../../src/main/contacts/domain'
import { createHunterSource } from '../../src/main/contacts/hunter'
import { insertNormalizedJobs, normalizeJob } from '../../src/main/sources/normalize'

let database: ReturnType<typeof openDatabase> | undefined

afterEach(() => {
  database?.close()
  database = undefined
})

function hunterFixture(): unknown {
  return JSON.parse(
    readFileSync(join(process.cwd(), 'tests', 'fixtures', 'json', 'hunter.json'), 'utf8')
  )
}

describe('extractEmails', () => {
  test('ranks hr/careers addresses above founder and rejects false positives', () => {
    const text = [
      'Talk to founder@acme.com first.',
      'Do not use noreply@acme.com.',
      'Send your resume to hr@acme.com today.',
      'See the logo icon@2x.png in the header.',
      'Careers page: careers@acme.com'
    ].join(' ')

    const emails = extractEmails(text)

    expect(emails.map((entry) => entry.email)).toEqual([
      'hr@acme.com',
      'careers@acme.com',
      'founder@acme.com'
    ])
    expect(emails[0]?.confidence).toBeGreaterThan(emails[2]!.confidence)
    expect(emails[0]?.context).toMatch(/send your resume/i)
    expect(emails.map((entry) => entry.email)).not.toContain('noreply@acme.com')
    expect(emails.map((entry) => entry.email)).not.toContain('icon@2x.png')
  })

  test('dedupes case-insensitively and keeps first-seen order within a tier', () => {
    const emails = extractEmails(
      'Write to HR@acme.com, hr@acme.com again, or jobs@acme.com.'
    )

    expect(emails.map((entry) => entry.email)).toEqual(['hr@acme.com', 'jobs@acme.com'])
  })

  test('returns an empty list for blank text', () => {
    expect(extractEmails('')).toEqual([])
    expect(extractEmails('no addresses here')).toEqual([])
  })
})

describe('resolveCompanyDomain', () => {
  test('uses the JD email domain before guessing', async () => {
    const fetchFn = vi.fn(async () => {
      throw new Error('fetch should not be called')
    })

    await expect(
      resolveCompanyDomain({
        company: 'Acme',
        jdText: 'Send your resume to hr@acme.com to apply.',
        fetchFn: fetchFn as unknown as typeof fetch
      })
    ).resolves.toBe('acme.com')
    expect(fetchFn).not.toHaveBeenCalled()
  })

  test('skips free-mail domains and job-board URLs in the JD', async () => {
    const fetchFn = vi.fn(async () => new Response('', { status: 404 }))

    await expect(
      resolveCompanyDomain({
        company: 'Acme',
        jdText:
          'Questions: someone@gmail.com. Apply: https://boards.greenhouse.io/acme/jobs/1 or visit https://careers.acme.com/openings.',
        fetchFn: fetchFn as unknown as typeof fetch
      })
    ).resolves.toBe('acme.com')
  })

  test('guesses slug domains in order and verifies each over HTTP', async () => {
    const seen: string[] = []
    const fetchFn = vi.fn(async (url: string | URL | Request) => {
      const href = String(url)
      seen.push(href)
      return new Response('', { status: href.endsWith('.in/') ? 200 : 404 })
    })

    await expect(
      resolveCompanyDomain({
        company: 'Zeta Labs',
        jdText: 'A great place to build your career.',
        fetchFn: fetchFn as unknown as typeof fetch
      })
    ).resolves.toBe('zetalabs.in')

    expect(seen).toEqual(['https://zetalabs.com/', 'https://zetalabs.in/'])
  })

  test('returns null when no guess verifies', async () => {
    const fetchFn = vi.fn(async () => new Response('', { status: 404 }))

    await expect(
      resolveCompanyDomain({
        company: 'Nowhere Ventures',
        jdText: '',
        fetchFn: fetchFn as unknown as typeof fetch
      })
    ).resolves.toBeNull()
    expect(fetchFn).toHaveBeenCalledTimes(3)
  })
})

describe('hunter adapter', () => {
  test('maps domain-search results to contacts with confidence', async () => {
    const calls: string[] = []
    const fetchFn = vi.fn(async (url: string | URL | Request) => {
      calls.push(String(url))
      return new Response(JSON.stringify(hunterFixture()), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })
    })
    const source = createHunterSource({
      apiKey: 'test-key',
      fetchFn: fetchFn as unknown as typeof fetch
    })

    const contacts = await source.searchByDomain('https://www.acme.com/careers')

    expect(contacts).toEqual([
      {
        email: 'hr@acme.com',
        name: 'Hana Rao',
        role: 'Head of People',
        source: 'hunter',
        confidence: 0.98
      },
      {
        email: 'careers@acme.com',
        name: 'Cara Reed',
        role: 'Recruiter',
        source: 'hunter',
        confidence: 0.91
      },
      {
        email: 'founder@acme.com',
        name: 'Faye Under',
        role: 'Founder',
        source: 'hunter',
        confidence: 0.72
      }
    ])

    const request = new URL(calls[0]!)
    expect(request.origin + request.pathname).toBe('https://api.hunter.io/v2/domain-search')
    expect(request.searchParams.get('domain')).toBe('acme.com')
    expect(request.searchParams.get('api_key')).toBe('test-key')
  })

  test('requires an API key', () => {
    expect(() => createHunterSource({ apiKey: '  ' })).toThrow(/api key/i)
  })
})

describe('contacts repository', () => {
  function seedJob(): number {
    database = openDatabase(':memory:')
    const job = normalizeJob(
      {
        title: 'React Developer',
        company: 'Acme',
        url: 'https://acme.example/jobs/1',
        description: 'Build React apps.'
      },
      'test'
    )
    insertNormalizedJobs(database, 'test', [job])
    const row = database
      .prepare('SELECT id FROM jobs WHERE url = ?')
      .get(job.url) as { id: number }
    return row.id
  }

  test('adds, lists, and dedupes contacts by email per job keeping best confidence', () => {
    const jobId = seedJob()
    const db = database!

    const added = addContact(db, {
      jobId,
      email: 'HR@acme.com',
      name: 'Hana Rao',
      role: 'Recruiter',
      source: 'manual',
      confidence: 0.9
    })
    expect(added).toMatchObject({
      jobId,
      email: 'hr@acme.com',
      name: 'Hana Rao',
      source: 'manual',
      confidence: 0.9
    })

    const upserted = upsertContacts(db, jobId, [
      { email: 'hr@acme.com', source: 'jd', confidence: 0.95 },
      { email: 'careers@acme.com', source: 'jd', confidence: 0.95 },
      { email: 'CAREERS@acme.com', source: 'website', confidence: 0.6 }
    ])
    expect(upserted).toHaveLength(3)

    const contacts = listContacts(db, jobId)
    expect(contacts.map((contact) => contact.email)).toEqual([
      'careers@acme.com',
      'hr@acme.com'
    ])
    expect(contacts.find((contact) => contact.email === 'hr@acme.com')).toMatchObject({
      confidence: 0.95,
      name: 'Hana Rao'
    })
    expect(
      contacts.find((contact) => contact.email === 'careers@acme.com')?.confidence
    ).toBe(0.95)
  })

  test('addContact rejects duplicates and unknown jobs', () => {
    const jobId = seedJob()
    const db = database!

    addContact(db, { jobId, email: 'hr@acme.com', source: 'manual', confidence: 1 })

    expect(() =>
      addContact(db, { jobId, email: 'hr@acme.com', source: 'manual', confidence: 1 })
    ).toThrow(/already exists/i)
    expect(() =>
      addContact(db, { jobId: 999, email: 'hr@acme.com', source: 'manual' })
    ).toThrow(/job not found/i)
  })
})

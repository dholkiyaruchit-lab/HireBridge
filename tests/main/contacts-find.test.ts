import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { openDatabase } from '../../src/main/db/database'
import { listContacts } from '../../src/main/db/repositories/contacts'
import { findContactsForJob } from '../../src/main/contacts/find'
import { insertNormalizedJobs, normalizeJob } from '../../src/main/sources/normalize'

let database: ReturnType<typeof openDatabase> | undefined

afterEach(() => {
  database?.close()
  database = undefined
})

function seedJob(options: {
  description: string
  company?: string
  domain?: string | null
  url?: string
  applyUrl?: string | null
}): number {
  const db = database!
  const job = normalizeJob(
    {
      title: 'Frontend Developer',
      company: options.company ?? 'Acme',
      url: options.url ?? 'https://acme.example/jobs/find-contacts',
      applyUrl: options.applyUrl === undefined ? 'https://acme.example/apply' : options.applyUrl,
      description: options.description
    },
    'test'
  )
  insertNormalizedJobs(db, 'test', [job])
  const row = db
    .prepare('SELECT id FROM jobs WHERE url = ?')
    .get(job.url) as { id: number }
  if (options.domain !== undefined) {
    db.prepare('UPDATE jobs SET company_domain = ? WHERE id = ?').run(options.domain, row.id)
  }
  return row.id
}

function pageWith(html: string) {
  return {
    async content() {
      return html
    }
  }
}

describe('findContactsForJob', () => {
  test('extracts and ranks JD emails without crawling', async () => {
    database = openDatabase(':memory:')
    const jobId = seedJob({
      description:
        'Talk to founder@acme.com. Send your resume to hr@acme.com. Ignore noreply@acme.com.'
    })
    const getPage = vi.fn(async () => {
      throw new Error('crawl should not run when the JD has emails')
    })

    const contacts = await findContactsForJob(database, jobId, { getPage })

    expect(contacts.map((contact) => contact.email)).toEqual([
      'hr@acme.com',
      'founder@acme.com'
    ])
    expect(contacts[0]).toMatchObject({ source: 'jd', confidence: 0.95 })
    expect(listContacts(database, jobId)).toHaveLength(2)
  })

  test('falls back to crawling the company website when the JD has no email', async () => {
    database = openDatabase(':memory:')
    const jobId = seedJob({
      description: 'Build React apps with us. No email in this posting.',
      domain: 'acme.com'
    })
    const seen: string[] = []
    const getPage = vi.fn(async (url: string) => {
      seen.push(url)
      return pageWith(
        '<html><body><a href="mailto:jobs@acme.com">Jobs</a> vendor@partner.example</body></html>'
      )
    })

    const contacts = await findContactsForJob(database, jobId, { getPage })

    expect(seen[0]).toBe('https://acme.com/')
    expect(contacts).toEqual([
      expect.objectContaining({ email: 'jobs@acme.com', source: 'website' })
    ])
  })

  test('resolves the company domain by slug guess before crawling', async () => {
    database = openDatabase(':memory:')
    const jobId = seedJob({
      description: 'A great place to build your career. Apply on our careers page.',
      company: 'Zeta Labs',
      domain: null,
      // A job-board URL is skipped by the resolver, so slug guessing runs.
      url: 'https://www.naukri.com/job-listings-1234567',
      applyUrl: null
    })
    const fetchFn = vi.fn(async (url: string | URL | Request) =>
      String(url).includes('zetalabs.com')
        ? new Response('', { status: 200 })
        : new Response('', { status: 404 })
    )
    const getPage = vi.fn(async () =>
      pageWith('<html><body>careers@zetalabs.com</body></html>')
    )

    const contacts = await findContactsForJob(database, jobId, {
      getPage,
      fetchFn: fetchFn as unknown as typeof fetch
    })

    expect(contacts.map((contact) => contact.email)).toEqual(['careers@zetalabs.com'])
    const row = database
      .prepare('SELECT company_domain FROM jobs WHERE id = ?')
      .get(jobId) as { company_domain: string | null }
    expect(row.company_domain).toBe('zetalabs.com')
  })

  test('adds Hunter.io contacts when a key is available and crawl finds nothing', async () => {
    database = openDatabase(':memory:')
    const jobId = seedJob({
      description: 'No email here either.',
      domain: 'acme.com'
    })
    const fixture = JSON.parse(
      readFileSync(join(process.cwd(), 'tests', 'fixtures', 'json', 'hunter.json'), 'utf8')
    )
    const fetchFn = vi.fn(async () =>
      new Response(JSON.stringify(fixture), { status: 200 })
    )

    const contacts = await findContactsForJob(database, jobId, {
      getPage: async () => pageWith('<html><body>nothing</body></html>'),
      getHunterApiKey: async () => 'hunter-key',
      fetchFn: fetchFn as unknown as typeof fetch
    })

    expect(contacts.map((contact) => contact.email)).toEqual([
      'hr@acme.com',
      'careers@acme.com',
      'founder@acme.com'
    ])
    expect(contacts[0]?.source).toBe('hunter')
  })

  test('throws for an unknown job', async () => {
    database = openDatabase(':memory:')
    await expect(findContactsForJob(database, 999)).rejects.toThrow(/job not found/i)
  })
})

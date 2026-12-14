import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test, vi } from 'vitest'
import { crawlWebsiteContacts } from '../../src/main/contacts/crawl'

function fixture(name: string): string {
  return readFileSync(join(process.cwd(), 'tests', 'fixtures', 'html', name), 'utf8')
}

function pageWith(html: string) {
  return {
    async content() {
      return html
    }
  }
}

function fixtureGetPage(seen: string[] = []) {
  const pages: Record<string, string> = {
    '/': fixture('company-home.html'),
    '/contact': fixture('company-contact.html'),
    '/about': fixture('company-about.html'),
    '/careers': fixture('company-careers.html')
  }
  return vi.fn(async (url: string) => {
    seen.push(url)
    return pageWith(pages[new URL(url).pathname] ?? '')
  })
}

describe('crawlWebsiteContacts', () => {
  test('parses fixture pages, decodes mailto, dedupes, and keeps only company-domain emails', async () => {
    const seen: string[] = []
    const contacts = await crawlWebsiteContacts('acme.com', {
      getPage: fixtureGetPage(seen)
    })

    expect(seen).toEqual([
      'https://acme.com/',
      'https://acme.com/contact',
      'https://acme.com/about',
      'https://acme.com/careers'
    ])

    const emails = contacts.map((contact) => contact.email)
    expect(emails).toEqual(
      expect.arrayContaining([
        'hr@acme.com',
        'careers@acme.com',
        'jobs@acme.com',
        'recruitment@acme.com',
        'founder@acme.com',
        'support@sub.acme.com',
        'hello@acme.com'
      ])
    )
    expect(new Set(emails).size).toBe(emails.length)
    expect(emails).not.toContain('vendor@partner.example')
    expect(emails).not.toContain('press@other.example')
    expect(emails).not.toContain('noreply@acme.com')
    expect(contacts.every((contact) => contact.source === 'website')).toBe(true)

    // Hiring addresses outrank personal/generic ones.
    const hiring = new Set(['hr@acme.com', 'careers@acme.com', 'jobs@acme.com', 'recruitment@acme.com'])
    expect(new Set(emails.slice(0, 4))).toEqual(hiring)
    expect(emails.at(-1)).toBe('founder@acme.com')
  })

  test('normalizes URL/www input to the company domain', async () => {
    const seen: string[] = []
    await crawlWebsiteContacts('https://www.acme.com/careers', {
      getPage: fixtureGetPage(seen)
    })

    expect(seen[0]).toBe('https://acme.com/')
  })

  test('returns an empty list when pages contain no usable emails', async () => {
    const contacts = await crawlWebsiteContacts('acme.com', {
      getPage: async () => pageWith('<html><body>No contact details yet.</body></html>')
    })

    expect(contacts).toEqual([])
  })

  test('continues past a failing page', async () => {
    const getPage = vi.fn(async (url: string) => {
      if (new URL(url).pathname === '/contact') throw new Error('page crashed')
      return pageWith(fixture('company-home.html'))
    })

    const contacts = await crawlWebsiteContacts('acme.com', { getPage })

    expect(getPage).toHaveBeenCalledTimes(4)
    expect(contacts.map((contact) => contact.email)).toContain('hr@acme.com')
  })
})

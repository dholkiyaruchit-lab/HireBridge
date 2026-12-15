import type Database from 'better-sqlite3'
import type { FetchLike } from '../ai/types'
import {
  listContacts,
  upsertContacts,
  type ContactRecord
} from '../db/repositories/contacts'
import { crawlWebsiteContacts, type CrawlPageLike } from './crawl'
import { resolveCompanyDomain } from './domain'
import { extractEmails } from './emails'
import { createHunterSource } from './hunter'

export interface FindContactsDeps {
  getPage?: (url: string) => Promise<CrawlPageLike>
  getHunterApiKey?: () => Promise<string | null>
  fetchFn?: FetchLike
}

interface JobRow {
  id: number
  company: string
  company_domain: string | null
  description: string
  url: string
  apply_url: string | null
}

/**
 * Discovers contact emails for a job, cheapest source first: emails in the
 * JD text, then a crawl of the company website (resolving the domain from
 * the JD or slug guesses when needed), then Hunter.io if a key is saved.
 * Results are upserted per job and the full contact list is returned.
 */
export async function findContactsForJob(
  db: Database.Database,
  jobId: number,
  deps: FindContactsDeps = {}
): Promise<ContactRecord[]> {
  const job = db
    .prepare(
      'SELECT id, company, company_domain, description, url, apply_url FROM jobs WHERE id = ?'
    )
    .get(jobId) as JobRow | undefined
  if (!job) throw new Error(`Job not found: ${jobId}`)

  const jdText = [job.description, job.url, job.apply_url].filter(Boolean).join('\n')
  const extracted = extractEmails(jdText)
  if (extracted.length > 0) {
    upsertContacts(
      db,
      jobId,
      extracted.map((entry) => ({
        email: entry.email,
        source: 'jd',
        confidence: entry.confidence
      }))
    )
    return listContacts(db, jobId)
  }

  let domain = job.company_domain
  if (!domain) {
    domain = await resolveCompanyDomain({
      company: job.company,
      jdText,
      fetchFn: deps.fetchFn
    })
    if (domain) {
      db.prepare('UPDATE jobs SET company_domain = ? WHERE id = ?').run(domain, jobId)
    }
  }

  let firstError: unknown

  if (domain && deps.getPage) {
    try {
      const crawled = await crawlWebsiteContacts(domain, { getPage: deps.getPage })
      if (crawled.length > 0) {
        upsertContacts(
          db,
          jobId,
          crawled.map((entry) => ({
            email: entry.email,
            source: entry.source,
            confidence: entry.confidence
          }))
        )
        return listContacts(db, jobId)
      }
    } catch (error) {
      firstError = error
    }
  }

  const hunterApiKey = deps.getHunterApiKey ? await deps.getHunterApiKey() : null
  if (domain && hunterApiKey) {
    try {
      const hunterContacts = await createHunterSource({
        apiKey: hunterApiKey,
        fetchFn: deps.fetchFn
      }).searchByDomain(domain)
      if (hunterContacts.length > 0) {
        upsertContacts(
          db,
          jobId,
          hunterContacts.map((entry) => ({
            email: entry.email,
            name: entry.name,
            role: entry.role,
            source: entry.source,
            confidence: entry.confidence
          }))
        )
        return listContacts(db, jobId)
      }
    } catch (error) {
      firstError ??= error
    }
  }

  const contacts = listContacts(db, jobId)
  if (contacts.length === 0 && firstError) throw firstError
  return contacts
}

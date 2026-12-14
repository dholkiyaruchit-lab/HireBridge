import type { FetchLike } from '../ai/types'
import { httpJson, SourceError } from '../sources/http'
import { extractEmails } from './emails'

export interface HunterContact {
  email: string
  name: string | null
  role: string | null
  source: 'hunter'
  confidence: number
}

export interface HunterSource {
  searchByDomain(domain: string): Promise<HunterContact[]>
  findContacts(domain: string): Promise<HunterContact[]>
}

export interface HunterSourceOptions {
  apiKey: string
  fetchFn?: FetchLike
  limit?: number
}

interface HunterEmail {
  value?: string
  email?: string
  confidence?: number
  first_name?: string
  last_name?: string
  position?: string
  job_title?: string
  department?: string
}

interface HunterResponse {
  data?: {
    emails?: HunterEmail[]
  }
}

function cleanDomain(value: string): string {
  let domain = value.trim().toLowerCase()
  try {
    domain = new URL(domain).hostname
  } catch {
    domain = domain
      .replace(/^https?:\/\//, '')
      .split('/')[0]!
  }
  return domain.replace(/^www\./, '')
}

function normalizedConfidence(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0
  const fraction = value > 1 ? value / 100 : value
  return Math.max(0, Math.min(1, fraction))
}

function displayName(entry: HunterEmail): string | null {
  const name = `${entry.first_name ?? ''} ${entry.last_name ?? ''}`.trim()
  return name || null
}

function displayRole(entry: HunterEmail): string | null {
  const role = (entry.position ?? entry.job_title ?? entry.department ?? '').trim()
  return role || null
}

/** Hunter.io domain-search adapter (user's free API key, 50 credits/month). */
export function createHunterSource(options: HunterSourceOptions): HunterSource {
  const apiKey = options.apiKey?.trim() ?? ''
  if (!apiKey) throw new SourceError('config', 'Hunter API key is required.')
  const fetchFn = options.fetchFn ?? fetch

  async function searchByDomain(domain: string): Promise<HunterContact[]> {
    const cleaned = cleanDomain(domain)
    if (!cleaned) throw new SourceError('config', 'A company domain is required.')

    const params = new URLSearchParams({ domain: cleaned, api_key: apiKey })
    if (options.limit && Number.isFinite(options.limit) && options.limit > 0) {
      params.set('limit', String(Math.floor(options.limit)))
    }

    const data = await httpJson<HunterResponse>(
      `https://api.hunter.io/v2/domain-search?${params.toString()}`,
      undefined,
      { fetchFn }
    )

    const entries = Array.isArray(data.data?.emails) ? data.data.emails : []
    const contacts = new Map<string, HunterContact>()

    for (const entry of entries) {
      const rawEmail = (entry.value ?? entry.email ?? '').trim().toLowerCase()
      if (!rawEmail || extractEmails(rawEmail).length === 0) continue

      const contact: HunterContact = {
        email: rawEmail,
        name: displayName(entry),
        role: displayRole(entry),
        source: 'hunter',
        confidence: normalizedConfidence(entry.confidence)
      }
      const existing = contacts.get(rawEmail)
      if (!existing || contact.confidence > existing.confidence) {
        contacts.set(rawEmail, contact)
      }
    }

    return [...contacts.values()].sort(
      (a, b) => b.confidence - a.confidence || a.email.localeCompare(b.email)
    )
  }

  return {
    searchByDomain,
    findContacts: searchByDomain
  }
}

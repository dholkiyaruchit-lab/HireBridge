import { extractEmails } from './emails'

export interface WebsiteContact {
  email: string
  source: 'website'
  confidence: number
}

export type RawContact = WebsiteContact

export interface CrawlPageLike {
  content(): Promise<string>
}

export interface CrawlWebsiteContactsOptions {
  getPage: (url: string) => Promise<CrawlPageLike>
}

const PAGE_PATHS = ['/', '/contact', '/about', '/careers'] as const
const MAILTO_PATTERN = /href\s*=\s*["']mailto:([^"'?]+)[^"']*["']/gi
const STRIPPABLE_SUBDOMAINS = new Set(['www', 'careers', 'jobs', 'apply', 'hiring'])

function cleanDomain(value: string): string {
  let host = value.trim().toLowerCase()
  try {
    host = new URL(host).hostname
  } catch {
    host = host.replace(/^https?:\/\//, '').split('/')[0] ?? ''
  }

  const labels = host.replace(/^www\./, '').split('.').filter(Boolean)
  while (labels.length > 2 && STRIPPABLE_SUBDOMAINS.has(labels[0]!)) {
    labels.shift()
  }
  return labels.join('.')
}

function isCompanyEmail(email: string, domain: string): boolean {
  const host = email.split('@')[1] ?? ''
  return host === domain || host.endsWith(`.${domain}`)
}

function mailtoAddresses(html: string): string[] {
  const addresses: string[] = []
  for (const match of html.matchAll(MAILTO_PATTERN)) {
    const raw = match[1] ?? ''
    let decoded = raw
    try {
      decoded = decodeURIComponent(raw)
    } catch {
      decoded = raw
    }
    const email = decoded.trim().toLowerCase()
    if (email) addresses.push(email)
  }
  return addresses
}

/**
 * Crawls the public pages of a company site for contact emails. Only
 * addresses on the company domain (or a subdomain) are kept; explicit
 * `mailto:` links get a small confidence boost over plain-text matches.
 */
export async function crawlWebsiteContacts(
  domain: string,
  options: CrawlWebsiteContactsOptions
): Promise<WebsiteContact[]> {
  const companyDomain = cleanDomain(domain)
  if (!companyDomain) return []

  interface Ranked extends WebsiteContact {
    firstSeen: number
  }
  const byEmail = new Map<string, Ranked>()
  let order = 0

  function consider(email: string, confidence: number): void {
    if (!isCompanyEmail(email, companyDomain)) return
    const clamped = Math.max(0, Math.min(0.99, confidence))
    const existing = byEmail.get(email)
    if (!existing) {
      byEmail.set(email, {
        email,
        source: 'website',
        confidence: clamped,
        firstSeen: order++
      })
    } else if (clamped > existing.confidence) {
      existing.confidence = clamped
    }
  }

  for (const path of PAGE_PATHS) {
    let html: string
    try {
      const page = await options.getPage(`https://${companyDomain}${path}`)
      html = await page.content()
    } catch {
      continue
    }

    const mailto = new Set(mailtoAddresses(html))
    for (const entry of extractEmails(html)) {
      consider(entry.email, entry.confidence + (mailto.has(entry.email) ? 0.03 : 0))
    }
    for (const email of mailto) {
      if (byEmail.has(email)) continue
      const [extracted] = extractEmails(email)
      if (extracted) consider(extracted.email, extracted.confidence + 0.03)
    }
  }

  return [...byEmail.values()]
    .sort((a, b) => b.confidence - a.confidence || a.firstSeen - b.firstSeen)
    .map(({ email, source, confidence }) => ({ email, source, confidence }))
}

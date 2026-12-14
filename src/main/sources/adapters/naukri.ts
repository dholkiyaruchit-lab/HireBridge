import { ChallengeError } from '../challenge'
import type { JobSource, NormalizedJob, RawJob, SavedSearchQuery, SearchOptions } from '../types'
import { inferJobType, mapNormalizedJobs, plainText } from './shared'

export interface NaukriPageLike {
  content(): Promise<string>
}

export interface NaukriSourceOptions {
  getPage: (url: string) => Promise<NaukriPageLike>
  maxPages?: number
}

const PAGE_SIZE = 20
const DEFAULT_MAX_PAGES = 3

const CARD_START_PATTERN =
  /<(?:article|div)\b[^>]*class="[^"]*(?:jobcard|job-card|jobtuple|srp-jobtuple-wrapper)[^"]*"[^>]*>/gi

const CHALLENGE_PATTERN =
  /captcha|are you a robot|verify you are (?:not a )?human|security check|access denied|unusual traffic|press and hold/i

function decodeEntities(value: string): string {
  return value
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&nbsp;/gi, ' ')
}

function slugify(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

export function buildNaukriSearchUrl(
  query: SavedSearchQuery,
  page = 1
): string {
  const keywords = slugify(query.keywords) || 'all'
  const location = query.location?.trim()
  const base = `https://www.naukri.com/${keywords}-jobs${
    location ? `-in-${slugify(location)}` : ''
  }`
  return page <= 1 ? base : `${base}-${page}`
}

function elementText(segment: string, classPatterns: string[]): string | null {
  for (const pattern of classPatterns) {
    const regex = new RegExp(
      `<[^>]*class="[^"]*${pattern}[^"]*"[^>]*>([\\s\\S]*?)<\\/[^>]+>`,
      'i'
    )
    const match = segment.match(regex)
    if (match) {
      const text = plainText(match[1])
      if (text) return text
    }
  }
  return null
}

interface CardAnchor {
  href: string
  title: string
}

function cardAnchor(segment: string): CardAnchor | null {
  const anchors = segment.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)
  for (const match of anchors) {
    const attrs = match[1] ?? ''
    const hrefMatch = attrs.match(/href="([^"]+)"/i)
    if (!hrefMatch) continue
    const href = decodeEntities(hrefMatch[1]!)
    const classMatch = attrs.match(/class="([^"]*)"/i)?.[1] ?? ''
    const isTitle =
      /title/i.test(classMatch) || href.includes('job-listings')
    if (!isTitle) continue

    const titleAttr = attrs.match(/title="([^"]+)"/i)?.[1]
    const title = plainText(match[2]) || (titleAttr ? plainText(decodeEntities(titleAttr)) : '')
    if (title) return { href, title }
  }
  return null
}

function absoluteUrl(href: string): string {
  try {
    return new URL(href, 'https://www.naukri.com').toString()
  } catch {
    return href
  }
}

function externalIdFromUrl(url: string): string | null {
  try {
    const match = new URL(url).pathname.match(/-(\d+)$/)
    return match?.[1] ?? null
  } catch {
    return null
  }
}

/** Parses Naukri search-result cards out of raw listing HTML. */
export function parseNaukriCards(html: string): RawJob[] {
  const starts = [...html.matchAll(CARD_START_PATTERN)].map((match) => match.index ?? 0)
  const segments = starts.map((start, index) =>
    html.slice(start, index + 1 < starts.length ? starts[index + 1] : html.length)
  )

  const jobs: RawJob[] = []
  for (const segment of segments) {
    const anchor = cardAnchor(segment)
    if (!anchor) continue

    const url = absoluteUrl(anchor.href)
    const company =
      elementText(segment, ['compd', 'companyname', 'company-name', 'company']) ?? ''
    const location = elementText(segment, ['loc', 'location'])
    const experience = elementText(segment, ['exp', 'experience'])
    const salary = elementText(segment, ['sal', 'salary'])
    const description = elementText(segment, ['job-desc', 'jobDescription', 'desc']) ?? ''

    jobs.push({
      externalId: externalIdFromUrl(url),
      title: anchor.title,
      company,
      location,
      salaryText: salary,
      experienceText: experience,
      description,
      url,
      applyUrl: url,
      jobType: inferJobType(anchor.title, description)
    })
  }
  return jobs
}

function assertNotChallenged(html: string): void {
  if (CHALLENGE_PATTERN.test(html)) {
    throw new ChallengeError(
      'Naukri showed a bot challenge. Complete it in the browser window, then try again.',
      'naukri'
    )
  }
}

/**
 * Experimental Naukri search adapter over the shared Patchright session.
 * Anonymous (no login); opt-in via the source record's `enabled` flag, which
 * defaults to off. A bot wall surfaces as `ChallengeError` so the scheduler
 * can mark the source challenged instead of hammering it.
 */
export function createNaukriSource(options: NaukriSourceOptions): JobSource {
  const maxPages =
    options.maxPages !== undefined &&
    Number.isFinite(options.maxPages) &&
    options.maxPages > 0
      ? Math.floor(options.maxPages)
      : DEFAULT_MAX_PAGES

  return {
    id: 'naukri',
    kind: 'discover',

    async search(query, searchOptions: SearchOptions = {}): Promise<NormalizedJob[]> {
      const limit = searchOptions.limit ?? PAGE_SIZE
      const pagesToFetch = Math.min(
        maxPages,
        Math.max(1, Math.ceil(limit / PAGE_SIZE))
      )

      const rawJobs: RawJob[] = []
      const seen = new Set<string>()

      for (let page = 1; page <= pagesToFetch; page += 1) {
        const url = buildNaukriSearchUrl(query, page)
        const pageObject = await options.getPage(url)
        const html = await pageObject.content()
        assertNotChallenged(html)

        const parsed = parseNaukriCards(html)
        if (parsed.length === 0) break

        for (const raw of parsed) {
          const key = raw.externalId ?? raw.url ?? raw.title
          if (!key || seen.has(key)) continue
          seen.add(key)
          rawJobs.push(raw)
          if (rawJobs.length >= limit) break
        }
        if (rawJobs.length >= limit) break
      }

      return mapNormalizedJobs(rawJobs, 'naukri', (raw) => raw).slice(0, limit)
    }
  }
}

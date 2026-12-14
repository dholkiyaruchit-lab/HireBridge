import type { JobType, JobSource, NormalizedJob, RawJob, SavedSearchQuery, SearchOptions } from '../types'
import {
  absoluteHttpUrl,
  assertNoBotChallenge,
  htmlCardAnchor,
  htmlCardSegments,
  htmlElementText,
  inferJobType,
  mapNormalizedJobs,
  trailingNumericId
} from './shared'

export interface UnstopPageLike {
  content(): Promise<string>
}

export interface UnstopSourceOptions {
  getPage: (url: string) => Promise<UnstopPageLike>
}

type ListingKind = 'internship' | 'job'

export function buildUnstopSearchUrl(
  query: SavedSearchQuery,
  kind: ListingKind
): string {
  const path = kind === 'internship' ? 'internships' : 'jobs'
  const params = new URLSearchParams({ query: query.keywords.trim() })
  if (query.location?.trim()) params.set('location', query.location.trim())
  return `https://unstop.com/${path}?${params.toString()}`
}

function jobTypeFromBadge(badge: string | null, title: string, description: string): JobType {
  const text = (badge ?? '').toLowerCase()
  if (/intern/.test(text)) return 'internship'
  if (/trainee/.test(text)) return 'trainee'
  return inferJobType(title, description)
}

export function parseUnstopCards(html: string): RawJob[] {
  const segments = htmlCardSegments(
    html,
    'opp-card|opportunity-card|single-page-opp-card'
  )
  const jobs: RawJob[] = []

  for (const segment of segments) {
    const anchor = htmlCardAnchor(segment, {
      classIncludes: ['opp-title'],
      hrefIncludes: ['unstop.com']
    })
    if (!anchor) continue

    const url = absoluteHttpUrl(anchor.href, 'https://unstop.com')
    const description =
      htmlElementText(segment, ['opp-desc', 'opp-description', 'description', 'desc']) ??
      ''
    const badge = htmlElementText(segment, ['type-badge', 'opp-type', 'badge'])

    jobs.push({
      externalId: trailingNumericId(url),
      title: anchor.title,
      company:
        htmlElementText(segment, [
          'organisation-name',
          'organization-name',
          'company'
        ]) ?? '',
      location: htmlElementText(segment, ['opp-location', 'location']),
      salaryText: htmlElementText(segment, ['stipend', 'salary']),
      experienceText: htmlElementText(segment, ['experience']),
      description,
      url,
      applyUrl: url,
      jobType: jobTypeFromBadge(badge, anchor.title, description)
    })
  }
  return jobs
}

/**
 * Experimental Unstop adapter (opt-in, anonymous browser session). Covers
 * jobs, internships, and hackathon listings; the card badge drives `jobType`
 * (hackathons map to `job` opportunities).
 */
export function createUnstopSource(options: UnstopSourceOptions): JobSource {
  return {
    id: 'unstop',
    kind: 'discover',

    async search(query, searchOptions: SearchOptions = {}): Promise<NormalizedJob[]> {
      const limit = searchOptions.limit ?? 20
      const rawJobs: RawJob[] = []
      const seen = new Set<string>()

      for (const kind of ['internship', 'job'] as const) {
        const page = await options.getPage(buildUnstopSearchUrl(query, kind))
        const html = await page.content()
        assertNoBotChallenge(html, 'unstop')

        for (const raw of parseUnstopCards(html)) {
          const key = raw.externalId ?? raw.url ?? raw.title
          if (!key || seen.has(key)) continue
          seen.add(key)
          rawJobs.push(raw)
          if (rawJobs.length >= limit) break
        }
        if (rawJobs.length >= limit) break
      }

      return mapNormalizedJobs(rawJobs, 'unstop', (raw) => raw).slice(0, limit)
    }
  }
}

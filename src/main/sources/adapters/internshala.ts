import type { JobSource, NormalizedJob, RawJob, SavedSearchQuery, SearchOptions } from '../types'
import {
  absoluteHttpUrl,
  assertNoBotChallenge,
  htmlCardAnchor,
  htmlCardSegments,
  htmlElementText,
  inferJobType,
  mapNormalizedJobs,
  slugifySearchTerm,
  trailingNumericId
} from './shared'

export interface InternshalaPageLike {
  content(): Promise<string>
}

export interface InternshalaSourceOptions {
  getPage: (url: string) => Promise<InternshalaPageLike>
}

type ListingKind = 'internship' | 'job'

export function buildInternshalaSearchUrl(
  query: SavedSearchQuery,
  kind: ListingKind
): string {
  const keywords = slugifySearchTerm(query.keywords) || 'all'
  const location = query.location?.trim()
  const suffix = location ? `-in-${slugifySearchTerm(location)}` : ''
  return kind === 'internship'
    ? `https://internshala.com/internships/${keywords}-internship${suffix}/`
    : `https://internshala.com/jobs/${keywords}-jobs${suffix}/`
}

export function parseInternshalaCards(html: string, kind: ListingKind): RawJob[] {
  const segments = htmlCardSegments(html, 'individual_internship|individual_job')
  const jobs: RawJob[] = []

  for (const segment of segments) {
    const anchor = htmlCardAnchor(segment, {
      classIncludes: ['job-title'],
      hrefIncludes: ['/detail/']
    })
    if (!anchor) continue

    const url = absoluteHttpUrl(anchor.href, 'https://internshala.com')
    const description =
      htmlElementText(segment, ['job-description', 'jobDescription', 'desc', 'brief']) ?? ''

    jobs.push({
      externalId: trailingNumericId(url),
      title: anchor.title,
      company:
        htmlElementText(segment, ['company_name', 'company-name', 'company']) ?? '',
      location: htmlElementText(segment, ['locations', 'location']),
      salaryText: htmlElementText(segment, ['stipend', 'salary']),
      experienceText: htmlElementText(segment, ['experience']),
      description,
      url,
      applyUrl: url,
      jobType:
        kind === 'internship' ? 'internship' : inferJobType(anchor.title, description)
    })
  }
  return jobs
}

/**
 * Experimental Internshala adapter (opt-in, anonymous browser session).
 * Searches both the internships and fresher-jobs listings; `jobType` comes
 * from the listing kind and the card title.
 */
export function createInternshalaSource(options: InternshalaSourceOptions): JobSource {
  return {
    id: 'internshala',
    kind: 'discover',

    async search(query, searchOptions: SearchOptions = {}): Promise<NormalizedJob[]> {
      const limit = searchOptions.limit ?? 20
      const rawJobs: RawJob[] = []
      const seen = new Set<string>()

      for (const kind of ['internship', 'job'] as const) {
        const page = await options.getPage(buildInternshalaSearchUrl(query, kind))
        const html = await page.content()
        assertNoBotChallenge(html, 'internshala')

        for (const raw of parseInternshalaCards(html, kind)) {
          const key = raw.externalId ?? raw.url ?? raw.title
          if (!key || seen.has(key)) continue
          seen.add(key)
          rawJobs.push(raw)
          if (rawJobs.length >= limit) break
        }
        if (rawJobs.length >= limit) break
      }

      return mapNormalizedJobs(rawJobs, 'internshala', (raw) => raw).slice(0, limit)
    }
  }
}

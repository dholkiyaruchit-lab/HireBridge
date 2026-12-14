import type { FetchLike } from '../../ai/types'
import { httpJson } from '../http'
import { createRateLimiter } from '../rateLimit'
import type { JobSource, NormalizedJob, RawJob, SearchOptions } from '../types'
import {
  formatSalaryRange,
  inferJobTypeFromTitle,
  mapNormalizedJobs,
  plainText,
  remoteLocation
} from './shared'

export interface HimalayasSourceOptions {
  fetchFn?: FetchLike
}

interface HimalayasJob {
  title?: string
  excerpt?: string
  companyName?: string
  employmentType?: string
  minSalary?: number
  maxSalary?: number
  salaryPeriod?: string
  currency?: string
  locationRestrictions?: string[]
  description?: string
  pubDate?: number | string
  applicationLink?: string
  guid?: string
}

type HimalayasResponse = { jobs?: HimalayasJob[] } | HimalayasJob[]

function eraSecondsToIso(value: number | string | undefined): string | null {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return new Date(value * 1000).toISOString()
  }
  if (typeof value === 'string') {
    const parsed = new Date(value)
    return Number.isNaN(parsed.getTime()) ? value : parsed.toISOString()
  }
  return null
}

export function createHimalayasSource(
  options: HimalayasSourceOptions = {}
): JobSource {
  const fetchFn = options.fetchFn ?? fetch
  const limit = createRateLimiter()

  return {
    id: 'himalayas',
    kind: 'discover',

    async search(_query, searchOptions: SearchOptions = {}): Promise<NormalizedJob[]> {
      await limit()
      const params = new URLSearchParams({
        limit: String(searchOptions.limit ?? 20)
      })
      const data = await httpJson<HimalayasResponse>(
        `https://himalayas.app/jobs/api?${params.toString()}`,
        undefined,
        { fetchFn }
      )

      const results = Array.isArray(data) ? data : Array.isArray(data.jobs) ? data.jobs : []

      return mapNormalizedJobs(results, 'himalayas', (job): RawJob => {
        const title = plainText(job.title)
        return {
          externalId: job.guid ?? null,
          title,
          company: plainText(job.companyName),
          location: remoteLocation(job.locationRestrictions),
          description: plainText(job.description ?? job.excerpt),
          url: job.applicationLink,
          applyUrl: job.applicationLink,
          salaryText: formatSalaryRange(
            job.minSalary,
            job.maxSalary,
            job.currency,
            job.salaryPeriod
          ),
          jobType: inferJobTypeFromTitle(title),
          postedAt: eraSecondsToIso(job.pubDate)
        }
      })
    }
  }
}

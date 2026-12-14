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

export interface RemoteOkSourceOptions {
  fetchFn?: FetchLike
}

interface RemoteOkJob {
  id?: number | string
  slug?: string
  date?: string
  company?: string
  position?: string
  description?: string
  location?: string
  salary_min?: number
  salary_max?: number
  apply_url?: string
  url?: string
}

function isJob(value: unknown): value is RemoteOkJob {
  if (typeof value !== 'object' || value === null) return false
  const job = value as RemoteOkJob
  return Boolean(job.position && job.company)
}

export function createRemoteOkSource(options: RemoteOkSourceOptions = {}): JobSource {
  const fetchFn = options.fetchFn ?? fetch
  const limit = createRateLimiter()

  return {
    id: 'remoteok',
    kind: 'discover',

    async search(_query, searchOptions: SearchOptions = {}): Promise<NormalizedJob[]> {
      await limit()
      const data = await httpJson<unknown>('https://remoteok.com/api', undefined, {
        fetchFn
      })
      const entries = Array.isArray(data) ? data.filter(isJob) : []

      const mapped = mapNormalizedJobs(entries, 'remoteok', (job): RawJob => {
        const title = plainText(job.position)
        return {
          externalId: job.id === undefined ? null : String(job.id),
          title,
          company: plainText(job.company),
          location: remoteLocation(job.location),
          description: plainText(job.description),
          url: job.url,
          applyUrl: job.apply_url ?? job.url,
          salaryText: formatSalaryRange(job.salary_min, job.salary_max, 'USD', 'annual'),
          jobType: inferJobTypeFromTitle(title),
          postedAt: job.date ?? null
        }
      })

      return searchOptions.limit ? mapped.slice(0, searchOptions.limit) : mapped
    }
  }
}

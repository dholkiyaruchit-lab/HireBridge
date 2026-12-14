import type { FetchLike } from '../../ai/types'
import { httpJson } from '../http'
import { createRateLimiter } from '../rateLimit'
import type { JobSource, NormalizedJob, RawJob, SearchOptions } from '../types'
import {
  inferJobTypeFromTitle,
  mapNormalizedJobs,
  plainText,
  remoteLocation
} from './shared'

export interface RemotiveSourceOptions {
  fetchFn?: FetchLike
}

interface RemotiveJob {
  id?: number | string
  url?: string
  title?: string
  company_name?: string
  job_type?: string
  publication_date?: string
  candidate_required_location?: string
  salary?: string
  description?: string
}

interface RemotiveResponse {
  jobs?: RemotiveJob[]
}

export function createRemotiveSource(options: RemotiveSourceOptions = {}): JobSource {
  const fetchFn = options.fetchFn ?? fetch
  const limit = createRateLimiter()

  return {
    id: 'remotive',
    kind: 'discover',

    async search(query, searchOptions: SearchOptions = {}): Promise<NormalizedJob[]> {
      const params = new URLSearchParams({
        search: query.keywords,
        limit: String(searchOptions.limit ?? 20)
      })

      await limit()
      const data = await httpJson<RemotiveResponse>(
        `https://remotive.com/api/remote-jobs?${params.toString()}`,
        undefined,
        { fetchFn }
      )
      const results = Array.isArray(data.jobs) ? data.jobs : []

      return mapNormalizedJobs(results, 'remotive', (job): RawJob => {
        const title = plainText(job.title)
        return {
          externalId: job.id === undefined ? null : String(job.id),
          title,
          company: plainText(job.company_name),
          location: remoteLocation(job.candidate_required_location),
          description: plainText(job.description),
          url: job.url,
          applyUrl: job.url,
          salaryText: job.salary?.trim() || null,
          jobType: inferJobTypeFromTitle(title),
          postedAt: job.publication_date ?? null
        }
      })
    }
  }
}

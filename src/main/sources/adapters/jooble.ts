import type { FetchLike } from '../../ai/types'
import { httpJson } from '../http'
import { createRateLimiter } from '../rateLimit'
import type { JobSource, NormalizedJob, RawJob, SearchOptions } from '../types'
import { inferJobType, mapNormalizedJobs, plainText, requireOption } from './shared'

export interface JoobleSourceOptions {
  apiKey: string
  country?: string
  baseUrl?: string
  fetchFn?: FetchLike
}

interface JoobleJob {
  id?: string | number
  title?: string
  location?: string
  snippet?: string
  salary?: string
  source?: string
  type?: string
  link?: string
  company?: string
  updated?: string
}

interface JoobleResponse {
  jobs?: JoobleJob[]
}

export function createJoobleSource(options: JoobleSourceOptions): JobSource {
  const apiKey = requireOption(options.apiKey, 'Jooble API key')
  const baseUrl = (options.baseUrl ?? 'https://jooble.org').replace(/\/+$/, '')
  const fetchFn = options.fetchFn ?? fetch
  const limit = createRateLimiter()

  return {
    id: 'jooble',
    kind: 'discover',

    async search(query, searchOptions: SearchOptions = {}): Promise<NormalizedJob[]> {
      await limit()

      const data = await httpJson<JoobleResponse>(
        `${baseUrl}/api/${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            keywords: query.keywords,
            location: query.location?.trim() ?? '',
            page: 1
          })
        },
        { fetchFn }
      )

      const results = Array.isArray(data.jobs) ? data.jobs : []
      const mapped = mapNormalizedJobs(results, 'jooble', (job): RawJob => {
        const title = plainText(job.title)
        const description = plainText(job.snippet)
        return {
          externalId: job.id === undefined ? null : String(job.id),
          title,
          company: plainText(job.company),
          location: plainText(job.location),
          description,
          url: job.link,
          applyUrl: job.link,
          salaryText: job.salary?.trim() || null,
          jobType: inferJobType(title, description, job.type),
          postedAt: job.updated ?? null
        }
      })

      return searchOptions.limit ? mapped.slice(0, searchOptions.limit) : mapped
    }
  }
}

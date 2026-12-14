import type { FetchLike } from '../../ai/types'
import { httpJson } from '../http'
import { createRateLimiter } from '../rateLimit'
import type { JobSource, NormalizedJob, RawJob } from '../types'
import {
  companyFromSlug,
  inferJobTypeFromTitle,
  isNotFound,
  mapNormalizedJobs,
  plainText,
  requireOption
} from './shared'

export interface GreenhouseSourceOptions {
  fetchFn?: FetchLike
}

interface GreenhouseJob {
  id?: number | string
  title?: string
  updated_at?: string
  location?: { name?: string }
  content?: string
  absolute_url?: string
}

interface GreenhouseResponse {
  jobs?: GreenhouseJob[]
}

export function createGreenhouseSource(
  options: GreenhouseSourceOptions = {}
): JobSource {
  const fetchFn = options.fetchFn ?? fetch
  const limit = createRateLimiter()

  return {
    id: 'greenhouse',
    kind: 'company',

    async search(): Promise<NormalizedJob[]> {
      return []
    },

    async fetchForCompany(slug): Promise<NormalizedJob[]> {
      const board = encodeURIComponent(requireOption(slug, 'Greenhouse board slug'))
      await limit()

      let data: GreenhouseResponse
      try {
        data = await httpJson<GreenhouseResponse>(
          `https://boards-api.greenhouse.io/v1/boards/${board}/jobs?content=true`,
          undefined,
          { fetchFn }
        )
      } catch (error) {
        if (isNotFound(error)) return []
        throw error
      }

      const results = Array.isArray(data.jobs) ? data.jobs : []
      return mapNormalizedJobs(results, 'greenhouse', (job): RawJob => {
        const title = plainText(job.title)
        return {
          externalId: job.id === undefined ? null : String(job.id),
          title,
          company: companyFromSlug(slug.trim()),
          location: plainText(job.location?.name),
          description: plainText(job.content),
          url: job.absolute_url,
          applyUrl: job.absolute_url,
          jobType: inferJobTypeFromTitle(title),
          postedAt: job.updated_at ?? null
        }
      })
    }
  }
}

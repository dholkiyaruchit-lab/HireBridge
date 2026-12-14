import type { FetchLike } from '../../ai/types'
import { httpJson } from '../http'
import { createRateLimiter } from '../rateLimit'
import type { JobSource, NormalizedJob, RawJob } from '../types'
import {
  companyFromSlug,
  epochMsToIso,
  formatSalaryRange,
  inferJobTypeFromTitle,
  isNotFound,
  mapNormalizedJobs,
  plainText,
  requireOption
} from './shared'

export interface LeverSourceOptions {
  fetchFn?: FetchLike
}

interface LeverPosting {
  id?: string
  text?: string
  hostedUrl?: string
  applyUrl?: string
  categories?: { location?: string; team?: string; commitment?: string }
  descriptionPlain?: string
  description?: string
  createdAt?: number
  salaryRange?: {
    min?: number
    max?: number
    currency?: string
    interval?: string
  }
}

export function createLeverSource(options: LeverSourceOptions = {}): JobSource {
  const fetchFn = options.fetchFn ?? fetch
  const limit = createRateLimiter()

  return {
    id: 'lever',
    kind: 'company',

    async search(): Promise<NormalizedJob[]> {
      return []
    },

    async fetchForCompany(slug): Promise<NormalizedJob[]> {
      const board = encodeURIComponent(requireOption(slug, 'Lever board slug'))
      await limit()

      let data: unknown
      try {
        data = await httpJson<unknown>(
          `https://api.lever.co/v0/postings/${board}?mode=json`,
          undefined,
          { fetchFn }
        )
      } catch (error) {
        if (isNotFound(error)) return []
        throw error
      }

      const results = Array.isArray(data) ? (data as LeverPosting[]) : []
      return mapNormalizedJobs(results, 'lever', (job): RawJob => {
        const title = plainText(job.text)
        const salary = job.salaryRange
        return {
          externalId: job.id ?? null,
          title,
          company: companyFromSlug(slug.trim()),
          location: plainText(job.categories?.location),
          description: plainText(job.descriptionPlain ?? job.description),
          url: job.hostedUrl,
          applyUrl: job.applyUrl ?? job.hostedUrl,
          salaryText: salary
            ? formatSalaryRange(
                salary.min,
                salary.max,
                salary.currency ?? 'USD',
                salary.interval ?? 'year'
              )
            : null,
          jobType: inferJobTypeFromTitle(title),
          postedAt: epochMsToIso(job.createdAt)
        }
      })
    }
  }
}

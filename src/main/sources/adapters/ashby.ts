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

export interface AshbySourceOptions {
  fetchFn?: FetchLike
}

interface AshbyJob {
  id?: string
  title?: string
  location?: string
  descriptionPlain?: string
  descriptionHtml?: string
  publishedAt?: string
  applyUrl?: string
  jobUrl?: string
  compensation?: { compensationTierSummary?: string }
}

interface AshbyResponse {
  jobs?: AshbyJob[]
}

export function createAshbySource(options: AshbySourceOptions = {}): JobSource {
  const fetchFn = options.fetchFn ?? fetch
  const limit = createRateLimiter()

  return {
    id: 'ashby',
    kind: 'company',

    async search(): Promise<NormalizedJob[]> {
      return []
    },

    async fetchForCompany(slug): Promise<NormalizedJob[]> {
      const board = encodeURIComponent(requireOption(slug, 'Ashby board slug'))
      await limit()

      let data: AshbyResponse
      try {
        data = await httpJson<AshbyResponse>(
          `https://api.ashbyhq.com/posting-api/job-board/${board}?includeCompensation=true`,
          undefined,
          { fetchFn }
        )
      } catch (error) {
        if (isNotFound(error)) return []
        throw error
      }

      const results = Array.isArray(data.jobs) ? data.jobs : []
      return mapNormalizedJobs(results, 'ashby', (job): RawJob => {
        const title = plainText(job.title)
        return {
          externalId: job.id ?? null,
          title,
          company: companyFromSlug(slug.trim()),
          location: plainText(job.location),
          description: plainText(job.descriptionPlain ?? job.descriptionHtml),
          url: job.jobUrl ?? job.applyUrl,
          applyUrl: job.applyUrl ?? job.jobUrl,
          salaryText: job.compensation?.compensationTierSummary?.trim() || null,
          jobType: inferJobTypeFromTitle(title),
          postedAt: job.publishedAt ?? null
        }
      })
    }
  }
}

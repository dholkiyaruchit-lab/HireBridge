import type { FetchLike } from '../../ai/types'
import { httpJson } from '../http'
import { createRateLimiter } from '../rateLimit'
import type { JobSource, NormalizedJob, RawJob, SearchOptions } from '../types'
import { inferJobType, mapNormalizedJobs, plainText, requireOption } from './shared'

export interface AdzunaSourceOptions {
  appId: string
  appKey: string
  country?: string
  fetchFn?: FetchLike
}

interface AdzunaCompany {
  display_name?: string
}

interface AdzunaLocation {
  display_name?: string
}

interface AdzunaResult {
  id?: string | number
  title?: string
  company?: AdzunaCompany | string
  location?: AdzunaLocation | string
  description?: string
  redirect_url?: string
  salary_min?: number
  salary_max?: number
  created?: string
  contract_type?: string
}

interface AdzunaResponse {
  results?: AdzunaResult[]
}

const INR = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0
})

function formatSalary(min?: number, max?: number): string | null {
  const validMin =
    typeof min === 'number' && Number.isFinite(min) && min > 0 ? min : null
  const validMax =
    typeof max === 'number' && Number.isFinite(max) && max > 0 ? max : null
  if (validMin === null && validMax === null) return null
  if (validMin !== null && validMax !== null && validMin !== validMax) {
    return `${INR.format(validMin)} – ${INR.format(validMax)} per year`
  }
  const single = validMin ?? validMax
  return single === null ? null : `${INR.format(single)} per year`
}

function companyName(company: AdzunaResult['company']): string {
  if (typeof company === 'string') return company
  return company?.display_name ?? ''
}

function locationName(location: AdzunaResult['location']): string {
  if (typeof location === 'string') return location
  return location?.display_name ?? ''
}

export function createAdzunaSource(options: AdzunaSourceOptions): JobSource {
  const appId = requireOption(options.appId, 'Adzuna app id')
  const appKey = requireOption(options.appKey, 'Adzuna app key')
  const country = (options.country ?? 'in').trim().toLowerCase() || 'in'
  const fetchFn = options.fetchFn ?? fetch
  const limit = createRateLimiter()

  return {
    id: 'adzuna',
    kind: 'discover',

    async search(query, searchOptions: SearchOptions = {}): Promise<NormalizedJob[]> {
      const params = new URLSearchParams({
        app_id: appId,
        app_key: appKey,
        what: query.keywords,
        results_per_page: String(searchOptions.limit ?? 20),
        max_days_old: '30',
        'content-type': 'application/json'
      })
      if (query.location?.trim()) params.set('where', query.location.trim())

      const url = `https://api.adzuna.com/v1/api/jobs/${encodeURIComponent(country)}/search/1?${params.toString()}`

      await limit()
      const data = await httpJson<AdzunaResponse>(url, undefined, { fetchFn })
      const results = Array.isArray(data.results) ? data.results : []

      return mapNormalizedJobs(results, 'adzuna', (result): RawJob => {
        const title = plainText(result.title)
        const description = plainText(result.description)
        return {
          externalId: result.id === undefined ? null : String(result.id),
          title,
          company: plainText(companyName(result.company)),
          location: plainText(locationName(result.location)),
          description,
          url: result.redirect_url,
          applyUrl: result.redirect_url,
          salaryText: formatSalary(result.salary_min, result.salary_max),
          jobType: inferJobType(title, description, result.contract_type),
          postedAt: result.created ?? null
        }
      })
    }
  }
}

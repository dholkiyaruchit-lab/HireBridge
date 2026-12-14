export interface SavedSearchQuery {
  keywords: string
  location?: string
}

export type JobType = 'job' | 'internship' | 'trainee'
export type ApplyMethod = 'email' | 'external' | 'walk_in' | 'unknown'

export interface SearchOptions {
  limit?: number
  signal?: AbortSignal
}

/**
 * Loose shape produced by individual boards before validation. Fields stay
 * optional because every board names and nests them differently.
 */
export interface RawJob {
  externalId?: string | null
  title?: string | null
  company?: string | null
  companyDomain?: string | null
  location?: string | null
  salaryText?: string | null
  experienceText?: string | null
  experienceMinYears?: number | string | null
  experienceMaxYears?: number | string | null
  jobType?: string | null
  applyMethod?: string | null
  applyUrl?: string | null
  description?: string | null
  url?: string | null
  postedAt?: string | null
}

/** A job after trimming, inference, and de-duplication metadata. */
export interface NormalizedJob {
  sourceId: string
  externalId: string | null
  title: string
  company: string
  companyDomain: string | null
  location: string | null
  salaryText: string | null
  experienceText: string | null
  experienceMinYears: number | null
  experienceMaxYears: number | null
  jobType: JobType
  applyMethod: ApplyMethod
  applyUrl: string | null
  description: string
  url: string
  postedAt: string | null
}

export interface JobSource {
  id: string
  kind: 'discover' | 'company'
  search(query: SavedSearchQuery, opts?: SearchOptions): Promise<NormalizedJob[]>
  fetchForCompany?(slug: string, opts?: SearchOptions): Promise<NormalizedJob[]>
}

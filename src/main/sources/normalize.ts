import { createHash } from 'node:crypto'
import type Database from 'better-sqlite3'
import { SourceError } from './http'
import type {
  ApplyMethod,
  JobType,
  NormalizedJob,
  RawJob
} from './types'

const JOB_TYPES: JobType[] = ['job', 'internship', 'trainee']
const APPLY_METHODS: ApplyMethod[] = ['email', 'external', 'walk_in', 'unknown']

const FREE_EMAIL_DOMAINS = new Set([
  'gmail.com',
  'googlemail.com',
  'yahoo.com',
  'yahoo.co.in',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'icloud.com',
  'protonmail.com'
])

const JOB_BOARD_HOSTS = [
  'naukri.com',
  'internshala.com',
  'unstop.com',
  'linkedin.com',
  'indeed.com',
  'adzuna.com',
  'adzuna.in',
  'jooble.org',
  'greenhouse.io',
  'lever.co',
  'ashbyhq.com',
  'workday.com',
  'myworkdayjobs.com',
  'taleo.net',
  'icims.com',
  'smartrecruiters.com',
  'bamboohr.com',
  'remotive.com',
  'remoteok.com',
  'himalayas.app'
]

const EMAIL_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi

function asText(value: unknown): string {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  if (typeof value !== 'string') return ''
  return value.replace(/\s+/g, ' ').trim()
}

function asOptionalText(value: unknown): string | null {
  const text = asText(value)
  return text.length > 0 ? text : null
}

function asOptionalNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

function absoluteHttpUrl(raw: string): string {
  let parsed: URL
  try {
    parsed = new URL(raw)
  } catch {
    throw new SourceError('invalid_job', `Job has an invalid url: ${raw}`)
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new SourceError('invalid_job', `Job url must be http(s): ${raw}`)
  }
  return parsed.toString()
}

function normalizeApplyUrl(raw: string | null, baseUrl: string): string | null {
  if (!raw) return null
  if (/^mailto:/i.test(raw)) return `mailto:${raw.slice('mailto:'.length).trim()}`
  try {
    return new URL(raw, baseUrl).toString()
  } catch {
    return null
  }
}

function extractEmails(text: string): string[] {
  const found = text.match(EMAIL_PATTERN) ?? []
  return [...new Set(found.map((email) => email.toLowerCase()))]
}

function isHostOrSubdomain(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`)
}

function isJobBoardHost(host: string): boolean {
  return JOB_BOARD_HOSTS.some((board) => isHostOrSubdomain(host, board))
}

function hostFromUrl(url: string | null): string | null {
  if (!url || /^mailto:/i.test(url)) return null
  try {
    return new URL(url).hostname.replace(/^www\./i, '').toLowerCase()
  } catch {
    return null
  }
}

function cleanDomain(value: string | null): string | null {
  if (!value) return null
  const domain = value
    .replace(/^https?:\/\//i, '')
    .replace(/^www\./i, '')
    .split('/')[0]
    ?.trim()
    .toLowerCase()
  return domain && domain.includes('.') ? domain : null
}

function deriveCompanyDomain(
  raw: RawJob,
  applyUrl: string | null,
  jobUrl: string,
  emails: string[]
): string | null {
  const explicit = cleanDomain(asOptionalText(raw.companyDomain))
  if (explicit) return explicit

  for (const email of emails) {
    const host = email.split('@')[1]
    if (host && !FREE_EMAIL_DOMAINS.has(host) && !isJobBoardHost(host)) {
      return host
    }
  }

  for (const candidate of [applyUrl, jobUrl]) {
    if (!candidate || /^mailto:/i.test(candidate)) continue
    try {
      const host = new URL(candidate).hostname.replace(/^www\./i, '').toLowerCase()
      if (!isJobBoardHost(host)) return host
    } catch {
      // Ignore unparsable candidates; normalizeJob already validated the job url.
    }
  }

  return null
}

function inferJobType(raw: RawJob, title: string): JobType {
  const explicit = asText(raw.jobType).toLowerCase()
  if ((JOB_TYPES as string[]).includes(explicit)) return explicit as JobType
  if (/\bintern(?:ship)?\b/i.test(title)) return 'internship'
  if (/\btrainee\b/i.test(title)) return 'trainee'
  return 'job'
}

function inferApplyMethod(
  raw: RawJob,
  applyUrl: string | null,
  description: string,
  emails: string[]
): ApplyMethod {
  const explicit = asText(raw.applyMethod).toLowerCase()
  if ((APPLY_METHODS as string[]).includes(explicit)) return explicit as ApplyMethod

  if (applyUrl && /^mailto:/i.test(applyUrl)) return 'email'

  // A link back to the listing is not the employer's application route. If the
  // JD names an email, prefer that; otherwise send the user to the listing.
  const applyHost = hostFromUrl(applyUrl)
  if (applyHost && isJobBoardHost(applyHost)) {
    return emails.length > 0 ? 'email' : 'external'
  }

  if (applyUrl) return 'external'
  if (emails.length > 0) return 'email'
  if (/walk[\s-]?in/i.test(description)) return 'walk_in'
  return 'unknown'
}

export function normalizeJob(raw: RawJob, sourceId: string): NormalizedJob {
  const title = asText(raw.title)
  if (!title) throw new SourceError('invalid_job', 'Job is missing a title.')

  const company = asText(raw.company)
  if (!company) throw new SourceError('invalid_job', 'Job is missing a company.')

  const rawUrl = asText(raw.url)
  if (!rawUrl) throw new SourceError('invalid_job', 'Job is missing a url.')

  const url = absoluteHttpUrl(rawUrl)
  const description = asText(raw.description)
  const emails = extractEmails(`${description} ${asText(raw.applyUrl)}`)
  const applyUrl = normalizeApplyUrl(asOptionalText(raw.applyUrl), url)

  return {
    sourceId,
    externalId: asOptionalText(raw.externalId),
    title,
    company,
    companyDomain: deriveCompanyDomain(raw, applyUrl, url, emails),
    location: asOptionalText(raw.location),
    salaryText: asOptionalText(raw.salaryText),
    experienceText: asOptionalText(raw.experienceText),
    experienceMinYears: asOptionalNumber(raw.experienceMinYears),
    experienceMaxYears: asOptionalNumber(raw.experienceMaxYears),
    jobType: inferJobType(raw, title),
    applyMethod: inferApplyMethod(raw, applyUrl, description, emails),
    applyUrl,
    description,
    url,
    postedAt: asOptionalText(raw.postedAt)
  }
}

function hashPart(value: string | null): string {
  return (value ?? '').replace(/\s+/g, ' ').trim().toLowerCase()
}

export function dedupeHash(job: NormalizedJob): string {
  const key = [hashPart(job.company), hashPart(job.title), hashPart(job.location)].join(
    '|'
  )
  return createHash('sha1').update(key).digest('hex')
}

const INSERT_JOB = `
  INSERT OR IGNORE INTO jobs (
    source_id, external_id, title, company, company_domain, location,
    salary_text, experience_text, experience_min_years, experience_max_years,
    job_type, apply_method, apply_url, description, url, posted_at, dedupe_hash
  ) VALUES (
    @sourceId, @externalId, @title, @company, @companyDomain, @location,
    @salaryText, @experienceText, @experienceMinYears, @experienceMaxYears,
    @jobType, @applyMethod, @applyUrl, @description, @url, @postedAt, @dedupeHash
  )
`

export function insertNormalizedJobs(
  db: Database.Database,
  sourceId: string,
  jobs: NormalizedJob[]
): { inserted: number; skipped: number } {
  const insert = db.prepare(INSERT_JOB)

  const run = db.transaction((batch: NormalizedJob[]) => {
    let inserted = 0
    let skipped = 0

    for (const job of batch) {
      const result = insert.run({
        sourceId,
        externalId: job.externalId,
        title: job.title,
        company: job.company,
        companyDomain: job.companyDomain,
        location: job.location,
        salaryText: job.salaryText,
        experienceText: job.experienceText,
        experienceMinYears: job.experienceMinYears,
        experienceMaxYears: job.experienceMaxYears,
        jobType: job.jobType,
        applyMethod: job.applyMethod,
        applyUrl: job.applyUrl,
        description: job.description,
        url: job.url,
        postedAt: job.postedAt,
        dedupeHash: dedupeHash(job)
      })
      if (result.changes > 0) inserted += 1
      else skipped += 1
    }

    return { inserted, skipped }
  })

  return run(jobs)
}

import type { FetchLike } from '../ai/types'
import { extractEmails } from './emails'

export interface ResolveCompanyDomainInput {
  company: string
  jdText?: string | null
  fetchFn?: FetchLike
  timeoutMs?: number
}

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

const STRIPPABLE_SUBDOMAINS = new Set(['www', 'careers', 'jobs', 'apply', 'hiring'])

const LEGAL_SUFFIXES = new Set([
  'pvt',
  'private',
  'limited',
  'ltd',
  'llp',
  'llc',
  'inc',
  'corp',
  'corporation',
  'company',
  'co'
])

const URL_PATTERN = /https?:\/\/[^\s<>"')]+/gi

function isHostOrSubdomain(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`)
}

function isJobBoardHost(host: string): boolean {
  return JOB_BOARD_HOSTS.some((board) => isHostOrSubdomain(host, board))
}

function normalizeHost(host: string): string {
  const labels = host
    .trim()
    .toLowerCase()
    .replace(/^www\./, '')
    .split('.')
    .filter(Boolean)
  while (labels.length > 2 && STRIPPABLE_SUBDOMAINS.has(labels[0]!)) {
    labels.shift()
  }
  return labels.join('.')
}

function usableDomain(host: string): string | null {
  const domain = normalizeHost(host)
  if (!domain.includes('.')) return null
  if (FREE_EMAIL_DOMAINS.has(domain) || isJobBoardHost(domain)) return null
  return domain
}

function domainFromJdEmails(jdText: string): string | null {
  for (const { email } of extractEmails(jdText)) {
    const domain = usableDomain(email.split('@')[1] ?? '')
    if (domain) return domain
  }
  return null
}

function domainFromJdUrls(jdText: string): string | null {
  for (const match of jdText.matchAll(URL_PATTERN)) {
    try {
      const domain = usableDomain(new URL(match[0]).hostname)
      if (domain) return domain
    } catch {
      // Ignore malformed URLs in free text.
    }
  }
  return null
}

function slugForCompany(company: string): string {
  const tokens = company
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .split(/[^a-z0-9]+/)
    .filter(Boolean)

  while (tokens.length > 1 && LEGAL_SUFFIXES.has(tokens[tokens.length - 1]!)) {
    tokens.pop()
  }
  return tokens.join('')
}

async function probeDomain(
  domain: string,
  fetchFn: FetchLike,
  timeoutMs: number
): Promise<boolean> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetchFn(`https://${domain}/`, {
      signal: controller.signal
    })
    await response.body?.cancel().catch(() => undefined)
    return response.status === 200
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Resolves a company's web domain with no paid APIs: JD email/URL domains
 * first, then `<companyslug>.com|.in|.co.in` guesses verified over HTTP.
 */
export async function resolveCompanyDomain(
  input: ResolveCompanyDomainInput
): Promise<string | null> {
  const jdText = input.jdText ?? ''

  const fromEmail = domainFromJdEmails(jdText)
  if (fromEmail) return fromEmail

  const fromUrl = domainFromJdUrls(jdText)
  if (fromUrl) return fromUrl

  const slug = slugForCompany(input.company ?? '')
  if (!slug) return null

  const fetchFn = input.fetchFn ?? fetch
  const timeoutMs = input.timeoutMs ?? 5_000
  for (const tld of ['.com', '.in', '.co.in']) {
    const domain = `${slug}${tld}`
    if (await probeDomain(domain, fetchFn, timeoutMs)) return domain
  }
  return null
}

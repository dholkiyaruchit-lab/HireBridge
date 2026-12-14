import { ChallengeError } from '../challenge'
import { SourceError } from '../http'
import { normalizeJob } from '../normalize'
import type { JobType, NormalizedJob, RawJob } from '../types'

export function requireOption(value: string | undefined, label: string): string {
  const trimmed = (value ?? '').trim()
  if (!trimmed) throw new SourceError('config', `${label} is required.`)
  return trimmed
}

export function companyFromSlug(slug: string): string {
  return slug
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')
}

export function isNotFound(error: unknown): boolean {
  return error instanceof SourceError && error.code === 'http' && error.status === 404
}

export function epochMsToIso(value: number | string | undefined): string | null {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return new Date(value).toISOString()
  }
  if (typeof value === 'string') {
    const parsed = new Date(value)
    return Number.isNaN(parsed.getTime()) ? value : parsed.toISOString()
  }
  return null
}

export function plainText(value: string | null | undefined): string {
  if (!value) return ''
  return value
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
}

export function inferJobType(
  title: string,
  description: string,
  typeHint?: string | null
): JobType {
  const haystack = `${title} ${typeHint ?? ''} ${description}`.toLowerCase()
  if (/\bintern(?:ship)?\b/.test(haystack)) return 'internship'
  if (/\btrainee\b/.test(haystack)) return 'trainee'
  return 'job'
}

/** Remote boards only mark a role as an internship when the title says so. */
export function inferJobTypeFromTitle(title: string): JobType {
  return /\bintern(?:ship)?\b/i.test(title) ? 'internship' : 'job'
}

export function remoteLocation(
  restrictions: string[] | string | null | undefined
): string {
  const values = Array.isArray(restrictions)
    ? restrictions
    : restrictions
      ? [restrictions]
      : []
  const cleaned = values
    .map((value) => value.trim())
    .filter((value) => value.length > 0 && !/^worldwide$/i.test(value))
  return cleaned.length > 0 ? `Remote (${cleaned.join(', ')})` : 'Remote'
}

const PERIOD_LABELS: Record<string, string> = {
  annual: 'per year',
  yearly: 'per year',
  year: 'per year',
  monthly: 'per month',
  month: 'per month',
  hourly: 'per hour',
  hour: 'per hour',
  daily: 'per day',
  day: 'per day'
}

export function formatSalaryRange(
  min: number | null | undefined,
  max: number | null | undefined,
  currency = 'USD',
  period = 'annual'
): string | null {
  const validMin = typeof min === 'number' && Number.isFinite(min) && min > 0 ? min : null
  const validMax = typeof max === 'number' && Number.isFinite(max) && max > 0 ? max : null
  if (validMin === null && validMax === null) return null

  const code = /^[A-Z]{3}$/.test(currency) ? currency : 'USD'
  const locale = code === 'INR' ? 'en-IN' : 'en-US'
  const format = new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: code,
    maximumFractionDigits: 0
  })
  const label = PERIOD_LABELS[period.toLowerCase()] ?? 'per year'

  if (validMin !== null && validMax !== null && validMin !== validMax) {
    return `${format.format(validMin)} – ${format.format(validMax)} ${label}`
  }
  const single = validMin ?? validMax
  return single === null ? null : `${format.format(single)} ${label}`
}

/** Maps raw board items, dropping individual malformed rows instead of failing a run. */
export function mapNormalizedJobs<T>(
  items: T[],
  sourceId: string,
  map: (item: T) => RawJob
): NormalizedJob[] {
  const jobs: NormalizedJob[] = []
  for (const item of items) {
    try {
      jobs.push(normalizeJob(map(item), sourceId))
    } catch {
      // A malformed listing should not abort the rest of the feed.
    }
  }
  return jobs
}

const BOT_CHALLENGE_PATTERN =
  /captcha|are you a robot|verify you are (?:not a )?human|security check|access denied|unusual traffic|press and hold/i

/** Throws `ChallengeError` when fetched HTML looks like a bot wall. */
export function assertNoBotChallenge(html: string, sourceId: string): void {
  if (BOT_CHALLENGE_PATTERN.test(html)) {
    throw new ChallengeError(
      'Bot challenge detected. Complete the check in the browser window, then try again.',
      sourceId
    )
  }
}

export function slugifySearchTerm(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

/** Splits listing HTML into card segments by a class-name pattern. */
export function htmlCardSegments(html: string, cardClassPattern: string): string[] {
  const pattern = new RegExp(
    `<(?:article|div)\\b[^>]*class="[^"]*(?:${cardClassPattern})[^"]*"[^>]*>`,
    'gi'
  )
  const starts = [...html.matchAll(pattern)].map((match) => match.index ?? 0)
  return starts.map((start, index) =>
    html.slice(start, index + 1 < starts.length ? starts[index + 1] : html.length)
  )
}

export function htmlElementText(
  segment: string,
  classPatterns: string[]
): string | null {
  for (const pattern of classPatterns) {
    const regex = new RegExp(
      `<[^>]*class="[^"]*${pattern}[^"]*"[^>]*>([\\s\\S]*?)<\\/[^>]+>`,
      'i'
    )
    const match = segment.match(regex)
    if (match) {
      const text = plainText(match[1])
      if (text) return text
    }
  }
  return null
}

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&nbsp;/gi, ' ')
}

export interface HtmlCardAnchor {
  href: string
  title: string
}

export function htmlCardAnchor(
  segment: string,
  matchers: { classIncludes?: string[]; hrefIncludes?: string[] } = {}
): HtmlCardAnchor | null {
  for (const match of segment.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const attrs = match[1] ?? ''
    const hrefMatch = attrs.match(/href="([^"]+)"/i)
    if (!hrefMatch) continue
    const href = decodeHtmlEntities(hrefMatch[1]!)
    const className = attrs.match(/class="([^"]*)"/i)?.[1] ?? ''
    const classOk = (matchers.classIncludes ?? []).some((part) =>
      className.toLowerCase().includes(part.toLowerCase())
    )
    const hrefOk = (matchers.hrefIncludes ?? []).some((part) => href.includes(part))
    if (!classOk && !hrefOk) continue

    const titleAttr = attrs.match(/title="([^"]+)"/i)?.[1]
    const title =
      plainText(match[2]) || (titleAttr ? plainText(decodeHtmlEntities(titleAttr)) : '')
    if (title) return { href, title }
  }
  return null
}

export function absoluteHttpUrl(href: string, base: string): string {
  try {
    return new URL(href, base).toString()
  } catch {
    return href
  }
}

export function trailingNumericId(url: string): string | null {
  try {
    return new URL(url).pathname.match(/-(\d+)$/)?.[1] ?? null
  } catch {
    return null
  }
}

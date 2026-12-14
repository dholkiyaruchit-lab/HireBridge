import { SourceError } from '../http'
import { normalizeJob } from '../normalize'
import type { JobType, NormalizedJob, RawJob } from '../types'

export function requireOption(value: string | undefined, label: string): string {
  const trimmed = (value ?? '').trim()
  if (!trimmed) throw new SourceError('config', `${label} is required.`)
  return trimmed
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

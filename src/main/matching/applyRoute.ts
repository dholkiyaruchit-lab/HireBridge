import type { ApplyMethod } from '../sources/types'

export interface ContactLikeObject {
  email?: string | null
}

export type ContactLike = string | ContactLikeObject

export interface ClassifyApplyRouteInput {
  description?: string | null
  url?: string | null
  contacts?: ContactLike[] | null
}

export interface ApplyRoute {
  method: ApplyMethod
  applyUrl: string | null
}

const EMAIL_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i
const EMAIL_PATTERN_GLOBAL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi

// "Walk-in", "walk in", "walkin" (common on Indian job boards).
const WALK_IN_PATTERN = /\bwalk[\s-]?in\b/i

function hasEmailIn(text: string | null | undefined): boolean {
  return typeof text === 'string' && EMAIL_PATTERN.test(text)
}

function contactEmails(contacts: ContactLike[] | null | undefined): string[] {
  if (!Array.isArray(contacts)) return []

  const emails: string[] = []
  for (const contact of contacts) {
    if (typeof contact === 'string') {
      emails.push(...(contact.match(EMAIL_PATTERN_GLOBAL) ?? []))
    } else if (contact && typeof contact.email === 'string') {
      emails.push(...(contact.email.match(EMAIL_PATTERN_GLOBAL) ?? []))
    }
  }
  return emails
}

/**
 * Picks the route the app can offer for a job: email is fully handled in-app,
 * links open in the browser for the user, and walk-in instructions are shown
 * as offline details. Kept pure so ingest can re-run it whenever contacts
 * change without touching the source adapters.
 */
export function classifyApplyRoute(
  input: ClassifyApplyRouteInput
): ApplyRoute {
  const description = input.description ?? ''
  const url = input.url?.trim() || null

  if (url && /^mailto:/i.test(url)) return { method: 'email', applyUrl: null }
  if (hasEmailIn(description) || contactEmails(input.contacts).length > 0) {
    return { method: 'email', applyUrl: null }
  }
  if (WALK_IN_PATTERN.test(description)) return { method: 'walk_in', applyUrl: null }

  if (url && /^https?:\/\//i.test(url)) {
    return { method: 'external', applyUrl: url }
  }

  return { method: 'unknown', applyUrl: null }
}

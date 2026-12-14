export interface ExtractedEmail {
  email: string
  context: string
  confidence: number
}

const EMAIL_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi

const REJECTED_TLDS = new Set([
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'svg',
  'ico',
  'css',
  'js',
  'map',
  'woff',
  'woff2',
  'ttf'
])

// Automated/no-reply senders are never a person who can hire you.
function isRejectedLocalPart(local: string): boolean {
  const normalized = local.replace(/\./g, '')
  return /^(noreply|donotreply|mailerdaemon|postmaster|bounce|bounces|unsubscribe|notifications?|alerts?|autoreply|automated)/.test(
    normalized
  )
}

function isValidDomain(domain: string): boolean {
  const labels = domain.split('.')
  if (labels.length < 2) return false
  const tld = labels[labels.length - 1]!
  if (!/^[a-z]{2,}$/i.test(tld) || REJECTED_TLDS.has(tld.toLowerCase())) return false
  return labels.every(
    (label) =>
      /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(label) && label.length <= 63
  )
}

/** Basic format check used for manually entered contacts. */
export function isValidEmailAddress(value: string): boolean {
  const parts = value.trim().toLowerCase().split('@')
  if (parts.length !== 2) return false
  const [local, domain] = parts as [string, string]
  if (!local || local.startsWith('.') || local.endsWith('.') || local.includes('..')) {
    return false
  }
  return isValidDomain(domain)
}

const HIGH_TRUST_LOCALS = new Set([
  'hr',
  'hrteam',
  'humanresources',
  'humanresourcesteam',
  'careers',
  'career',
  'recruitment',
  'recruiting',
  'jobs',
  'job',
  'hiring',
  'talent',
  'talentacquisition',
  'people',
  'peopleoperations'
])

const MEDIUM_TRUST_LOCALS = new Set([
  'contact',
  'contacts',
  'info',
  'hello',
  'admin',
  'office',
  'support',
  'enquiries',
  'inquiries'
])

function tierForLocalPart(local: string): number {
  const normalized = local.replace(/\./g, '').replace(/[^a-z0-9]/g, '')
  if (
    HIGH_TRUST_LOCALS.has(normalized) ||
    [...HIGH_TRUST_LOCALS].some((prefix) => normalized.startsWith(prefix))
  ) {
    return 0
  }
  if (MEDIUM_TRUST_LOCALS.has(normalized)) return 1
  return 2
}

function confidenceForTier(tier: number): number {
  if (tier === 0) return 0.95
  if (tier === 1) return 0.75
  return 0.55
}

/**
 * Extracts usable hiring emails from JD/website text. Automated senders and
 * image/asset false positives are dropped; hr/careers/recruitment addresses
 * rank first, then generic contact addresses, then personal addresses.
 */
export function extractEmails(text: string): ExtractedEmail[] {
  if (typeof text !== 'string' || text.trim().length === 0) return []

  interface Ranked extends ExtractedEmail {
    tier: number
    index: number
  }
  const found = new Map<string, Ranked>()

  for (const match of text.matchAll(EMAIL_PATTERN)) {
    const email = match[0].toLowerCase()
    const [local, domain] = email.split('@') as [string, string]
    if (!isValidDomain(domain) || isRejectedLocalPart(local)) continue
    if (local.startsWith('.') || local.endsWith('.') || local.includes('..')) continue
    if (found.has(email)) continue

    const index = match.index ?? 0
    const start = Math.max(0, index - 60)
    const end = Math.min(text.length, index + match[0].length + 60)
    const context = text.slice(start, end).replace(/\s+/g, ' ').trim()
    const tier = tierForLocalPart(local)

    found.set(email, {
      email,
      context,
      confidence: confidenceForTier(tier),
      tier,
      index
    })
  }

  return [...found.values()]
    .sort((a, b) => a.tier - b.tier || a.index - b.index)
    .map(({ email, context, confidence }) => ({ email, context, confidence }))
}

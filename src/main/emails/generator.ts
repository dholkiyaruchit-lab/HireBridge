import type { AIProvider, ChatMessage } from '../ai/types'
import { AIError } from '../ai/types'
import type { EmailDraft, Profile } from '../../shared/ipc'

export type EmailBasis = 'jd' | 'resume' | 'hybrid'
export type EmailTone = 'formal' | 'friendly'
export type EmailLength = 'short' | 'standard'

export interface GenerateEmailInput {
  provider: AIProvider
  jdText: string
  resumeText: string
  profile?: Partial<Profile> | null
  jobTitle?: string | null
  company?: string | null
  basis?: EmailBasis
  tone?: EmailTone
  length?: EmailLength
}

export type { EmailDraft }

const MAX_EXCERPT_CHARS = 8_000

const BASIS_INSTRUCTIONS: Record<EmailBasis, string> = {
  jd: 'Basis: JD-match. Focus mainly on matching the job description requirements to the candidate\'s real skills and projects.',
  resume: 'Basis: resume-highlight. Focus mainly on highlighting the candidate\'s strongest education, projects, internships, and skills from the resume.',
  hybrid:
    'Basis: hybrid. Balance matching the job description with highlighting the candidate\'s strongest resume evidence.'
}

const TONE_INSTRUCTIONS: Record<EmailTone, string> = {
  formal: 'Use a formal, professional tone.',
  friendly: 'Use a friendly, warm but professional tone.'
}

const LENGTH_INSTRUCTIONS: Record<EmailLength, string> = {
  short: 'Length: short. Keep the body to about 90-130 words in three short paragraphs.',
  standard:
    'Length: standard. Keep the body to about 150-220 words in a few short paragraphs.'
}

function excerpt(text: string): string {
  const trimmed = text.trim()
  if (trimmed.length <= MAX_EXCERPT_CHARS) return trimmed
  return `${trimmed.slice(0, MAX_EXCERPT_CHARS)}\n[trimmed]`
}

function profileLines(profile: Partial<Profile> | null | undefined): string[] {
  if (!profile) return []
  const fields: Array<[string, string | undefined]> = [
    ['Name', profile.name],
    ['Headline', profile.headline],
    ['Email', profile.email],
    ['Phone', profile.phone],
    ['Links', profile.links],
    ['Summary', profile.summary]
  ]
  return fields
    .filter((entry): entry is [string, string] => Boolean(entry[1]?.trim()))
    .map(([label, value]) => `${label}: ${value!.trim()}`)
}

function buildMessages(input: Required<
  Pick<GenerateEmailInput, 'basis' | 'tone' | 'length'>
> &
  GenerateEmailInput): ChatMessage[] {
  const system = [
    'You write short, respectful job application emails in English for a fresher candidate.',
    TONE_INSTRUCTIONS[input.tone],
    LENGTH_INSTRUCTIONS[input.length],
    BASIS_INSTRUCTIONS[input.basis],
    'Rules:',
    '- Never fabricate experience, employment, achievements, metrics, skills, certifications, or employers.',
    '- Only use facts found in the candidate profile and resume provided below.',
    '- Build the pitch from education, projects, internships, certifications, and skills.',
    '- Address the hiring team respectfully, avoid corporate jargon, and do not oversell.',
    '- Ask for consideration and mention that the resume is attached.',
    '- Return ONLY JSON in the form {"subject":"...","body":"..."} with no markdown fences or extra prose.'
  ].join('\n')

  const userParts: string[] = []
  if (input.jobTitle?.trim()) userParts.push(`Job title: ${input.jobTitle.trim()}`)
  if (input.company?.trim()) userParts.push(`Company: ${input.company.trim()}`)

  const profile = profileLines(input.profile)
  if (profile.length > 0) {
    userParts.push(`Candidate profile:\n${profile.join('\n')}`)
  }

  userParts.push(`Resume excerpt:\n${excerpt(input.resumeText)}`)
  userParts.push(`Job description:\n${excerpt(input.jdText)}`)
  userParts.push('Write the application email as JSON only.')

  return [
    { role: 'system', content: system },
    { role: 'user', content: userParts.join('\n\n') }
  ]
}

function stripFences(raw: string): string {
  return raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim()
}

function parseEmailDraft(raw: string): EmailDraft {
  const cleaned = stripFences(raw)

  let parsed: unknown
  try {
    parsed = JSON.parse(cleaned)
  } catch {
    const start = cleaned.indexOf('{')
    const end = cleaned.lastIndexOf('}')
    if (start === -1 || end <= start) {
      throw new AIError(
        'bad_response',
        'The AI returned an unusable email draft. Please try generating again.'
      )
    }
    try {
      parsed = JSON.parse(cleaned.slice(start, end + 1))
    } catch {
      throw new AIError(
        'bad_response',
        'The AI returned an unusable email draft. Please try generating again.'
      )
    }
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new AIError(
      'bad_response',
      'The AI returned an unusable email draft. Please try generating again.'
    )
  }

  const { subject, body } = parsed as { subject?: unknown; body?: unknown }
  if (
    typeof subject !== 'string' ||
    typeof body !== 'string' ||
    !subject.trim() ||
    !body.trim()
  ) {
    throw new AIError(
      'bad_response',
      'The AI returned an email draft without a subject and body. Please try generating again.'
    )
  }

  return { subject: subject.trim(), body: body.trim() }
}

/**
 * Generates a fresher application email draft with a BYOK provider. The
 * prompt forbids fabricated experience; the response is parsed leniently
 * (fences/prose around JSON) but anything unusable fails as `bad_response`.
 */
export async function generateEmail(
  input: GenerateEmailInput
): Promise<EmailDraft> {
  if (!input.jdText?.trim()) {
    throw new Error('A job description is required to generate an email.')
  }
  if (!input.resumeText?.trim()) {
    throw new Error('A resume is required to generate an email.')
  }

  const basis = input.basis ?? 'hybrid'
  const tone = input.tone ?? 'formal'
  const length = input.length ?? 'standard'
  const messages = buildMessages({ ...input, basis, tone, length })

  const raw = await input.provider.chat(messages, {
    json: true,
    maxTokens: length === 'short' ? 500 : 800
  })

  return parseEmailDraft(raw)
}

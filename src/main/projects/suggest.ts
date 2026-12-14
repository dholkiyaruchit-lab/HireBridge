import type { AIProvider, ChatMessage } from '../ai/types'
import { AIError } from '../ai/types'
import type { ProjectIdea } from '../../shared/ipc'

export interface SuggestProjectsInput {
  provider: AIProvider
  jobTitle: string
  jdText: string
  resumeText: string
  company?: string | null
}

export type { ProjectIdea }

const MAX_EXCERPT_CHARS = 8_000
const MAX_IDEAS = 3

function excerpt(text: string): string {
  const trimmed = text.trim()
  if (trimmed.length <= MAX_EXCERPT_CHARS) return trimmed
  return `${trimmed.slice(0, MAX_EXCERPT_CHARS)}\n[trimmed]`
}

function buildMessages(input: SuggestProjectsInput): ChatMessage[] {
  const system = [
    'You suggest portfolio project ideas to a fresher candidate preparing for a target job.',
    'Suggest 1 to 3 fresher-scale, buildable project ideas tailored to the target role.',
    'Each idea must be achievable by a fresher in about 1-3 weeks with common free tools.',
    'Rules:',
    '- Ideas are future portfolio projects to build; never present them as work already done.',
    '- No fabricated experience: do not claim company employment, work experience, metrics, or achievements the candidate does not have.',
    '- Tailor the stack and features to the job description while staying close to skills in the resume.',
    '- Resume bullets must be honest once the project is built: describe the project artifact, not a job.',
    '- Return ONLY JSON as an array of {"title":"...","summary":"...","stack":[...],"features":[...],"resumeBullets":[...]} with no markdown fences or extra prose.'
  ].join('\n')

  const userParts = [
    `Job title: ${input.jobTitle.trim()}`,
    ...(input.company?.trim() ? [`Company: ${input.company.trim()}`] : []),
    `Job description:\n${excerpt(input.jdText)}`,
    `Resume excerpt:\n${excerpt(input.resumeText)}`,
    'Suggest fresher-scale project ideas as JSON only.'
  ]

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

function badResponse(): AIError {
  return new AIError(
    'bad_response',
    'The AI returned unusable project ideas. Please try suggesting again.'
  )
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value
    .filter((entry): entry is string => typeof entry === 'string')
    .map((entry) => entry.trim())
    .filter(Boolean)
}

function parseIdeas(raw: string): ProjectIdea[] {
  const cleaned = stripFences(raw)

  let parsed: unknown
  try {
    parsed = JSON.parse(cleaned)
  } catch {
    const start = cleaned.indexOf('[')
    const end = cleaned.lastIndexOf(']')
    const wrappedStart = cleaned.indexOf('{')
    const wrappedEnd = cleaned.lastIndexOf('}')
    try {
      if (start !== -1 && end > start) {
        parsed = JSON.parse(cleaned.slice(start, end + 1))
      } else if (wrappedStart !== -1 && wrappedEnd > wrappedStart) {
        parsed = JSON.parse(cleaned.slice(wrappedStart, wrappedEnd + 1))
      } else {
        throw badResponse()
      }
    } catch (error) {
      if (error instanceof AIError) throw error
      throw badResponse()
    }
  }

  const entries = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object'
      ? ((parsed as { ideas?: unknown; projects?: unknown }).ideas ??
        (parsed as { projects?: unknown }).projects)
      : null
  if (!Array.isArray(entries)) throw badResponse()

  const ideas: ProjectIdea[] = []
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue
    const idea = entry as Record<string, unknown>
    const title = typeof idea.title === 'string' ? idea.title.trim() : ''
    const summary = typeof idea.summary === 'string' ? idea.summary.trim() : ''
    if (!title || !summary) continue
    ideas.push({
      title,
      summary,
      stack: stringList(idea.stack),
      features: stringList(idea.features),
      resumeBullets: stringList(idea.resumeBullets)
    })
    if (ideas.length >= MAX_IDEAS) break
  }

  if (ideas.length === 0) throw badResponse()
  return ideas
}

/**
 * Suggests 1-3 fresher-scale portfolio projects tailored to a job. The prompt
 * forbids fabricated experience: ideas are projects to build next, never
 * claims about work already done.
 */
export async function suggestProjects(
  input: SuggestProjectsInput
): Promise<ProjectIdea[]> {
  if (!input.jobTitle?.trim()) {
    throw new Error('A job title is required to suggest projects.')
  }
  if (!input.jdText?.trim()) {
    throw new Error('A job description is required to suggest projects.')
  }
  if (!input.resumeText?.trim()) {
    throw new Error('A resume is required to suggest projects.')
  }

  const raw = await input.provider.chat(buildMessages(input), {
    json: true,
    maxTokens: 900
  })
  return parseIdeas(raw)
}

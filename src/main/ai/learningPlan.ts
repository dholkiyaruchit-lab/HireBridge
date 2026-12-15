import type { AIProvider, ChatMessage } from '../ai/types'
import { AIError } from '../ai/types'

export interface LearningStep {
  skill: string
  action: string
  practice: string
}

export interface SuggestLearningPlanInput {
  provider: AIProvider
  jdText: string
  resumeText: string
  jobTitle?: string | null
  missingKeywords?: string[]
}

const MAX_EXCERPT_CHARS = 8_000
const MAX_STEPS = 6

function excerpt(text: string): string {
  const trimmed = text.trim()
  if (trimmed.length <= MAX_EXCERPT_CHARS) return trimmed
  return `${trimmed.slice(0, MAX_EXCERPT_CHARS)}\n[trimmed]`
}

function buildMessages(input: SuggestLearningPlanInput): ChatMessage[] {
  const missing = (input.missingKeywords ?? []).map((keyword) => keyword.trim()).filter(Boolean)
  const system = [
    'You create practical learning plans for a fresher candidate preparing for a target job.',
    'Order steps from beginner-friendly foundations to a small applied practice task.',
    'Rules:',
    '- No fabricated experience: do not claim the candidate already knows these skills, has credentials, or has work experience.',
    '- Every step is future learning the candidate still has to do, sized for a fresher with free tools.',
    '- Actions must be concrete (build, practice, document), not vague advice.',
    '- Practice must produce a small demo or artifact the candidate can honestly show.',
    '- Return ONLY JSON in the form {"steps":[{"skill":"...","action":"...","practice":"..."}]} with no markdown fences or extra prose.'
  ].join('\n')

  const userParts: string[] = []
  if (input.jobTitle?.trim()) userParts.push(`Job title: ${input.jobTitle.trim()}`)
  if (missing.length > 0) {
    userParts.push(`Missing keywords to learn:\n${missing.map((keyword) => `- ${keyword}`).join('\n')}`)
  }
  userParts.push(`Job description:\n${excerpt(input.jdText)}`)
  userParts.push(`Resume excerpt:\n${excerpt(input.resumeText)}`)
  userParts.push('Create the learning plan as JSON only.')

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
    'The AI returned an unusable learning plan. Please try generating again.'
  )
}

function parseSteps(raw: string): LearningStep[] {
  const cleaned = stripFences(raw)

  let parsed: unknown
  try {
    parsed = JSON.parse(cleaned)
  } catch {
    const start = cleaned.indexOf('{')
    const end = cleaned.lastIndexOf('}')
    const bracketStart = cleaned.indexOf('[')
    const bracketEnd = cleaned.lastIndexOf(']')
    try {
      if (start !== -1 && end > start) {
        parsed = JSON.parse(cleaned.slice(start, end + 1))
      } else if (bracketStart !== -1 && bracketEnd > bracketStart) {
        parsed = JSON.parse(cleaned.slice(bracketStart, bracketEnd + 1))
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
      ? (parsed as { steps?: unknown }).steps
      : null
  if (!Array.isArray(entries)) throw badResponse()

  const steps: LearningStep[] = []
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue
    const step = entry as Record<string, unknown>
    const skill = typeof step.skill === 'string' ? step.skill.trim() : ''
    const action = typeof step.action === 'string' ? step.action.trim() : ''
    if (!skill || !action) continue
    steps.push({
      skill,
      action,
      practice: typeof step.practice === 'string' ? step.practice.trim() : ''
    })
    if (steps.length >= MAX_STEPS) break
  }

  if (steps.length === 0) throw badResponse()
  return steps
}

/**
 * Generates a fresher-scale learning plan for the keywords a resume is
 * missing against a job description. Steps are future learning only — the
 * prompt forbids presenting them as experience already gained.
 */
export async function suggestLearningPlan(
  input: SuggestLearningPlanInput
): Promise<LearningStep[]> {
  if (!input.jdText?.trim()) {
    throw new Error('A job description is required to create a learning plan.')
  }
  if (!input.resumeText?.trim()) {
    throw new Error('A resume is required to create a learning plan.')
  }

  const raw = await input.provider.chat(buildMessages(input), {
    json: true,
    maxTokens: 700
  })
  return parseSteps(raw)
}

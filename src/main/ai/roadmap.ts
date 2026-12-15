import type { AIProvider, ChatMessage } from '../ai/types'
import { AIError } from '../ai/types'

export interface RoadmapTopic {
  skill: string
  action: string
  practice: string
}

export interface RoadmapStage {
  name: string
  topics: RoadmapTopic[]
}

export interface Roadmap {
  title: string
  stages: RoadmapStage[]
}

export interface SuggestRoadmapInput {
  provider: AIProvider
  jdText: string
  resumeText: string
  jobTitle?: string | null
  missingKeywords?: string[]
}

const MAX_EXCERPT_CHARS = 8_000
const MAX_TOPICS_PER_STAGE = 5

export const ROADMAP_STAGE_NAMES = [
  'Foundations',
  'Core skills',
  'Job-ready practice'
] as const

function excerpt(text: string): string {
  const trimmed = text.trim()
  if (trimmed.length <= MAX_EXCERPT_CHARS) return trimmed
  return `${trimmed.slice(0, MAX_EXCERPT_CHARS)}\n[trimmed]`
}

function buildMessages(input: SuggestRoadmapInput): ChatMessage[] {
  const missing = (input.missingKeywords ?? []).map((keyword) => keyword.trim()).filter(Boolean)
  const system = [
    'You create step-by-step learning roadmaps for a fresher candidate preparing for a target job, in the style of roadmap.sh: ordered stages from fundamentals to job-ready practice.',
    'Use exactly these three stages, in this order: Foundations, Core skills, Job-ready practice.',
    'Each stage has 2-4 topics. Every topic needs a concrete action and a small practice task that produces a demo or artifact.',
    'Rules:',
    '- No fabricated experience: do not claim the candidate already knows these topics or has credentials or work experience.',
    '- Topics are future learning sized for a fresher with free tools, ordered so earlier topics unblock later ones.',
    '- Tailor topics to the job description and prioritize the missing keywords listed by the user.',
    '- Return ONLY JSON in the form {"title":"...","stages":[{"name":"Foundations","topics":[{"skill":"...","action":"...","practice":"..."}]}]} with no markdown fences or extra prose.'
  ].join('\n')

  const userParts: string[] = []
  if (input.jobTitle?.trim()) userParts.push(`Job title: ${input.jobTitle.trim()}`)
  if (missing.length > 0) {
    userParts.push(`Missing keywords to prioritize:\n${missing.map((keyword) => `- ${keyword}`).join('\n')}`)
  }
  userParts.push(
    input.jdText.trim()
      ? `Job description:\n${excerpt(input.jdText)}`
      : 'No job description provided; base the roadmap on the job title and resume gaps only.'
  )
  userParts.push(`Resume excerpt:\n${excerpt(input.resumeText)}`)
  userParts.push('Create the roadmap as JSON only.')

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
    'The AI returned an unusable roadmap. Please try generating again.'
  )
}

function parseRoadmap(raw: string, fallbackTitle: string): Roadmap {
  const cleaned = stripFences(raw)

  let parsed: unknown
  try {
    parsed = JSON.parse(cleaned)
  } catch {
    const start = cleaned.indexOf('{')
    const end = cleaned.lastIndexOf('}')
    if (start === -1 || end <= start) throw badResponse()
    try {
      parsed = JSON.parse(cleaned.slice(start, end + 1))
    } catch {
      throw badResponse()
    }
  }

  const root = (parsed && typeof parsed === 'object' ? parsed : {}) as Record<
    string,
    unknown
  >
  const roadmapObject =
    root.roadmap && typeof root.roadmap === 'object'
      ? (root.roadmap as Record<string, unknown>)
      : root
  const stageEntries = Array.isArray(roadmapObject.stages)
    ? roadmapObject.stages
    : Array.isArray(parsed)
      ? parsed
      : null
  if (!stageEntries) throw badResponse()

  const stages: RoadmapStage[] = []
  for (const [stageIndex, entry] of stageEntries.entries()) {
    if (stages.length >= ROADMAP_STAGE_NAMES.length) break
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue
    const stage = entry as Record<string, unknown>
    const name =
      typeof stage.name === 'string' && stage.name.trim()
        ? stage.name.trim()
        : ROADMAP_STAGE_NAMES[stageIndex]!
    const topicEntries = Array.isArray(stage.topics) ? stage.topics : []
    const topics: RoadmapTopic[] = []
    for (const topicEntry of topicEntries) {
      if (topics.length >= MAX_TOPICS_PER_STAGE) break
      if (!topicEntry || typeof topicEntry !== 'object' || Array.isArray(topicEntry)) {
        continue
      }
      const topic = topicEntry as Record<string, unknown>
      const skill = typeof topic.skill === 'string' ? topic.skill.trim() : ''
      const action = typeof topic.action === 'string' ? topic.action.trim() : ''
      if (!skill || !action) continue
      topics.push({
        skill,
        action,
        practice: typeof topic.practice === 'string' ? topic.practice.trim() : ''
      })
    }
    if (topics.length > 0) stages.push({ name, topics })
  }

  if (stages.length === 0) throw badResponse()
  const title =
    typeof roadmapObject.title === 'string' && roadmapObject.title.trim()
      ? roadmapObject.title.trim()
      : fallbackTitle
  return { title, stages }
}

/**
 * Generates a roadmap.sh-style staged roadmap (Foundations → Core skills →
 * Job-ready practice) tailored to a target job and the resume's gaps.
 */
export async function suggestRoadmap(
  input: SuggestRoadmapInput
): Promise<Roadmap> {
  if (!input.jdText?.trim() && !input.jobTitle?.trim()) {
    throw new Error('A job description or a target role is required to create a roadmap.')
  }
  if (!input.resumeText?.trim()) {
    throw new Error('A resume is required to create a roadmap.')
  }

  const raw = await input.provider.chat(buildMessages(input), {
    json: true,
    maxTokens: 1_100
  })
  const fallbackTitle = input.jobTitle?.trim()
    ? `${input.jobTitle.trim()} Roadmap`
    : 'Your fresher roadmap'
  return parseRoadmap(raw, fallbackTitle)
}

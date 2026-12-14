import type { AtsResult } from '../../shared/ipc'
import { coverage, extractKeywords } from '../matching/keywords'
import { ATS_PROFILES, type AtsProfile, type AtsProfileId } from './profiles'

export { detectAtsProfile } from './profiles'

export interface AtsCheck {
  id: string
  label: string
  passed: boolean
  fix: string | null
}

export interface ScoreResumeInput {
  resumeText?: string | null
  jdText?: string | null
  profile?: AtsProfileId | string
}

export class AtsInputError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'AtsInputError'
  }
}

interface SectionDefinition {
  id: string
  label: string
  patterns: RegExp[]
  fix: string
}

const REQUIRED_SECTIONS: SectionDefinition[] = [
  {
    id: 'education',
    label: 'Education',
    patterns: [/^education\b/, /^academic background\b/, /^educational qualifications?\b/],
    fix: 'Add an Education section with your degree, institution, and graduation year.'
  },
  {
    id: 'projects',
    label: 'Projects',
    patterns: [
      /^projects?\b/,
      /^personal projects?\b/,
      /^key projects?\b/,
      /^project experience\b/,
      /^portfolio projects?\b/
    ],
    fix: 'Add a Projects section describing 1-2 fresher projects you actually built.'
  },
  {
    id: 'skills',
    label: 'Skills',
    patterns: [
      /^skills?\b/,
      /^technical skills?\b/,
      /^skills?\s*(?:and|&)\s*technologies\b/,
      /^technical expertise\b/,
      /^technologies\b/
    ],
    fix: 'Add a Skills section listing your technical skills in plain text.'
  },
  {
    id: 'certifications',
    label: 'Certifications',
    patterns: [
      /^certifications?\b/,
      /^certificates?\b/,
      /^licenses?\b.*\bcertifications?\b/
    ],
    fix: 'Add a Certifications section for relevant certifications or completed courses.'
  }
]

const EXPERIENCE_HEADING_PATTERNS = [
  /^work experience\b/,
  /^professional experience\b/,
  /^employment history\b/,
  /^internships?\b/,
  /^internship experience\b/
]

const EMAIL_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i
const PHONE_CANDIDATE_PATTERN = /(?:\+?\d[\d\s().-]{7,}\d)/g

const ACTION_VERBS = [
  'built',
  'developed',
  'designed',
  'implemented',
  'created',
  'automated',
  'improved',
  'optimized',
  'optimised',
  'reduced',
  'increased',
  'launched',
  'led',
  'managed',
  'analyzed',
  'analysed',
  'tested',
  'debugged',
  'delivered',
  'shipped',
  'collaborated',
  'wrote',
  'published',
  'deployed',
  'maintained'
]

const QUANTIFICATION_PATTERN =
  /(\d+(?:\.\d+)?\s*%|\d[\d,]*\s*\+|[$₹]\s*\d|\b\d+(?:\.\d+)?\s*(?:x|users?|requests?|hours?|days?|weeks?|months?|years?|pages?|tests?|commits?|students?|customers?)\b)/i

function asText(value: string | null | undefined): string {
  return typeof value === 'string' ? value : ''
}

function normalizedHeadingLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) =>
      line
        .trim()
        .replace(/^#{1,6}\s*/, '')
        .replace(/^[-*•·]\s*/, '')
        .replace(/[:.-]+$/, '')
        .trim()
        .toLowerCase()
    )
}

function hasHeading(lines: string[], patterns: RegExp[]): boolean {
  return lines.some((line) => patterns.some((pattern) => pattern.test(line)))
}

function hasEmail(text: string): boolean {
  return EMAIL_PATTERN.test(text)
}

function hasPhone(text: string): boolean {
  const candidates = text.match(PHONE_CANDIDATE_PATTERN) ?? []
  return candidates.some((candidate) => {
    const digits = candidate.replace(/\D/g, '')
    return digits.length >= 10 && digits.length <= 15
  })
}

function countActionVerbs(text: string): number {
  const lower = text.toLowerCase()
  return ACTION_VERBS.filter((verb) =>
    new RegExp(`\\b${verb}\\b`).test(lower)
  ).length
}

function countQuantifiedLines(text: string): number {
  return text
    .split(/\r?\n/)
    .filter((line) => QUANTIFICATION_PATTERN.test(line)).length
}

interface LayoutSignals {
  tableDetected: boolean
  columnDetected: boolean
}

function layoutSignals(text: string): LayoutSignals {
  const lines = text.split(/\r?\n/)
  const pipeTableLines = lines.filter(
    (line) => (line.match(/\|/g) ?? []).length >= 2
  ).length
  const tabLines = lines.filter((line) => line.split('\t').length >= 3).length
  const spacedColumnLines = lines.filter(
    (line) => line.trim().split(/\s{3,}/).filter(Boolean).length >= 3
  ).length

  const tableDetected = pipeTableLines > 0 || tabLines > 0 || spacedColumnLines > 0
  const columnDetected =
    tabLines > 0 || pipeTableLines + tabLines + spacedColumnLines >= 2

  return { tableDetected, columnDetected }
}

function profileFor(input: ScoreResumeInput): {
  id: AtsProfileId
  profile: AtsProfile
} {
  const requested = typeof input.profile === 'string' ? input.profile : undefined
  const profile =
    requested && requested in ATS_PROFILES
      ? ATS_PROFILES[requested as AtsProfileId]
      : ATS_PROFILES.generic
  const id = (Object.entries(ATS_PROFILES).find(([, value]) => value === profile)?.[0] ??
    'generic') as AtsProfileId
  return { id, profile }
}

function formatRulePassed(
  ruleId: string,
  context: {
    requiredSectionsPassed: number
    layout: LayoutSignals
    contactAtTop: boolean
  }
): boolean {
  switch (ruleId) {
    case 'no_tables':
      return !context.layout.tableDetected
    case 'single_column':
      return !context.layout.columnDetected
    case 'standard_headings':
      return context.requiredSectionsPassed >= 3
    case 'contact_at_top':
      return context.contactAtTop
    default:
      return true
  }
}

/**
 * Deterministic, offline ATS scoring for fresher resumes. A missing resume
 * with a JD (or a resume with no JD) still scores; only having neither input
 * throws `AtsInputError`, so callers can show `matchScore: null` instead.
 */
export function scoreResume(input: ScoreResumeInput): AtsResult {
  const resumeText = asText(input.resumeText)
  const jdText = asText(input.jdText)

  if (!resumeText.trim() && !jdText.trim()) {
    throw new AtsInputError(
      'Add a resume or paste a job description to analyze.'
    )
  }

  const { id: profileId, profile } = profileFor(input)
  const weights = profile.weights

  const resumeKeywords = new Set(extractKeywords(resumeText))
  const jdKeywords = new Set(extractKeywords(jdText))
  const keywordCoverage = coverage(resumeKeywords, jdKeywords)

  const headingLines = normalizedHeadingLines(resumeText)
  const sectionChecks: AtsCheck[] = REQUIRED_SECTIONS.map((section) => {
    const passed = hasHeading(headingLines, section.patterns)
    return {
      id: section.id,
      label: section.label,
      passed,
      fix: passed ? null : section.fix
    }
  })
  const requiredSectionsPassed = sectionChecks.filter((check) => check.passed).length

  // Fresher profile: full-time Work Experience is optional, and internships
  // count as experience. This check never penalizes the sections score.
  const hasExperienceSignal =
    hasHeading(headingLines, EXPERIENCE_HEADING_PATTERNS) ||
    /\binternships?\b/i.test(resumeText)
  const experienceCheck: AtsCheck = {
    id: 'experience',
    label: hasExperienceSignal
      ? 'Work experience or internships'
      : 'Work experience (optional for freshers)',
    passed: true,
    fix: null
  }

  const email = hasEmail(resumeText)
  const phone = hasPhone(resumeText)
  const contactChecks: AtsCheck[] = [
    {
      id: 'contact_email',
      label: 'Email address',
      passed: email,
      fix: email
        ? null
        : 'Add a professional email address near the top of your resume.'
    },
    {
      id: 'contact_phone',
      label: 'Phone number',
      passed: phone,
      fix: phone
        ? null
        : 'Add a phone number recruiters can use to reach you.'
    }
  ]

  const layout = layoutSignals(resumeText)
  const firstLines = resumeText
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0)
    .slice(0, 6)
    .join('\n')
  const contactAtTop = hasEmail(firstLines) || hasPhone(firstLines)

  const formatChecks: AtsCheck[] = profile.formatRules.map((rule) => {
    const passed = formatRulePassed(rule.id, {
      requiredSectionsPassed,
      layout,
      contactAtTop
    })
    return {
      id: rule.id,
      label: rule.label,
      passed,
      fix: passed ? null : rule.fix
    }
  })

  const actionVerbCount = countActionVerbs(resumeText)
  const actionCheck: AtsCheck = {
    id: 'action_verbs',
    label: 'Action verbs',
    passed: actionVerbCount >= 3,
    fix:
      actionVerbCount >= 3
        ? null
        : 'Start project bullets with strong action verbs such as built, created, or delivered.'
  }

  const quantifiedLines = countQuantifiedLines(resumeText)
  const quantificationCheck: AtsCheck = {
    id: 'quantification',
    label: 'Quantified impact',
    passed: quantifiedLines >= 2,
    fix:
      quantifiedLines >= 2
        ? null
        : 'Quantify results with numbers, for example "reduced load time by 40%" or "served 1,000 users".'
  }

  const checklist: AtsCheck[] = [
    ...sectionChecks,
    experienceCheck,
    ...contactChecks,
    ...formatChecks,
    actionCheck,
    quantificationCheck
  ]

  const fixes: string[] = []
  for (const check of [
    ...sectionChecks,
    ...contactChecks,
    ...formatChecks,
    actionCheck,
    quantificationCheck
  ]) {
    if (!check.passed && check.fix) fixes.push(check.fix)
  }
  if (keywordCoverage.missing.length > 0) {
    const shown = keywordCoverage.missing.slice(0, 12).join(', ')
    const suffix =
      keywordCoverage.missing.length > 12
        ? `, and ${keywordCoverage.missing.length - 12} more`
        : ''
    fixes.push(
      `Mirror missing JD keywords naturally only where true: ${shown}${suffix}.`
    )
  }

  const sectionPercent = (requiredSectionsPassed / REQUIRED_SECTIONS.length) * 100
  const contactPercent = (email ? 50 : 0) + (phone ? 50 : 0)
  const formatPercent =
    formatChecks.length === 0
      ? 100
      : (formatChecks.filter((check) => check.passed).length / formatChecks.length) *
        100
  const actionPercent = Math.min(actionVerbCount / 3, 1) * 100
  const quantificationPercent = Math.min(quantifiedLines / 2, 1) * 100

  const weighted =
    (keywordCoverage.percent * weights.keywordCoverage +
      sectionPercent * weights.sections +
      contactPercent * weights.contact +
      formatPercent * weights.formatting +
      actionPercent * weights.actionVerbs +
      quantificationPercent * weights.quantification) /
    100
  const score = Math.max(0, Math.min(100, Math.round(weighted)))

  return {
    score,
    matchedKeywords: keywordCoverage.matched,
    missingKeywords: keywordCoverage.missing,
    checklist,
    fixes,
    profile: profileId,
    profileLabel: profile.label,
    cached: false
  }
}

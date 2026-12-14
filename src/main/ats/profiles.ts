export type AtsProfileId =
  | 'generic'
  | 'greenhouse'
  | 'lever'
  | 'ashby'
  | 'workday'
  | 'taleo'
  | 'icims'
  | 'smartrecruiters'
  | 'bamboohr'

export interface ScoreWeights {
  keywordCoverage: number
  sections: number
  contact: number
  formatting: number
  actionVerbs: number
  quantification: number
}

export interface FormatRule {
  id: string
  label: string
  fix: string
}

export interface AtsProfile {
  label: string
  formatRules: FormatRule[]
  weights: ScoreWeights
}

const STANDARD_HEADINGS_RULE: FormatRule = {
  id: 'standard_headings',
  label: 'Standard section headings',
  fix: 'Use standard section headings (Education, Skills, Projects) so the ATS can find them.'
}

const NO_TABLES_RULE: FormatRule = {
  id: 'no_tables',
  label: 'No tables',
  fix: 'Remove tables and pipe/tab-separated columns; write sections as plain lines.'
}

const SINGLE_COLUMN_RULE: FormatRule = {
  id: 'single_column',
  label: 'Single-column layout',
  fix: 'Use a single-column layout instead of side-by-side columns.'
}

const CONTACT_AT_TOP_RULE: FormatRule = {
  id: 'contact_at_top',
  label: 'Contact details at the top',
  fix: 'Put your email and phone near the top of the first page.'
}

function weights(
  keywordCoverage: number,
  sections: number,
  contact: number,
  formatting: number,
  actionVerbs: number,
  quantification: number
): ScoreWeights {
  return {
    keywordCoverage,
    sections,
    contact,
    formatting,
    actionVerbs,
    quantification
  }
}

export const ATS_PROFILES: Record<AtsProfileId, AtsProfile> = {
  generic: {
    label: 'Generic ATS',
    formatRules: [STANDARD_HEADINGS_RULE, NO_TABLES_RULE, SINGLE_COLUMN_RULE],
    weights: weights(40, 15, 10, 15, 10, 10)
  },
  greenhouse: {
    label: 'Greenhouse',
    formatRules: [STANDARD_HEADINGS_RULE, NO_TABLES_RULE, SINGLE_COLUMN_RULE],
    weights: weights(40, 15, 10, 15, 10, 10)
  },
  lever: {
    label: 'Lever',
    formatRules: [STANDARD_HEADINGS_RULE, NO_TABLES_RULE, SINGLE_COLUMN_RULE],
    weights: weights(40, 15, 10, 15, 10, 10)
  },
  ashby: {
    label: 'Ashby',
    formatRules: [NO_TABLES_RULE, SINGLE_COLUMN_RULE, STANDARD_HEADINGS_RULE],
    weights: weights(38, 16, 10, 16, 10, 10)
  },
  workday: {
    label: 'Workday',
    formatRules: [NO_TABLES_RULE, SINGLE_COLUMN_RULE, STANDARD_HEADINGS_RULE],
    weights: weights(35, 20, 10, 20, 8, 7)
  },
  taleo: {
    label: 'Taleo',
    formatRules: [NO_TABLES_RULE, SINGLE_COLUMN_RULE, STANDARD_HEADINGS_RULE],
    weights: weights(35, 20, 10, 20, 8, 7)
  },
  icims: {
    label: 'iCIMS',
    formatRules: [STANDARD_HEADINGS_RULE, NO_TABLES_RULE],
    weights: weights(38, 17, 10, 15, 10, 10)
  },
  smartrecruiters: {
    label: 'SmartRecruiters',
    formatRules: [STANDARD_HEADINGS_RULE, NO_TABLES_RULE, SINGLE_COLUMN_RULE],
    weights: weights(40, 15, 10, 15, 10, 10)
  },
  bamboohr: {
    label: 'BambooHR',
    formatRules: [CONTACT_AT_TOP_RULE, STANDARD_HEADINGS_RULE, NO_TABLES_RULE],
    weights: weights(38, 17, 12, 13, 10, 10)
  }
}

const PROFILE_HOSTS: Array<[AtsProfileId, string[]]> = [
  ['greenhouse', ['greenhouse.io']],
  ['lever', ['lever.co']],
  ['ashby', ['ashbyhq.com']],
  ['workday', ['myworkdayjobs.com', 'workday.com']],
  ['taleo', ['taleo.net']],
  ['icims', ['icims.com']],
  ['smartrecruiters', ['smartrecruiters.com']],
  ['bamboohr', ['bamboohr.com']]
]

function hostFromUrl(value: string): string {
  const trimmed = value.trim()
  if (!trimmed) return ''

  try {
    return new URL(trimmed).hostname.toLowerCase()
  } catch {
    try {
      return new URL(`https://${trimmed}`).hostname.toLowerCase()
    } catch {
      return trimmed.split('/')[0]?.toLowerCase() ?? ''
    }
  }
}

/** Detects the company's ATS from an application URL, falling back to generic. */
export function detectAtsProfile(url: string): AtsProfileId {
  const host = hostFromUrl(url).replace(/^www\./, '')
  if (!host) return 'generic'

  for (const [profile, domains] of PROFILE_HOSTS) {
    if (domains.some((domain) => host === domain || host.endsWith(`.${domain}`))) {
      return profile
    }
  }
  return 'generic'
}

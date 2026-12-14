import { describe, expect, test } from 'vitest'
import { ATS_PROFILES, detectAtsProfile } from '../../src/main/ats/profiles'

const PROFILE_IDS = [
  'generic',
  'greenhouse',
  'lever',
  'ashby',
  'workday',
  'taleo',
  'icims',
  'smartrecruiters',
  'bamboohr'
] as const

describe('detectAtsProfile', () => {
  test('detects company ATS providers from application URLs', () => {
    const cases: Array<[string, string]> = [
      ['https://boards.greenhouse.io/acme/jobs/401', 'greenhouse'],
      ['https://job-boards.greenhouse.io/acme', 'greenhouse'],
      ['https://jobs.lever.co/acme/lev-1', 'lever'],
      ['https://jobs.ashbyhq.com/acme/ash-1', 'ashby'],
      ['https://acme.wd1.myworkdayjobs.com/en-US/acme/job/123', 'workday'],
      ['https://myworkdayjobs.com/acme', 'workday'],
      ['https://recruiting.taleo.net/acme/job/1', 'taleo'],
      ['https://careers.icims.com/acme/job/1', 'icims'],
      ['https://careers.smartrecruiters.com/acme/123', 'smartrecruiters'],
      ['https://acme.bamboohr.com/careers/1', 'bamboohr'],
      ['boards.greenhouse.io/acme/jobs/401', 'greenhouse']
    ]

    for (const [url, expected] of cases) {
      expect(detectAtsProfile(url), url).toBe(expected)
    }
  })

  test('falls back to generic for company sites and invalid input', () => {
    expect(detectAtsProfile('https://acme.example/careers/frontend')).toBe('generic')
    expect(detectAtsProfile('not a url at all')).toBe('generic')
    expect(detectAtsProfile('')).toBe('generic')
  })
})

describe('ATS_PROFILES', () => {
  test('defines every profile with a label, rules, and weights summing to 100', () => {
    for (const id of PROFILE_IDS) {
      const profile = ATS_PROFILES[id]
      expect(profile, id).toBeDefined()
      expect(profile.label.length).toBeGreaterThan(0)
      expect(profile.formatRules.length).toBeGreaterThanOrEqual(2)

      const weights = Object.values(profile.weights)
      expect(weights.reduce((sum, value) => sum + value, 0), id).toBe(100)
      expect(weights.every((value) => value >= 0)).toBe(true)

      const ruleIds = profile.formatRules.map((rule) => rule.id)
      expect(new Set(ruleIds).size).toBe(ruleIds.length)
      for (const rule of profile.formatRules) {
        expect(rule.label.length).toBeGreaterThan(0)
        expect(rule.fix.length).toBeGreaterThan(0)
      }
    }
  })

  test('labels detected profiles for reports', () => {
    expect(ATS_PROFILES.generic.label).toBe('Generic ATS')
    expect(ATS_PROFILES.workday.label).toBe('Workday')
    expect(ATS_PROFILES.taleo.label).toBe('Taleo')
    expect(ATS_PROFILES.icims.label).toBe('iCIMS')
  })

  test('strict parsers (Workday/Taleo) include table and single-column rules', () => {
    for (const id of ['workday', 'taleo'] as const) {
      const ruleIds = ATS_PROFILES[id].formatRules.map((rule) => rule.id)
      expect(ruleIds).toContain('no_tables')
      expect(ruleIds).toContain('single_column')
    }
  })
})

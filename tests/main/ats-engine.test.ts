import { describe, expect, test } from 'vitest'
import { AtsInputError, scoreResume } from '../../src/main/ats/engine'

const JD =
  'Looking for a fresher frontend developer with React, TypeScript and machine learning. Experience with Git and Docker is a plus.'

const STRONG_RESUME = `Ruchit Example
ruchi@example.com
+91 98765 43210
Fresher frontend developer skilled in React and TypeScript.

Education
B.Tech Computer Science, Example University, 2020-2024

Skills
JavaScript, TypeScript, React, Node.js, Python, SQL, Git, Docker

Projects
Built a dashboard that increased rendering speed by 40%.
Created a REST API serving 1000 users with automated tests.
Delivered a machine learning demo and shipped weekly updates.

Certifications
AWS Certified Cloud Practitioner

Internships
Frontend intern: improved accessibility and reduced bundle size by 25%.`

const NO_PROJECTS_RESUME = `Ruchit Example
ruchi@example.com
+91 98765 43210
Fresher frontend developer skilled in React and TypeScript.

Education
B.Tech Computer Science, Example University, 2020-2024

Skills
JavaScript, TypeScript, React, Node.js, Python, SQL, Git, Docker

Certifications
AWS Certified Cloud Practitioner`

// Table/multi-column layout fixture: pipe- and tab-separated columns.
const TABLE_RESUME = `Ruchit Example
ruchi@example.com
+91 98765 43210

Education | Skills | Projects
B.Tech\tReact\tDashboard
2024\tPython\tAPI

Built apps and created dashboards by 40%.`

describe('scoreResume', () => {
  test('scores a complete fresher resume against a JD', () => {
    const result = scoreResume({ resumeText: STRONG_RESUME, jdText: JD })

    expect(result.profile).toBe('generic')
    expect(result.profileLabel).toBe('Generic ATS')
    expect(result.cached).toBe(false)
    expect(result.score).toBeGreaterThanOrEqual(85)
    expect(result.score).toBeLessThanOrEqual(100)
    expect(result.matchedKeywords).toEqual(
      expect.arrayContaining(['react', 'typescript', 'machine learning', 'git', 'docker'])
    )
    expect(result.missingKeywords).not.toContain('react')

    const byId = new Map(result.checklist.map((check) => [check.id, check]))
    expect(byId.get('education')).toMatchObject({ passed: true })
    expect(byId.get('projects')).toMatchObject({ passed: true })
    expect(byId.get('skills')).toMatchObject({ passed: true })
    expect(byId.get('certifications')).toMatchObject({ passed: true })
    expect(byId.get('contact_email')).toMatchObject({ passed: true })
    expect(byId.get('contact_phone')).toMatchObject({ passed: true })
    expect(byId.get('action_verbs')).toMatchObject({ passed: true })
    expect(byId.get('quantification')).toMatchObject({ passed: true })
  })

  test('missing Projects fails its check with a fix line and lowers the score', () => {
    const strong = scoreResume({ resumeText: STRONG_RESUME, jdText: JD })
    const result = scoreResume({ resumeText: NO_PROJECTS_RESUME, jdText: JD })

    const projects = result.checklist.find((check) => check.id === 'projects')
    expect(projects?.passed).toBe(false)
    expect(projects?.fix).toMatch(/project/i)
    expect(result.fixes.join('\n')).toMatch(/project/i)
    expect(result.score).toBeLessThan(strong.score)
  })

  test('work experience is optional for freshers and internships count as experience', () => {
    const withInternship = scoreResume({ resumeText: STRONG_RESUME, jdText: JD })
    const experience = withInternship.checklist.find((check) => check.id === 'experience')
    expect(experience?.passed).toBe(true)
    expect(experience?.fix).toBeNull()

    const withoutExperienceSection = scoreResume({
      resumeText: NO_PROJECTS_RESUME.replace('ruchi@example.com', 'ruchi@example.com'),
      jdText: JD
    })
    const optional = withoutExperienceSection.checklist.find(
      (check) => check.id === 'experience'
    )
    expect(optional?.passed).toBe(true)
    expect(optional?.fix).toBeNull()
  })

  test('JD-only input returns a low deterministic score instead of throwing', () => {
    const result = scoreResume({
      resumeText: '',
      jdText: 'React developer with Python and SQL experience.'
    })

    expect(result.matchedKeywords).toEqual([])
    expect(result.missingKeywords).toEqual(
      expect.arrayContaining(['react', 'python', 'sql'])
    )
    expect(result.score).toBeGreaterThanOrEqual(0)
    expect(result.score).toBeLessThan(50)
    expect(result.checklist.find((check) => check.id === 'education')?.passed).toBe(false)
  })

  test('resume-only input scores resume quality with no missing JD keywords', () => {
    const result = scoreResume({ resumeText: STRONG_RESUME, jdText: '' })

    expect(result.matchedKeywords).toEqual([])
    expect(result.missingKeywords).toEqual([])
    expect(result.score).toBeGreaterThanOrEqual(80)
  })

  test('throws AtsInputError when both resume and JD are missing', () => {
    expect(() => scoreResume({ resumeText: '', jdText: '' })).toThrow(AtsInputError)
    expect(() => scoreResume({})).toThrow(/resume|job description/i)
    expect(() => scoreResume({ resumeText: '  ', jdText: null })).toThrow(AtsInputError)
  })

  test('is deterministic across runs', () => {
    const input = { resumeText: STRONG_RESUME, jdText: JD, profile: 'workday' as const }
    expect(scoreResume(input)).toEqual(scoreResume(input))
  })

  test('explicit profile overrides the generic profile and labels the report', () => {
    const result = scoreResume({
      resumeText: STRONG_RESUME,
      jdText: JD,
      profile: 'lever'
    })

    expect(result.profile).toBe('lever')
    expect(result.profileLabel).toBe('Lever')
  })
})

describe('profile format rules in scoring', () => {
  test.each(['workday', 'taleo'] as const)(
    '%s flags table and multi-column layouts',
    (profile) => {
      const result = scoreResume({
        resumeText: TABLE_RESUME,
        jdText: 'React Python developer',
        profile
      })

      const byId = new Map(result.checklist.map((check) => [check.id, check]))
      expect(byId.get('no_tables')).toMatchObject({
        passed: false,
        fix: expect.stringMatching(/table/i)
      })
      expect(byId.get('single_column')).toMatchObject({
        passed: false,
        fix: expect.stringMatching(/column/i)
      })
      expect(result.fixes.join('\n')).toMatch(/table/i)
    }
  )

  test('a plain single-column resume passes table and column rules', () => {
    const result = scoreResume({
      resumeText: STRONG_RESUME,
      jdText: JD,
      profile: 'workday'
    })

    const byId = new Map(result.checklist.map((check) => [check.id, check]))
    expect(byId.get('no_tables')?.passed).toBe(true)
    expect(byId.get('single_column')?.passed).toBe(true)
  })
})

import { describe, expect, test } from 'vitest'
import { applicationsToCsv, jobsToCsv } from '../../src/renderer/lib/csv'
import type { Application, Job } from '../../src/shared/ipc'

function makeJob(overrides: Partial<Job> = {}): Job {
  return {
    id: 1,
    title: 'React Developer',
    company: 'Acme, Inc.',
    companyDomain: 'acme.example',
    location: 'Ahmedabad',
    salaryText: '₹5 LPA',
    experienceText: 'Fresher',
    jobType: 'job',
    applyMethod: 'email',
    applyUrl: null,
    url: 'https://acme.example/jobs/1',
    description: 'Build apps.',
    postedAt: '2026-12-10T09:00:00.000Z',
    savedAt: null,
    hiddenAt: null,
    matchScore: 88,
    ...overrides
  }
}

describe('jobsToCsv', () => {
  test('escapes commas and quotes, leaves null match empty', () => {
    const csv = jobsToCsv([
      makeJob({ title: 'Senior "Lead" Developer' }),
      makeJob({ id: 2, title: 'Cook', matchScore: null, salaryText: null })
    ])

    const lines = csv.split('\r\n')
    expect(lines[0]).toContain('Title,Company,Location')
    expect(lines[1]).toContain('"Senior ""Lead"" Developer"')
    expect(lines[1]).toContain('"Acme, Inc."')
    expect(lines[1]).toContain('88')
    expect(lines[2]).toContain('Cook')
    expect(lines[2]).not.toContain('88')
  })
})

describe('applicationsToCsv', () => {
  test('joins application rows with job titles', () => {
    const application: Application = {
      id: 1,
      jobId: 1,
      status: 'interview',
      appliedAt: '2026-12-14T09:00:00.000Z',
      followUpAt: '2026-12-20T09:00:00.000Z',
      notes: 'Round 1 done'
    }

    const csv = applicationsToCsv([application], new Map([[1, makeJob()]]))

    expect(csv).toContain('React Developer')
    expect(csv).toContain('interview')
    expect(csv).toContain('Round 1 done')
  })
})

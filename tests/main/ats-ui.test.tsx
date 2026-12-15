// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { AtsResult, Job, Resume } from '../../src/shared/ipc'
import Ats from '../../src/renderer/pages/Ats'

type Payload = Record<string, unknown>

function makeJob(overrides: Partial<Job> = {}): Job {
  return {
    id: 1,
    title: 'React Developer',
    company: 'Acme',
    companyDomain: 'acme.example',
    location: 'Pune',
    salaryText: null,
    experienceText: 'Fresher',
    jobType: 'job',
    applyMethod: 'external',
    applyUrl: 'https://boards.greenhouse.io/acme/jobs/1',
    url: 'https://acme.example/jobs/1',
    description: 'React TypeScript role with Git.',
    postedAt: '2026-12-10T09:00:00.000Z',
    savedAt: null,
    hiddenAt: null,
    matchScore: 80,
    ...overrides
  }
}

function makeResume(overrides: Partial<Resume> = {}): Resume {
  return {
    id: 1,
    name: 'strong.pdf',
    filePath: 'C:\\resumes\\strong.pdf',
    isDefault: true,
    createdAt: '2026-12-14T00:00:00.000Z',
    ...overrides
  }
}

function makeResult(overrides: Partial<AtsResult> = {}): AtsResult {
  return {
    score: 82,
    matchedKeywords: ['react', 'typescript'],
    missingKeywords: ['docker'],
    checklist: [
      { id: 'education', label: 'Education', passed: true, fix: null },
      { id: 'projects', label: 'Projects', passed: false, fix: 'Add a Projects section.' }
    ],
    fixes: ['Add a Projects section.'],
    profile: 'greenhouse',
    profileLabel: 'Greenhouse',
    cached: false,
    ...overrides
  }
}

interface HarnessOptions {
  resumes?: Resume[]
  jobs?: Job[]
  hasAiKey?: boolean
  atsResult?: (payload: Payload) => AtsResult
}

function installApi(options: HarnessOptions = {}) {
  const resumes = options.resumes ?? [makeResume()]
  const jobs = options.jobs ?? [makeJob()]
  const calls: { channel: string; payload: Payload }[] = []

  const invoke = vi.fn(async (channel: string, payload: Payload) => {
    calls.push({ channel, payload })
    switch (channel) {
      case 'resumes:list':
        return resumes
      case 'jobs:query':
        return jobs
      case 'ats:scoreResume':
      case 'ats:reportForJob':
        return options.atsResult?.(payload) ?? makeResult()
      case 'settings:get':
        return { value: payload.key === 'ai.provider' ? 'openai' : null }
      case 'secrets:has':
        return { has: options.hasAiKey ?? false }
      case 'resumes:import':
        return makeResume({ id: 99, name: 'new.pdf' })
      case 'resumes:setDefault':
        return { ok: true }
      default:
        throw new Error(`Unexpected IPC channel in test: ${channel}`)
    }
  })

  window.api = { invoke } as unknown as Window['api']
  return { calls, invoke }
}

function callsFor(calls: { channel: string; payload: Payload }[], channel: string) {
  return calls.filter((call) => call.channel === channel)
}

beforeEach(() => {
  document.body.innerHTML = ''
})

describe('ATS report UI', () => {
  test('paste-JD flow renders score, detected profile, chips, checklist, and fixes', async () => {
    const user = userEvent.setup()
    const api = installApi()

    render(<Ats />)

    await user.type(
      screen.getByLabelText(/job description/i),
      'React TypeScript developer role'
    )
    await user.click(screen.getByRole('button', { name: /analyze/i }))

    expect(await screen.findByText('82/100')).toBeInTheDocument()
    expect(screen.getByText(/Detected: Greenhouse/)).toBeInTheDocument()
    expect(screen.getByText('react')).toBeInTheDocument()
    expect(screen.getByText('typescript')).toBeInTheDocument()
    expect(screen.getByText('docker')).toBeInTheDocument()
    expect(screen.getByText('Education')).toBeInTheDocument()
    expect(screen.getAllByText(/Add a Projects section/).length).toBeGreaterThan(0)

    await waitFor(() =>
      expect(callsFor(api.calls, 'ats:scoreResume')[0]?.payload).toMatchObject({
        jdText: 'React TypeScript developer role',
        resumeId: 1
      })
    )
    expect(callsFor(api.calls, 'ats:scoreResume')[0]?.payload).not.toHaveProperty('profile')

    // No AI key: the optional AI button is disabled with an explanation.
    const aiButton = screen.getByRole('button', { name: /ai suggestions/i })
    expect(aiButton).toHaveProperty('disabled', true)
    expect(screen.getByText(/add an ai key/i)).toBeInTheDocument()
  })

  test('profile override is sent in the request and labels the report', async () => {
    const user = userEvent.setup()
    installApi({
      atsResult: (payload) =>
        makeResult({
          profile: payload.profile === 'workday' ? 'workday' : 'generic',
          profileLabel: payload.profile === 'workday' ? 'Workday' : 'Generic ATS'
        })
    })

    render(<Ats />)
    await user.type(screen.getByLabelText(/job description/i), 'React role')
    await user.selectOptions(screen.getByLabelText(/ats profile/i), 'workday')
    await user.click(screen.getByRole('button', { name: /analyze/i }))

    expect(await screen.findByText(/Detected: Workday/)).toBeInTheDocument()
  })

  test('use-a-job flow calls ats:reportForJob for the selected job', async () => {
    const user = userEvent.setup()
    const api = installApi({
      jobs: [
        makeJob({ id: 1, title: 'React Developer' }),
        makeJob({ id: 2, title: 'Python Developer', url: 'https://acme.example/jobs/2' })
      ],
      atsResult: () => makeResult({ profile: 'generic', profileLabel: 'Generic ATS' })
    })

    render(<Ats />)
    await screen.findByRole('button', { name: /analyze/i })
    await user.click(screen.getByLabelText(/use a saved job/i))
    await user.selectOptions(screen.getByLabelText(/^saved job$/i), '2')
    await user.click(screen.getByRole('button', { name: /analyze/i }))

    await waitFor(() =>
      expect(callsFor(api.calls, 'ats:reportForJob')[0]?.payload).toEqual({
        jobId: 2,
        resumeId: 1
      })
    )
    expect(await screen.findByText(/Detected: Generic ATS/)).toBeInTheDocument()
  })

  test('missing resume shows a guided CTA instead of an error', async () => {
    installApi({ resumes: [] })

    render(<Ats />)

    expect(
      await screen.findByRole('button', { name: /add a resume/i })
    ).toBeInTheDocument()
    expect(screen.getByText(/add a resume to see match scores/i)).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  test('compare mode scores the same JD against two resumes', async () => {
    const user = userEvent.setup()
    const api = installApi({
      resumes: [
        makeResume({ id: 1, name: 'strong.pdf' }),
        makeResume({
          id: 2,
          name: 'design.pdf',
          filePath: 'C:\\resumes\\design.pdf',
          isDefault: false
        })
      ],
      atsResult: (payload) =>
        makeResult({ score: payload.resumeId === 2 ? 64 : 82 })
    })

    render(<Ats />)
    await user.type(screen.getByLabelText(/job description/i), 'React role')
    await user.click(screen.getByLabelText(/compare two resumes/i))
    await user.selectOptions(screen.getByLabelText(/compare with/i), '2')
    await user.click(screen.getByRole('button', { name: /analyze/i }))

    expect(await screen.findByText('82/100')).toBeInTheDocument()
    expect(await screen.findByText('64/100')).toBeInTheDocument()
    expect(screen.getAllByText(/higher match/i)).toHaveLength(1)

    await waitFor(() =>
      expect(
        callsFor(api.calls, 'ats:scoreResume').map((call) => call.payload.resumeId)
      ).toEqual([1, 2])
    )
  })

  test('enabled AI suggestions button generates a learning plan for missing keywords', async () => {
    const user = userEvent.setup()
    const learningCalls: Payload[] = []
    installApi({
      hasAiKey: true,
      atsResult: () => makeResult()
    })
    // Wrap invoke to capture learning-plan calls through the shared harness.
    const originalInvoke = window.api.invoke
    window.api = {
      invoke: (async (channel: string, payload?: unknown) => {
        if (channel === 'ai:learningPlan') {
          learningCalls.push((payload ?? {}) as Payload)
          return {
            steps: [
              {
                skill: 'docker',
                action: 'Containerize your dashboard with Docker.',
                practice: 'Run it locally with docker compose.'
              }
            ]
          }
        }
        return originalInvoke(channel, payload)
      }) as Window['api']['invoke']
    }

    render(<Ats />)
    await user.type(screen.getByLabelText(/job description/i), 'React Docker role')
    await user.click(screen.getByRole('button', { name: /analyze/i }))
    expect(await screen.findByText('82/100')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /ai suggestions/i }))

    expect(await screen.findByText(/containerize your dashboard/i)).toBeInTheDocument()
    expect(learningCalls[0]).toMatchObject({
      missingKeywords: ['docker'],
      resumeId: 1
    })
    expect(String(learningCalls[0]?.jdText)).toContain('React Docker role')
  })

  test('AI suggestions button is enabled when an AI key exists', async () => {
    const user = userEvent.setup()
    installApi({ hasAiKey: true })

    render(<Ats />)
    await user.type(screen.getByLabelText(/job description/i), 'React role')
    await user.click(screen.getByRole('button', { name: /analyze/i }))
    await screen.findByText('82/100')

    expect(screen.getByRole('button', { name: /ai suggestions/i })).not.toHaveProperty(
      'disabled',
      true
    )
  })
})

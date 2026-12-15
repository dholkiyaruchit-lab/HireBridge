// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Application, Contact, Job } from '../../src/shared/ipc'
import JobDetail from '../../src/renderer/pages/JobDetail'

type Payload = Record<string, unknown>

interface ApiHarness {
  calls: { channel: string; payload: Payload }[]
  invoke: ReturnType<typeof vi.fn>
}

function makeJob(overrides: Partial<Job> = {}): Job {
  return {
    id: 1,
    title: 'Frontend Developer',
    company: 'Acme',
    companyDomain: 'acme.example',
    location: 'Ahmedabad',
    salaryText: null,
    experienceText: 'Fresher',
    jobType: 'job',
    applyMethod: 'external',
    applyUrl: 'https://acme.wd1.myworkdayjobs.com/en-US/acme/job/123',
    url: 'https://acme.example/jobs/1',
    description: 'Build React apps with TypeScript.\nWalk in for an interview if you are nearby.',
    postedAt: '2026-12-10T09:00:00.000Z',
    savedAt: null,
    hiddenAt: null,
    matchScore: 88,
    ...overrides
  }
}

function makeContact(overrides: Partial<Contact> = {}): Contact {
  return {
    id: 1,
    jobId: 1,
    name: 'HR Team',
    email: 'hr@acme.example',
    role: 'Recruiter',
    source: 'jd',
    confidence: 0.95,
    ...overrides
  }
}

function makeApplication(overrides: Partial<Application> = {}): Application {
  return {
    id: 1,
    jobId: 1,
    status: 'applied',
    appliedAt: '2026-12-14T12:00:00.000Z',
    followUpAt: null,
    notes: '',
    ...overrides
  }
}

function installApi(
  job: Job,
  overrides: Partial<Record<string, (payload: Payload) => unknown>> = {}
): ApiHarness {
  const calls: { channel: string; payload: Payload }[] = []

  const invoke = vi.fn(async (channel: string, payload: Payload) => {
    calls.push({ channel, payload })
    const override = overrides[channel]
    if (override) return override(payload)

    switch (channel) {
      case 'jobs:get':
        return job
      case 'contacts:list':
        return []
      case 'jobs:save':
      case 'jobs:hide':
        return { ok: true }
      case 'applications:create':
        return makeApplication()
      default:
        throw new Error(`Unexpected IPC channel in test: ${channel}`)
    }
  })

  window.api = { invoke } as unknown as Window['api']
  return { calls, invoke }
}

function callsFor(api: ApiHarness, channel: string) {
  return api.calls.filter((call) => call.channel === channel)
}

beforeEach(() => {
  document.body.innerHTML = ''
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('job detail email route', () => {
  test('shows the composer CTA and the discovered contact', async () => {
    const user = userEvent.setup()
    const onCompose = vi.fn()
    installApi(makeJob({ applyMethod: 'email', applyUrl: null }), {
      'contacts:list': () => [makeContact()]
    })

    render(<JobDetail jobId={1} onCompose={onCompose} />)

    expect(
      await screen.findByRole('heading', { name: 'Frontend Developer' })
    ).toBeInTheDocument()
    expect(screen.getByText(/Build React apps/)).toBeInTheDocument()
    expect(screen.getAllByText(/hr@acme\.example/).length).toBeGreaterThan(0)

    const compose = screen.getByRole('button', { name: /compose application email/i })
    expect(compose).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: /open application link/i })
    ).not.toBeInTheDocument()

    await user.click(compose)
    expect(onCompose).toHaveBeenCalledTimes(1)
    expect(onCompose.mock.calls[0]?.[0]).toMatchObject({ id: 1 })
  })
})

describe('job detail external route', () => {
  test('opens the application link in the browser and hides the composer CTA', async () => {
    const user = userEvent.setup()
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)
    installApi(makeJob())

    render(<JobDetail jobId={1} />)
    await screen.findByRole('heading', { name: 'Frontend Developer' })

    expect(
      screen.queryByRole('button', { name: /compose application email/i })
    ).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /open application link/i }))

    expect(openSpy).toHaveBeenCalledTimes(1)
    expect(openSpy.mock.calls[0]?.[0]).toBe(
      'https://acme.wd1.myworkdayjobs.com/en-US/acme/job/123'
    )
    expect(openSpy.mock.calls[0]?.[1]).toBe('_blank')
  })

  test('marking applied asks for confirmation before creating the application', async () => {
    const user = userEvent.setup()
    const api = installApi(makeJob())

    render(<JobDetail jobId={1} />)
    await screen.findByRole('heading', { name: 'Frontend Developer' })

    await user.click(screen.getByRole('button', { name: /mark as applied/i }))
    expect(screen.getByText(/mark this job as applied/i)).toBeInTheDocument()
    expect(callsFor(api, 'applications:create')).toHaveLength(0)

    await user.click(screen.getByRole('button', { name: /confirm applied/i }))

    await waitFor(() =>
      expect(callsFor(api, 'applications:create')[0]?.payload).toEqual({
        jobId: 1,
        status: 'applied'
      })
    )
    expect(await screen.findByText('Applied')).toBeInTheDocument()
  })
})

describe('job detail walk-in and unknown routes', () => {
  test('walk-in shows offline instructions and a mark-applied option', async () => {
    installApi(makeJob({ applyMethod: 'walk_in', applyUrl: null }))

    render(<JobDetail jobId={1} />)
    await screen.findByRole('heading', { name: 'Frontend Developer' })

    expect(screen.getAllByText(/walk-in|offline/i).length).toBeGreaterThan(0)
    expect(
      screen.getByRole('button', { name: /mark as applied/i })
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: /compose application email/i })
    ).not.toBeInTheDocument()
  })

  test('unknown route offers both the composer and the external link', async () => {
    installApi(
      makeJob({
        applyMethod: 'unknown',
        applyUrl: null,
        url: 'https://acme.example/jobs/unknown-1'
      })
    )

    render(<JobDetail jobId={1} />)
    await screen.findByRole('heading', { name: 'Frontend Developer' })

    expect(
      screen.getByRole('button', { name: /compose application email/i })
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: /open application link/i })
    ).toBeInTheDocument()
  })
})

describe('job detail manual actions', () => {
  test('copy email button copies the contact and confirms', async () => {
    const user = userEvent.setup()
    const writeText = vi.fn(async () => undefined)
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText }
    })
    installApi(makeJob({ applyMethod: 'email', applyUrl: null }), {
      'contacts:list': () => [makeContact()]
    })

    render(<JobDetail jobId={1} />)
    await screen.findByRole('heading', { name: 'Frontend Developer' })

    await user.click(
      screen.getByRole('button', { name: /copy hr@acme\.example/i })
    )

    expect(writeText).toHaveBeenCalledWith('hr@acme.example')
    expect(await screen.findByText(/copied hr@acme\.example/i)).toBeInTheDocument()
  })

  test('find contacts button runs discovery and shows results', async () => {
    const user = userEvent.setup()
    const api = installApi(makeJob({ applyMethod: 'email', applyUrl: null }), {
      'contacts:list': () => [],
      'contacts:find': () => [makeContact()]
    })

    render(<JobDetail jobId={1} />)
    await screen.findByRole('heading', { name: 'Frontend Developer' })

    await user.click(screen.getByRole('button', { name: /find contacts/i }))

    await waitFor(() =>
      expect(callsFor(api, 'contacts:find')[0]?.payload).toEqual({ jobId: 1 })
    )
    expect((await screen.findAllByText(/hr@acme\.example/)).length).toBeGreaterThan(0)
  })

  test('save and hide call IPC; hide navigates back', async () => {
    const user = userEvent.setup()
    const onBack = vi.fn()
    const api = installApi(makeJob())

    render(<JobDetail jobId={1} onBack={onBack} />)
    await screen.findByRole('heading', { name: 'Frontend Developer' })

    await user.click(screen.getByRole('button', { name: /save job/i }))
    await waitFor(() =>
      expect(callsFor(api, 'jobs:save')[0]?.payload).toEqual({ id: 1, saved: true })
    )

    await user.click(screen.getByRole('button', { name: /hide job/i }))
    await waitFor(() =>
      expect(callsFor(api, 'jobs:hide')[0]?.payload).toEqual({ id: 1, hidden: true })
    )
    await waitFor(() => expect(onBack).toHaveBeenCalledTimes(1))
  })
})

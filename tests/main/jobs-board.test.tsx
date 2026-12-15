// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { Job, Resume } from '../../src/shared/ipc'
import Jobs from '../../src/renderer/pages/Jobs'
import { useJobsStore } from '../../src/renderer/stores/jobs'

type Payload = Record<string, unknown>

interface ApiHarness {
  calls: { channel: string; payload: Payload }[]
  invoke: ReturnType<typeof vi.fn>
}

function makeJob(overrides: Partial<Job> = {}): Job {
  return {
    id: 1,
    title: 'React Intern',
    company: 'Acme',
    companyDomain: 'acme.example',
    location: 'Ahmedabad',
    salaryText: '₹25,000/month',
    experienceText: 'Fresher',
    jobType: 'internship',
    applyMethod: 'email',
    applyUrl: null,
    url: 'https://acme.example/jobs/1',
    description: 'Build React apps.',
    postedAt: '2026-12-10T09:00:00.000Z',
    savedAt: null,
    hiddenAt: null,
    matchScore: 92,
    ...overrides
  }
}

function makeResume(overrides: Partial<Resume> = {}): Resume {
  return {
    id: 1,
    name: 'resumes/strong.pdf',
    filePath: 'C:\\resumes\\strong.pdf',
    isDefault: true,
    createdAt: '2026-12-14T00:00:00.000Z',
    ...overrides
  }
}

function installApi(
  overrides: Partial<Record<string, (payload: Payload) => unknown>> = {}
): ApiHarness {
  const calls: { channel: string; payload: Payload }[] = []

  const invoke = vi.fn(async (channel: string, payload: Payload) => {
    calls.push({ channel, payload })
    const override = overrides[channel]
    if (override) return override(payload)

    switch (channel) {
      case 'jobs:query':
        return []
      case 'jobs:save':
      case 'jobs:hide':
      case 'resumes:setDefault':
        return { ok: true }
      case 'resumes:list':
        return []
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
  useJobsStore.getState().reset()
})

describe('jobs board', () => {
  test('renders cards from mocked IPC with match, type, and apply-route badges', async () => {
    const jobs = [
      makeJob(),
      makeJob({
        id: 2,
        title: 'Kitchen Associate',
        company: 'Beta',
        location: 'Pune',
        jobType: 'job',
        applyMethod: 'walk_in',
        matchScore: null,
        url: 'https://beta.example/jobs/2'
      })
    ]
    installApi({ 'jobs:query': () => jobs })

    render(<Jobs />)

    expect(await screen.findByText('React Intern')).toBeInTheDocument()
    expect(screen.getByText(/Acme/)).toBeInTheDocument()
    expect(screen.getByText(/Ahmedabad/)).toBeInTheDocument()
    expect(screen.getAllByText('Internship').length).toBeGreaterThan(0)
    expect(screen.getByText('Apply by email')).toBeInTheDocument()
    expect(screen.getByText('92% match')).toBeInTheDocument()

    expect(screen.getByText('Kitchen Associate')).toBeInTheDocument()
    expect(screen.getByText('Walk-in')).toBeInTheDocument()
    // Null match renders the em dash placeholder.
    expect(screen.getAllByText('—').length).toBeGreaterThan(0)
  })

  test('min-match slider sends the minMatch filter', async () => {
    const api = installApi({ 'jobs:query': () => [makeJob()] })

    render(<Jobs />)
    await screen.findByText('React Intern')

    fireEvent.change(screen.getByLabelText(/min match/i), {
      target: { value: '70' }
    })

    await waitFor(() =>
      expect(
        callsFor(api, 'jobs:query').some(
          (call) =>
            typeof call.payload === 'object' &&
            (call.payload as Payload).minMatch === 70
        )
      ).toBe(true)
    )
  })

  test('typing in search sends the query filter after a short debounce', async () => {
    const user = userEvent.setup()
    const api = installApi({ 'jobs:query': () => [makeJob()] })

    render(<Jobs />)
    await screen.findByText('React Intern')

    await user.type(screen.getByLabelText(/search jobs/i), 'react')

    await waitFor(
      () =>
        expect(
          callsFor(api, 'jobs:query').some(
            (call) => (call.payload as Payload).query === 'react'
          )
        ).toBe(true),
      { timeout: 2000 }
    )
  })

  test('filtered-to-empty shows no-results state with clear filters', async () => {
    const user = userEvent.setup()
    installApi({
      'jobs:query': (payload) => (payload.query ? [] : [makeJob()])
    })

    render(<Jobs />)
    await screen.findByText('React Intern')

    await user.type(screen.getByLabelText(/search jobs/i), 'zzzz')
    expect(
      await screen.findByRole('heading', { name: /no jobs match these filters/i })
    ).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /clear filters/i }))
    expect(await screen.findByText('React Intern')).toBeInTheDocument()
  })

  test('empty board shows the add-a-source empty state', async () => {
    installApi()

    render(<Jobs />)

    expect(
      await screen.findByRole('heading', { name: 'No jobs yet — add a source' })
    ).toBeInTheDocument()
  })

  test('empty state action navigates to sources and / focuses search', async () => {
    const user = userEvent.setup()
    const onGoSources = vi.fn()
    installApi()

    render(<Jobs onGoSources={onGoSources} />)

    await user.click(await screen.findByRole('button', { name: /add a source/i }))
    expect(onGoSources).toHaveBeenCalledTimes(1)
  })

  test('pressing / focuses the job search box', async () => {
    installApi({ 'jobs:query': () => [makeJob()] })

    render(<Jobs />)
    await screen.findByText('React Intern')

    fireEvent.keyDown(document.body, { key: '/' })

    expect(screen.getByLabelText(/search jobs/i)).toHaveFocus()
  })

  test('save and hide buttons call IPC and update the board', async () => {
    const user = userEvent.setup()
    const api = installApi({ 'jobs:query': () => [makeJob()] })

    render(<Jobs />)
    await screen.findByText('React Intern')

    await user.click(screen.getByRole('button', { name: /save job/i }))
    await waitFor(() =>
      expect(callsFor(api, 'jobs:save')[0]?.payload).toEqual({ id: 1, saved: true })
    )
    expect(screen.getByRole('button', { name: /saved|unsave/i })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /hide job/i }))
    await waitFor(() =>
      expect(callsFor(api, 'jobs:hide')[0]?.payload).toEqual({ id: 1, hidden: true })
    )
    await waitFor(() => expect(screen.queryByText('React Intern')).not.toBeInTheDocument())
  })

  test('resume selector changes the default resume and reloads jobs', async () => {
    const resumes = [
      makeResume({ id: 1, name: 'strong.pdf', isDefault: true }),
      makeResume({
        id: 2,
        name: 'design.pdf',
        filePath: 'C:\\resumes\\design.pdf',
        isDefault: false
      })
    ]
    const api = installApi({
      'jobs:query': () => [makeJob()],
      'resumes:list': () => resumes
    })
    const user = userEvent.setup()

    render(<Jobs />)
    await screen.findByText('React Intern')

    await user.selectOptions(screen.getByLabelText(/match against/i), '2')

    await waitFor(() =>
      expect(callsFor(api, 'resumes:setDefault')[0]?.payload).toEqual({ id: 2 })
    )
    await waitFor(() => expect(callsFor(api, 'jobs:query').length).toBeGreaterThan(1))
  })
})

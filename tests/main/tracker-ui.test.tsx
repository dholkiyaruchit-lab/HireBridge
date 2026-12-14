// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { Application, EmailRecord, Job } from '../../src/shared/ipc'
import Tracker from '../../src/renderer/pages/Tracker'

type Payload = Record<string, unknown>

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
    applyUrl: 'https://acme.example/apply',
    url: 'https://acme.example/jobs/1',
    description: 'Build React apps.',
    postedAt: '2026-12-10T09:00:00.000Z',
    savedAt: null,
    hiddenAt: null,
    matchScore: 80,
    ...overrides
  }
}

function daysAgo(days: number): string {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString()
}

function makeApplication(overrides: Partial<Application> = {}): Application {
  return {
    id: 1,
    jobId: 1,
    status: 'applied',
    appliedAt: daysAgo(6),
    followUpAt: null,
    notes: '',
    ...overrides
  }
}

function makeEmail(overrides: Partial<EmailRecord> = {}): EmailRecord {
  return {
    id: 1,
    jobId: 1,
    toEmail: 'hr@acme.example',
    subject: 'Application for Frontend Developer',
    body: 'Dear team, please consider me.',
    status: 'sent',
    messageId: 'msg-1',
    sentAt: daysAgo(6),
    error: null,
    ...overrides
  }
}

function installApi(
  overrides: Partial<Record<string, (payload: Payload) => unknown>> = {}
) {
  const calls: { channel: string; payload: Payload }[] = []
  const invoke = vi.fn(async (channel: string, payload: Payload) => {
    calls.push({ channel, payload })
    const override = overrides[channel]
    if (override) return override(payload)
    switch (channel) {
      case 'applications:list':
        return [makeApplication()]
      case 'jobs:query':
        return [makeJob()]
      case 'emails:list':
        return [makeEmail()]
      case 'settings:get':
        return { value: payload.key === 'followup.days' ? '5' : null }
      case 'applications:update':
        return makeApplication({ status: 'interview' })
      default:
        throw new Error(`Unexpected IPC channel in test: ${channel}`)
    }
  })
  window.api = { invoke } as unknown as Window['api']
  return { calls, invoke }
}

beforeEach(() => {
  document.body.innerHTML = ''
})

describe('tracker board', () => {
  test('shows a manually applied external job with its status badge', async () => {
    installApi()

    render(<Tracker />)

    expect(await screen.findByText('Frontend Developer')).toBeInTheDocument()
    expect(screen.getByText(/Acme/)).toBeInTheDocument()
    expect(screen.getAllByText('Applied').length).toBeGreaterThan(0)
  })

  test('status select updates the application via IPC', async () => {
    const user = userEvent.setup()
    const api = installApi()

    render(<Tracker />)
    await screen.findByText('Frontend Developer')

    await user.selectOptions(
      screen.getByLabelText(/status for frontend developer/i),
      'interview'
    )

    await waitFor(() =>
      expect(
        api.calls.find((call) => call.channel === 'applications:update')?.payload
      ).toEqual({ id: 1, status: 'interview' })
    )
    expect((await screen.findAllByText('Interview')).length).toBeGreaterThan(0)
  })

  test('due follow-up CTA drafts a Re: email to the original recipient', async () => {
    const user = userEvent.setup()
    const onFollowUp = vi.fn()
    installApi()

    render(<Tracker onFollowUp={onFollowUp} />)
    await screen.findByText('Frontend Developer')

    await user.click(await screen.findByRole('button', { name: /follow up/i }))

    expect(onFollowUp).toHaveBeenCalledTimes(1)
    expect(onFollowUp).toHaveBeenCalledWith(
      expect.objectContaining({
        jobId: 1,
        to: 'hr@acme.example',
        subject: 'Re: Application for Frontend Developer'
      })
    )
  })

  test('empty tracker shows guidance instead of an error', async () => {
    installApi({
      'applications:list': () => [],
      'jobs:query': () => []
    })

    render(<Tracker />)

    expect(await screen.findByText(/no applications yet/i)).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})

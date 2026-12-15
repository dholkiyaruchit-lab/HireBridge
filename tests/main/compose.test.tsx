// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { Contact, Resume } from '../../src/shared/ipc'
import Compose from '../../src/renderer/pages/Compose'
import { useComposeStore } from '../../src/renderer/stores/compose'

type Payload = Record<string, unknown>

function makeContact(overrides: Partial<Contact> = {}): Contact {
  return {
    id: 1,
    jobId: 1,
    name: 'Hana Rao',
    email: 'hr@acme.example',
    role: 'Recruiter',
    source: 'jd',
    confidence: 0.95,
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

interface HarnessOptions {
  contacts?: Contact[]
  sendImpl?: () => unknown
  values?: Record<string, string>
}

function installApi(options: HarnessOptions = {}) {
  const contacts = options.contacts ?? [makeContact()]
  const calls: { channel: string; payload: Payload }[] = []

  const invoke = vi.fn(async (channel: string, payload: Payload) => {
    calls.push({ channel, payload })
    switch (channel) {
      case 'contacts:list':
        return contacts
      case 'resumes:list':
        return [makeResume()]
      case 'settings:get':
        return {
          value:
            options.values?.[String(payload.key)] ??
            (payload.key === 'email.templates' ? '[]' : null)
        }
      case 'settings:set':
        return { ok: true }
      case 'emails:generate':
        return {
          subject: 'Application for Frontend Developer',
          body: 'Dear hiring team,\n\nPlease consider my application.'
        }
      case 'emails:send':
        if (options.sendImpl) return options.sendImpl()
        return { emailId: 7, messageId: 'msg-123' }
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
  useComposeStore.getState().reset()
})

async function fillDraft(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText(/subject/i), 'Application for Frontend Developer')
  await user.type(screen.getByLabelText(/email body/i), 'Dear hiring team, please consider me.')
}

describe('email composer', () => {
  test('applies saved composer defaults and appends the signature to generated drafts', async () => {
    const user = userEvent.setup()
    const api = installApi({
      values: {
        'email.signature': 'Best regards, Ruchit',
        'composer.basis': 'jd',
        'composer.tone': 'friendly',
        'composer.length': 'short'
      }
    })

    render(<Compose jobId={1} />)
    expect(await screen.findByLabelText(/basis/i)).toHaveValue('jd')

    await user.click(screen.getByRole('button', { name: /generate email/i }))

    expect(await screen.findByLabelText(/email body/i)).toHaveValue(
      'Dear hiring team,\n\nPlease consider my application.\n\nBest regards, Ruchit'
    )
    await waitFor(() =>
      expect(callsFor(api.calls, 'emails:generate')[0]?.payload).toMatchObject({
        basis: 'jd',
        tone: 'friendly',
        length: 'short'
      })
    )
  })

  test('generate fills the editable subject and body', async () => {
    const user = userEvent.setup()
    const api = installApi()

    render(<Compose jobId={1} />)
    await user.click(await screen.findByRole('button', { name: /generate email/i }))

    expect(await screen.findByLabelText(/subject/i)).toHaveValue(
      'Application for Frontend Developer'
    )
    expect(screen.getByLabelText(/email body/i)).toHaveValue(
      'Dear hiring team,\n\nPlease consider my application.'
    )
    await waitFor(() =>
      expect(callsFor(api.calls, 'emails:generate')[0]?.payload).toMatchObject({
        jobId: 1,
        resumeId: 1,
        contactId: 1,
        basis: 'hybrid',
        tone: 'formal',
        length: 'standard'
      })
    )
  })

  test('send requires review confirmation, then shows the message ID', async () => {
    const user = userEvent.setup()
    const api = installApi()

    render(<Compose jobId={1} />)
    await screen.findByLabelText(/contact/i)
    await fillDraft(user)

    await user.click(screen.getByRole('button', { name: /send email/i }))
    expect(screen.getAllByText(/hr@acme\.example/).length).toBeGreaterThan(0)
    expect(screen.getByText(/Application for Frontend Developer/)).toBeInTheDocument()
    expect(callsFor(api.calls, 'emails:send')).toHaveLength(0)

    await user.click(screen.getByRole('button', { name: /confirm send/i }))

    await waitFor(() =>
      expect(callsFor(api.calls, 'emails:send')[0]?.payload).toMatchObject({
        to: 'hr@acme.example',
        subject: 'Application for Frontend Developer',
        jobId: 1,
        contactId: 1,
        resumeId: 1
      })
    )
    expect(
      await screen.findByText(/email sent.*msg-123/i)
    ).toBeInTheDocument()
  })

  test('missing contact disables send with an explanation and no alert error', async () => {
    installApi({ contacts: [] })

    render(<Compose jobId={1} />)

    const send = await screen.findByRole('button', { name: /send email/i })
    expect(send).toHaveProperty('disabled', true)
    expect(screen.getByText(/choose a contact/i)).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  test('failed send shows the actionable error', async () => {
    const user = userEvent.setup()
    installApi({
      sendImpl: () => {
        throw new Error(
          'Daily email cap reached (30 in the last 24 hours). Raise it in Settings (max 50) or try again tomorrow.'
        )
      }
    })

    render(<Compose jobId={1} />)
    await screen.findByLabelText(/contact/i)
    await fillDraft(user)
    await user.click(screen.getByRole('button', { name: /send email/i }))
    await user.click(screen.getByRole('button', { name: /confirm send/i }))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(/daily email cap reached/i)
    expect(alert).toHaveTextContent(/settings/i)
  })

  test('saving a template stores it in email.templates settings JSON', async () => {
    const user = userEvent.setup()
    const api = installApi()

    render(<Compose jobId={1} />)
    await screen.findByLabelText(/contact/i)
    await user.type(screen.getByLabelText(/subject/i), 'Hello')
    await user.type(screen.getByLabelText(/email body/i), 'Body text')
    await user.type(screen.getByLabelText(/template name/i), 'Fresher intro')
    await user.click(screen.getByRole('button', { name: /save as template/i }))

    await waitFor(() => {
      const call = callsFor(api.calls, 'settings:set').find(
        (entry) => entry.payload.key === 'email.templates'
      )
      expect(call).toBeDefined()
      const templates = JSON.parse(String(call?.payload.value))
      expect(templates).toEqual([
        { name: 'Fresher intro', subject: 'Hello', body: 'Body text' }
      ])
    })
  })
})

// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { Profile, Resume } from '../../src/shared/ipc'
import Settings from '../../src/renderer/pages/Settings'

type Payload = Record<string, unknown>

const PROFILE: Profile = {
  name: 'Ruchit Example',
  email: 'ruchi@example.com',
  phone: '+91 98765 43210',
  links: 'https://github.com/example',
  headline: 'Fresher frontend developer',
  summary: 'Recent graduate.'
}

function installApi(options: { detect?: unknown } = {}) {
  const calls: { channel: string; payload: Payload }[] = []
  const resumes: Resume[] = [
    {
      id: 1,
      name: 'strong.pdf',
      filePath: 'C:\\resumes\\strong.pdf',
      isDefault: true,
      createdAt: '2026-12-14T00:00:00.000Z'
    },
    {
      id: 2,
      name: 'design.pdf',
      filePath: 'C:\\resumes\\design.pdf',
      isDefault: false,
      createdAt: '2026-12-13T00:00:00.000Z'
    }
  ]
  const settings = new Map<string, string>([
    ['email.user', 'me@gmail.com'],
    ['ai.provider', 'openai'],
    ['ai.model', 'gpt-4o-mini'],
    ['email.dailyCap', '30'],
    ['followup.days', '5'],
    ['source.dailyCap', '50']
  ])
  let profile = { ...PROFILE }

  const invoke = vi.fn(async (channel: string, payload: Payload) => {
    calls.push({ channel, payload })
    switch (channel) {
      case 'profile:get':
        return profile
      case 'profile:set':
        profile = { ...profile, ...(payload as Partial<Profile>) }
        return profile
      case 'settings:get':
        return { value: settings.get(String(payload.key)) ?? null }
      case 'settings:set':
        settings.set(String(payload.key), String(payload.value))
        return { ok: true }
      case 'secrets:has':
        return { has: false }
      case 'secrets:set':
        return { ok: true }
      case 'wizard:gmailTest':
        return { ok: true, message: 'Gmail connection works.' }
      case 'ai:test':
        return { ok: true, message: 'openai connection works.' }
      case 'ai:detectOpencode':
        return (
          options.detect ?? {
            detected: false,
            baseUrl: 'http://127.0.0.1:4096',
            model: null,
            message: 'not running'
          }
        )
      case 'resumes:list':
        return resumes
      case 'resumes:import':
        return {
          id: 3,
          name: 'new.pdf',
          filePath: 'C:\\resumes\\new.pdf',
          isDefault: false,
          createdAt: '2026-12-15T00:00:00.000Z'
        }
      case 'resumes:setDefault':
      case 'resumes:remove':
        return { ok: true }
      default:
        throw new Error(`Unexpected IPC channel in test: ${channel}`)
    }
  })

  window.api = { invoke } as unknown as Window['api']
  return { calls, settings, invoke }
}

function callsFor(calls: { channel: string; payload: Payload }[], channel: string) {
  return calls.filter((call) => call.channel === channel)
}

beforeEach(() => {
  document.body.innerHTML = ''
})

describe('settings page', () => {
  test('detected OpenCode is offered and fills provider/model/base URL', async () => {
    installApi({
      detect: {
        detected: true,
        baseUrl: 'http://127.0.0.1:4096',
        model: 'openai/gpt-test',
        message: 'OpenCode server detected.'
      }
    })

    render(<Settings />)

    expect(
      await screen.findByText(/opencode detected/i)
    ).toBeInTheDocument()

    const user = userEvent.setup()
    await user.click(
      screen.getByRole('button', { name: /use detected opencode/i })
    )

    expect(screen.getByLabelText(/ai provider/i)).toHaveValue('opencode')
    expect(screen.getByLabelText(/model/i)).toHaveValue('openai/gpt-test')
  })

  test('loads and saves the profile', async () => {
    const user = userEvent.setup()
    const api = installApi()

    render(<Settings />)

    const nameInput = await screen.findByLabelText(/full name/i)
    expect(nameInput).toHaveValue('Ruchit Example')

    await user.clear(nameInput)
    await user.type(nameInput, 'Ruchit Updated')
    await user.click(screen.getByRole('button', { name: /save profile/i }))

    await waitFor(() =>
      expect(callsFor(api.calls, 'profile:set')[0]?.payload).toMatchObject({
        name: 'Ruchit Updated'
      })
    )
    expect(await screen.findByText(/profile saved/i)).toBeInTheDocument()
  })

  test('tests Gmail and saves Gmail settings', async () => {
    const user = userEvent.setup()
    const api = installApi()

    render(<Settings />)
    const gmailInput = await screen.findByLabelText(/gmail address/i)
    expect(gmailInput).toHaveValue('me@gmail.com')

    await user.type(screen.getByLabelText(/app password/i), 'abcd efgh ijkl mnop')
    await user.click(screen.getByRole('button', { name: /test connection/i }))
    expect(await screen.findByText(/gmail connection works/i)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /save gmail/i }))
    await waitFor(() => {
      expect(
        callsFor(api.calls, 'settings:set').some(
          (call) =>
            call.payload.key === 'email.user' && call.payload.value === 'me@gmail.com'
        )
      ).toBe(true)
      expect(
        callsFor(api.calls, 'secrets:set').some(
          (call) => call.payload.key === 'gmail.appPassword'
        )
      ).toBe(true)
    })
  })

  test('tests the AI provider and saves AI settings', async () => {
    const user = userEvent.setup()
    const api = installApi()

    render(<Settings />)
    expect(await screen.findByLabelText(/model/i)).toHaveValue('gpt-4o-mini')

    await user.click(screen.getByRole('button', { name: /test ai/i }))
    await waitFor(() =>
      expect(callsFor(api.calls, 'ai:test')[0]?.payload).toEqual({
        provider: 'openai',
        model: 'gpt-4o-mini'
      })
    )
    expect(await screen.findByText(/openai connection works/i)).toBeInTheDocument()

    await user.type(screen.getByLabelText(/ai api key/i), 'sk-test-key')
    await user.click(screen.getByRole('button', { name: /save ai settings/i }))
    await waitFor(() =>
      expect(
        callsFor(api.calls, 'secrets:set').some(
          (call) =>
            call.payload.key === 'ai.apiKey' && call.payload.value === 'sk-test-key'
        )
      ).toBe(true)
    )
  })

  test('resume manager lists resumes, imports, and sets the default', async () => {
    const user = userEvent.setup()
    const api = installApi()

    render(<Settings />)

    expect(await screen.findByText('strong.pdf')).toBeInTheDocument()
    expect(screen.getByText('design.pdf')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /set design\.pdf as default/i }))
    await waitFor(() =>
      expect(callsFor(api.calls, 'resumes:setDefault')[0]?.payload).toEqual({ id: 2 })
    )

    await user.click(screen.getByRole('button', { name: /import resume/i }))
    await waitFor(() =>
      expect(callsFor(api.calls, 'resumes:import')).toHaveLength(1)
    )
  })

  test('saves email signature and composer defaults', async () => {
    const user = userEvent.setup()
    const api = installApi()

    render(<Settings />)
    await screen.findByLabelText(/full name/i)

    await user.type(screen.getByLabelText(/email signature/i), 'Best regards, Ruchit')
    await user.selectOptions(screen.getByLabelText(/default basis/i), 'jd')
    await user.click(screen.getByRole('button', { name: /save email preferences/i }))

    await waitFor(() => {
      expect(
        callsFor(api.calls, 'settings:set').some(
          (call) =>
            call.payload.key === 'email.signature' &&
            call.payload.value === 'Best regards, Ruchit'
        )
      ).toBe(true)
      expect(
        callsFor(api.calls, 'settings:set').some(
          (call) => call.payload.key === 'composer.basis' && call.payload.value === 'jd'
        )
      ).toBe(true)
    })
    expect(await screen.findByText(/email preferences saved/i)).toBeInTheDocument()
  })

  test('invalid profile email is rejected with a validation message', async () => {
    const user = userEvent.setup()
    const api = installApi()

    render(<Settings />)
    const emailInput = await screen.findByLabelText(/^email$/i)
    await user.clear(emailInput)
    await user.type(emailInput, 'not-an-email')
    await user.click(screen.getByRole('button', { name: /save profile/i }))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(/valid email/i)
    expect(callsFor(api.calls, 'profile:set')).toHaveLength(0)
  })

  test('saves daily caps and follow-up window', async () => {
    const user = userEvent.setup()
    const api = installApi()

    render(<Settings />)
    const capInput = await screen.findByLabelText(/daily email cap/i)
    expect(capInput).toHaveValue(30)

    await user.clear(capInput)
    await user.type(capInput, '20')
    await user.click(screen.getByRole('button', { name: /save limits/i }))

    await waitFor(() =>
      expect(
        callsFor(api.calls, 'settings:set').some(
          (call) => call.payload.key === 'email.dailyCap' && call.payload.value === '20'
        )
      ).toBe(true)
    )
  })
})

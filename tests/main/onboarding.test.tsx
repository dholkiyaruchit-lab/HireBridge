// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import Onboarding from '../../src/renderer/pages/Onboarding'
import { useWizardStore } from '../../src/renderer/stores/wizard'

type Payload = Record<string, unknown>

interface ApiHarness {
  calls: { channel: string; payload: Payload }[]
  settings: Map<string, string>
  invoke: ReturnType<typeof vi.fn>
}

function installApi(
  overrides: Partial<Record<string, (payload: Payload) => unknown>> = {}
): ApiHarness {
  const settings = new Map<string, string>()
  const calls: { channel: string; payload: Payload }[] = []

  const invoke = vi.fn(async (channel: string, payload: Payload) => {
    calls.push({ channel, payload })
    const override = overrides[channel]
    if (override) return override(payload)

    switch (channel) {
      case 'settings:get':
        return { value: settings.get(String(payload.key)) ?? null }
      case 'settings:set':
        settings.set(String(payload.key), String(payload.value))
        return { ok: true }
      case 'secrets:set':
        return { ok: true }
      case 'resumes:import':
        return {
          id: 1,
          name: 'Jane Resume.pdf',
          filePath: 'C:\\resumes\\jane.pdf',
          isDefault: true,
          createdAt: '2026-12-14T00:00:00.000Z'
        }
      case 'wizard:gmailTest':
        return { ok: true, message: 'Gmail connection works.' }
      default:
        throw new Error(`Unexpected IPC channel in test: ${channel}`)
    }
  })

  window.api = { invoke } as unknown as Window['api']
  return { calls, settings, invoke }
}

async function skipResumeAndAi(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: /skip for now/i }))
  await screen.findByRole('heading', { name: /add an ai key/i })
  await user.click(screen.getByRole('button', { name: /skip for now/i }))
  await screen.findByRole('heading', { name: /connect gmail/i })
}

beforeEach(() => {
  document.body.innerHTML = ''
  useWizardStore.setState({
    step: 0,
    ready: false,
    finished: false,
    completedSteps: []
  })
})

describe('first-run wizard', () => {
  test('skipping the AI key moves on to the Gmail step', async () => {
    const user = userEvent.setup()
    installApi()
    render(<Onboarding />)

    await skipResumeAndAi(user)

    expect(screen.getByRole('heading', { name: /connect gmail/i })).toBeInTheDocument()
    expect(screen.getAllByText(/app password/i).length).toBeGreaterThan(0)
    expect(screen.getByText(/2-step verification/i)).toBeInTheDocument()
  })

  test('a failed Gmail test shows an actionable message and allows retry', async () => {
    const user = userEvent.setup()
    let attempts = 0
    installApi({
      'wizard:gmailTest': () => {
        attempts += 1
        return attempts === 1
          ? {
              ok: false,
              message:
                'Google rejected the App Password. Generate a new 16-character App Password and paste it again.'
            }
          : { ok: true, message: 'Gmail connection works.' }
      }
    })
    render(<Onboarding />)
    await skipResumeAndAi(user)

    await user.type(screen.getByLabelText(/gmail address/i), 'jane@gmail.com')
    await user.type(screen.getByLabelText(/app password/i), 'abcd efgh ijkl mnop')
    await user.click(screen.getByRole('button', { name: /test connection/i }))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(/rejected the app password/i)
    expect(alert).toHaveTextContent(/16-character/i)

    await user.click(screen.getByRole('button', { name: /test connection|try again/i }))
    expect(await screen.findByRole('status')).toHaveTextContent(/connection works/i)
  })

  test('skipping every step still completes setup and shows the checklist', async () => {
    const user = userEvent.setup()
    const api = installApi()
    render(<Onboarding />)

    await skipResumeAndAi(user)
    await user.click(screen.getByRole('button', { name: /skip for now/i }))

    expect(await screen.findByText(/setup checklist/i)).toBeInTheDocument()
    await waitFor(() => expect(api.settings.get('wizard.completed')).toBe('true'))
    expect(api.calls.some((call) => call.channel === 'settings:set')).toBe(true)
  })

  test('resumes from the first unfinished step saved in settings', async () => {
    installApi()
    window.api.invoke = vi.fn(async (channel: string, payload: Payload) => {
      if (channel === 'settings:get' && payload.key === 'wizard.completedSteps') {
        return { value: 'resume,ai' }
      }
      if (channel === 'settings:get' && payload.key === 'wizard.completed') {
        return { value: null }
      }
      if (channel === 'settings:get') return { value: null }
      return { ok: true }
    }) as unknown as Window['api']['invoke']

    render(<Onboarding />)

    expect(await screen.findByRole('heading', { name: /connect gmail/i })).toBeInTheDocument()
  })
})

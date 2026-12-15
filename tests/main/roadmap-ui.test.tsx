// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { Job, Resume } from '../../src/shared/ipc'
import Roadmap from '../../src/renderer/pages/Roadmap'

type Payload = Record<string, unknown>

const ROADMAP = {
  title: 'Frontend Developer Roadmap',
  stages: [
    {
      name: 'Foundations',
      topics: [
        { skill: 'HTML & CSS', action: 'Build a semantic landing page.', practice: 'Recreate a blog card layout.' },
        { skill: 'Git basics', action: 'Create a repo and push your first commit.', practice: 'Branch and merge a feature.' }
      ]
    },
    {
      name: 'Core skills',
      topics: [
        { skill: 'React', action: 'Build a task board with state.', practice: 'Add filters and local storage.' }
      ]
    }
  ]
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

function installApi(options: { hasKey?: boolean; detect?: unknown } = {}) {
  const calls: { channel: string; payload: Payload }[] = []
  const settings = new Map<string, string>([['ai.provider', 'openai']])

  const invoke = vi.fn(async (channel: string, payload: Payload) => {
    calls.push({ channel, payload })
    switch (channel) {
      case 'resumes:list':
        return [makeResume()]
      case 'jobs:query':
        return [] satisfies Job[]
      case 'settings:get':
        return { value: settings.get(String(payload.key)) ?? null }
      case 'settings:set':
        settings.set(String(payload.key), String(payload.value))
        return { ok: true }
      case 'secrets:has':
        return { has: options.hasKey ?? true }
      case 'ai:detectOpencode':
        return (
          options.detect ?? {
            detected: false,
            baseUrl: 'http://127.0.0.1:4096',
            model: null,
            message: 'not running'
          }
        )
      case 'ai:roadmap':
        return ROADMAP
      default:
        throw new Error(`Unexpected IPC channel in test: ${channel}`)
    }
  })

  window.api = { invoke } as unknown as Window['api']
  return { calls, settings, invoke }
}

beforeEach(() => {
  document.body.innerHTML = ''
})

describe('roadmap page', () => {
  test('detected local OpenCode enables generation without an API key', async () => {
    installApi({
      hasKey: false,
      detect: {
        detected: true,
        baseUrl: 'http://127.0.0.1:4096',
        model: 'openai/gpt-test',
        message: 'OpenCode server detected.'
      }
    })

    render(<Roadmap />)

    expect(await screen.findByText(/opencode detected locally/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /generate roadmap/i })).not.toHaveProperty(
      'disabled',
      true
    )
    expect(
      screen.queryByText(/add an ai key \(or a local provider/i)
    ).not.toBeInTheDocument()
  })

  test('role-goal mode generates a roadmap without any JD', async () => {
    const user = userEvent.setup()
    const api = installApi()

    render(<Roadmap />)
    await user.click(screen.getByLabelText(/role goal/i))
    await user.type(screen.getByLabelText(/target role/i), 'Backend Developer')
    await user.click(screen.getByRole('button', { name: /generate roadmap/i }))

    expect(await screen.findByText('Frontend Developer Roadmap')).toBeInTheDocument()
    await waitFor(() =>
      expect(
        api.calls.find((call) => call.channel === 'ai:roadmap')?.payload
      ).toMatchObject({ jobTitle: 'Backend Developer' })
    )
  })

  test('generates staged topics and persists checkbox progress', async () => {
    const user = userEvent.setup()
    const api = installApi()

    render(<Roadmap />)
    await user.type(screen.getByLabelText(/job description/i), 'Frontend role with React and Git')
    await user.click(screen.getByRole('button', { name: /generate roadmap/i }))

    expect(await screen.findByText('Frontend Developer Roadmap')).toBeInTheDocument()
    expect(screen.getByText(/Foundations/)).toBeInTheDocument()
    expect(screen.getByText(/Core skills/)).toBeInTheDocument()
    expect(screen.getByText(/0\/3 topics done \(0%\)/)).toBeInTheDocument()

    await user.click(screen.getByLabelText(/git basics/i))

    expect(await screen.findByText(/1\/3 topics done \(33%\)/)).toBeInTheDocument()
    await waitFor(() => {
      const call = api.calls.find(
        (entry) =>
          entry.channel === 'settings:set' && entry.payload.key === 'roadmap.state.v1'
      )
      expect(call).toBeDefined()
      const saved = JSON.parse(String(call?.payload.value)) as { checked: string[] }
      expect(saved.checked).toHaveLength(1)
    })
  })
})

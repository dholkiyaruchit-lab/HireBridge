import { describe, expect, test } from 'vitest'
import { AIError, type AIProvider, type ChatMessage, type ChatOptions } from '../../src/main/ai/types'
import { generateEmail } from '../../src/main/emails/generator'

class FakeProvider implements AIProvider {
  readonly id = 'fake'
  calls: Array<{ messages: ChatMessage[]; options?: ChatOptions }> = []

  constructor(private readonly response: string) {}

  async chat(messages: ChatMessage[], options?: ChatOptions): Promise<string> {
    this.calls.push({ messages, options })
    return this.response
  }
}

const BASE_INPUT = {
  jdText: 'React Developer at Acme. Build dashboards with React and TypeScript.',
  resumeText: 'B.Tech graduate. Built a React dashboard project with TypeScript.',
  jobTitle: 'React Developer',
  company: 'Acme',
  profile: {
    name: 'Ruchit Example',
    email: 'ruchi@example.com',
    phone: '+91 98765 43210',
    links: 'https://github.com/example',
    headline: 'Fresher frontend developer',
    summary: 'Recent graduate interested in frontend roles.'
  }
}

const DRAFT_JSON = JSON.stringify({
  subject: 'Application for React Developer role',
  body: 'Dear Acme team,\n\nI am a fresher frontend developer. Please consider my application; my resume is attached.'
})

function promptText(provider: FakeProvider): string {
  return (provider.calls[0]?.messages ?? []).map((message) => message.content).join('\n')
}

describe('generateEmail', () => {
  test('parses a plain JSON draft and sends a fresher-safe prompt', async () => {
    const provider = new FakeProvider(DRAFT_JSON)

    const draft = await generateEmail({
      provider,
      ...BASE_INPUT,
      basis: 'hybrid',
      tone: 'formal',
      length: 'standard'
    })

    expect(draft).toEqual({
      subject: 'Application for React Developer role',
      body: expect.stringContaining('my resume is attached')
    })
    expect(provider.calls).toHaveLength(1)
    expect(provider.calls[0]?.options).toMatchObject({ json: true })

    const prompt = promptText(provider)
    expect(prompt).toContain('React Developer')
    expect(prompt).toContain('Acme')
    expect(prompt).toMatch(/hybrid/i)
    expect(prompt).toMatch(/never fabricate/i)
    expect(prompt).toMatch(/education.*projects.*internships.*certifications/is)
    expect(prompt).toMatch(/resume is attached/i)
    expect(prompt).toMatch(/formal/i)
    expect(prompt).toContain('Ruchit Example')
    expect(prompt).toContain('React dashboard project')
  })

  test('parses fenced JSON output', async () => {
    const provider = new FakeProvider('```json\n' + DRAFT_JSON + '\n```')

    const draft = await generateEmail({
      provider,
      ...BASE_INPUT,
      basis: 'jd',
      tone: 'friendly',
      length: 'short'
    })

    expect(draft.subject).toBe('Application for React Developer role')
    const prompt = promptText(provider)
    expect(prompt).toMatch(/jd-match|matching the job description/i)
    expect(prompt).toMatch(/friendly/i)
    expect(prompt).toMatch(/\bshort\b/i)
  })

  test('resume basis instructs highlighting the resume', async () => {
    const provider = new FakeProvider(DRAFT_JSON)

    await generateEmail({ provider, ...BASE_INPUT, basis: 'resume' })

    expect(promptText(provider)).toMatch(/resume-highlight|highlighting the candidate/i)
  })

  test('non-JSON output fails with AIError bad_response', async () => {
    const provider = new FakeProvider('Dear hiring team, here is your email...')

    await expect(generateEmail({ provider, ...BASE_INPUT })).rejects.toMatchObject({
      code: 'bad_response'
    })
    await expect(generateEmail({ provider, ...BASE_INPUT })).rejects.toBeInstanceOf(AIError)
  })

  test('JSON missing subject or body fails with bad_response', async () => {
    const provider = new FakeProvider(JSON.stringify({ subject: 'Only a subject' }))

    await expect(generateEmail({ provider, ...BASE_INPUT })).rejects.toMatchObject({
      code: 'bad_response'
    })
  })
})

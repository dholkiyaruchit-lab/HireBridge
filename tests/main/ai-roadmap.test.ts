import { describe, expect, test } from 'vitest'
import { AIError, type AIProvider, type ChatMessage, type ChatOptions } from '../../src/main/ai/types'
import { suggestRoadmap } from '../../src/main/ai/roadmap'

class FakeProvider implements AIProvider {
  readonly id = 'fake'
  calls: Array<{ messages: ChatMessage[]; options?: ChatOptions }> = []

  constructor(private readonly response: string) {}

  async chat(messages: ChatMessage[], options?: ChatOptions): Promise<string> {
    this.calls.push({ messages, options })
    return this.response
  }
}

const ROADMAP_JSON = JSON.stringify({
  title: 'Frontend Developer Roadmap',
  stages: [
    {
      name: 'Foundations',
      topics: [
        { skill: 'HTML & CSS', action: 'Build a semantic landing page.', practice: 'Recreate a blog card layout.' },
        { skill: 'Git basics', action: 'Create a repo and push your first commit.', practice: 'Branch and merge a small feature.' }
      ]
    },
    {
      name: 'Core skills',
      topics: [
        { skill: 'React', action: 'Build a task board with state.', practice: 'Add filters and local storage.' }
      ]
    },
    {
      name: 'Job-ready practice',
      topics: [
        { skill: 'Portfolio project', action: 'Ship a deployed dashboard.', practice: 'Write a README with screenshots.' }
      ]
    }
  ]
})

const BASE_INPUT = {
  jobTitle: 'Frontend Developer',
  jdText: 'Frontend role with React, TypeScript, Git, and Docker.',
  resumeText: 'Built a React dashboard. Skills: React, TypeScript.',
  missingKeywords: ['docker', 'git']
}

describe('suggestRoadmap', () => {
  test('parses a staged roadmap and sends a fresher-safe prompt', async () => {
    const provider = new FakeProvider(ROADMAP_JSON)

    const roadmap = await suggestRoadmap({ provider, ...BASE_INPUT })

    expect(roadmap.title).toBe('Frontend Developer Roadmap')
    expect(roadmap.stages.map((stage) => stage.name)).toEqual([
      'Foundations',
      'Core skills',
      'Job-ready practice'
    ])
    expect(roadmap.stages[0]?.topics).toHaveLength(2)
    expect(provider.calls[0]?.options).toMatchObject({ json: true })

    const prompt = (provider.calls[0]?.messages ?? [])
      .map((message) => message.content)
      .join('\n')
    expect(prompt).toMatch(/Foundations/)
    expect(prompt).toMatch(/Core skills/)
    expect(prompt).toMatch(/Job-ready practice/)
    expect(prompt).toMatch(/no fabricated experience/i)
    expect(prompt).toContain('docker')
  })

  test('parses fenced output', async () => {
    const provider = new FakeProvider('```json\n' + ROADMAP_JSON + '\n```')

    const roadmap = await suggestRoadmap({ provider, ...BASE_INPUT })

    expect(roadmap.stages).toHaveLength(3)
  })

  test('works from a role title alone, without a job description', async () => {
    const provider = new FakeProvider(ROADMAP_JSON)

    const roadmap = await suggestRoadmap({
      provider,
      jobTitle: 'Backend Developer',
      jdText: '',
      resumeText: BASE_INPUT.resumeText,
      missingKeywords: ['docker']
    })

    expect(roadmap.stages).toHaveLength(3)
    const prompt = (provider.calls[0]?.messages ?? [])
      .map((message) => message.content)
      .join('\n')
    expect(prompt).toContain('Backend Developer')
    expect(prompt).toMatch(/no job description/i)
  })

  test('requires a JD or a target role', async () => {
    const provider = new FakeProvider(ROADMAP_JSON)

    await expect(
      suggestRoadmap({
        provider,
        jobTitle: '',
        jdText: ' ',
        resumeText: BASE_INPUT.resumeText
      })
    ).rejects.toThrow(/job description|target role/i)
  })

  test('invalid JSON fails with AIError bad_response', async () => {
    const provider = new FakeProvider('learn these topics in order...')

    await expect(suggestRoadmap({ provider, ...BASE_INPUT })).rejects.toMatchObject({
      code: 'bad_response'
    })
    await expect(suggestRoadmap({ provider, ...BASE_INPUT })).rejects.toBeInstanceOf(AIError)
  })

  test('empty stages fail with bad_response', async () => {
    const provider = new FakeProvider(JSON.stringify({ title: 'Empty', stages: [] }))

    await expect(suggestRoadmap({ provider, ...BASE_INPUT })).rejects.toMatchObject({
      code: 'bad_response'
    })
  })
})

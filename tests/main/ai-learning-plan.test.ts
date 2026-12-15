import { describe, expect, test } from 'vitest'
import { AIError, type AIProvider, type ChatMessage, type ChatOptions } from '../../src/main/ai/types'
import { suggestLearningPlan } from '../../src/main/ai/learningPlan'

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
  jobTitle: 'Frontend Developer',
  jdText: 'Frontend role with React, Docker, and GraphQL.',
  resumeText: 'Built React dashboards. Skills: React, TypeScript, Git.',
  missingKeywords: ['docker', 'graphql']
}

const PLAN_JSON = JSON.stringify({
  steps: [
    {
      skill: 'Docker',
      action: 'Containerize your dashboard with a Dockerfile and docker-compose.',
      practice: 'Run the container locally and document the commands in the README.'
    },
    {
      skill: 'GraphQL',
      action: 'Rebuild one dashboard widget against a public GraphQL API.',
      practice: 'Replace one REST call with a GraphQL query and compare caching.'
    }
  ]
})

describe('suggestLearningPlan', () => {
  test('parses JSON steps and sends a no-fabrication prompt', async () => {
    const provider = new FakeProvider(PLAN_JSON)

    const steps = await suggestLearningPlan({ provider, ...BASE_INPUT })

    expect(steps).toHaveLength(2)
    expect(steps[0]).toMatchObject({ skill: 'Docker' })
    expect(provider.calls[0]?.options).toMatchObject({ json: true })

    const prompt = (provider.calls[0]?.messages ?? [])
      .map((message) => message.content)
      .join('\n')
    expect(prompt).toContain('docker')
    expect(prompt).toContain('graphql')
    expect(prompt).toMatch(/no fabricated experience/i)
    expect(prompt).toMatch(/fresher/i)
  })

  test('parses fenced output and caps steps at six', async () => {
    const many = {
      steps: Array.from({ length: 8 }, (_, index) => ({
        skill: `Skill ${index}`,
        action: 'Do a small practice task.',
        practice: 'Build a tiny demo.'
      }))
    }
    const provider = new FakeProvider('```json\n' + JSON.stringify(many) + '\n```')

    const steps = await suggestLearningPlan({ provider, ...BASE_INPUT })

    expect(steps).toHaveLength(6)
  })

  test('invalid JSON fails with AIError bad_response', async () => {
    const provider = new FakeProvider('Here is a plan: first learn Docker...')

    await expect(suggestLearningPlan({ provider, ...BASE_INPUT })).rejects.toMatchObject({
      code: 'bad_response'
    })
    await expect(suggestLearningPlan({ provider, ...BASE_INPUT })).rejects.toBeInstanceOf(
      AIError
    )
  })
})

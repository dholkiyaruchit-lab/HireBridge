// @vitest-environment jsdom
import { createElement } from 'react'
import { render, screen } from '@testing-library/react'
import { afterEach, describe, expect, test } from 'vitest'
import { AIError, type AIProvider, type ChatMessage, type ChatOptions } from '../../src/main/ai/types'
import {
  listProjectIdeas,
  saveProjectIdeas
} from '../../src/main/db/repositories/projects'
import { openDatabase } from '../../src/main/db/database'
import { importResume } from '../../src/main/db/repositories/resumes'
import { suggestProjects } from '../../src/main/projects/suggest'
import { insertNormalizedJobs, normalizeJob } from '../../src/main/sources/normalize'
import ProjectIdeas from '../../src/renderer/components/ProjectIdeas'
import type { ProjectIdea } from '../../src/shared/ipc'

class FakeProvider implements AIProvider {
  readonly id = 'fake'
  calls: Array<{ messages: ChatMessage[]; options?: ChatOptions }> = []

  constructor(private readonly response: string) {}

  async chat(messages: ChatMessage[], options?: ChatOptions): Promise<string> {
    this.calls.push({ messages, options })
    return this.response
  }
}

const IDEA: ProjectIdea = {
  title: 'Task Board App',
  summary: 'A small Kanban board for student projects.',
  stack: ['React', 'TypeScript'],
  features: ['Drag cards between columns', 'Local storage persistence'],
  resumeBullets: ['Built a Kanban board with React and local storage persistence.']
}

const BASE_INPUT = {
  jobTitle: 'Frontend Developer',
  jdText: 'Frontend Developer role building React apps with TypeScript and Git.',
  resumeText: 'B.Tech graduate. Built a React dashboard. Skills: React, TypeScript, Git.'
}

let database: ReturnType<typeof openDatabase> | undefined

afterEach(() => {
  database?.close()
  database = undefined
})

describe('suggestProjects', () => {
  test('parses JSON ideas and sends a fresher-safe prompt', async () => {
    const provider = new FakeProvider(JSON.stringify([IDEA]))

    const ideas = await suggestProjects({ provider, ...BASE_INPUT })

    expect(ideas).toEqual([IDEA])
    expect(provider.calls[0]?.options).toMatchObject({ json: true })
    const prompt = (provider.calls[0]?.messages ?? [])
      .map((message) => message.content)
      .join('\n')
    expect(prompt).toContain('Frontend Developer')
    expect(prompt).toMatch(/fresher-scale/i)
    expect(prompt).toMatch(/no fabricated experience/i)
    expect(prompt).toContain('React dashboard')
  })

  test('parses fenced, wrapped output and caps at three ideas', async () => {
    const many = [IDEA, IDEA, IDEA, IDEA]
    const provider = new FakeProvider(
      '```json\n' + JSON.stringify({ ideas: many }) + '\n```'
    )

    const ideas = await suggestProjects({ provider, ...BASE_INPUT })

    expect(ideas).toHaveLength(3)
  })

  test('invalid JSON fails with AIError bad_response', async () => {
    const provider = new FakeProvider('Here are some project ideas for you!')

    await expect(suggestProjects({ provider, ...BASE_INPUT })).rejects.toMatchObject({
      code: 'bad_response'
    })
    await expect(suggestProjects({ provider, ...BASE_INPUT })).rejects.toBeInstanceOf(
      AIError
    )
  })

  test('empty idea list fails with bad_response', async () => {
    const provider = new FakeProvider('[]')

    await expect(suggestProjects({ provider, ...BASE_INPUT })).rejects.toMatchObject({
      code: 'bad_response'
    })
  })
})

describe('project ideas repository', () => {
  test('saves and lists ideas per job, newest batch first', () => {
    database = openDatabase(':memory:')
    const db = database
    const resume = importResume(db, {
      name: 'strong',
      filePath: 'strong.pdf',
      text: 'React developer resume.'
    })
    const job = normalizeJob(
      {
        title: 'Frontend Developer',
        company: 'Acme',
        url: 'https://acme.example/jobs/1',
        description: 'React role.'
      },
      'test'
    )
    insertNormalizedJobs(db, 'test', [job])
    const jobId = (
      db.prepare('SELECT id FROM jobs WHERE url = ?').get(job.url) as { id: number }
    ).id

    const saved = saveProjectIdeas(db, jobId, [IDEA], resume.id)
    expect(saved).toHaveLength(1)
    expect(saved[0]).toMatchObject({ id: expect.any(Number), title: 'Task Board App' })
    expect(saved[0]?.stack).toEqual(['React', 'TypeScript'])

    const second = saveProjectIdeas(db, jobId, [
      { ...IDEA, title: 'Second Project' }
    ])
    expect(second[0]?.title).toBe('Second Project')

    const listed = listProjectIdeas(db, jobId)
    expect(listed.map((idea) => idea.title)).toEqual([
      'Second Project',
      'Task Board App'
    ])
    expect(listed[1]).toMatchObject({
      summary: IDEA.summary,
      features: IDEA.features,
      resumeBullets: IDEA.resumeBullets
    })

    expect(() => saveProjectIdeas(db, 999, [IDEA])).toThrow(/job not found/i)
  })
})

describe('ProjectIdeas panel', () => {
  test('renders an idea with stack, features, and resume bullets', () => {
    render(createElement(ProjectIdeas, { ideas: [IDEA] }))

    expect(screen.getByText('Task Board App')).toBeInTheDocument()
    expect(screen.getByText('A small Kanban board for student projects.')).toBeInTheDocument()
    expect(screen.getByText('React')).toBeInTheDocument()
    expect(screen.getByText('Drag cards between columns')).toBeInTheDocument()
    expect(
      screen.getByText('Built a Kanban board with React and local storage persistence.')
    ).toBeInTheDocument()
  })
})

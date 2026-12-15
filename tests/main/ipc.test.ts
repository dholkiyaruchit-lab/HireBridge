import { join } from 'node:path'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { openDatabase } from '../../src/main/db/database'
import { setSetting } from '../../src/main/db/repositories/settings'
import { importResume } from '../../src/main/db/repositories/resumes'
import type { MailTransport } from '../../src/main/mailer/smtp'
import { insertNormalizedJobs, normalizeJob } from '../../src/main/sources/normalize'
import { registerRouter } from '../../src/main/ipc/router'
import { createMemorySecretStore } from '../../src/main/secrets/secretStore'
import { ipcContracts } from '../../src/shared/ipc'

let database: ReturnType<typeof openDatabase> | undefined

afterEach(() => {
  database?.close()
  database = undefined
})

function makeRouter() {
  database = openDatabase(':memory:')
  const secrets = createMemorySecretStore()
  const router = registerRouter(database, secrets, {
    appInfo: { name: 'HireBridge', version: '0.1.0', platform: 'win32' }
  })
  return { router, database, secrets }
}

describe('typed ipc router', () => {
  test('rejects unknown channels', async () => {
    const { router } = makeRouter()
    await expect(router.handle('does-not-exist', {})).rejects.toMatchObject({
      code: 'unknown_channel'
    })
  })

  test('rejects invalid payloads with a field message', async () => {
    const { router } = makeRouter()
    await expect(router.handle('settings:set', { key: 'email.dailyCap' })).rejects.toMatchObject({
      code: 'invalid_payload'
    })
    await expect(router.handle('settings:set', { key: 'email.dailyCap' })).rejects.toThrow(/value/)
  })

  test('returns a typed response for app:info', async () => {
    const { router } = makeRouter()
    const info = await router.handle('app:info', {})
    expect(info).toEqual({ name: 'HireBridge', version: '0.1.0', platform: 'win32' })
    expect(ipcContracts['app:info'].response.parse(info)).toEqual(info)
  })

  test('wires settings, profile, and secrets without exposing secret reads', async () => {
    const { router, secrets } = makeRouter()

    await router.handle('settings:set', { key: 'email.dailyCap', value: '30' })
    expect(await router.handle('settings:get', { key: 'email.dailyCap' })).toEqual({ value: '30' })

    await router.handle('profile:set', { name: 'Ruchit', email: 'me@example.com' })
    expect(await router.handle('profile:get', {})).toMatchObject({
      name: 'Ruchit',
      email: 'me@example.com'
    })

    await router.handle('secrets:set', { key: 'gmail.appPassword', value: 'abcd efgh' })
    expect(await router.handle('secrets:has', { key: 'gmail.appPassword' })).toEqual({ has: true })
    expect(await secrets.get('gmail.appPassword')).toBe('abcd efgh')

    await router.handle('secrets:delete', { key: 'gmail.appPassword' })
    expect(await router.handle('secrets:has', { key: 'gmail.appPassword' })).toEqual({ has: false })

    expect('secrets:get' in ipcContracts).toBe(false)
  })

  test('wires sources and saved searches through the scheduler interface', async () => {
    database = openDatabase(':memory:')
    const runSearch = vi.fn(async () => ({ inserted: 2, skipped: 1, errors: [] }))
    const router = registerRouter(database, createMemorySecretStore(), {
      scheduler: { runSearch }
    })

    const source = (await router.handle('sources:upsert', {
      id: 'fake',
      source: 'fake',
      type: 'discover',
      enabled: true,
      config: {}
    })) as { id: string; health: string }
    expect(source).toMatchObject({ id: 'fake', enabled: true, health: 'healthy' })
    expect(await router.handle('sources:list', {})).toEqual([source])

    const search = (await router.handle('savedSearches:upsert', {
      name: 'React fresher jobs',
      sourceId: 'fake',
      query: { keywords: 'react', location: 'Ahmedabad' },
      refreshMinutes: 60
    })) as { id: number }
    expect(await router.handle('savedSearches:list', {})).toEqual([search])

    expect(
      await router.handle('sources:runSearch', { savedSearchId: search.id })
    ).toEqual({ inserted: 2, skipped: 1, errors: [] })
    expect(await router.handle('savedSearches:run', { id: search.id })).toEqual({
      inserted: 2,
      skipped: 1,
      errors: []
    })
    expect(runSearch).toHaveBeenCalledTimes(2)
    expect(runSearch).toHaveBeenCalledWith(search.id)

    await router.handle('savedSearches:remove', { id: search.id })
    expect(await router.handle('savedSearches:list', {})).toEqual([])
  })

  test('wires jobs and resumes channels', async () => {
    database = openDatabase(':memory:')
    const db = database
    const resume = importResume(db, {
      name: 'strong',
      filePath: 'strong.pdf',
      text: 'Skills\nReact TypeScript Git\nEducation\nB.Tech\nProjects\nBuilt apps\nCertifications\nAWS'
    })
    const job = normalizeJob(
      {
        title: 'React Developer',
        company: 'Acme',
        location: 'Pune',
        url: 'https://acme.example/jobs/1',
        description: 'React developer with TypeScript and Git.'
      },
      'adzuna'
    )
    insertNormalizedJobs(db, 'adzuna', [job])
    const jobId = (
      db.prepare('SELECT id FROM jobs WHERE url = ?').get(job.url) as { id: number }
    ).id

    const router = registerRouter(db, createMemorySecretStore())
    expect(await router.handle('resumes:list', {})).toMatchObject([{ id: resume.id }])

    const jobs = (await router.handle('jobs:query', {})) as Array<{
      id: number
      title: string
      matchScore: number | null
    }>
    expect(jobs).toHaveLength(1)
    expect(jobs[0]?.title).toBe('React Developer')
    expect(typeof jobs[0]?.matchScore).toBe('number')

    await router.handle('jobs:save', { id: jobId, saved: true })
    const detail = (await router.handle('jobs:get', { id: jobId })) as {
      savedAt: string | null
    }
    expect(detail.savedAt).not.toBeNull()

    await router.handle('jobs:hide', { id: jobId, hidden: true })
    expect(await router.handle('jobs:query', {})).toEqual([])
    expect(await router.handle('resumes:setDefault', { id: resume.id })).toEqual({
      ok: true
    })
  })

  test('wires ats score and report-for-job channels with caching', async () => {
    database = openDatabase(':memory:')
    const db = database
    importResume(db, {
      name: 'strong',
      filePath: 'strong.pdf',
      text: 'Skills\nReact TypeScript Git\nEducation\nB.Tech\nProjects\nBuilt apps increased speed by 40%\nCertifications\nAWS'
    })
    const job = normalizeJob(
      {
        title: 'React Developer',
        company: 'Acme',
        url: 'https://boards.greenhouse.io/acme/jobs/1',
        applyUrl: 'https://boards.greenhouse.io/acme/jobs/1/apply',
        description: 'React developer with TypeScript and Git.'
      },
      'greenhouse'
    )
    insertNormalizedJobs(db, 'greenhouse', [job])
    const jobId = (
      db.prepare('SELECT id FROM jobs WHERE url = ?').get(job.url) as { id: number }
    ).id

    const router = registerRouter(db, createMemorySecretStore())

    const first = (await router.handle('ats:reportForJob', { jobId })) as {
      score: number
      profile: string
      profileLabel: string
      cached: boolean
    }
    expect(first.profile).toBe('greenhouse')
    expect(first.profileLabel).toBe('Greenhouse')
    expect(first.cached).toBe(false)
    expect(first.score).toBeGreaterThan(0)

    const second = (await router.handle('ats:reportForJob', { jobId })) as {
      cached: boolean
    }
    expect(second.cached).toBe(true)

    const pasted = (await router.handle('ats:scoreResume', {
      jdText: 'React role',
      profile: 'lever'
    })) as { profile: string }
    expect(pasted.profile).toBe('lever')
  })

  test('wires emails generate, send, and list with injected AI and mail transport', async () => {
    database = openDatabase(':memory:')
    const db = database
    const resume = importResume(db, {
      name: 'strong',
      filePath: 'C:\\resumes\\strong.pdf',
      text: 'B.Tech graduate. Built a React dashboard project.'
    })
    const job = normalizeJob(
      {
        title: 'React Developer',
        company: 'Acme',
        url: 'https://acme.example/jobs/1',
        description: 'React TypeScript role at Acme.'
      },
      'adzuna'
    )
    insertNormalizedJobs(db, 'adzuna', [job])
    const jobId = (
      db.prepare('SELECT id FROM jobs WHERE url = ?').get(job.url) as { id: number }
    ).id
    const contactId = Number(
      db
        .prepare(
          `INSERT INTO contacts (job_id, email, source, confidence)
           VALUES (?, 'hr@acme.example', 'jd', 0.95)`
        )
        .run(jobId).lastInsertRowid
    )

    setSetting(db, 'ai.provider', 'openai')
    setSetting(db, 'ai.model', 'gpt-test')
    setSetting(db, 'email.user', 'me@gmail.com')

    const secrets = createMemorySecretStore()
    await secrets.set('ai.apiKey', 'sk-test')
    await secrets.set('gmail.appPassword', 'abcd efgh ijkl mnop')

    const prompts: string[] = []
    const fakeProvider = {
      id: 'fake',
      chat: vi.fn(async (messages: Array<{ content: string }>) => {
        prompts.push(messages.map((message) => message.content).join('\n'))
        return JSON.stringify({
          subject: 'Application for React Developer',
          body: 'Dear Acme team, please consider me.'
        })
      })
    }
    const sentOptions: unknown[] = []
    const mailTransport: MailTransport = {
      verify: vi.fn(async () => undefined),
      sendMail: vi.fn(async (options) => {
        sentOptions.push(options)
        return { messageId: 'msg-1' }
      })
    }

    const router = registerRouter(db, secrets, {
      aiProviderFactory: () => fakeProvider,
      mailTransport
    })

    const draft = (await router.handle('emails:generate', {
      jobId,
      resumeId: resume.id,
      contactId,
      basis: 'hybrid',
      tone: 'formal',
      length: 'standard'
    })) as { subject: string; body: string }
    expect(draft.subject).toBe('Application for React Developer')
    expect(prompts[0]).toContain('React Developer')
    expect(prompts[0]).toContain('Acme')

    const sent = (await router.handle('emails:send', {
      to: 'hr@acme.example',
      subject: draft.subject,
      body: draft.body,
      jobId,
      contactId,
      resumeId: resume.id
    })) as { emailId: number; messageId: string }
    expect(sent.messageId).toBe('msg-1')
    expect(sent.emailId).toBeGreaterThan(0)
    expect(sentOptions[0]).toMatchObject({
      from: 'me@gmail.com',
      to: 'hr@acme.example',
      attachments: [{ filename: 'strong.pdf', path: 'C:\\resumes\\strong.pdf' }]
    })

    const listed = (await router.handle('emails:list', { jobId })) as Array<{
      status: string
      messageId: string | null
    }>
    expect(listed).toHaveLength(1)
    expect(listed[0]).toMatchObject({ status: 'sent', messageId: 'msg-1' })

    const emailRow = db
      .prepare('SELECT contact_id, attached_resume_id FROM emails WHERE id = ?')
      .get(sent.emailId) as { contact_id: number; attached_resume_id: number }
    expect(emailRow.contact_id).toBe(contactId)
    expect(emailRow.attached_resume_id).toBe(resume.id)

    const application = db
      .prepare('SELECT status FROM applications WHERE job_id = ?')
      .get(jobId) as { status: string } | undefined
    expect(application?.status).toBe('applied')
  })

  test('wires applications create, list, and update', async () => {
    database = openDatabase(':memory:')
    const db = database
    const job = normalizeJob(
      {
        title: 'React Developer',
        company: 'Acme',
        url: 'https://acme.example/jobs/tracker',
        description: 'React role.'
      },
      'adzuna'
    )
    insertNormalizedJobs(db, 'adzuna', [job])
    const jobId = (
      db.prepare('SELECT id FROM jobs WHERE url = ?').get(job.url) as { id: number }
    ).id

    const router = registerRouter(db, createMemorySecretStore())
    const created = (await router.handle('applications:create', {
      jobId,
      status: 'applied',
      notes: 'Applied externally'
    })) as { id: number; status: string }

    expect(created.status).toBe('applied')
    expect(await router.handle('applications:list', {})).toMatchObject([
      { id: created.id, jobId, status: 'applied' }
    ])

    const updated = (await router.handle('applications:update', {
      id: created.id,
      status: 'interview'
    })) as { status: string }
    expect(updated.status).toBe('interview')
    expect(await router.handle('applications:list', { status: 'interview' })).toHaveLength(1)
  })

  test('wires projects suggest and list with an injected provider', async () => {
    database = openDatabase(':memory:')
    const db = database
    const resume = importResume(db, {
      name: 'strong',
      filePath: 'strong.pdf',
      text: 'Built a React dashboard. Skills: React, TypeScript.'
    })
    const job = normalizeJob(
      {
        title: 'Frontend Developer',
        company: 'Acme',
        url: 'https://acme.example/jobs/projects',
        description: 'Frontend role with React and TypeScript.'
      },
      'adzuna'
    )
    insertNormalizedJobs(db, 'adzuna', [job])
    const jobId = (
      db.prepare('SELECT id FROM jobs WHERE url = ?').get(job.url) as { id: number }
    ).id

    const fakeProvider = {
      id: 'fake',
      chat: vi.fn(async () =>
        JSON.stringify([
          {
            title: 'Task Board App',
            summary: 'A small Kanban board.',
            stack: ['React'],
            features: ['Drag and drop'],
            resumeBullets: ['Built a Kanban board with React.']
          }
        ])
      )
    }
    const router = registerRouter(db, createMemorySecretStore(), {
      aiProviderFactory: () => fakeProvider
    })

    const suggested = (await router.handle('projects:suggest', { jobId })) as Array<{
      id?: number
      title: string
    }>
    expect(suggested).toHaveLength(1)
    expect(suggested[0]?.title).toBe('Task Board App')
    expect(typeof suggested[0]?.id).toBe('number')

    const listed = (await router.handle('projects:list', { jobId })) as Array<{
      title: string
    }>
    expect(listed.map((idea) => idea.title)).toEqual(['Task Board App'])
  })

  test('wires ai:test against the injected provider factory', async () => {
    database = openDatabase(':memory:')
    const db = database

    const okRouter = registerRouter(db, createMemorySecretStore(), {
      aiProviderFactory: () => ({
        id: 'fake',
        chat: vi.fn(async () => 'pong')
      })
    })
    expect(
      await okRouter.handle('ai:test', { provider: 'openai', model: 'gpt-test' })
    ).toEqual({ ok: true, message: 'openai connection works.' })

    const failRouter = registerRouter(db, createMemorySecretStore(), {
      aiProviderFactory: () => ({
        id: 'fake',
        chat: vi.fn(async () => {
          throw new Error('401 bad key')
        })
      })
    })
    expect(
      await failRouter.handle('ai:test', { provider: 'openai', model: 'gpt-test' })
    ).toMatchObject({ ok: false, message: expect.stringContaining('401') })
  })

  test('wires ai:learningPlan with the injected provider', async () => {
    database = openDatabase(':memory:')
    const db = database
    const resume = importResume(db, {
      name: 'strong',
      filePath: 'strong.pdf',
      text: 'Built React dashboards.'
    })
    const prompts: string[] = []
    const router = registerRouter(db, createMemorySecretStore(), {
      aiProviderFactory: () => ({
        id: 'fake',
        chat: vi.fn(async (messages: Array<{ content: string }>) => {
          prompts.push(messages.map((message) => message.content).join('\n'))
          return JSON.stringify({
            steps: [
              {
                skill: 'docker',
                action: 'Containerize your dashboard.',
                practice: 'Run it with docker compose.'
              }
            ]
          })
        })
      })
    })

    const result = (await router.handle('ai:learningPlan', {
      jdText: 'React role with Docker',
      resumeId: resume.id,
      missingKeywords: ['docker']
    })) as { steps: Array<{ skill: string }> }

    expect(result.steps[0]?.skill).toBe('docker')
    expect(prompts[0]).toContain('docker')
    expect(prompts[0]).toMatch(/no fabricated experience/i)
  })

  test('ai:learningPlan falls back to a detected local OpenCode server when no key is saved', async () => {
    database = openDatabase(':memory:')
    const db = database
    const resume = importResume(db, {
      name: 'strong',
      filePath: 'strong.pdf',
      text: 'Built React dashboards.'
    })
    const fetchStub = vi.fn(async (url: string | URL | Request) => {
      const href = String(url)
      if (href.endsWith('/global/health')) {
        return new Response(JSON.stringify({ healthy: true, version: '1.0.0' }), {
          status: 200
        })
      }
      if (href.endsWith('/provider')) {
        return new Response(
          JSON.stringify({
            all: [{ id: 'openai', models: { 'gpt-test': { id: 'gpt-test' } } }],
            connected: ['openai'],
            default: { openai: 'gpt-test' }
          }),
          { status: 200 }
        )
      }
      return new Response('{}', { status: 404 })
    })
    vi.stubGlobal('fetch', fetchStub)

    const factoryConfigs: unknown[] = []
    try {
      const router = registerRouter(db, createMemorySecretStore(), {
        aiProviderFactory: (config) => {
          factoryConfigs.push(config)
          return {
            id: 'fake',
            chat: vi.fn(async () =>
              JSON.stringify({
                steps: [
                  { skill: 'docker', action: 'Learn Docker.', practice: 'Build an image.' }
                ]
              })
            )
          }
        }
      })

      const result = (await router.handle('ai:learningPlan', {
        jdText: 'React role with Docker',
        resumeId: resume.id,
        missingKeywords: ['docker']
      })) as { steps: Array<{ skill: string }> }

      expect(result.steps[0]?.skill).toBe('docker')
      expect(factoryConfigs[0]).toMatchObject({
        provider: 'opencode',
        model: 'openai/gpt-test'
      })
    } finally {
      vi.unstubAllGlobals()
    }
  })

  test('rejects unimplemented channels cleanly', async () => {
    const { router } = makeRouter()
    await expect(router.handle('contacts:find', { jobId: 1 })).rejects.toMatchObject({
      code: 'not_implemented'
    })
  })

  test('imports a picked resume and runs the injected gmail check', async () => {
    database = openDatabase(':memory:')
    const secrets = createMemorySecretStore()
    const checked: { user: string; appPassword: string }[] = []

    const router = registerRouter(database, secrets, {
      appInfo: { name: 'HireBridge', version: '0.1.0', platform: 'win32' },
      pickResumeFile: async () =>
        join(process.cwd(), 'tests', 'fixtures', 'resumes', 'sample.docx'),
      verifyGmail: async (input) => {
        checked.push(input)
        if (input.appPassword === 'bad') throw new Error('535 authentication failed')
      }
    })

    const resume = (await router.handle('resumes:import', { makeDefault: true })) as {
      name: string
      filePath: string
      isDefault: boolean
    }
    expect(resume).toMatchObject({ name: 'sample', isDefault: true })
    expect(resume.filePath).toMatch(/sample\.docx$/)

    const count = database.prepare('SELECT COUNT(*) AS total FROM resumes').get() as {
      total: number
    }
    expect(count.total).toBe(1)

    expect(
      await router.handle('wizard:gmailTest', {
        user: 'me@gmail.com',
        appPassword: 'abcd efgh ijkl mnop'
      })
    ).toEqual({ ok: true, message: 'Gmail connection works.' })

    expect(
      await router.handle('wizard:gmailTest', {
        user: 'me@gmail.com',
        appPassword: 'bad'
      })
    ).toMatchObject({ ok: false, message: expect.stringContaining('535') })

    expect(checked).toHaveLength(2)
  })

  test('reports a cancelled resume picker without throwing a generic error', async () => {
    database = openDatabase(':memory:')
    const router = registerRouter(database, createMemorySecretStore(), {
      pickResumeFile: async () => null
    })

    await expect(router.handle('resumes:import', {})).rejects.toMatchObject({
      code: 'cancelled'
    })
  })
})

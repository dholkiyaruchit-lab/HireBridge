import type Database from 'better-sqlite3'
import { basename, extname } from 'node:path'
import type { ZodType } from 'zod'
import { APP_NAME } from '../../shared/constants'
import {
  ipcContracts,
  type IpcChannel,
  type IpcRequest,
  type IpcResponse
} from '../../shared/ipc'
import { createAIProvider, type AIProviderConfig, type AIProviderId } from '../ai/registry'
import type { AIProvider } from '../ai/types'
import { detectAtsProfile, scoreResume } from '../ats/engine'
import { suggestLearningPlan } from '../ai/learningPlan'
import { detectOpenCode } from '../ai/providers/opencode'
import { suggestRoadmap } from '../ai/roadmap'
import { generateEmail } from '../emails/generator'
import {
  listProjectIdeas,
  saveProjectIdeas
} from '../db/repositories/projects'
import { suggestProjects } from '../projects/suggest'
import { createMailer, type MailTransport } from '../mailer/mailer'
import { getProfile, upsertProfile } from '../db/repositories/profile'
import { addContact, listContacts } from '../db/repositories/contacts'
import {
  createApplication,
  listApplications,
  updateApplication
} from '../db/repositories/applications'
import {
  getLatestAtsReport,
  saveAtsReport
} from '../db/repositories/ats'
import {
  getJobDetail,
  markHidden,
  markSaved,
  queryJobs
} from '../db/repositories/jobs'
import {
  getDefaultResume,
  getResume,
  importResume,
  listResumes,
  removeResume,
  setDefaultResume
} from '../db/repositories/resumes'
import {
  listSavedSearches,
  removeSavedSearch,
  upsertSavedSearch
} from '../db/repositories/savedSearches'
import { getSetting, setSetting } from '../db/repositories/settings'
import { listSources, upsertSource } from '../db/repositories/sources'
import { createSmtpTransport } from '../mailer/smtp'
import { parseResumeFile } from '../resumes/parse'
import type { Scheduler } from '../scheduler/scheduler'
import type { SecretStore } from '../secrets/secretStore'

export type IpcErrorCode =
  | 'unknown_channel'
  | 'invalid_payload'
  | 'invalid_response'
  | 'not_implemented'
  | 'cancelled'

export class IpcError extends Error {
  constructor(
    readonly code: IpcErrorCode,
    message: string
  ) {
    super(message)
    this.name = 'IpcError'
  }
}

export interface RouterContext {
  db: Database.Database
  secrets: SecretStore
  deps: RouterDeps
}

export type IpcHandler = (
  payload: unknown,
  context: RouterContext
) => unknown | Promise<unknown>

export interface RouterDeps {
  appInfo?: IpcResponse<'app:info'>
  handlers?: Partial<Record<IpcChannel, IpcHandler>>
  /** Opens the native file picker and returns the chosen path, or null if cancelled. */
  pickResumeFile?: () => Promise<string | null>
  /** Injected Gmail check; production uses a real SMTP verify. */
  verifyGmail?: (input: { user: string; appPassword: string }) => Promise<void>
  /** Scheduler used by `sources:runSearch` and `savedSearches:run`. */
  scheduler?: Pick<Scheduler, 'runSearch'>
  /** Builds the BYOK provider for `emails:generate` (tests inject a fake). */
  aiProviderFactory?: (config: AIProviderConfig) => AIProvider
  /** Mail transport for `emails:send` (tests inject a fake). */
  mailTransport?: MailTransport
  /** Contact discovery for `contacts:find` (wired in main with the browser session). */
  findContacts?: (jobId: number) => Promise<unknown>
}

export interface IpcRouter {
  handle(channel: string, payload: unknown): Promise<unknown>
}

function formatIssues(error: { issues: { path: PropertyKey[]; message: string }[] }): string {
  return error.issues
    .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
    .join('; ')
}

export function registerRouter(
  db: Database.Database,
  secrets: SecretStore,
  deps: RouterDeps = {}
): IpcRouter {
  async function runSavedSearch(savedSearchId: number) {
    if (!deps.scheduler) {
      throw new IpcError('not_implemented', 'Scheduler is not wired yet.')
    }
    return deps.scheduler.runSearch(savedSearchId)
  }

  function runAts(input: {
    jdText: string
    resumeId?: number
    jobId?: number
    profile?: IpcRequest<'ats:scoreResume'>['profile']
  }) {
    const resume =
      input.resumeId !== undefined
        ? (() => {
            const found = getResume(db, input.resumeId)
            if (!found) throw new Error(`Resume not found: ${input.resumeId}`)
            return found
          })()
        : getDefaultResume(db)

    const job =
      input.jobId !== undefined
        ? (db
            .prepare(
              'SELECT id, description, url, apply_url FROM jobs WHERE id = ?'
            )
            .get(input.jobId) as
            | { id: number; description: string; url: string; apply_url: string | null }
            | undefined)
        : null
    if (input.jobId !== undefined && !job) {
      throw new Error(`Job not found: ${input.jobId}`)
    }

    const profile =
      input.profile ??
      (job ? detectAtsProfile(job.apply_url ?? job.url) : undefined)

    if (resume && job) {
      const cached = getLatestAtsReport(db, resume.id, job.id)
      if (cached) return { ...cached.result, cached: true }
      const report = scoreResume({
        resumeText: resume.text,
        jdText: input.jdText,
        profile
      })
      return saveAtsReport(db, {
        ...report,
        resumeId: resume.id,
        jobId: job.id,
        jdText: input.jdText
      }).result
    }

    return scoreResume({
      resumeText: resume?.text ?? '',
      jdText: input.jdText,
      profile
    })
  }

  const DEFAULT_AI_MODELS: Record<AIProviderId, string> = {
    openai: 'gpt-4o-mini',
    openrouter: 'openai/gpt-4o-mini',
    anthropic: 'claude-3-5-sonnet-20241022',
    gemini: 'gemini-1.5-flash',
    ollama: 'llama3.1',
    nvidia: 'meta/llama-3.3-70b-instruct',
    opencode: ''
  }

  let opencodeProbeCache:
    | { at: number; key: string; result: Awaited<ReturnType<typeof detectOpenCode>> }
    | undefined

  async function detectOpencodeCached(baseUrl?: string) {
    const key = baseUrl ?? ''
    const now = Date.now()
    if (
      opencodeProbeCache &&
      opencodeProbeCache.result.detected &&
      now - opencodeProbeCache.at < 30_000 &&
      opencodeProbeCache.key === key
    ) {
      return opencodeProbeCache.result
    }
    // Use only the OpenCode server password (env/set by auto-start). Never send
    // the cloud provider API key as the server password.
    const result = await detectOpenCode({ baseUrl })
    opencodeProbeCache = { at: now, key, result }
    return result
  }

  async function providerForGenerate(): Promise<AIProvider> {
    const rawProvider = getSetting(db, 'ai.provider') ?? 'openai'
    const provider = (
      ['openai', 'openrouter', 'anthropic', 'gemini', 'ollama', 'nvidia', 'opencode'].includes(
        rawProvider
      )
        ? rawProvider
        : 'openai'
    ) as AIProviderId
    const model = getSetting(db, 'ai.model')?.trim() || DEFAULT_AI_MODELS[provider]
    const baseUrl = getSetting(db, 'ai.baseUrl')?.trim() || undefined
    const apiKey =
      provider === 'ollama' ? undefined : ((await secrets.get('ai.apiKey')) ?? undefined)
    const factory = deps.aiProviderFactory ?? createAIProvider

    // No key saved for the configured provider: fall back to a locally
    // running OpenCode server when one is detected.
    if (provider !== 'opencode' && !apiKey) {
      const detected = await detectOpencodeCached(baseUrl)
      if (detected.detected) {
        return factory({
          provider: 'opencode',
          apiKey: undefined,
          model: detected.model ?? model,
          baseUrl: detected.baseUrl
        })
      }
    }

    return factory({ provider, apiKey, model, baseUrl })
  }

  const handlers: Partial<Record<IpcChannel, IpcHandler>> = {
    'app:info': () =>
      deps.appInfo ?? { name: APP_NAME, version: '0.0.0', platform: process.platform },

    'settings:get': (payload) => {
      const { key } = payload as IpcRequest<'settings:get'>
      return { value: getSetting(db, key) }
    },
    'settings:set': (payload) => {
      const { key, value } = payload as IpcRequest<'settings:set'>
      setSetting(db, key, value)
      return { ok: true }
    },

    'secrets:has': async (payload, context) => {
      const { key } = payload as IpcRequest<'secrets:has'>
      return { has: await context.secrets.has(key) }
    },
    'secrets:set': async (payload, context) => {
      const { key, value } = payload as IpcRequest<'secrets:set'>
      await context.secrets.set(key, value)
      return { ok: true }
    },
    'secrets:delete': async (payload, context) => {
      const { key } = payload as IpcRequest<'secrets:delete'>
      await context.secrets.delete(key)
      return { ok: true }
    },

    'profile:get': () => getProfile(db),
    'profile:set': (payload) => upsertProfile(db, payload as IpcRequest<'profile:set'>),

    'resumes:import': async (payload) => {
      const input = payload as IpcRequest<'resumes:import'>
      const filePath =
        input.filePath ?? (deps.pickResumeFile ? await deps.pickResumeFile() : null)
      if (!filePath) throw new IpcError('cancelled', 'No resume file selected.')

      const { text } = await parseResumeFile(filePath)
      return importResume(db, {
        name: input.name ?? basename(filePath, extname(filePath)),
        filePath,
        text,
        makeDefault: input.makeDefault ?? true
      })
    },

    'resumes:list': () => listResumes(db),
    'resumes:remove': (payload) => {
      removeResume(db, (payload as IpcRequest<'resumes:remove'>).id)
      return { ok: true }
    },
    'resumes:setDefault': (payload) => {
      setDefaultResume(db, (payload as IpcRequest<'resumes:setDefault'>).id)
      return { ok: true }
    },

    'jobs:query': (payload) => queryJobs(db, payload as IpcRequest<'jobs:query'>),
    'jobs:get': (payload) => {
      const { id } = payload as IpcRequest<'jobs:get'>
      const job = getJobDetail(db, id)
      if (!job) throw new Error(`Job not found: ${id}`)
      return job
    },
    'jobs:save': (payload) => {
      const { id, saved } = payload as IpcRequest<'jobs:save'>
      markSaved(db, id, saved)
      return { ok: true }
    },
    'jobs:hide': (payload) => {
      const { id, hidden } = payload as IpcRequest<'jobs:hide'>
      markHidden(db, id, hidden)
      return { ok: true }
    },

    'contacts:list': (payload) =>
      listContacts(db, (payload as IpcRequest<'contacts:list'>).jobId),
    'contacts:add': (payload) => {
      const { jobId, email, name, role } = payload as IpcRequest<'contacts:add'>
      return addContact(db, {
        jobId,
        email,
        name: name ?? null,
        role: role ?? null,
        source: 'manual',
        confidence: 1
      })
    },
    'contacts:find': async (payload) => {
      if (!deps.findContacts) {
        throw new IpcError('not_implemented', 'Contact discovery is not wired yet.')
      }
      return deps.findContacts((payload as IpcRequest<'contacts:find'>).jobId)
    },

    'ats:scoreResume': (payload) =>
      runAts(payload as IpcRequest<'ats:scoreResume'>),
    'ats:reportForJob': (payload) => {
      const { jobId, resumeId, profile } = payload as IpcRequest<'ats:reportForJob'>
      const job = db
        .prepare('SELECT description FROM jobs WHERE id = ?')
        .get(jobId) as { description: string } | undefined
      if (!job) throw new Error(`Job not found: ${jobId}`)
      return runAts({ jdText: job.description, jobId, resumeId, profile })
    },

    'emails:generate': async (payload) => {
      const { jobId, resumeId, contactId, basis, tone, length } =
        payload as IpcRequest<'emails:generate'>
      const job = db
        .prepare('SELECT title, company, description FROM jobs WHERE id = ?')
        .get(jobId) as
        | { title: string; company: string; description: string }
        | undefined
      if (!job) throw new Error(`Job not found: ${jobId}`)

      const resume = getResume(db, resumeId)
      if (!resume) throw new Error(`Resume not found: ${resumeId}`)

      if (contactId !== undefined) {
        const contact = db
          .prepare('SELECT id FROM contacts WHERE id = ? AND job_id = ?')
          .get(contactId, jobId)
        if (!contact) throw new Error(`Contact not found: ${contactId}`)
      }

      const provider = await providerForGenerate()
      return generateEmail({
        provider,
        jdText: job.description,
        resumeText: resume.text,
        profile: getProfile(db),
        jobTitle: job.title,
        company: job.company,
        basis,
        tone,
        length
      })
    },

    'emails:send': async (payload) => {
      const { to, subject, body, jobId, contactId, resumeId, applicationId } =
        payload as IpcRequest<'emails:send'>
      const user = getSetting(db, 'email.user')?.trim()
      if (!user) {
        throw new Error(
          'Gmail address is missing. Add it in Settings, then test the connection again.'
        )
      }

      let attachmentPath: string | undefined
      if (resumeId !== undefined) {
        const resume = getResume(db, resumeId)
        if (!resume) throw new Error(`Resume not found: ${resumeId}`)
        attachmentPath = resume.filePath
      }

      const mailer = createMailer({
        db,
        user,
        getAppPassword: async () => {
          const value = await secrets.get('gmail.appPassword')
          return value ?? null
        },
        transport: deps.mailTransport
      })
      const { messageId } = await mailer.send(
        { to, subject, body, attachmentPath },
        { jobId, contactId, applicationId, resumeId }
      )

      const row = db
        .prepare(
          'SELECT id FROM emails WHERE message_id = ? ORDER BY id DESC LIMIT 1'
        )
        .get(messageId) as { id: number } | undefined

      if (jobId !== undefined) {
        db.prepare(
          `INSERT INTO applications (job_id, status) VALUES (?, 'applied')
           ON CONFLICT (job_id) DO NOTHING`
        ).run(jobId)
      }

      return { emailId: row ? Number(row.id) : 0, messageId }
    },

    'emails:list': (payload) => {
      const { jobId, applicationId } = payload as IpcRequest<'emails:list'>
      const clauses: string[] = []
      const params: unknown[] = []
      if (jobId !== undefined) {
        clauses.push('job_id = ?')
        params.push(jobId)
      }
      if (applicationId !== undefined) {
        clauses.push('application_id = ?')
        params.push(applicationId)
      }
      const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : ''
      const rows = db
        .prepare(
          `SELECT id, job_id, to_email, subject, body, status, message_id, sent_at, error
           FROM emails ${where} ORDER BY created_at DESC, id DESC`
        )
        .all(...params) as Array<{
        id: number
        job_id: number | null
        to_email: string
        subject: string
        body: string
        status: 'draft' | 'sent' | 'failed'
        message_id: string | null
        sent_at: string | null
        error: string | null
      }>
      return rows.map((row) => ({
        id: row.id,
        jobId: row.job_id,
        toEmail: row.to_email,
        subject: row.subject,
        body: row.body,
        status: row.status,
        messageId: row.message_id,
        sentAt: row.sent_at,
        error: row.error
      }))
    },

    'applications:list': (payload) =>
      listApplications(db, (payload as IpcRequest<'applications:list'>).status),
    'applications:create': (payload) =>
      createApplication(db, payload as IpcRequest<'applications:create'>),
    'applications:update': (payload) => {
      const { id, ...patch } = payload as IpcRequest<'applications:update'>
      return updateApplication(db, id, patch)
    },

    'projects:suggest': async (payload) => {
      const { jobId, resumeId } = payload as IpcRequest<'projects:suggest'>
      const job = db
        .prepare('SELECT title, company, description FROM jobs WHERE id = ?')
        .get(jobId) as
        | { title: string; company: string; description: string }
        | undefined
      if (!job) throw new Error(`Job not found: ${jobId}`)

      const resume =
        resumeId !== undefined
          ? (() => {
              const found = getResume(db, resumeId)
              if (!found) throw new Error(`Resume not found: ${resumeId}`)
              return found
            })()
          : getDefaultResume(db)
      if (!resume) {
        throw new Error('Add a resume before generating project ideas.')
      }

      const provider = await providerForGenerate()
      const ideas = await suggestProjects({
        provider,
        jobTitle: job.title,
        company: job.company,
        jdText: job.description,
        resumeText: resume.text
      })
      return saveProjectIdeas(db, jobId, ideas, resume.id)
    },
    'projects:list': (payload) =>
      listProjectIdeas(db, (payload as IpcRequest<'projects:list'>).jobId),

    'sources:list': () => listSources(db),
    'sources:upsert': (payload) =>
      upsertSource(db, payload as IpcRequest<'sources:upsert'>),
    'sources:runSearch': async (payload) =>
      runSavedSearch((payload as IpcRequest<'sources:runSearch'>).savedSearchId),

    'savedSearches:list': () => listSavedSearches(db),
    'savedSearches:upsert': (payload) =>
      upsertSavedSearch(db, payload as IpcRequest<'savedSearches:upsert'>),
    'savedSearches:remove': (payload) => {
      removeSavedSearch(db, (payload as IpcRequest<'savedSearches:remove'>).id)
      return { ok: true }
    },
    'savedSearches:run': async (payload) =>
      runSavedSearch((payload as IpcRequest<'savedSearches:run'>).id),

    'ai:detectOpencode': async (payload) =>
      detectOpencodeCached((payload as IpcRequest<'ai:detectOpencode'>).baseUrl),

    'ai:test': async (payload) => {
      const { provider, model } = payload as IpcRequest<'ai:test'>
      try {
        const apiKey =
          provider === 'ollama'
            ? undefined
            : ((await secrets.get('ai.apiKey')) ?? undefined)
        const baseUrl = getSetting(db, 'ai.baseUrl')?.trim() || undefined
        const factory = deps.aiProviderFactory ?? createAIProvider
        const providerInstance = factory({ provider, apiKey, model, baseUrl })
        await providerInstance.chat([{ role: 'user', content: 'ping' }], {
          json: false
        })
        return { ok: true, message: `${provider} connection works.` }
      } catch (error) {
        return {
          ok: false,
          message: error instanceof Error ? error.message : String(error)
        }
      }
    },

    'ai:learningPlan': async (payload) => {
      const { jdText, jobId, resumeId, missingKeywords } =
        payload as IpcRequest<'ai:learningPlan'>

      let jd = jdText ?? ''
      let jobTitle: string | undefined
      if (jobId !== undefined) {
        const job = db
          .prepare('SELECT title, description FROM jobs WHERE id = ?')
          .get(jobId) as { title: string; description: string } | undefined
        if (!job) throw new Error(`Job not found: ${jobId}`)
        jobTitle = job.title
        if (!jd.trim()) jd = job.description
      }
      if (!jd.trim()) {
        throw new Error('Paste a job description or choose a saved job first.')
      }

      const resume =
        resumeId !== undefined
          ? (() => {
              const found = getResume(db, resumeId)
              if (!found) throw new Error(`Resume not found: ${resumeId}`)
              return found
            })()
          : getDefaultResume(db)
      if (!resume) {
        throw new Error('Add a resume before generating a learning plan.')
      }

      const provider = await providerForGenerate()
      const steps = await suggestLearningPlan({
        provider,
        jobTitle,
        jdText: jd,
        resumeText: resume.text,
        missingKeywords: missingKeywords ?? []
      })
      return { steps }
    },

    'ai:roadmap': async (payload) => {
      const { jdText, jobTitle: requestedJobTitle, jobId, resumeId, missingKeywords } =
        payload as IpcRequest<'ai:roadmap'>

      let jd = jdText ?? ''
      let jobTitle = requestedJobTitle?.trim() || undefined
      if (jobId !== undefined) {
        const job = db
          .prepare('SELECT title, description FROM jobs WHERE id = ?')
          .get(jobId) as { title: string; description: string } | undefined
        if (!job) throw new Error(`Job not found: ${jobId}`)
        jobTitle = jobTitle ?? job.title
        if (!jd.trim()) jd = job.description
      }
      if (!jd.trim() && !jobTitle) {
        throw new Error(
          'Paste a job description, choose a saved job, or enter a target role first.'
        )
      }

      const resume =
        resumeId !== undefined
          ? (() => {
              const found = getResume(db, resumeId)
              if (!found) throw new Error(`Resume not found: ${resumeId}`)
              return found
            })()
          : getDefaultResume(db)
      if (!resume) {
        throw new Error('Add a resume before generating a roadmap.')
      }

      const provider = await providerForGenerate()
      return suggestRoadmap({
        provider,
        jobTitle,
        jdText: jd,
        resumeText: resume.text,
        missingKeywords: missingKeywords ?? []
      })
    },

    'wizard:gmailTest': async (payload) => {
      const { user, appPassword } = payload as IpcRequest<'wizard:gmailTest'>
      try {
        if (deps.verifyGmail) {
          await deps.verifyGmail({ user, appPassword })
        } else {
          await createSmtpTransport({ user, appPassword }).verify()
        }
        return { ok: true, message: 'Gmail connection works.' }
      } catch (error) {
        return {
          ok: false,
          message: error instanceof Error ? error.message : String(error)
        }
      }
    },

    ...deps.handlers
  }

  async function handle(channel: string, payload: unknown): Promise<unknown> {
    const contract = (
      ipcContracts as Record<string, { request: ZodType; response: ZodType }>
    )[channel]
    if (!contract) throw new IpcError('unknown_channel', `Unknown IPC channel: ${channel}`)

    const request = contract.request.safeParse(payload)
    if (!request.success) {
      throw new IpcError('invalid_payload', `${channel}: ${formatIssues(request.error)}`)
    }

    const handler = handlers[channel as IpcChannel]
    if (!handler) {
      throw new IpcError('not_implemented', `IPC channel is not wired yet: ${channel}`)
    }

    const result = await handler(request.data, { db, secrets, deps })
    const response = contract.response.safeParse(result)
    if (!response.success) {
      throw new IpcError('invalid_response', `${channel}: ${formatIssues(response.error)}`)
    }
    return response.data
  }

  return { handle }
}

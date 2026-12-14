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
import { getProfile, upsertProfile } from '../db/repositories/profile'
import { importResume } from '../db/repositories/resumes'
import { getSetting, setSetting } from '../db/repositories/settings'
import { createSmtpTransport } from '../mailer/smtp'
import { parseResumeFile } from '../resumes/parse'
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

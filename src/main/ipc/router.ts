import type Database from 'better-sqlite3'
import type { ZodType } from 'zod'
import { APP_NAME } from '../../shared/constants'
import {
  ipcContracts,
  type IpcChannel,
  type IpcRequest,
  type IpcResponse
} from '../../shared/ipc'
import { getProfile, upsertProfile } from '../db/repositories/profile'
import { getSetting, setSetting } from '../db/repositories/settings'
import type { SecretStore } from '../secrets/secretStore'

export type IpcErrorCode =
  | 'unknown_channel'
  | 'invalid_payload'
  | 'invalid_response'
  | 'not_implemented'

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

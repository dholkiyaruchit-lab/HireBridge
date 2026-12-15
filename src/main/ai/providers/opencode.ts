import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import {
  AIError,
  type AIProvider,
  type ChatMessage,
  type FetchLike
} from '../types'
import { postJson } from './shared'

export interface OpenCodeProviderOptions {
  /** Optional `providerID/modelID` for the OpenCode server session. */
  model?: string
  baseUrl?: string
  /** OpenCode server password (Basic auth user `opencode`), if the server requires one. */
  apiKey?: string
  fetchFn?: FetchLike
}

const PROVIDER_ID = 'opencode'
export const DEFAULT_OPENCODE_BASE_URL = 'http://127.0.0.1:4096'

function parseModel(model: string): { providerID: string; modelID: string } | undefined {
  const trimmed = model.trim()
  const slash = trimmed.indexOf('/')
  if (slash <= 0 || slash === trimmed.length - 1) return undefined
  return {
    providerID: trimmed.slice(0, slash),
    modelID: trimmed.slice(slash + 1)
  }
}

function textFromParts(parts: unknown): string | null {
  if (!Array.isArray(parts)) return null
  const text = parts
    .filter(
      (part): part is { type: 'text'; text: string } =>
        typeof part === 'object' &&
        part !== null &&
        (part as { type?: unknown }).type === 'text' &&
        typeof (part as { text?: unknown }).text === 'string'
    )
    .map((part) => part.text)
    .join('\n')
    .trim()
  return text.length > 0 ? text : null
}

function extractText(data: unknown): string | null {
  if (Array.isArray(data)) {
    for (let index = data.length - 1; index >= 0; index -= 1) {
      const item = data[index] as { parts?: unknown } | undefined
      const text = textFromParts(item?.parts)
      if (text) return text
    }
    return null
  }
  if (data && typeof data === 'object') {
    return textFromParts((data as { parts?: unknown }).parts)
  }
  return null
}

export interface OpenCodeDetection {
  detected: boolean
  baseUrl: string
  model: string | null
  message: string
}

function modelFromProviderObject(provider: Record<string, unknown>): string | null {
  const providerId =
    typeof provider.id === 'string'
      ? provider.id
      : typeof provider.providerID === 'string'
        ? provider.providerID
        : null
  if (!providerId) return null
  const models = provider.models
  if (Array.isArray(models)) {
    for (const entry of models) {
      if (entry && typeof entry === 'object') {
        const modelId = (entry as { id?: unknown }).id
        if (typeof modelId === 'string' && modelId) return `${providerId}/${modelId}`
      }
    }
  }
  if (models && typeof models === 'object') {
    const firstKey = Object.keys(models as Record<string, unknown>)[0]
    if (firstKey) return `${providerId}/${firstKey}`
  }
  return null
}

function extractDetectedModel(data: unknown): string | null {
  if (!data || typeof data !== 'object') return null
  const root = data as Record<string, unknown>

  if (typeof root.providerID === 'string' && typeof root.modelID === 'string') {
    return `${root.providerID}/${root.modelID}`
  }

  const defaults = root.default
  if (defaults && typeof defaults === 'object' && !Array.isArray(defaults)) {
    const entries = Object.entries(defaults as Record<string, unknown>)
    if (entries.length > 0) {
      const [providerId, modelValue] = entries[0]!
      if (typeof modelValue === 'string' && modelValue) {
        return `${providerId}/${modelValue}`
      }
      if (modelValue && typeof modelValue === 'object') {
        const modelId = (modelValue as { id?: unknown }).id
        if (typeof modelId === 'string' && modelId) return `${providerId}/${modelId}`
      }
    }
  }

  const lists = [root.all, root.providers, Array.isArray(data) ? data : null]
  for (const list of lists) {
    if (!Array.isArray(list)) continue
    for (const entry of list) {
      if (!entry || typeof entry !== 'object') continue
      const model = modelFromProviderObject(entry as Record<string, unknown>)
      if (model) return model
    }
  }
  return null
}

/**
 * Probes a local OpenCode server (`opencode serve`): health check first,
 * then best-effort model discovery from its provider endpoints. Never throws.
 */
export async function detectOpenCode(
  options: {
    baseUrl?: string
    apiKey?: string
    fetchFn?: FetchLike
    timeoutMs?: number
  } = {}
): Promise<OpenCodeDetection> {
  const baseUrl = (options.baseUrl?.trim() || DEFAULT_OPENCODE_BASE_URL).replace(/\/+$/, '')
  const password =
    options.apiKey?.trim() ||
    process.env.OPENCODE_SERVER_PASSWORD?.trim() ||
    process.env.OPENCODE_PASSWORD?.trim() ||
    ''
  const headers = password
    ? {
        authorization: `Basic ${Buffer.from(`opencode:${password}`).toString('base64')}`
      }
    : undefined
  const fetchFn = options.fetchFn ?? fetch
  const timeoutMs = options.timeoutMs ?? 2000

  async function get(path: string): Promise<Response | null> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      return await fetchFn(`${baseUrl}${path}`, { headers, signal: controller.signal })
    } catch {
      return null
    } finally {
      clearTimeout(timer)
    }
  }

  const health = await get('/global/health')
  if (!health) {
    return {
      detected: false,
      baseUrl,
      model: null,
      message: `No OpenCode server responded at ${baseUrl}. Start it with "opencode serve".`
    }
  }
  if (health.status === 401 || health.status === 403) {
    return {
      detected: true,
      baseUrl,
      model: null,
      message: 'OpenCode server detected (password required).'
    }
  }
  if (!health.ok) {
    return {
      detected: false,
      baseUrl,
      model: null,
      message: `OpenCode server at ${baseUrl} returned HTTP ${health.status}.`
    }
  }

  for (const path of ['/provider', '/config/providers', '/api/model/default']) {
    const response = await get(path)
    if (!response?.ok) continue
    try {
      const model = extractDetectedModel(await response.json())
      if (model) {
        return { detected: true, baseUrl, model, message: 'OpenCode server detected.' }
      }
    } catch {
      // Try the next candidate endpoint.
    }
  }

  return {
    detected: true,
    baseUrl,
    model: null,
    message: 'OpenCode server detected.'
  }
}

export interface ManagedServerProcess {
  kill(): void
}

export interface EnsureOpenCodeServerOptions {
  baseUrl?: string
  password?: string
  fetchFn?: FetchLike
  timeoutMs?: number
  pollAttempts?: number
  pollIntervalMs?: number
  sleep?: (ms: number) => Promise<void>
  spawnServer?: (info: {
    baseUrl: string
    password: string
  }) => ManagedServerProcess | null | undefined | Promise<ManagedServerProcess | null | undefined>
}

export interface EnsureOpenCodeResult {
  detection: OpenCodeDetection
  started: boolean
  password: string
  child?: ManagedServerProcess
}

function defaultSpawnOpenCodeServer(info: {
  baseUrl: string
  password: string
}): ManagedServerProcess {
  const url = new URL(info.baseUrl)
  const child = spawn(
    'opencode',
    ['serve', '--hostname', url.hostname || '127.0.0.1', '--port', url.port || '4096'],
    {
      env: { ...process.env, OPENCODE_SERVER_PASSWORD: info.password },
      stdio: 'ignore',
      windowsHide: true,
      shell: process.platform === 'win32'
    }
  )
  child.on('error', () => {
    // Missing binary etc. — detection simply stays negative.
  })
  return child
}

/**
 * Reuses a running OpenCode server when present; otherwise starts one in the
 * background (`opencode serve`) and waits until it answers. The returned
 * child (when we started it) should be killed on app quit; an externally
 * started server is left alone.
 */
export async function ensureOpenCodeServer(
  options: EnsureOpenCodeServerOptions = {}
): Promise<EnsureOpenCodeResult> {
  const baseUrl = (options.baseUrl?.trim() || DEFAULT_OPENCODE_BASE_URL).replace(/\/+$/, '')
  const password =
    options.password?.trim() ||
    process.env.OPENCODE_SERVER_PASSWORD?.trim() ||
    process.env.OPENCODE_PASSWORD?.trim() ||
    randomBytes(18).toString('base64')
  const fetchFn = options.fetchFn
  const timeoutMs = options.timeoutMs

  let detection = await detectOpenCode({ baseUrl, apiKey: password, fetchFn, timeoutMs })
  if (detection.detected) {
    return { detection, started: false, password }
  }

  let child: ManagedServerProcess | undefined
  try {
    const spawnServer = options.spawnServer ?? defaultSpawnOpenCodeServer
    child = (await spawnServer({ baseUrl, password })) ?? undefined
  } catch {
    child = undefined
  }
  // In-process clients (detection/provider) fall back to this env password.
  process.env.OPENCODE_SERVER_PASSWORD = password

  const attempts = options.pollAttempts ?? 16
  const intervalMs = options.pollIntervalMs ?? 500
  const sleep =
    options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))

  for (let attempt = 0; attempt < attempts; attempt += 1) {
    await sleep(intervalMs)
    detection = await detectOpenCode({ baseUrl, apiKey: password, fetchFn, timeoutMs })
    if (detection.detected) {
      return { detection, started: true, password, child }
    }
  }

  return { detection, started: true, password, child }
}

/**
 * Talks to a locally running OpenCode server (`opencode serve`, default
 * http://127.0.0.1:4096) so HireBridge can reuse the providers/models the
 * user already configured in OpenCode on this PC. Each chat creates a fresh
 * session, prompts it, and returns the assistant text.
 */
export function createOpenCodeProvider(options: OpenCodeProviderOptions = {}): AIProvider {
  const baseUrl = (options.baseUrl?.trim() || DEFAULT_OPENCODE_BASE_URL).replace(
    /\/+$/,
    ''
  )
  const password =
    options.apiKey?.trim() ||
    process.env.OPENCODE_SERVER_PASSWORD?.trim() ||
    process.env.OPENCODE_PASSWORD?.trim() ||
    ''
  const headers = password
    ? {
        authorization: `Basic ${Buffer.from(`opencode:${password}`).toString('base64')}`
      }
    : undefined
  const model = parseModel(options.model ?? '')
  const fetchFn = options.fetchFn ?? fetch

  async function post(path: string, body: unknown): Promise<unknown> {
    try {
      return await postJson({
        providerId: PROVIDER_ID,
        url: `${baseUrl}${path}`,
        headers,
        body,
        fetchFn
      })
    } catch (error) {
      if (error instanceof AIError && error.code === 'network') {
        throw new AIError(
          'network',
          `Could not reach the OpenCode server at ${baseUrl}. Start it with "opencode serve" (set OPENCODE_SERVER_PASSWORD if it asks for a password) and try again.`
        )
      }
      if (error instanceof AIError && error.code === 'auth') {
        throw new AIError(
          'auth',
          'The OpenCode server rejected the password. Check the saved AI key / OPENCODE_SERVER_PASSWORD.'
        )
      }
      throw error
    }
  }

  return {
    id: PROVIDER_ID,

    async chat(messages: ChatMessage[]) {
      const session = await post('/session', {})
      const sessionId = (session as { id?: unknown } | null)?.id
      if (typeof sessionId !== 'string' || sessionId.length === 0) {
        throw new AIError('bad_response', 'opencode returned no session id.')
      }

      const prompt = messages
        .map((message) => `${message.role}: ${message.content}`)
        .join('\n\n')
      const data = await post(`/session/${sessionId}/message`, {
        parts: [{ type: 'text', text: prompt }],
        ...(model ? { model } : {})
      })

      const text = extractText(data)
      if (text === null) {
        throw new AIError('bad_response', 'opencode returned no message content.')
      }
      return text
    }
  }
}

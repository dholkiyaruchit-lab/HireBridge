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

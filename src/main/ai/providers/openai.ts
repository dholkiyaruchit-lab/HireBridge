import {
  AIError,
  type AIProvider,
  type ChatMessage,
  type ChatOptions,
  type FetchLike
} from '../types'

export interface OpenAICompatibleOptions {
  apiKey: string
  model: string
  baseUrl?: string
  providerId?: string
  fetchFn?: FetchLike
}

export interface OpenAIProviderOptions {
  apiKey: string
  model: string
  baseUrl?: string
  fetchFn?: FetchLike
}

function extractContent(data: unknown): string | null {
  if (typeof data !== 'object' || data === null) return null
  const choices = (data as { choices?: unknown }).choices
  if (!Array.isArray(choices) || choices.length === 0) return null
  const first = choices[0] as { message?: { content?: unknown } } | undefined
  const content = first?.message?.content
  return typeof content === 'string' && content.trim().length > 0 ? content : null
}

export function createOpenAICompatibleProvider(
  options: OpenAICompatibleOptions
): AIProvider {
  const providerId = options.providerId ?? 'openai'
  const apiKey = options.apiKey.trim()
  const model = options.model.trim()

  if (!apiKey) throw new AIError('auth', `${providerId} API key is missing.`)
  if (!model) throw new AIError('bad_response', `${providerId}: a model is required.`)

  const baseUrl = (options.baseUrl ?? 'https://api.openai.com/v1').replace(/\/+$/, '')
  const fetchFn = options.fetchFn ?? fetch

  return {
    id: providerId,

    async chat(messages: ChatMessage[], chatOptions: ChatOptions = {}) {
      const body: Record<string, unknown> = { model, messages }
      if (chatOptions.maxTokens !== undefined) body.max_tokens = chatOptions.maxTokens
      if (chatOptions.json) body.response_format = { type: 'json_object' }

      let response: Response
      try {
        response = await fetchFn(`${baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            authorization: `Bearer ${apiKey}`,
            'content-type': 'application/json'
          },
          body: JSON.stringify(body)
        })
      } catch (error) {
        throw new AIError(
          'network',
          `${providerId} could not be reached: ${error instanceof Error ? error.message : String(error)}`
        )
      }

      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          throw new AIError(
            'auth',
            `${providerId} rejected the API key (HTTP ${response.status}).`
          )
        }
        if (response.status === 429) {
          throw new AIError('rate_limit', `${providerId} is rate limited. Try again shortly.`)
        }
        throw new AIError('bad_response', `${providerId} returned HTTP ${response.status}.`)
      }

      let data: unknown
      try {
        data = await response.json()
      } catch {
        throw new AIError('bad_response', `${providerId} returned a non-JSON response.`)
      }

      const content = extractContent(data)
      if (content === null) {
        throw new AIError('bad_response', `${providerId} returned no message content.`)
      }
      return content
    }
  }
}

export function createOpenAIProvider(options: OpenAIProviderOptions): AIProvider {
  return createOpenAICompatibleProvider({ ...options, providerId: 'openai' })
}

export const NVIDIA_DEFAULT_BASE_URL = 'https://integrate.api.nvidia.com/v1'

/** NVIDIA NIM hosted catalog (OpenAI-compatible) / self-hosted NIM containers. */
export function createNvidiaProvider(options: OpenAIProviderOptions): AIProvider {
  return createOpenAICompatibleProvider({
    ...options,
    providerId: 'nvidia',
    baseUrl: options.baseUrl ?? NVIDIA_DEFAULT_BASE_URL
  })
}

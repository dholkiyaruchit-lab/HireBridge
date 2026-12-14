import { AIError, type AIProvider, type FetchLike } from './types'
import { createOpenAIProvider } from './providers/openai'
import { createOpenRouterProvider } from './providers/openrouter'
import { createAnthropicProvider } from './providers/anthropic'
import { createGeminiProvider } from './providers/gemini'
import { createOllamaProvider } from './providers/ollama'

export type AIProviderId = 'openai' | 'anthropic' | 'gemini' | 'openrouter' | 'ollama'

export interface AIProviderConfig {
  provider: AIProviderId
  apiKey?: string
  model: string
  baseUrl?: string
}

export interface AIProviderDeps {
  fetchFn?: FetchLike
}

export function createAIProvider(
  config: AIProviderConfig,
  deps: AIProviderDeps = {}
): AIProvider {
  switch (config.provider) {
    case 'openai':
      return createOpenAIProvider({
        apiKey: config.apiKey ?? '',
        model: config.model,
        baseUrl: config.baseUrl,
        fetchFn: deps.fetchFn
      })
    case 'openrouter':
      return createOpenRouterProvider({
        apiKey: config.apiKey ?? '',
        model: config.model,
        baseUrl: config.baseUrl,
        fetchFn: deps.fetchFn
      })
    case 'anthropic':
      return createAnthropicProvider({
        apiKey: config.apiKey ?? '',
        model: config.model,
        fetchFn: deps.fetchFn
      })
    case 'gemini':
      return createGeminiProvider({
        apiKey: config.apiKey ?? '',
        model: config.model,
        fetchFn: deps.fetchFn
      })
    case 'ollama':
      return createOllamaProvider({
        model: config.model,
        baseUrl: config.baseUrl,
        fetchFn: deps.fetchFn
      })
    default:
      throw new AIError('bad_response', `Unsupported AI provider: ${config.provider}`)
  }
}

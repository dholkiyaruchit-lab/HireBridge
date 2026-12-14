import { createOpenAICompatibleProvider } from './openai'
import type { AIProvider, FetchLike } from '../types'

export interface OpenRouterProviderOptions {
  apiKey: string
  model: string
  baseUrl?: string
  fetchFn?: FetchLike
}

export function createOpenRouterProvider(options: OpenRouterProviderOptions): AIProvider {
  return createOpenAICompatibleProvider({
    ...options,
    providerId: 'openrouter',
    baseUrl: options.baseUrl ?? 'https://openrouter.ai/api/v1'
  })
}

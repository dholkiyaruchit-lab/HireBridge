import type { AIProvider, ChatMessage, ChatOptions, FetchLike } from '../types'
import { postJson, requireModel, requireText } from './shared'

export interface OllamaProviderOptions {
  model: string
  baseUrl?: string
  fetchFn?: FetchLike
}

export function createOllamaProvider(options: OllamaProviderOptions): AIProvider {
  const model = requireModel(options.model, 'ollama')
  const baseUrl = (options.baseUrl ?? 'http://localhost:11434').replace(/\/+$/, '')
  const fetchFn = options.fetchFn ?? fetch

  return {
    id: 'ollama',

    async chat(messages: ChatMessage[], chatOptions: ChatOptions = {}) {
      const body: Record<string, unknown> = {
        model,
        messages,
        stream: false
      }
      if (chatOptions.json) body.format = 'json'
      if (chatOptions.maxTokens !== undefined) {
        body.options = { num_predict: chatOptions.maxTokens }
      }

      const data = await postJson({
        providerId: 'ollama',
        url: `${baseUrl}/api/chat`,
        body,
        fetchFn
      })

      const messageContent = (data as { message?: { content?: unknown } }).message?.content
      const generateContent = (data as { response?: unknown }).response
      return requireText(
        messageContent ?? generateContent,
        'ollama',
        'message content'
      )
    }
  }
}

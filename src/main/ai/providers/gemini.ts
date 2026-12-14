import { AIError, type AIProvider, type ChatMessage, type ChatOptions, type FetchLike } from '../types'
import { postJson, requireApiKey, requireModel, requireText } from './shared'

export interface GeminiProviderOptions {
  apiKey: string
  model: string
  fetchFn?: FetchLike
}

export function createGeminiProvider(options: GeminiProviderOptions): AIProvider {
  const apiKey = requireApiKey(options.apiKey, 'gemini')
  const model = requireModel(options.model, 'gemini')
  const fetchFn = options.fetchFn ?? fetch

  return {
    id: 'gemini',

    async chat(messages: ChatMessage[], chatOptions: ChatOptions = {}) {
      const system = messages
        .filter((message) => message.role === 'system')
        .map((message) => message.content)
        .join('\n\n')

      const body: Record<string, unknown> = {
        contents: messages
          .filter((message) => message.role !== 'system')
          .map((message) => ({
            role: message.role === 'assistant' ? 'model' : 'user',
            parts: [{ text: message.content }]
          }))
      }
      if (system) body.systemInstruction = { parts: [{ text: system }] }

      const generationConfig: Record<string, unknown> = {}
      if (chatOptions.maxTokens !== undefined) {
        generationConfig.maxOutputTokens = chatOptions.maxTokens
      }
      if (chatOptions.json) generationConfig.responseMimeType = 'application/json'
      if (Object.keys(generationConfig).length > 0) body.generationConfig = generationConfig

      const url =
        `https://generativelanguage.googleapis.com/v1beta/models/` +
        `${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`

      const data = await postJson({
        providerId: 'gemini',
        url,
        body,
        fetchFn
      })

      const candidates = (data as { candidates?: unknown }).candidates
      if (!Array.isArray(candidates) || candidates.length === 0) {
        throw new AIError('bad_response', 'gemini returned no message content.')
      }

      const parts = (
        candidates[0] as { content?: { parts?: { text?: unknown }[] } } | undefined
      )?.content?.parts
      const text = Array.isArray(parts)
        ? parts
            .map((part) => part.text)
            .filter((value): value is string => typeof value === 'string')
            .join('')
        : ''

      return requireText(text, 'gemini', 'message content')
    }
  }
}

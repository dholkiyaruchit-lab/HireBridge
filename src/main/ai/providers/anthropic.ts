import { AIError, type AIProvider, type ChatMessage, type ChatOptions, type FetchLike } from '../types'
import { postJson, requireApiKey, requireModel, requireText } from './shared'

export interface AnthropicProviderOptions {
  apiKey: string
  model: string
  fetchFn?: FetchLike
}

export function createAnthropicProvider(options: AnthropicProviderOptions): AIProvider {
  const apiKey = requireApiKey(options.apiKey, 'anthropic')
  const model = requireModel(options.model, 'anthropic')
  const fetchFn = options.fetchFn ?? fetch

  return {
    id: 'anthropic',

    async chat(messages: ChatMessage[], chatOptions: ChatOptions = {}) {
      const systemParts = messages
        .filter((message) => message.role === 'system')
        .map((message) => message.content)
      if (chatOptions.json) {
        systemParts.push('Respond with only a valid JSON object.')
      }

      const body: Record<string, unknown> = {
        model,
        max_tokens: chatOptions.maxTokens ?? 1024,
        messages: messages
          .filter((message) => message.role !== 'system')
          .map((message) => ({ role: message.role, content: message.content }))
      }
      if (systemParts.length > 0) body.system = systemParts.join('\n\n')

      const data = await postJson({
        providerId: 'anthropic',
        url: 'https://api.anthropic.com/v1/messages',
        headers: {
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01'
        },
        body,
        fetchFn
      })

      const blocks = (data as { content?: unknown }).content
      if (!Array.isArray(blocks)) {
        throw new AIError('bad_response', 'anthropic returned no message content.')
      }

      const text = blocks
        .filter(
          (block): block is { type: string; text?: unknown } =>
            typeof block === 'object' && block !== null
        )
        .filter((block) => block.type === 'text')
        .map((block) => block.text)
        .filter((value): value is string => typeof value === 'string')
        .join('')

      return requireText(text, 'anthropic', 'message content')
    }
  }
}

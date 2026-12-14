export type ChatRole = 'system' | 'user' | 'assistant'

export interface ChatMessage {
  role: ChatRole
  content: string
}

export interface ChatOptions {
  json?: boolean
  maxTokens?: number
}

export interface AIProvider {
  id: string
  chat(messages: ChatMessage[], options?: ChatOptions): Promise<string>
}

export type AIErrorCode = 'auth' | 'rate_limit' | 'network' | 'bad_response'

export class AIError extends Error {
  constructor(
    readonly code: AIErrorCode,
    message: string
  ) {
    super(message)
    this.name = 'AIError'
  }
}

export type FetchLike = typeof fetch

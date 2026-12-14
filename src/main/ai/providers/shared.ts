import { AIError, type FetchLike } from '../types'

export interface JsonPostRequest {
  providerId: string
  url: string
  headers?: Record<string, string>
  body: unknown
  fetchFn: FetchLike
}

export function requireApiKey(apiKey: string, providerId: string): string {
  const trimmed = apiKey.trim()
  if (!trimmed) throw new AIError('auth', `${providerId} API key is missing.`)
  return trimmed
}

export function requireModel(model: string, providerId: string): string {
  const trimmed = model.trim()
  if (!trimmed) throw new AIError('bad_response', `${providerId}: a model is required.`)
  return trimmed
}

export function normalizeHttpStatus(response: Response, providerId: string): void {
  if (response.ok) return
  if (response.status === 401 || response.status === 403) {
    throw new AIError('auth', `${providerId} rejected the API key (HTTP ${response.status}).`)
  }
  if (response.status === 429) {
    throw new AIError('rate_limit', `${providerId} is rate limited. Try again shortly.`)
  }
  throw new AIError('bad_response', `${providerId} returned HTTP ${response.status}.`)
}

export function requireText(value: unknown, providerId: string, label: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new AIError('bad_response', `${providerId} returned no ${label}.`)
  }
  return value
}

export async function postJson(request: JsonPostRequest): Promise<unknown> {
  let response: Response
  try {
    response = await request.fetchFn(request.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...request.headers },
      body: JSON.stringify(request.body)
    })
  } catch (error) {
    throw new AIError(
      'network',
      `${request.providerId} could not be reached: ${
        error instanceof Error ? error.message : String(error)
      }`
    )
  }

  normalizeHttpStatus(response, request.providerId)

  try {
    return await response.json()
  } catch {
    throw new AIError('bad_response', `${request.providerId} returned a non-JSON response.`)
  }
}

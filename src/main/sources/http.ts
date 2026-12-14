import type { FetchLike } from '../ai/types'

export type SourceErrorCode =
  | 'invalid_url'
  | 'invalid_job'
  | 'config'
  | 'network'
  | 'timeout'
  | 'http'
  | 'bad_json'

export class SourceError extends Error {
  constructor(
    readonly code: SourceErrorCode,
    message: string,
    readonly status?: number
  ) {
    super(message)
    this.name = 'SourceError'
  }
}

export interface HttpJsonOptions {
  timeoutMs?: number
  retries?: number
  fetchFn?: FetchLike
}

const DEFAULT_TIMEOUT_MS = 15_000
const DEFAULT_RETRIES = 1

function validateUrl(url: string): URL {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    throw new SourceError('invalid_url', `Not a valid URL: ${url}`)
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new SourceError('invalid_url', `Only http(s) URLs are supported: ${url}`)
  }
  return parsed
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || status >= 500
}

export async function httpJson<T>(
  url: string,
  init: RequestInit = {},
  options: HttpJsonOptions = {}
): Promise<T> {
  const parsed = validateUrl(url)
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const retries = options.retries ?? DEFAULT_RETRIES
  const fetchFn = options.fetchFn ?? fetch

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)

    let response: Response
    try {
      response = await fetchFn(parsed.toString(), { ...init, signal: controller.signal })
    } catch (error) {
      const timedOut =
        controller.signal.aborted ||
        (error instanceof Error && error.name === 'AbortError')
      if (attempt < retries) continue
      if (timedOut) {
        throw new SourceError(
          'timeout',
          `Request timed out after ${timeoutMs}ms: ${parsed.toString()}`
        )
      }
      throw new SourceError(
        'network',
        `Could not reach ${parsed.toString()}: ${
          error instanceof Error ? error.message : String(error)
        }`
      )
    } finally {
      clearTimeout(timer)
    }

    if (!response.ok) {
      if (isRetryableStatus(response.status) && attempt < retries) continue
      const body = await response.text().catch(() => '')
      throw new SourceError(
        'http',
        `HTTP ${response.status} from ${parsed.toString()}${
          body ? `: ${body.slice(0, 200)}` : ''
        }`,
        response.status
      )
    }

    try {
      return (await response.json()) as T
    } catch {
      throw new SourceError(
        'bad_json',
        `Expected JSON from ${parsed.toString()}, got a different body.`
      )
    }
  }

  throw new SourceError('network', `Request failed: ${parsed.toString()}`)
}

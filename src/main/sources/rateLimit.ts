export interface RateLimiterDeps {
  now?: () => number
  sleep?: (ms: number) => Promise<void>
}

/**
 * Serializes requests so consecutive calls are at least `minIntervalMs` apart.
 * One adapter instance owns one limiter, so paginated calls also stay spaced.
 */
export function createRateLimiter(
  minIntervalMs = 1000,
  deps: RateLimiterDeps = {}
): () => Promise<void> {
  const now = deps.now ?? Date.now
  const sleep =
    deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))

  let lastStartedAt = Number.NEGATIVE_INFINITY
  let queue: Promise<void> = Promise.resolve()

  return function acquire(): Promise<void> {
    const task = queue.then(async () => {
      const remaining = minIntervalMs - (now() - lastStartedAt)
      if (remaining > 0) await sleep(remaining)
      lastStartedAt = now()
    })
    queue = task.catch(() => undefined)
    return task
  }
}

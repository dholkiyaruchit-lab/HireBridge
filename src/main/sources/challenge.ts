/**
 * Raised by browser-backed adapters when a site shows a bot wall. The
 * scheduler treats this separately from ordinary failures: it marks the
 * source `challenged` so the UI can ask the user to complete the check in a
 * visible browser instead of hammering the site again.
 */
export class ChallengeError extends Error {
  constructor(
    message = 'Bot challenge detected. Complete the check in the browser, then try again.',
    readonly sourceId?: string
  ) {
    super(message)
    this.name = 'ChallengeError'
  }
}

export function isChallengeError(error: unknown): boolean {
  return (
    error instanceof ChallengeError ||
    (error instanceof Error && error.name === 'ChallengeError')
  )
}

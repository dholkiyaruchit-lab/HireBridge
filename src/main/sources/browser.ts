import { ChallengeError } from './challenge'

export interface BrowserPageLike {
  goto(
    url: string,
    options?: { timeout?: number; waitUntil?: string }
  ): Promise<unknown>
  url(): string
  title(): Promise<string>
  content(): Promise<string>
}

export interface BrowserContextLike {
  newPage(): Promise<BrowserPageLike>
  close(): Promise<void>
}

export interface LaunchContextOptions {
  profileDir: string
  headed: boolean
  channel: 'chrome' | 'msedge'
}

export type LaunchPersistentContext = (
  options: LaunchContextOptions
) => Promise<BrowserContextLike>

export interface ChallengeState {
  sourceId: string
  requestedAt: number
  /** Absolute deadline (epoch ms) by which the challenge must be resolved. */
  deadlineMs: number
  /** How long the run waited, in milliseconds. */
  timeoutMs: number
}

export interface BrowserManagerOptions {
  profileDir: string
  headed?: boolean
  launchContext?: LaunchPersistentContext
  challengeTimeoutMs?: number
  pollIntervalMs?: number
  now?: () => number
  onChallenge?: (state: ChallengeState) => void
  onChallengeResolved?: (sourceId: string) => void
}

export interface GetPageOptions {
  sourceId?: string
  timeoutMs?: number
  challengeTimeoutMs?: number
}

export interface BrowserManager {
  readonly launchCount: number
  getPage(url: string, options?: GetPageOptions): Promise<BrowserPageLike>
  requestChallenge(sourceId: string, timeoutMs?: number): ChallengeState
  resolveChallenge(sourceId?: string): boolean
  getChallengeState(sourceId?: string): ChallengeState | null
  getState(sourceId: string): 'healthy' | 'challenged'
  isChallenged(sourceId?: string): boolean
  close(): Promise<void>
}

export const DEFAULT_CHALLENGE_TIMEOUT_MS = 600_000

const CHALLENGE_TITLE_PATTERNS = [
  /are you (a )?robot/i,
  /verify you are human/i,
  /security check/i,
  /access denied/i,
  /just a moment/i,
  /captcha/i,
  /unusual traffic/i
]

const CHALLENGE_TEXT_PATTERNS = [
  /complete the captcha/i,
  /verify you are not a robot/i,
  /are you a robot/i,
  /unusual traffic from your computer network/i,
  /access to this page has been denied/i,
  /press and hold to confirm/i
]

const KNOWN_SOURCE_HOSTS = new Set([
  'naukri',
  'internshala',
  'unstop',
  'adzuna',
  'jooble',
  'remotive',
  'remoteok',
  'himalayas',
  'greenhouse',
  'lever',
  'ashby'
])

function sourceIdFromUrl(url: string): string {
  try {
    const host = new URL(url).hostname.replace(/^www\./i, '').toLowerCase()
    const labels = host.split('.').filter(Boolean)
    for (const label of labels) {
      if (KNOWN_SOURCE_HOSTS.has(label)) return label
    }
    return labels[0] ?? 'browser'
  } catch {
    return 'browser'
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function defaultLaunchContext(
  options: LaunchContextOptions
): Promise<BrowserContextLike> {
  const { chromium } = await import('patchright')
  const context = await chromium.launchPersistentContext(options.profileDir, {
    channel: options.channel,
    headless: !options.headed
  })
  return context as unknown as BrowserContextLike
}

/**
 * Lazily launches one persistent Patchright context (system Chrome, falling
 * back to Edge) and reuses it for every page. When a page looks like a bot
 * wall, the run pauses in the `challenged` state for up to the challenge
 * deadline instead of hanging or hammering the site.
 */
export function createBrowserManager(options: BrowserManagerOptions): BrowserManager {
  const headed = options.headed ?? false
  const launchContext = options.launchContext ?? defaultLaunchContext
  const challengeTimeoutMs =
    options.challengeTimeoutMs !== undefined &&
    Number.isFinite(options.challengeTimeoutMs) &&
    options.challengeTimeoutMs >= 0
      ? options.challengeTimeoutMs
      : DEFAULT_CHALLENGE_TIMEOUT_MS
  const pollIntervalMs =
    options.pollIntervalMs !== undefined &&
    Number.isFinite(options.pollIntervalMs) &&
    options.pollIntervalMs > 0
      ? options.pollIntervalMs
      : 250
  const now = options.now ?? (() => Date.now())

  const challenges = new Map<string, ChallengeState>()
  let context: BrowserContextLike | undefined
  let launchPromise: Promise<BrowserContextLike> | undefined
  let launchAttempts = 0

  async function launchWithFallback(): Promise<BrowserContextLike> {
    let lastError: unknown
    for (const channel of ['chrome', 'msedge'] as const) {
      launchAttempts += 1
      try {
        return await launchContext({
          profileDir: options.profileDir,
          headed,
          channel
        })
      } catch (error) {
        lastError = error
      }
    }
    throw lastError instanceof Error
      ? lastError
      : new Error(`Could not launch a browser: ${String(lastError)}`)
  }

  async function getContext(): Promise<BrowserContextLike> {
    if (context) return context
    launchPromise ??= launchWithFallback()
      .then((launched) => {
        context = launched
        return launched
      })
      .finally(() => {
        launchPromise = undefined
      })
    return launchPromise
  }

  function requestChallenge(
    sourceId: string,
    timeoutMs: number = challengeTimeoutMs
  ): ChallengeState {
    const existing = challenges.get(sourceId)
    if (existing) return existing

    const requestedAt = now()
    const state: ChallengeState = {
      sourceId,
      requestedAt,
      deadlineMs: requestedAt + timeoutMs,
      timeoutMs
    }
    challenges.set(sourceId, state)
    try {
      options.onChallenge?.(state)
    } catch {
      // Listener errors must not break the browser state machine.
    }
    return state
  }

  function resolveChallenge(sourceId?: string): boolean {
    const target =
      sourceId ??
      challenges.keys().next().value
    if (!target) return false
    const existed = challenges.delete(target)
    if (existed) {
      try {
        options.onChallengeResolved?.(target)
      } catch {
        // Listener errors must not break the browser state machine.
      }
    }
    return existed
  }

  function getChallengeState(sourceId?: string): ChallengeState | null {
    if (sourceId) return challenges.get(sourceId) ?? null
    const first = challenges.values().next().value
    return first ?? null
  }

  async function looksChallenged(page: BrowserPageLike): Promise<boolean> {
    try {
      const [title, content] = await Promise.all([page.title(), page.content()])
      return (
        CHALLENGE_TITLE_PATTERNS.some((pattern) => pattern.test(title)) ||
        CHALLENGE_TEXT_PATTERNS.some((pattern) => pattern.test(content))
      )
    } catch {
      return false
    }
  }

  async function waitForChallengeResolution(state: ChallengeState): Promise<void> {
    while (challenges.get(state.sourceId) === state) {
      const remainingMs = state.deadlineMs - now()
      if (remainingMs <= 0) {
        throw new ChallengeError(
          `Bot challenge for ${state.sourceId} was not completed within ${Math.round(
            state.timeoutMs / 60_000
          )} minutes.`,
          state.sourceId
        )
      }
      await sleep(Math.min(pollIntervalMs, remainingMs))
    }
  }

  async function getPage(
    url: string,
    pageOptions: GetPageOptions = {}
  ): Promise<BrowserPageLike> {
    const browserContext = await getContext()
    const page = await browserContext.newPage()
    await page.goto(url, {
      waitUntil: 'domcontentloaded',
      timeout: pageOptions.timeoutMs ?? 30_000
    })

    if (await looksChallenged(page)) {
      const sourceId = pageOptions.sourceId ?? sourceIdFromUrl(url)
      const state = requestChallenge(sourceId, pageOptions.challengeTimeoutMs)
      await waitForChallengeResolution(state)
    }

    return page
  }

  async function close(): Promise<void> {
    const launched = context
    context = undefined
    launchPromise = undefined
    await launched?.close()
  }

  return {
    get launchCount() {
      return launchAttempts
    },
    getPage,
    requestChallenge,
    resolveChallenge,
    getChallengeState,
    getState(sourceId) {
      return challenges.has(sourceId) ? 'challenged' : 'healthy'
    },
    isChallenged(sourceId) {
      return sourceId
        ? challenges.has(sourceId)
        : challenges.size > 0
    },
    close
  }
}

import { describe, expect, test, vi } from 'vitest'
import {
  createBrowserManager,
  type BrowserContextLike,
  type BrowserPageLike,
  type LaunchContextOptions
} from '../../src/main/sources/browser'
import { ChallengeError } from '../../src/main/sources/challenge'

class FakePage implements BrowserPageLike {
  currentUrl = 'about:blank'

  constructor(private readonly context: FakeContext) {}

  async goto(url: string): Promise<void> {
    this.currentUrl = url
  }

  url(): string {
    return this.currentUrl
  }

  async title(): Promise<string> {
    return this.context.challenge ? 'Are you a robot?' : 'Job listings'
  }

  async content(): Promise<string> {
    return this.context.challenge
      ? '<html><body>Please complete the captcha to verify you are not a robot.</body></html>'
      : '<html><body>Fresh job listings for you.</body></html>'
  }
}

class FakeContext implements BrowserContextLike {
  challenge = false
  closed = false
  pages: FakePage[] = []

  async newPage(): Promise<FakePage> {
    const page = new FakePage(this)
    this.pages.push(page)
    return page
  }

  async close(): Promise<void> {
    this.closed = true
  }
}

function fakeFactory(context: BrowserContextLike, attempts: LaunchContextOptions[]) {
  return vi.fn(async (options: LaunchContextOptions) => {
    attempts.push(options)
    return context
  })
}

describe('browser manager launch', () => {
  test('lazily launches once and reuses the persistent context', async () => {
    const context = new FakeContext()
    const attempts: LaunchContextOptions[] = []
    const launchContext = fakeFactory(context, attempts)
    const manager = createBrowserManager({
      profileDir: 'C:\\fake\\hirebridge-profile',
      launchContext
    })

    expect(launchContext).not.toHaveBeenCalled()

    const first = await manager.getPage('https://www.naukri.com/react-jobs')
    const second = await manager.getPage('https://www.naukri.com/python-jobs')

    expect(launchContext).toHaveBeenCalledTimes(1)
    expect(manager.launchCount).toBe(1)
    expect(attempts[0]).toMatchObject({
      profileDir: 'C:\\fake\\hirebridge-profile',
      headed: false,
      channel: 'chrome'
    })
    expect(first.url()).toBe('https://www.naukri.com/react-jobs')
    expect(second.url()).toBe('https://www.naukri.com/python-jobs')
    expect(context.pages).toHaveLength(2)
  })

  test('falls back from chrome to msedge when chrome is unavailable', async () => {
    const context = new FakeContext()
    const attempts: LaunchContextOptions[] = []
    const launchContext = vi.fn(async (options: LaunchContextOptions) => {
      attempts.push(options)
      if (options.channel === 'chrome') throw new Error('chrome executable missing')
      return context
    })
    const manager = createBrowserManager({
      profileDir: 'C:\\fake\\hirebridge-profile',
      launchContext
    })

    await manager.getPage('https://www.naukri.com/react-jobs')

    expect(attempts.map((attempt) => attempt.channel)).toEqual(['chrome', 'msedge'])
    expect(manager.launchCount).toBe(2)
  })

  test('close closes the context and a later getPage relaunches', async () => {
    const context = new FakeContext()
    const launchContext = fakeFactory(context, [])
    const manager = createBrowserManager({
      profileDir: 'C:\\fake\\hirebridge-profile',
      launchContext
    })

    await manager.getPage('https://www.naukri.com/react-jobs')
    await manager.close()
    expect(context.closed).toBe(true)

    await manager.getPage('https://www.naukri.com/python-jobs')
    expect(launchContext).toHaveBeenCalledTimes(2)
    expect(manager.launchCount).toBe(2)
  })
})

describe('browser manager challenge statemachine', () => {
  test('requestChallenge exposes a 10-minute deadline and resolveChallenge restores healthy', () => {
    const manager = createBrowserManager({
      profileDir: 'C:\\fake\\hirebridge-profile',
      launchContext: fakeFactory(new FakeContext(), []),
      now: () => 2_000_000
    })

    expect(manager.getState('naukri')).toBe('healthy')
    expect(manager.getChallengeState('naukri')).toBeNull()

    const state = manager.requestChallenge('naukri')
    expect(state).toMatchObject({
      sourceId: 'naukri',
      requestedAt: 2_000_000,
      deadlineMs: 2_600_000,
      timeoutMs: 600_000
    })
    expect(manager.getState('naukri')).toBe('challenged')
    expect(manager.isChallenged('naukri')).toBe(true)
    // Re-requesting keeps the original deadline.
    expect(manager.requestChallenge('naukri')?.deadlineMs).toBe(2_600_000)

    expect(manager.resolveChallenge()).toBe(true)
    expect(manager.getState('naukri')).toBe('healthy')
    expect(manager.getChallengeState('naukri')).toBeNull()
    expect(manager.resolveChallenge()).toBe(false)
  })

  test('a solvable challenge pauses getPage, then returns the page after resolve', async () => {
    const context = new FakeContext()
    context.challenge = true
    const manager = createBrowserManager({
      profileDir: 'C:\\fake\\hirebridge-profile',
      launchContext: fakeFactory(context, []),
      challengeTimeoutMs: 60_000,
      pollIntervalMs: 5
    })

    const pending = manager.getPage('https://www.naukri.com/react-jobs', {
      sourceId: 'naukri'
    })

    await vi.waitFor(() => {
      expect(manager.getState('naukri')).toBe('challenged')
    })
    expect(manager.getChallengeState('naukri')?.sourceId).toBe('naukri')

    context.challenge = false
    expect(manager.resolveChallenge('naukri')).toBe(true)

    const page = await pending
    expect(page.url()).toBe('https://www.naukri.com/react-jobs')
    expect(manager.getState('naukri')).toBe('healthy')
  })

  test('an unsolved challenge times out with ChallengeError and stays surfaced', async () => {
    const context = new FakeContext()
    context.challenge = true
    const manager = createBrowserManager({
      profileDir: 'C:\\fake\\hirebridge-profile',
      launchContext: fakeFactory(context, []),
      challengeTimeoutMs: 30,
      pollIntervalMs: 5
    })

    await expect(
      manager.getPage('https://www.naukri.com/react-jobs', { sourceId: 'naukri' })
    ).rejects.toBeInstanceOf(ChallengeError)

    expect(manager.getState('naukri')).toBe('challenged')
    expect(manager.getChallengeState('naukri')).toMatchObject({
      sourceId: 'naukri',
      timeoutMs: 30
    })
  })
})

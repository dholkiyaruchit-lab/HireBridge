import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { createAdzunaSource } from '../../src/main/sources/adapters/adzuna'
import { createJoobleSource } from '../../src/main/sources/adapters/jooble'
import { createRateLimiter } from '../../src/main/sources/rateLimit'

function fixture(name: string): unknown {
  return JSON.parse(
    readFileSync(join(process.cwd(), 'tests', 'fixtures', 'json', `${name}.json`), 'utf8')
  )
}

interface FetchCall {
  url: string
  init: RequestInit
}

function jsonFetch(body: unknown, calls: FetchCall[] = []): typeof fetch {
  return (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} })
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'content-type': 'application/json' }
    })
  }) as typeof fetch
}

describe('adzuna adapter', () => {
  test('maps fixture results and sends credentials, query, and page', async () => {
    const calls: FetchCall[] = []
    const source = createAdzunaSource({
      appId: 'my-id',
      appKey: 'my-key',
      country: 'in',
      fetchFn: jsonFetch(fixture('adzuna'), calls)
    })

    const jobs = await source.search({
      keywords: 'react developer',
      location: 'Ahmedabad'
    })

    expect(source.id).toBe('adzuna')
    expect(source.kind).toBe('discover')
    expect(jobs).toHaveLength(2)

    expect(jobs[0]).toMatchObject({
      sourceId: 'adzuna',
      externalId: 'adz-1',
      title: 'Software Engineer Intern',
      company: 'Acme Technologies',
      location: 'Ahmedabad, Gujarat',
      jobType: 'internship',
      // The JD names hr@acme.example, so Task 15's classifier prefers email
      // over Adzuna's redirect link.
      applyMethod: 'email',
      url: 'https://acme.example/careers/adz-1',
      companyDomain: 'acme.example',
      postedAt: '2026-12-10T08:00:00Z'
    })
    expect(jobs[0]?.salaryText).toMatch(/3,00,000/)
    expect(jobs[0]?.description).not.toContain('<')
    expect(jobs[0]?.description).toContain('hr@acme.example')

    expect(jobs[1]).toMatchObject({ externalId: 'adz-2', jobType: 'trainee' })
    expect(jobs[1]?.salaryText).toBeNull()

    expect(calls).toHaveLength(1)
    const request = new URL(calls[0]!.url)
    expect(request.origin + request.pathname).toBe(
      'https://api.adzuna.com/v1/api/jobs/in/search/1'
    )
    expect(request.searchParams.get('app_id')).toBe('my-id')
    expect(request.searchParams.get('app_key')).toBe('my-key')
    expect(request.searchParams.get('what')).toBe('react developer')
    expect(request.searchParams.get('where')).toBe('Ahmedabad')
  })

  test('raises a config error without credentials', () => {
    expect(() => createAdzunaSource({ appId: '', appKey: 'key' })).toThrow(/app id/i)
    expect(() => createAdzunaSource({ appId: 'id', appKey: '  ' })).toThrow(/app key/i)
  })
})

describe('jooble adapter', () => {
  test('posts the search body and maps fixture jobs', async () => {
    const calls: FetchCall[] = []
    const source = createJoobleSource({
      apiKey: 'jooble-key',
      country: 'in',
      fetchFn: jsonFetch(fixture('jooble'), calls)
    })

    const jobs = await source.search({ keywords: 'react', location: 'Pune' })

    expect(source.id).toBe('jooble')
    expect(jobs).toHaveLength(2)
    expect(jobs[0]).toMatchObject({
      sourceId: 'jooble',
      externalId: '41001',
      title: 'Junior React Developer',
      company: 'Beta Labs',
      location: 'Pune, Maharashtra',
      jobType: 'job',
      salaryText: '₹4,00,000 - ₹7,00,000',
      url: 'https://beta.example/jobs/12',
      companyDomain: 'beta.example'
    })
    expect(jobs[1]).toMatchObject({ jobType: 'internship' })
    expect(jobs[0]?.description).not.toContain('<')

    expect(calls).toHaveLength(1)
    expect(calls[0]?.url).toBe('https://jooble.org/api/jooble-key')
    expect(calls[0]?.init.method).toBe('POST')
    const body = JSON.parse(String(calls[0]?.init.body))
    expect(body).toEqual({ keywords: 'react', location: 'Pune', page: 1 })
  })

  test('raises a config error without an api key', () => {
    expect(() => createJoobleSource({ apiKey: '   ' })).toThrow(/api key/i)
  })
})

describe('rate limiter', () => {
  test('waits out the interval between calls', async () => {
    let clock = 0
    const waits: number[] = []
    const limit = createRateLimiter(1000, {
      now: () => clock,
      sleep: async (ms) => {
        waits.push(ms)
        clock += ms
      }
    })

    await limit()
    clock += 250
    await limit()

    expect(waits).toEqual([750])
  })
})

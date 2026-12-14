import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { createAshbySource } from '../../src/main/sources/adapters/ashby'
import { createGreenhouseSource } from '../../src/main/sources/adapters/greenhouse'
import { createLeverSource } from '../../src/main/sources/adapters/lever'

function fixture(name: string): unknown {
  return JSON.parse(
    readFileSync(join(process.cwd(), 'tests', 'fixtures', 'json', `${name}.json`), 'utf8')
  )
}

interface FetchCall {
  url: string
  init: RequestInit
}

function jsonFetch(
  body: unknown,
  calls: FetchCall[] = [],
  status = 200
): typeof fetch {
  return (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} })
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' }
    })
  }) as typeof fetch
}

describe('greenhouse adapter', () => {
  test('fetches a company board and maps jobs', async () => {
    const calls: FetchCall[] = []
    const source = createGreenhouseSource({ fetchFn: jsonFetch(fixture('greenhouse'), calls) })

    expect(source.kind).toBe('company')
    const jobs = await source.fetchForCompany!('acme')

    expect(jobs).toHaveLength(2)
    expect(jobs[0]).toMatchObject({
      sourceId: 'greenhouse',
      externalId: '401',
      title: 'Backend Engineer Intern',
      company: 'Acme',
      location: 'Bengaluru, India',
      jobType: 'internship',
      url: 'https://boards.greenhouse.io/acme/jobs/401',
      applyUrl: 'https://boards.greenhouse.io/acme/jobs/401',
      postedAt: '2026-12-10T12:00:00-05:00'
    })
    expect(jobs[0]?.description).not.toContain('<')
    expect(jobs[1]).toMatchObject({ title: 'Junior QA Engineer', jobType: 'job' })

    const request = new URL(calls[0]!.url)
    expect(request.origin + request.pathname).toBe(
      'https://boards-api.greenhouse.io/v1/boards/acme/jobs'
    )
    expect(request.searchParams.get('content')).toBe('true')
  })

  test('returns an empty list when the board slug is unknown', async () => {
    const source = createGreenhouseSource({ fetchFn: jsonFetch({}, [], 404) })
    await expect(source.fetchForCompany!('missing')).resolves.toEqual([])
  })
})

describe('lever adapter', () => {
  test('maps postings, salary, and epoch timestamps', async () => {
    const calls: FetchCall[] = []
    const source = createLeverSource({ fetchFn: jsonFetch(fixture('lever'), calls) })
    const jobs = await source.fetchForCompany!('acme')

    expect(jobs).toHaveLength(2)
    expect(jobs[0]).toMatchObject({
      sourceId: 'lever',
      externalId: 'lev-1',
      title: 'Frontend Developer',
      company: 'Acme',
      location: 'Pune, India',
      jobType: 'job',
      salaryText: '₹6,00,000 – ₹9,00,000 per year',
      url: 'https://jobs.lever.co/acme/lev-1',
      applyUrl: 'https://jobs.lever.co/acme/lev-1/apply',
      postedAt: new Date(1797000000000).toISOString()
    })
    expect(jobs[1]).toMatchObject({ title: 'Data Science Intern', jobType: 'internship' })
    expect(jobs[1]?.description).not.toContain('<')

    expect(calls[0]?.url).toBe('https://api.lever.co/v0/postings/acme?mode=json')
  })

  test('returns an empty list for a missing slug', async () => {
    const source = createLeverSource({ fetchFn: jsonFetch({}, [], 404) })
    await expect(source.fetchForCompany!('missing')).resolves.toEqual([])
  })
})

describe('ashby adapter', () => {
  test('maps the public job board payload', async () => {
    const calls: FetchCall[] = []
    const source = createAshbySource({ fetchFn: jsonFetch(fixture('ashby'), calls) })
    const jobs = await source.fetchForCompany!('acme')

    expect(jobs).toHaveLength(2)
    expect(jobs[0]).toMatchObject({
      sourceId: 'ashby',
      externalId: 'ash-1',
      title: 'Software Engineer Intern',
      company: 'Acme',
      location: 'Remote - India',
      jobType: 'internship',
      salaryText: '₹30,000 per month',
      url: 'https://jobs.ashbyhq.com/acme/ash-1',
      applyUrl: 'https://jobs.ashbyhq.com/acme/ash-1/application',
      postedAt: '2026-12-09T10:00:00.000Z'
    })
    expect(jobs[1]).toMatchObject({ title: 'Product Designer', jobType: 'job' })
    expect(jobs[1]?.description).toContain('Design clean interfaces.')

    expect(calls[0]?.url).toBe(
      'https://api.ashbyhq.com/posting-api/job-board/acme?includeCompensation=true'
    )
  })

  test('returns an empty list for a missing slug', async () => {
    const source = createAshbySource({ fetchFn: jsonFetch({}, [], 404) })
    await expect(source.fetchForCompany!('missing')).resolves.toEqual([])
  })
})

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { createHimalayasSource } from '../../src/main/sources/adapters/himalayas'
import { createRemoteOkSource } from '../../src/main/sources/adapters/remoteok'
import { createRemotiveSource } from '../../src/main/sources/adapters/remotive'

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

describe('remotive adapter', () => {
  test('searches the fixture feed and maps remote locations and salaries', async () => {
    const calls: FetchCall[] = []
    const source = createRemotiveSource({ fetchFn: jsonFetch(fixture('remotive'), calls) })

    const jobs = await source.search({ keywords: 'react' })

    expect(source.id).toBe('remotive')
    expect(jobs).toHaveLength(2)
    expect(jobs[0]).toMatchObject({
      sourceId: 'remotive',
      externalId: '1680495',
      title: 'Frontend Engineering Intern',
      company: 'Acme Remote',
      location: 'Remote (India)',
      jobType: 'internship',
      salaryText: '₹25,000/month',
      companyDomain: 'acme.example',
      applyMethod: 'email',
      postedAt: '2026-12-11T20:18:13'
    })
    expect(jobs[0]?.description).not.toContain('<')
    expect(jobs[0]?.description).toContain('careers@acme.example')

    expect(jobs[1]).toMatchObject({
      title: 'React Developer',
      location: 'Remote',
      jobType: 'job',
      salaryText: null
    })

    expect(calls).toHaveLength(1)
    const request = new URL(calls[0]!.url)
    expect(request.origin + request.pathname).toBe(
      'https://remotive.com/api/remote-jobs'
    )
    expect(request.searchParams.get('search')).toBe('react')
    expect(request.searchParams.get('limit')).toBe('20')
  })
})

describe('remoteok adapter', () => {
  test('skips the legal notice and maps jobs', async () => {
    const source = createRemoteOkSource({ fetchFn: jsonFetch(fixture('remoteok')) })
    const jobs = await source.search({ keywords: 'react' })

    expect(source.id).toBe('remoteok')
    expect(jobs).toHaveLength(2)
    expect(jobs[0]).toMatchObject({
      sourceId: 'remoteok',
      externalId: '1138907',
      title: 'Junior Frontend Engineer',
      company: 'Acme',
      location: 'Remote (US Only)',
      jobType: 'job',
      salaryText: '$120,000 – $160,000 per year'
    })
    expect(jobs[0]?.description).not.toContain('<')

    // Mentions internships in the description, but the title does not.
    expect(jobs[1]).toMatchObject({ title: 'Marketing Associate', jobType: 'job' })
    expect(jobs[1]?.salaryText).toBeNull()
  })
})

describe('himalayas adapter', () => {
  test('maps the jobs envelope and derives internship only from the title', async () => {
    const calls: FetchCall[] = []
    const source = createHimalayasSource({ fetchFn: jsonFetch(fixture('himalayas'), calls) })

    const jobs = await source.search({ keywords: 'software' })

    expect(source.id).toBe('himalayas')
    expect(jobs).toHaveLength(2)
    expect(jobs[0]).toMatchObject({
      sourceId: 'himalayas',
      title: 'Software Engineer Intern',
      company: 'Acme Himalayas',
      location: 'Remote (India)',
      jobType: 'internship',
      salaryText: '₹25,000 – ₹35,000 per month',
      companyDomain: 'acme.example',
      applyUrl:
        'https://himalayas.app/companies/acme-himalayas/jobs/software-engineer-intern'
    })
    expect(jobs[0]?.postedAt).toBe(new Date(1797260930 * 1000).toISOString())

    expect(jobs[1]).toMatchObject({ title: 'Marketing Associate', jobType: 'job' })
    expect(jobs[1]?.location).toBe('Remote')
    expect(jobs[1]?.salaryText).toBe('$40,000 – $50,000 per year')

    expect(calls[0]?.url).toContain('https://himalayas.app/jobs/api')
  })
})

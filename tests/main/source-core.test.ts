import { afterEach, describe, expect, test, vi } from 'vitest'
import { openDatabase } from '../../src/main/db/database'
import { httpJson, SourceError } from '../../src/main/sources/http'
import { dedupeHash, insertNormalizedJobs, normalizeJob } from '../../src/main/sources/normalize'

let database: ReturnType<typeof openDatabase> | undefined

afterEach(() => {
  database?.close()
  database = undefined
  vi.unstubAllGlobals()
})

describe('dedupeHash', () => {
  test('is stable across case and whitespace', () => {
    const base = normalizeJob(
      {
        title: '  Software Engineer   Intern ',
        company: 'Acme  Pvt Ltd',
        location: ' Ahmedabad ',
        url: 'https://example.com/job/1'
      },
      'test'
    )
    const variant = {
      ...base,
      title: 'software engineer intern',
      company: 'ACME PVT LTD',
      location: 'ahmedabad'
    }

    expect(dedupeHash(base)).toBe(dedupeHash(variant))
    expect(dedupeHash(base)).toMatch(/^[a-f0-9]{40}$/)

    expect(dedupeHash({ ...base, title: 'Backend Engineer' })).not.toBe(dedupeHash(base))
  })
})

describe('httpJson', () => {
  test('rejects malformed and non-http urls', async () => {
    await expect(httpJson('not a url')).rejects.toBeInstanceOf(SourceError)
    await expect(httpJson('not a url')).rejects.toMatchObject({ code: 'invalid_url' })
    await expect(httpJson('ftp://example.com/data')).rejects.toMatchObject({
      code: 'invalid_url'
    })
  })

  test('retries a server error and parses the JSON body', async () => {
    let calls = 0
    const fetchFn = (async () => {
      calls += 1
      return calls === 1
        ? new Response('temporary failure', { status: 500 })
        : new Response(JSON.stringify({ ok: true, jobs: [1, 2] }), {
            status: 200,
            headers: { 'content-type': 'application/json' }
          })
    }) as typeof fetch

    const data = await httpJson<{ ok: boolean; jobs: number[] }>(
      'https://example.com/feed',
      undefined,
      { fetchFn, retries: 1 }
    )

    expect(data).toEqual({ ok: true, jobs: [1, 2] })
    expect(calls).toBe(2)
  })

  test('maps bad JSON and timeouts to typed errors', async () => {
    const badJson = (async () =>
      new Response('<html>nope</html>', {
        status: 200,
        headers: { 'content-type': 'text/html' }
      })) as typeof fetch

    await expect(
      httpJson('https://example.com/feed', undefined, { fetchFn: badJson, retries: 0 })
    ).rejects.toMatchObject({ code: 'bad_json' })

    const hanging = ((_: unknown, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')))
      })) as unknown as typeof fetch

    await expect(
      httpJson('https://example.com/slow', undefined, {
        fetchFn: hanging,
        timeoutMs: 20,
        retries: 0
      })
    ).rejects.toMatchObject({ code: 'timeout' })
  })
})

describe('normalizeJob', () => {
  test('trims fields and infers internship plus an email apply route', () => {
    const job = normalizeJob(
      {
        title: '  Software Engineer   Intern ',
        company: ' Acme  Pvt Ltd ',
        location: ' Ahmedabad ',
        url: ' https://example.com/job/1 ',
        applyUrl: 'mailto:hr@acme.com',
        description: '  Build things. Send your resume to hr@acme.com.  '
      },
      'board'
    )

    expect(job).toMatchObject({
      sourceId: 'board',
      title: 'Software Engineer Intern',
      company: 'Acme Pvt Ltd',
      location: 'Ahmedabad',
      jobType: 'internship',
      applyMethod: 'email',
      applyUrl: 'mailto:hr@acme.com',
      description: 'Build things. Send your resume to hr@acme.com.',
      companyDomain: 'acme.com'
    })
  })

  test('parses experience text into stored year bounds on insert', () => {
    const job = normalizeJob(
      {
        title: 'Junior Developer',
        company: 'Epsilon',
        url: 'https://epsilon.example/jobs/5',
        experienceText: '0 – 2 years'
      },
      'feed'
    )

    expect(job.experienceText).toBe('0 – 2 years')
    expect(job.experienceMinYears).toBe(0)
    expect(job.experienceMaxYears).toBe(2)
    expect(job.applyMethod).toBe('unknown')
  })

  test('classifies external, walk-in, and unknown routes', () => {
    const external = normalizeJob(
      {
        title: 'Junior Developer',
        company: 'Beta',
        url: 'https://beta.example/jobs/2',
        applyUrl: 'https://beta.example/careers/apply'
      },
      'feed'
    )
    expect(external.applyMethod).toBe('external')
    expect(external.companyDomain).toBe('beta.example')

    const walkIn = normalizeJob(
      {
        title: 'Data Entry Trainee',
        company: 'Gamma',
        url: 'https://gamma.example/jobs/3',
        description: 'Walk-in drive on Monday at the Ahmedabad office.'
      },
      'feed'
    )
    expect(walkIn.jobType).toBe('trainee')
    expect(walkIn.applyMethod).toBe('walk_in')

    const unknown = normalizeJob(
      {
        title: 'Graduate Engineer',
        company: 'Delta',
        url: 'https://delta.example/jobs/4',
        description: 'Great team.'
      },
      'feed'
    )
    expect(unknown.applyMethod).toBe('unknown')
  })

  test('rejects jobs without a usable title, company, or absolute url', () => {
    expect(() =>
      normalizeJob(
        { title: ' ', company: 'Acme', url: 'https://example.com/1' },
        'feed'
      )
    ).toThrow(/title/i)

    expect(() =>
      normalizeJob({ title: 'Dev', company: ' ', url: 'https://example.com/1' }, 'feed')
    ).toThrow(/company/i)

    expect(() =>
      normalizeJob({ title: 'Dev', company: 'Acme', url: '/relative/1' }, 'feed')
    ).toThrow(/url/i)
  })
})

describe('insertNormalizedJobs', () => {
  test('skips duplicates in the same batch and across sources', () => {
    database = openDatabase(':memory:')
    const job = normalizeJob(
      {
        title: 'Fresher Developer',
        company: 'Acme',
        location: 'Pune',
        url: 'https://acme.example/jobs/1'
      },
      'board'
    )

    const first = insertNormalizedJobs(database, 'board', [job, { ...job }])
    expect(first).toEqual({ inserted: 1, skipped: 1 })

    const second = insertNormalizedJobs(database, 'another-board', [
      { ...job, url: 'https://another.example/mirror/1' }
    ])
    expect(second).toEqual({ inserted: 0, skipped: 1 })

    const count = database.prepare('SELECT COUNT(*) AS total FROM jobs').get() as {
      total: number
    }
    expect(count.total).toBe(1)

    const row = database
      .prepare('SELECT source_id, title, apply_method FROM jobs')
      .get() as { source_id: string; title: string; apply_method: string }
    expect(row.source_id).toBe('board')
    expect(row.title).toBe('Fresher Developer')
    expect(row.apply_method).toBe('unknown')
  })
})

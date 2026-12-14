import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test, vi } from 'vitest'
import { createNaukriSource } from '../../src/main/sources/adapters/naukri'
import { ChallengeError } from '../../src/main/sources/challenge'

function fixture(name: string): string {
  return readFileSync(join(process.cwd(), 'tests', 'fixtures', 'html', name), 'utf8')
}

function fakeGetPage(html: string, seen: string[] = []) {
  return vi.fn(async (url: string) => {
    seen.push(url)
    return {
      async content() {
        return html
      }
    }
  })
}

describe('naukri adapter', () => {
  test('parses job cards with title, company, location, experience, and url', async () => {
    const source = createNaukriSource({
      getPage: fakeGetPage(fixture('naukri-list.html'))
    })

    const jobs = await source.search({ keywords: 'react developer', location: 'Ahmedabad' })

    expect(source.id).toBe('naukri')
    expect(source.kind).toBe('discover')
    expect(jobs).toHaveLength(2)
    expect(jobs[0]).toMatchObject({
      sourceId: 'naukri',
      externalId: '1234567',
      title: 'React Developer Intern',
      company: 'Acme Technologies',
      location: 'Ahmedabad, Gujarat',
      experienceText: '0-1 Yrs',
      experienceMinYears: 0,
      experienceMaxYears: 1,
      salaryText: '3-5 LPA',
      jobType: 'internship',
      url: 'https://www.naukri.com/job-listings-react-developer-intern-acme-ahmedabad-1234567'
    })
    expect(jobs[0]?.description).toContain('Build React dashboards')

    expect(jobs[1]).toMatchObject({
      externalId: '7654321',
      title: 'Data Analyst',
      company: 'Beta Labs',
      location: 'Remote',
      experienceText: 'Fresher',
      experienceMinYears: 0,
      experienceMaxYears: 0,
      jobType: 'job'
    })
  })

  test('builds slug search and pagination URLs', async () => {
    const seen: string[] = []
    const source = createNaukriSource({
      getPage: fakeGetPage(fixture('naukri-list.html'), seen)
    })

    const jobs = await source.search(
      { keywords: 'react developer', location: 'Ahmedabad' },
      { limit: 40 }
    )

    expect(seen).toEqual([
      'https://www.naukri.com/react-developer-jobs-in-ahmedabad',
      'https://www.naukri.com/react-developer-jobs-in-ahmedabad-2'
    ])
    // The fake serves the same page twice; duplicates are dropped.
    expect(jobs).toHaveLength(2)
  })

  test('challenge markup throws ChallengeError for the scheduler', async () => {
    const source = createNaukriSource({
      getPage: fakeGetPage(
        '<html><body>Please complete the captcha. Are you a robot?</body></html>'
      )
    })

    const result = source.search({ keywords: 'react' })
    await expect(result).rejects.toBeInstanceOf(ChallengeError)
    await expect(result).rejects.toMatchObject({ sourceId: 'naukri' })
  })

  test('a ChallengeError from the browser manager propagates unchanged', async () => {
    const challenge = new ChallengeError('Bot challenge timed out.', 'naukri')
    const source = createNaukriSource({
      getPage: async () => {
        throw challenge
      }
    })

    await expect(source.search({ keywords: 'react' })).rejects.toBe(challenge)
  })
})

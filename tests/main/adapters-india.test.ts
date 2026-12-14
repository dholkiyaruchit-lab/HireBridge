import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test, vi } from 'vitest'
import { createInternshalaSource } from '../../src/main/sources/adapters/internshala'
import { createUnstopSource } from '../../src/main/sources/adapters/unstop'
import { ChallengeError } from '../../src/main/sources/challenge'

function fixture(name: string): string {
  return readFileSync(join(process.cwd(), 'tests', 'fixtures', 'html', name), 'utf8')
}

function pageWith(html: string) {
  return {
    async content() {
      return html
    }
  }
}

describe('internshala adapter', () => {
  test('parses internship and fresher job cards from both listings', async () => {
    const seen: string[] = []
    const getPage = vi.fn(async (url: string) => {
      seen.push(url)
      return pageWith(
        url.includes('/internships/')
          ? fixture('internshala-internships.html')
          : fixture('internshala-jobs.html')
      )
    })
    const source = createInternshalaSource({ getPage })

    const jobs = await source.search({ keywords: 'react developer', location: 'Ahmedabad' })

    expect(source.id).toBe('internshala')
    expect(seen).toEqual([
      'https://internshala.com/internships/react-developer-internship-in-ahmedabad/',
      'https://internshala.com/jobs/react-developer-jobs-in-ahmedabad/'
    ])
    expect(jobs).toHaveLength(3)
    expect(jobs[0]).toMatchObject({
      sourceId: 'internshala',
      externalId: '1234567',
      title: 'Frontend Development Intern',
      company: 'Acme Technologies',
      location: 'Work From Home',
      salaryText: '₹15,000/month',
      jobType: 'internship'
    })
    expect(jobs[1]).toMatchObject({
      title: 'Junior React Developer',
      company: 'Beta Labs',
      location: 'Ahmedabad, Gujarat',
      experienceText: '0-1 years',
      experienceMinYears: 0,
      experienceMaxYears: 1,
      salaryText: '₹6-8 LPA',
      jobType: 'job'
    })
    // Type comes from the title when a jobs card is an internship.
    expect(jobs[2]).toMatchObject({ title: 'Data Analyst Intern', jobType: 'internship' })
  })

  test('challenge markup throws ChallengeError', async () => {
    const source = createInternshalaSource({
      getPage: async () =>
        pageWith('<html><body>Access denied. Complete the security check captcha.</body></html>')
    })

    await expect(source.search({ keywords: 'react' })).rejects.toBeInstanceOf(ChallengeError)
    await expect(source.search({ keywords: 'react' })).rejects.toMatchObject({
      sourceId: 'internshala'
    })
  })
})

describe('unstop adapter', () => {
  test('parses jobs, internships, and hackathons with mapped types', async () => {
    const seen: string[] = []
    const getPage = vi.fn(async (url: string) => {
      seen.push(url)
      return pageWith(
        url.includes('/internships')
          ? fixture('unstop-internships.html')
          : fixture('unstop-jobs.html')
      )
    })
    const source = createUnstopSource({ getPage })

    const jobs = await source.search({ keywords: 'frontend', location: 'Remote' })

    expect(source.id).toBe('unstop')
    expect(seen[0]).toContain('https://unstop.com/internships?query=frontend')
    expect(seen[1]).toContain('https://unstop.com/jobs?query=frontend')
    expect(jobs).toHaveLength(3)
    expect(jobs[0]).toMatchObject({
      sourceId: 'unstop',
      externalId: '1112223',
      title: 'Frontend Intern',
      company: 'Acme Technologies',
      location: 'Remote',
      jobType: 'internship'
    })
    expect(jobs[1]).toMatchObject({
      title: 'Junior Developer',
      company: 'Beta Labs',
      location: 'Pune, India',
      jobType: 'job'
    })
    expect(jobs[2]).toMatchObject({
      title: 'AI Buildathon 2026',
      company: 'Gamma Analytics',
      jobType: 'job'
    })
    expect(jobs[2]?.description).toMatch(/hackathon/i)
  })

  test('a manager ChallengeError propagates unchanged', async () => {
    const challenge = new ChallengeError('Bot challenge timed out.', 'unstop')
    const source = createUnstopSource({
      getPage: async () => {
        throw challenge
      }
    })

    await expect(source.search({ keywords: 'frontend' })).rejects.toBe(challenge)
  })
})

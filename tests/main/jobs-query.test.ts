import { afterEach, describe, expect, test } from 'vitest'
import type { AtsResult } from '../../src/shared/ipc'
import { openDatabase } from '../../src/main/db/database'
import {
  getLatestAtsReport,
  latestScoresForResume,
  saveAtsReport
} from '../../src/main/db/repositories/ats'
import {
  getJobDetail,
  markHidden,
  markSaved,
  queryJobs
} from '../../src/main/db/repositories/jobs'
import {
  importResume,
  removeResume,
  setDefaultResume
} from '../../src/main/db/repositories/resumes'
import { insertNormalizedJobs, normalizeJob } from '../../src/main/sources/normalize'

let database: ReturnType<typeof openDatabase> | undefined

afterEach(() => {
  database?.close()
  database = undefined
})

const STRONG_RESUME = `Ruchit Example
ruchi@example.com
+91 98765 43210
Fresher frontend developer.

Education
B.Tech Computer Science, Example University, 2020-2024

Skills
JavaScript, TypeScript, React, Node.js, Python, SQL, Git, Docker

Projects
Built a dashboard.css file that increased speed by 40%.
Created an API serving 1000 users and delivered weekly updates.

Certifications
AWS Certified Cloud Practitioner`

const WEAK_RESUME = `Jamie Person
jamie@example.com

Education
Diploma, Example Institute, 2022

Skills
Cooking, hospitality, customer service`

function fakeReport(score: number): AtsResult {
  return {
    score,
    matchedKeywords: [],
    missingKeywords: [],
    checklist: [],
    fixes: [],
    profile: 'generic',
    profileLabel: 'Generic ATS',
    cached: false
  }
}

interface JobSeed {
  title: string
  company?: string
  location?: string
  sourceId?: string
  jobType?: string
  description: string
  postedAt: string
  url: string
}

function addJob(db: NonNullable<typeof database>, seed: JobSeed): number {
  const job = normalizeJob(
    {
      title: seed.title,
      company: seed.company ?? 'Acme',
      location: seed.location ?? 'Ahmedabad',
      jobType: seed.jobType,
      description: seed.description,
      url: seed.url,
      postedAt: seed.postedAt
    },
    seed.sourceId ?? 'adzuna'
  )
  insertNormalizedJobs(db, seed.sourceId ?? 'adzuna', [job])
  const row = db.prepare('SELECT id FROM jobs WHERE url = ?').get(seed.url) as {
    id: number
  }
  return row.id
}

function seedThreeJobs(db: NonNullable<typeof database>) {
  const react = addJob(db, {
    title: 'React Developer',
    description: 'React TypeScript frontend developer. Build web apps with Git and Docker.',
    postedAt: '2026-12-10T09:00:00.000Z',
    url: 'https://acme.example/jobs/react'
  })
  const python = addJob(db, {
    title: 'Python Developer',
    description: 'Python backend developer with SQL and REST APIs.',
    postedAt: '2026-12-12T09:00:00.000Z',
    url: 'https://acme.example/jobs/python'
  })
  const chef = addJob(db, {
    title: 'Kitchen Associate',
    description: 'Cooking chef hospitality role. Serve food and manage the kitchen.',
    postedAt: '2026-12-13T09:00:00.000Z',
    url: 'https://acme.example/jobs/chef'
  })
  return { react, python, chef }
}

describe('queryJobs without a default resume', () => {
  test('returns jobs by posted_at desc with null match scores', () => {
    database = openDatabase(':memory:')
    seedThreeJobs(database)

    const jobs = queryJobs(database, {})

    expect(jobs.map((job) => job.title)).toEqual([
      'Kitchen Associate',
      'Python Developer',
      'React Developer'
    ])
    expect(jobs.every((job) => job.matchScore === null)).toBe(true)
  })
})

describe('queryJobs match-first ordering', () => {
  test('lazily computes and caches scores for the default resume, then sorts desc', () => {
    database = openDatabase(':memory:')
    const resume = importResume(database, {
      name: 'strong',
      filePath: 'strong.pdf',
      text: STRONG_RESUME
    })
    const { react, chef } = seedThreeJobs(database)

    const jobs = queryJobs(database, {})

    expect(jobs[0]?.id).toBe(react)
    expect(jobs.at(-1)?.id).toBe(chef)
    expect(jobs.every((job) => typeof job.matchScore === 'number')).toBe(true)
    expect(jobs[0]!.matchScore!).toBeGreaterThan(jobs.at(-1)!.matchScore!)

    const scores = latestScoresForResume(database, resume.id)
    expect(scores.get(react)).toBe(jobs[0]?.matchScore)
    expect(scores.size).toBe(3)

    // Second query reuses the cache instead of adding more reports.
    const before = (
      database.prepare('SELECT COUNT(*) AS total FROM ats_reports').get() as {
        total: number
      }
    ).total
    queryJobs(database, {})
    const after = (
      database.prepare('SELECT COUNT(*) AS total FROM ats_reports').get() as {
        total: number
      }
    ).total
    expect(after).toBe(before)
  })

  test('minMatch filters out low and unscored jobs', () => {
    database = openDatabase(':memory:')
    importResume(database, { name: 'strong', filePath: 'strong.pdf', text: STRONG_RESUME })
    seedThreeJobs(database)

    const jobs = queryJobs(database, { minMatch: 70 })

    expect(jobs.length).toBeGreaterThanOrEqual(1)
    expect(jobs.every((job) => (job.matchScore ?? -1) >= 70)).toBe(true)
    expect(jobs.map((job) => job.title)).not.toContain('Kitchen Associate')
  })

  test('computes only a bounded batch per query, then the rest on the next query', () => {
    database = openDatabase(':memory:')
    importResume(database, { name: 'strong', filePath: 'strong.pdf', text: STRONG_RESUME })
    seedThreeJobs(database)

    const first = queryJobs(database, {}, { matchScoreBatchSize: 2 })
    expect(first.filter((job) => job.matchScore !== null)).toHaveLength(2)
    expect(first.at(-1)?.matchScore).toBeNull()

    const second = queryJobs(database, {}, { matchScoreBatchSize: 2 })
    expect(second.every((job) => job.matchScore !== null)).toBe(true)
  })
})

describe('queryJobs filters', () => {
  test('filters by text, location, source, type, saved, and hidden', () => {
    database = openDatabase(':memory:')
    importResume(database, { name: 'strong', filePath: 'strong.pdf', text: STRONG_RESUME })

    const reactIntern = addJob(database, {
      title: 'React Intern',
      location: 'Pune',
      sourceId: 'remoteok',
      jobType: 'internship',
      description: 'React intern building dashboards with TypeScript.',
      postedAt: '2026-12-13T09:00:00.000Z',
      url: 'https://acme.example/jobs/react-intern'
    })
    const reactJob = addJob(database, {
      title: 'React Developer',
      location: 'Ahmedabad',
      sourceId: 'adzuna',
      description: 'React developer with Git and Docker.',
      postedAt: '2026-12-12T09:00:00.000Z',
      url: 'https://acme.example/jobs/react-dev'
    })
    addJob(database, {
      title: 'Python Developer',
      location: 'Pune',
      sourceId: 'adzuna',
      description: 'Python backend with SQL.',
      postedAt: '2026-12-11T09:00:00.000Z',
      url: 'https://acme.example/jobs/python-dev'
    })

    expect(queryJobs(database, { query: 'react' }).map((job) => job.id)).toEqual(
      expect.arrayContaining([reactIntern, reactJob])
    )
    expect(queryJobs(database, { location: 'pune' }).every((job) => job.location === 'Pune')).toBe(true)
    expect(queryJobs(database, { sources: ['remoteok'] }).map((job) => job.id)).toEqual([
      reactIntern
    ])
    expect(queryJobs(database, { jobType: 'internship' }).map((job) => job.id)).toEqual([
      reactIntern
    ])

    markSaved(database, reactJob, true, '2026-12-14T10:00:00.000Z')
    expect(queryJobs(database, { savedOnly: true }).map((job) => job.id)).toEqual([reactJob])

    markHidden(database, reactIntern, true, '2026-12-14T11:00:00.000Z')
    expect(queryJobs(database, {}).map((job) => job.id)).not.toContain(reactIntern)
    expect(
      queryJobs(database, { includeHidden: true }).map((job) => job.id)
    ).toContain(reactIntern)
  })
})

describe('job detail and marks', () => {
  test('getJobDetail lazily scores once and markSaved/markHidden toggle timestamps', () => {
    database = openDatabase(':memory:')
    const resume = importResume(database, {
      name: 'strong',
      filePath: 'strong.pdf',
      text: STRONG_RESUME
    })
    const { react } = seedThreeJobs(database)

    const detail = getJobDetail(database, react)
    expect(detail?.id).toBe(react)
    expect(typeof detail?.matchScore).toBe('number')
    expect(latestScoresForResume(database, resume.id).has(react)).toBe(true)
    expect(getJobDetail(database, 999)).toBeNull()

    expect(markSaved(database, react, true, '2026-12-14T10:00:00.000Z')).toBe(true)
    expect(getJobDetail(database, react)?.savedAt).toBe('2026-12-14T10:00:00.000Z')
    expect(markSaved(database, react, false)).toBe(true)
    expect(getJobDetail(database, react)?.savedAt).toBeNull()
    expect(markSaved(database, 999, true)).toBe(false)

    expect(markHidden(database, react, true, '2026-12-14T11:00:00.000Z')).toBe(true)
    expect(getJobDetail(database, react)?.hiddenAt).toBe('2026-12-14T11:00:00.000Z')
    expect(markHidden(database, react, false)).toBe(true)
    expect(getJobDetail(database, react)?.hiddenAt).toBeNull()
  })
})

describe('ats report cache', () => {
  test('saveAtsReport stores the latest report per job and latestScores reads it', () => {
    database = openDatabase(':memory:')
    const resume = importResume(database, {
      name: 'strong',
      filePath: 'strong.pdf',
      text: STRONG_RESUME
    })
    const { react, python } = seedThreeJobs(database)

    const saved = saveAtsReport(database, {
      ...fakeReport(42),
      resumeId: resume.id,
      jobId: react,
      jdText: 'React JD'
    })
    expect(saved).toMatchObject({ resumeId: resume.id, jobId: react, profile: 'generic' })
    expect(saved.result.score).toBe(42)

    saveAtsReport(database, {
      ...fakeReport(99),
      resumeId: resume.id,
      jobId: react,
      jdText: 'React JD v2'
    })
    saveAtsReport(database, {
      ...fakeReport(7),
      resumeId: resume.id,
      jobId: react,
      jdText: 'ignored older job'
    })
    // Latest row for the job wins regardless of insertion helpers above.
    const latest = getLatestAtsReport(database, resume.id, react)
    expect(latest?.result.score).toBe(7)

    saveAtsReport(database, {
      ...fakeReport(55),
      resumeId: resume.id,
      jobId: null,
      jdText: 'Pasted JD without a job'
    })
    saveAtsReport(database, {
      ...fakeReport(61),
      resumeId: resume.id,
      jobId: python,
      jdText: 'Python JD'
    })

    const scores = latestScoresForResume(database, resume.id)
    expect(scores.get(react)).toBe(7)
    expect(scores.get(python)).toBe(61)
    expect(scores.size).toBe(2)
  })

  test('saveAtsReport validates resume and job existence', () => {
    database = openDatabase(':memory:')
    const db = database
    const resume = importResume(db, {
      name: 'strong',
      filePath: 'strong.pdf',
      text: STRONG_RESUME
    })
    const { react } = seedThreeJobs(db)

    expect(() =>
      saveAtsReport(db, {
        ...fakeReport(10),
        resumeId: 999,
        jobId: react,
        jdText: 'JD'
      })
    ).toThrow(/resume not found/i)

    expect(() =>
      saveAtsReport(db, {
        ...fakeReport(10),
        resumeId: resume.id,
        jobId: 999,
        jdText: 'JD'
      })
    ).toThrow(/job not found/i)
  })
})

describe('cache invalidation on default resume changes', () => {
  test('changing or deleting the default resume clears old scores and recomputes', () => {
    database = openDatabase(':memory:')
    const strong = importResume(database, {
      name: 'strong',
      filePath: 'strong.pdf',
      text: STRONG_RESUME
    })
    const weak = importResume(database, {
      name: 'weak',
      filePath: 'weak.pdf',
      text: WEAK_RESUME,
      makeDefault: false
    })
    const { react } = seedThreeJobs(database)

    const strongScore = queryJobs(database, {}).find((job) => job.id === react)?.matchScore
    expect(typeof strongScore).toBe('number')
    expect(latestScoresForResume(database, strong.id).has(react)).toBe(true)

    setDefaultResume(database, weak.id)
    expect(latestScoresForResume(database, strong.id).size).toBe(0)
    expect(latestScoresForResume(database, weak.id).size).toBe(0)

    const weakScore = queryJobs(database, {}).find((job) => job.id === react)?.matchScore
    expect(typeof weakScore).toBe('number')
    expect(weakScore).toBeLessThan(strongScore!)
    expect(latestScoresForResume(database, weak.id).get(react)).toBe(weakScore)

    removeResume(database, weak.id)
    expect(latestScoresForResume(database, weak.id).size).toBe(0)
    const restoredScore = queryJobs(database, {}).find((job) => job.id === react)?.matchScore
    expect(restoredScore).toBe(strongScore)
  })
})

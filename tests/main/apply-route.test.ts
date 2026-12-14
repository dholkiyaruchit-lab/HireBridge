import { describe, expect, test } from 'vitest'
import { classifyApplyRoute } from '../../src/main/matching/applyRoute'

describe('classifyApplyRoute', () => {
  test('picks email when the JD names a recipient', () => {
    expect(
      classifyApplyRoute({
        description: 'Send your resume and portfolio to hr@acme.com.',
        url: null
      })
    ).toEqual({ method: 'email', applyUrl: null })
  })

  test('treats a mailto link as email even without a description address', () => {
    expect(
      classifyApplyRoute({
        description: 'Apply now.',
        url: 'mailto:careers@acme.com'
      })
    ).toEqual({ method: 'email', applyUrl: null })
  })

  test('uses discovered contacts as an email route', () => {
    expect(
      classifyApplyRoute({
        description: 'No address in the posting.',
        url: 'https://acme.example/jobs/1',
        contacts: ['jobs@acme.example', { email: 'hr@acme.example' }]
      })
    ).toEqual({ method: 'email', applyUrl: null })
  })

  test('marks portal links as external', () => {
    const url = 'https://acme.myworkdayjobs.com/en-US/acme/job/123'
    expect(classifyApplyRoute({ description: 'Apply online.', url })).toEqual({
      method: 'external',
      applyUrl: url
    })

    const greenhouse = 'https://boards.greenhouse.io/acme/jobs/401'
    expect(classifyApplyRoute({ description: '', url: greenhouse })).toEqual({
      method: 'external',
      applyUrl: greenhouse
    })
  })

  test('detects walk-in drives', () => {
    expect(
      classifyApplyRoute({
        description: 'Walk-in drive on Monday at the Ahmedabad office.',
        url: null
      })
    ).toEqual({ method: 'walk_in', applyUrl: null })

    expect(
      classifyApplyRoute({ description: 'Walkin interviews daily.', url: null })
    ).toEqual({ method: 'walk_in', applyUrl: null })
  })

  test('falls back to unknown without any signal', () => {
    expect(
      classifyApplyRoute({ description: 'Great team and good benefits.', url: null })
    ).toEqual({ method: 'unknown', applyUrl: null })
  })
})

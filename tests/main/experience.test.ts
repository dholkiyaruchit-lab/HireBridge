import { describe, expect, test } from 'vitest'
import {
  isFresher,
  parseExperience
} from '../../src/main/matching/experience'

describe('parseExperience', () => {
  test('handles fresher wording', () => {
    expect(parseExperience('Fresher')).toEqual({ minYears: 0, maxYears: 0 })
    expect(parseExperience('Freshers only')).toEqual({ minYears: 0, maxYears: 0 })
    expect(parseExperience('No experience required')).toEqual({
      minYears: 0,
      maxYears: 0
    })
  })

  test('parses ranges with hyphen, en dash, and years/yrs', () => {
    expect(parseExperience('0-2 years')).toEqual({ minYears: 0, maxYears: 2 })
    expect(parseExperience('0 – 1 Yrs')).toEqual({ minYears: 0, maxYears: 1 })
    expect(parseExperience('1-3 yrs')).toEqual({ minYears: 1, maxYears: 3 })
    expect(parseExperience('Experience: 0 to 2 years')).toEqual({
      minYears: 0,
      maxYears: 2
    })
  })

  test('parses open-ended requirements', () => {
    expect(parseExperience('2+ years')).toEqual({ minYears: 2, maxYears: null })
    expect(parseExperience('minimum 2 years of experience')).toEqual({
      minYears: 2,
      maxYears: null
    })
  })

  test('returns nulls for missing or unrelated text', () => {
    expect(parseExperience(null)).toEqual({ minYears: null, maxYears: null })
    expect(parseExperience('')).toEqual({ minYears: null, maxYears: null })
    expect(parseExperience('Competitive salary')).toEqual({
      minYears: null,
      maxYears: null
    })
  })
})

describe('isFresher', () => {
  test('keeps jobs at or below the threshold', () => {
    expect(isFresher({ experienceText: 'Fresher' })).toBe(true)
    expect(isFresher({ experienceText: '0-2 years' })).toBe(true)
    expect(isFresher({ experienceText: '2+ years' })).toBe(true)
    expect(isFresher({ experienceText: null })).toBe(true)
    expect(isFresher({ experienceMinYears: 1 })).toBe(true)
  })

  test('filters out jobs that need more experience', () => {
    expect(isFresher({ experienceText: '3-5 years' })).toBe(false)
    expect(isFresher({ experienceMinYears: 3 })).toBe(false)
    expect(isFresher({ experienceText: '3+ years' }, 2)).toBe(false)
  })
})

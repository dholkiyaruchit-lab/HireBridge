import { describe, expect, test } from 'vitest'
import {
  coverage,
  extractKeywords,
  loadSkillsDictionary
} from '../../src/main/matching/keywords'

describe('loadSkillsDictionary', () => {
  test('loads a starter fresher skills dictionary', () => {
    const dictionary = loadSkillsDictionary()

    expect(dictionary.size).toBeGreaterThanOrEqual(150)
    expect(dictionary.has('javascript')).toBe(true)
    expect(dictionary.has('python')).toBe(true)
    expect(dictionary.has('machine learning')).toBe(true)
    expect(dictionary.has('react')).toBe(true)
  })

  test('returns a copy callers cannot use to poison later loads', () => {
    const first = loadSkillsDictionary()
    first.delete('python')

    expect(loadSkillsDictionary().has('python')).toBe(true)
  })
})

describe('extractKeywords', () => {
  test('lowercases, dedupes, and removes stopwords', () => {
    const keywords = extractKeywords(
      'The React developer and the Python developer should build web applications for the team.'
    )

    expect(keywords).toContain('react')
    expect(keywords).toContain('python')
    expect(keywords).not.toContain('the')
    expect(keywords).not.toContain('and')
    expect(keywords).not.toContain('for')
    expect(keywords).not.toContain('should')
    expect(new Set(keywords).size).toBe(keywords.length)
    expect(keywords.indexOf('react')).toBeLessThan(keywords.indexOf('python'))
  })

  test('keeps bigrams such as machine learning and data structures', () => {
    const keywords = extractKeywords(
      'Experience with machine learning and data structures is preferred.'
    )

    expect(keywords).toContain('machine learning')
    expect(keywords).toContain('data structures')
  })

  test('dictionary skills survive punctuation, case, and short forms', () => {
    const keywords = extractKeywords(
      'Skills: JavaScript, PYTHON, Node.js, CI/CD, C, and R.'
    )

    expect(keywords).toEqual(
      expect.arrayContaining(['javascript', 'python', 'node.js', 'ci/cd', 'c', 'r'])
    )
  })

  test('underscores become a phrase and pure numbers are ignored', () => {
    const keywords = extractKeywords('Machine_Learning role in 2024 with 5 mentors')

    expect(keywords).toContain('machine learning')
    expect(keywords).not.toContain('2024')
    expect(keywords).not.toContain('5')
  })

  test('custom dictionary phrases survive even when they contain a stopword', () => {
    const keywords = extractKeywords('We build internet of things products.', {
      dictionary: ['internet of things']
    })

    expect(keywords).toContain('internet of things')
  })

  test('returns an empty list for blank text', () => {
    expect(extractKeywords('')).toEqual([])
    expect(extractKeywords('   ')).toEqual([])
  })
})

describe('coverage', () => {
  test('computes matched, missing, and percent from JD keywords', () => {
    const result = coverage(
      new Set(['react', 'python', 'machine learning']),
      new Set(['react', 'machine learning', 'docker', 'aws'])
    )

    expect(result).toEqual({
      matched: ['react', 'machine learning'],
      missing: ['docker', 'aws'],
      percent: 50
    })
  })

  test('matches case-insensitively and rounds the percent', () => {
    const result = coverage(
      new Set(['React', 'PYTHON']),
      new Set(['react', 'python', 'docker'])
    )

    expect(result.matched).toEqual(['react', 'python'])
    expect(result.missing).toEqual(['docker'])
    expect(result.percent).toBe(67)
  })

  test('empty JD is fully covered', () => {
    expect(coverage(new Set(['react']), new Set())).toEqual({
      matched: [],
      missing: [],
      percent: 100
    })
  })
})

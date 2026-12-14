export interface ExperienceRange {
  minYears: number | null
  maxYears: number | null
}

export interface ExperienceLike {
  experienceText?: string | null
  experienceMinYears?: number | null
  experienceMaxYears?: number | null
}

const RANGE_PATTERN =
  /(\d+(?:\.\d+)?)\s*(?:-|–|—|\bto\b)\s*(\d+(?:\.\d+)?)\s*(?:\+)?\s*(?:years?|yrs?)\b/i

const PLUS_PATTERN = /(\d+(?:\.\d+)?)\s*\+\s*(?:years?|yrs?)\b/i

const MINIMUM_PATTERN =
  /(?:\bminimum|\bmin\.?|\bat\s+least)\s*(?:of\s+)?(\d+(?:\.\d+)?)\s*(?:years?|yrs?)\b/i

const SINGLE_PATTERN = /(\d+(?:\.\d+)?)\s*(?:years?|yrs?)\b/i

const FRESHER_PATTERN =
  /\bfreshers?\b|\bno\s+experience\s+(?:is\s+)?(?:required|needed|necessary)\b/i

function years(value: string): number {
  return Number.parseFloat(value)
}

function emptyRange(): ExperienceRange {
  return { minYears: null, maxYears: null }
}

/**
 * Reads the free-text experience requirement found on job boards. Returning
 * null bounds means "no stated requirement", which the fresher filter treats
 * as open to beginners instead of hiding the job.
 */
export function parseExperience(text: string | null | undefined): ExperienceRange {
  if (!text || text.trim().length === 0) return emptyRange()

  const range = text.match(RANGE_PATTERN)
  if (range) {
    return { minYears: years(range[1]!), maxYears: years(range[2]!) }
  }

  const plus = text.match(PLUS_PATTERN)
  if (plus) return { minYears: years(plus[1]!), maxYears: null }

  const minimum = text.match(MINIMUM_PATTERN)
  if (minimum) return { minYears: years(minimum[1]!), maxYears: null }

  const single = text.match(SINGLE_PATTERN)
  if (single) return { minYears: years(single[1]!), maxYears: null }

  if (FRESHER_PATTERN.test(text)) return { minYears: 0, maxYears: 0 }

  return emptyRange()
}

/** True when a job asks for no more than the fresher threshold (2 years). */
export function isFresher(job: ExperienceLike, thresholdYears = 2): boolean {
  const explicit =
    typeof job.experienceMinYears === 'number' &&
    Number.isFinite(job.experienceMinYears)
      ? job.experienceMinYears
      : null
  const minYears = explicit ?? parseExperience(job.experienceText).minYears

  if (minYears === null) return true
  return minYears <= thresholdYears
}

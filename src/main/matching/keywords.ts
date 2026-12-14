import skillsDictionary from '../../../resources/skills-dictionary.json'

export interface ExtractKeywordsOptions {
  /** Extra dictionary terms (merged with the shipped skills dictionary). */
  dictionary?: Iterable<string>
  /** Alias for `dictionary`. */
  skills?: Iterable<string>
  includeBigrams?: boolean
  minLength?: number
}

export interface KeywordCoverage {
  matched: string[]
  missing: string[]
  percent: number
}

const STOPWORDS = new Set([
  'a',
  'an',
  'the',
  'and',
  'or',
  'but',
  'if',
  'then',
  'else',
  'when',
  'while',
  'of',
  'at',
  'by',
  'for',
  'with',
  'about',
  'against',
  'between',
  'into',
  'through',
  'during',
  'before',
  'after',
  'above',
  'below',
  'to',
  'from',
  'up',
  'down',
  'in',
  'out',
  'on',
  'off',
  'over',
  'under',
  'again',
  'further',
  'once',
  'here',
  'there',
  'all',
  'any',
  'both',
  'each',
  'few',
  'more',
  'most',
  'other',
  'some',
  'such',
  'no',
  'nor',
  'not',
  'only',
  'own',
  'same',
  'so',
  'than',
  'too',
  'very',
  'can',
  'will',
  'just',
  'should',
  'now',
  'i',
  'me',
  'my',
  'we',
  'our',
  'you',
  'your',
  'he',
  'him',
  'his',
  'she',
  'her',
  'hers',
  'it',
  'its',
  'they',
  'them',
  'their',
  'what',
  'which',
  'who',
  'whom',
  'this',
  'that',
  'these',
  'those',
  'am',
  'is',
  'are',
  'was',
  'were',
  'be',
  'been',
  'being',
  'have',
  'has',
  'had',
  'having',
  'do',
  'does',
  'did',
  'doing',
  'would',
  'could',
  'ought',
  'also',
  'using',
  'use',
  'used',
  'including',
  'within',
  'across',
  'per',
  'via'
])

const TOKEN_PATTERN = /\.?[a-z0-9][a-z0-9+#./-]*/g

let cachedDictionary: Set<string> | undefined

function normalizeTerm(term: string): string {
  return term.trim().toLowerCase().replace(/_/g, ' ').replace(/\s+/g, ' ')
}

export function loadSkillsDictionary(): Set<string> {
  if (!cachedDictionary) {
    cachedDictionary = new Set(
      (skillsDictionary as string[]).map(normalizeTerm).filter(Boolean)
    )
  }
  return new Set(cachedDictionary)
}

function tokenize(text: string): string[] {
  const normalized = text.toLowerCase().replace(/_/g, ' ')
  const matches = normalized.match(TOKEN_PATTERN) ?? []
  return matches
    .map((token) => token.replace(/[./-]+$/, ''))
    .filter((token) => token.length > 0)
}

interface DictionaryPhrase {
  phrase: string
  tokens: string[]
}

function buildPhraseIndex(
  terms: Iterable<string>
): Map<string, DictionaryPhrase[]> {
  const index = new Map<string, DictionaryPhrase[]>()

  for (const rawTerm of terms) {
    const phrase = normalizeTerm(rawTerm)
    if (!phrase) continue
    const tokens = tokenize(phrase)
    if (tokens.length === 0) continue

    const entry = { phrase, tokens }
    const bucket = index.get(tokens[0]!) ?? []
    bucket.push(entry)
    index.set(tokens[0]!, bucket)
  }

  for (const bucket of index.values()) {
    bucket.sort((a, b) => b.tokens.length - a.tokens.length)
  }
  return index
}

function isUsableToken(
  token: string,
  dictionarySingles: ReadonlySet<string>,
  minLength: number
): boolean {
  if (dictionarySingles.has(token)) return true
  if (!/[a-z]/.test(token)) return false
  if (STOPWORDS.has(token)) return false
  return token.length >= minLength
}

/**
 * Extracts lowercase unigrams and bigrams from resume/JD text. Dictionary
 * phrases (including shipped multiword skills) are matched as contiguous
 * token sequences, so short or punctuation-bearing skills such as `c`,
 * `node.js`, and `ci/cd` survive even though ordinary short tokens and
 * stopwords are dropped.
 */
export function extractKeywords(
  text: string,
  opts: ExtractKeywordsOptions = {}
): string[] {
  if (typeof text !== 'string' || text.trim().length === 0) return []

  const terms = new Set(loadSkillsDictionary())
  for (const term of opts.dictionary ?? []) terms.add(normalizeTerm(term))
  for (const term of opts.skills ?? []) terms.add(normalizeTerm(term))
  terms.delete('')

  const dictionarySingles = new Set(
    [...terms].filter((term) => !term.includes(' '))
  )
  const phraseIndex = buildPhraseIndex(terms)
  const tokens = tokenize(text)
  const minLength =
    opts.minLength !== undefined &&
    Number.isFinite(opts.minLength) &&
    opts.minLength >= 0
      ? Math.floor(opts.minLength)
      : 2
  const includeBigrams = opts.includeBigrams !== false

  const keywords: string[] = []
  const seen = new Set<string>()
  const add = (keyword: string) => {
    if (seen.has(keyword)) return
    seen.add(keyword)
    keywords.push(keyword)
  }

  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i]!

    for (const candidate of phraseIndex.get(token) ?? []) {
      const matches = candidate.tokens.every(
        (phraseToken, offset) => tokens[i + offset] === phraseToken
      )
      if (matches) add(candidate.phrase)
    }

    if (!isUsableToken(token, dictionarySingles, minLength)) continue
    add(token)

    if (!includeBigrams || i + 1 >= tokens.length) continue
    const next = tokens[i + 1]!
    if (isUsableToken(next, dictionarySingles, minLength)) {
      add(`${token} ${next}`)
    }
  }

  return keywords
}

/** Keyword coverage of a JD by a resume. Empty JD is treated as covered. */
export function coverage(
  resumeKeywords: ReadonlySet<string>,
  jdKeywords: ReadonlySet<string>
): KeywordCoverage {
  const resume = new Set(
    [...resumeKeywords].map((keyword) => keyword.trim().toLowerCase()).filter(Boolean)
  )

  const matched: string[] = []
  const missing: string[] = []
  for (const jdKeyword of jdKeywords) {
    const key = jdKeyword.trim().toLowerCase()
    if (!key) continue
    if (resume.has(key)) matched.push(jdKeyword)
    else missing.push(jdKeyword)
  }

  const total = matched.length + missing.length
  return {
    matched,
    missing,
    percent: total === 0 ? 100 : Math.round((matched.length / total) * 100)
  }
}

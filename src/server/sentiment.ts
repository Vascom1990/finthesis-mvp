// Self-computed filing sentiment using Loughran-McDonald word lists — ports
// backend/sentiment.py.
//
// Scoring is deterministic and offline: count how many tokens fall in the LM positive
// and negative categories (word lists purpose-built for financial text — see
// `src/data/lm/README.md`) and reduce that to a net polarity in [-1, 1]. No paid
// sentiment API is involved, which is the whole point of the feature.
import { readFileSync } from 'node:fs'
import path from 'node:path'

const DATA_DIR = path.join(import.meta.dirname, '..', 'data', 'lm')

// LM entries are single alphabetic words; tokenize the same way so counts line up.
const TOKEN_RE = /[a-z]+/g

export interface Sentiment {
  score: number // net polarity in [-1, 1]: (positive - negative) / (positive + negative)
  positive: number // count of positive-list hits
  negative: number // count of negative-list hits
  uncertainty: number // count of uncertainty-list hits (reported, not part of the score)
  totalWords: number // total tokens scanned (denominator context for the counts)
}

function loadWordList(name: string): Set<string> {
  const raw = readFileSync(path.join(DATA_DIR, name), 'utf-8').split(/\r?\n/)
  return new Set(raw.map((word) => word.trim()).filter((word) => word.length > 0))
}

interface WordLists {
  positive: Set<string>
  negative: Set<string>
  uncertainty: Set<string>
}

let wordLists: WordLists | null = null

/** Load and cache the (positive, negative, uncertainty) LM word sets from disk. */
function getWordLists(): WordLists {
  if (!wordLists) {
    wordLists = {
      positive: loadWordList('positive.txt'),
      negative: loadWordList('negative.txt'),
      uncertainty: loadWordList('uncertainty.txt'),
    }
  }
  return wordLists
}

/**
 * Score `text` with the LM word lists and return counts plus a net polarity score.
 *
 * An empty positive+negative count yields a neutral 0.0 (rather than a divide-by-zero),
 * so text with no sentiment-bearing words reads as neutral.
 *
 * This is a bag-of-words count and is intentionally negation-blind: "not able" still
 * counts "able" as positive. That is the standard LM approach; handling negation/scope
 * is out of scope for the MVP.
 */
export function scoreText(text: string): Sentiment {
  const {
    positive: positiveWords,
    negative: negativeWords,
    uncertainty: uncertaintyWords,
  } = getWordLists()

  let positive = 0
  let negative = 0
  let uncertainty = 0
  const tokens = text.toLowerCase().match(TOKEN_RE) ?? []
  for (const token of tokens) {
    if (positiveWords.has(token)) positive++
    if (negativeWords.has(token)) negative++
    if (uncertaintyWords.has(token)) uncertainty++
  }

  const polar = positive + negative
  const score = polar ? (positive - negative) / polar : 0.0
  return { score, positive, negative, uncertainty, totalWords: tokens.length }
}

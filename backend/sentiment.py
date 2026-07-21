"""Self-computed filing sentiment using Loughran-McDonald word lists.

Scoring is deterministic and offline: we count how many tokens fall in the LM positive
and negative categories (word lists purpose-built for financial text — see
`data/lm/README.md`) and reduce that to a net polarity in [-1, 1]. No paid sentiment API
is involved, which is the whole point of the feature (financial-data-api-plan.md).
"""

import re
from functools import lru_cache
from pathlib import Path
from typing import NamedTuple

_DATA_DIR = Path(__file__).parent / "data" / "lm"

# LM entries are single alphabetic words; tokenize the same way so counts line up.
_TOKEN_RE = re.compile(r"[a-z]+")


class Sentiment(NamedTuple):
    score: float  # net polarity in [-1, 1]: (positive - negative) / (positive + negative)
    positive: int  # count of positive-list hits
    negative: int  # count of negative-list hits
    uncertainty: int  # count of uncertainty-list hits (reported, not part of the score)
    total_words: int  # total tokens scanned (denominator context for the counts)


@lru_cache(maxsize=1)
def _word_lists() -> tuple[frozenset[str], frozenset[str], frozenset[str]]:
    """Load and cache the (positive, negative, uncertainty) LM word sets from disk."""

    def load(name: str) -> frozenset[str]:
        raw = (_DATA_DIR / name).read_text(encoding="utf-8").splitlines()
        return frozenset(word.strip() for word in raw if word.strip())

    return load("positive.txt"), load("negative.txt"), load("uncertainty.txt")


def score_text(text: str) -> Sentiment:
    """Score `text` with the LM word lists and return counts plus a net polarity score.

    An empty positive+negative count yields a neutral 0.0 (rather than a divide-by-zero),
    so text with no sentiment-bearing words reads as neutral.

    This is a bag-of-words count and is intentionally negation-blind: "not able" still
    counts "able" as positive. That is the standard LM approach; handling negation/scope
    is out of scope for the MVP.
    """
    positive_words, negative_words, uncertainty_words = _word_lists()

    positive = negative = uncertainty = 0
    tokens = _TOKEN_RE.findall(text.lower())
    for token in tokens:
        if token in positive_words:
            positive += 1
        if token in negative_words:
            negative += 1
        if token in uncertainty_words:
            uncertainty += 1

    polar = positive + negative
    score = (positive - negative) / polar if polar else 0.0
    return Sentiment(
        score=score,
        positive=positive,
        negative=negative,
        uncertainty=uncertainty,
        total_words=len(tokens),
    )

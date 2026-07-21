"""Unit tests for the Loughran-McDonald sentiment scorer (uses the bundled word lists)."""

import sentiment


def test_score_text_counts_and_polarity():
    # "able" and "abundant" are LM-positive; "abandon" is LM-negative.
    result = sentiment.score_text("Able and abundant, not abandon!")

    assert result.positive == 2
    assert result.negative == 1
    assert round(result.score, 3) == round((2 - 1) / 3, 3)


def test_score_text_is_case_and_punctuation_insensitive():
    # Same words, upper-cased and punctuated, must score identically.
    lower = sentiment.score_text("able abundant abandon")
    upper = sentiment.score_text("ABLE, ABUNDANT. (ABANDON)")

    assert (upper.positive, upper.negative) == (lower.positive, lower.negative) == (2, 1)


def test_score_text_neutral_when_no_sentiment_words():
    result = sentiment.score_text("the quick brown fox jumps over the lazy dog")

    assert result.positive == 0
    assert result.negative == 0
    assert result.score == 0.0  # no divide-by-zero on empty polarity
    assert result.total_words == 9


def test_score_text_all_negative_is_minus_one():
    result = sentiment.score_text("abandon abandoned abandonment")

    assert result.positive == 0
    assert result.negative == 3
    assert result.score == -1.0

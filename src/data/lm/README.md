# Loughran-McDonald sentiment word lists

`positive.txt`, `negative.txt`, and `uncertainty.txt` are the positive, negative, and
uncertainty word categories from the **Loughran-McDonald Master Dictionary**, one word
per line, lower-cased. They power the self-computed filing sentiment feature
(`GET /api/filings/{symbol}/sentiment/{accession}`) so we never need a paid sentiment API.

These lists are purpose-built for **financial** text — e.g. "liability" is not treated as
negative — which is why a generic sentiment lexicon isn't used here.

## Source & attribution

Derived from the Loughran-McDonald Master Dictionary (the `Positive`, `Negative`, and
`Uncertainty` columns; a non-zero year means the word belongs to that category). The
dictionary is made freely available for research use by its authors.

> Tim Loughran and Bill McDonald, 2011, "When Is a Liability Not a Liability? Textual
> Analysis, Dictionaries, and 10-Ks," *Journal of Finance*, 66:1, 35-65.
> Master Dictionary: https://sraf.nd.edu/loughranmcdonald-master-dictionary/

The lists are bundled (rather than downloaded at runtime) so scoring is deterministic,
works offline, and needs no network during tests.

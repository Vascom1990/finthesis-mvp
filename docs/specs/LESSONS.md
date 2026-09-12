# Lessons

Machine-rendered from lessons.json — do not hand-edit this file.

## Candidate

### L-0001: design.md dataflow narratives that describe a cross-module gate (e.g. 'RateLimitTracker says rate-limited') must specify the concrete data shape the gate reads, not just the intent
- Occurrences: 1 (across 0 feature(s))
- Last seen: 2026-07-26T15:46:09Z (signal: spec_precision_gap)
- Detail: provider-caching-rate-limits' design.md described ingestion's withBackoff retry as gated on RateLimitTracker's 3-consecutive-failure streak, but fetchLatestPrice's return type (number|null) has no way to carry that streak state across the call boundary, and the tracker is module-private to yahooFinance.ts. The implementation correctly used (result) => result === null instead, which is also what REQ-pcrl-007's literal scenario (retry succeeds on the very first rate-limited attempt) requires -- a streak-3 gate would have broken that scenario for an isolated first failure. Verified independently as a reasonable, effectively necessary deviation, not a flaw in the implementation.

# LESSONS — auto-maintained by scripts/lessons.py

> Machine-owned. Do NOT hand-edit. Changes are overwritten on the next `lessons.py` write.
> Canonical state lives in `.specs/lessons.json`. Edit lessons only via the script.
> promote_threshold=2 distinct features · window_days=45 · quarantine_threshold=2

## Confirmed (load these at Specify/Design)

Corroborated across multiple features. Safe to apply as guidance.

_none_

## Candidates (under observation — do NOT load as guidance yet)

Seen once or not yet corroborated. Tracked, not trusted.

### L-001 — When a spec edge case names a specific failure mode (e.g. timeout), add a test double that raises that exact exception type, not just a same-branch stand-in like an HTTP error status.
- signal: `spec_precision_gap` · recurrence: 1 feature(s) · scope: `backend/providers` · harmful: 0
- features: company-news
- evidence: spec.md P1 edge case: 'provider unreachable (timeout)' | backend/tests/test_finnhub_client.py:135-139 (backend/providers)
- last seen: 2026-07-22T22:23:18Z

## Quarantined (failed when applied — ignore)

A confirmed lesson that recurred alongside failure. Kept for the maintainer to review.

_none_

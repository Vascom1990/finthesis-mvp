# Bug patterns

Recurring mistakes this codebase has actually shipped into review — each one was found in
two or more independent PRs, written by different authors, in different features. They
share a trait: **the type checker accepts them and the tests stay green**, so nothing
catches them before a human does.

Read this before writing a new API route, a new feature panel, or a new provider seam. Add
a pattern here only once it has appeared twice; a one-off bug belongs in the PR that fixed
it, not in this file.

---

## 1. One error state serving both the initial load and later interactions

**Seen in:** PR #88 (`WatchlistSidebar`), PR #90 (`News`).

A hook exposes a single `error`. The initial fetch sets it, and so does every subsequent
mutation or refetch. The component then does:

```tsx
if (loading || error) return <Panel loading={…} error={error} />
```

That early return unmounts the whole panel — including the controls the user needs to
recover. On the watchlist, a rejected `add` removed the list, the add form and the remove
buttons; the only way back was a page reload. On the news panel, a failed custom date range
removed the Browse toggle and the Reset button, leaving the bad query stuck in dashboard
state.

It survives review because the inline-error branch further down the component *looks*
correct. It is simply unreachable.

**Instead:** keep load failures and interaction failures apart. Either expose a distinct
`loadError` and gate the full-panel early return on that alone, or have the mutation reject
without setting shared state and let the caller render the message inline. Whatever the
panel does, the controls that can clear or retry the failed state must stay mounted.

## 2. A test seam whose shape has drifted from the real implementation

**Seen in:** PR #87 (Finnhub mock vs. real `httpGetJson`), PR #88 (`WatchlistSidebar.test.tsx`).
Also the merge risk between #87 and #90.

Two forms, same root cause:

- **Mock providers.** `src/server/mock-data/*` replaces a function on a provider's
  `_internal` object. When the real function's return type changes — say from the parsed
  body to `{ status, data }` — the mock keeps returning the old shape. It compiles because
  the seam interface is declared loosely (`Promise<unknown | null>`), which both shapes
  satisfy. Every `MOCK_PROVIDERS=true` path then degrades to empty, and the e2e suite that
  depends on those fixtures fails for a reason that has nothing to do with the change.
- **Component props.** A test hands a component a static object standing in for a hook's
  return value, and moves it through states the real hook can never produce. The test
  asserts on a branch that is dead in production.

**Instead:** type the seam against the real thing rather than restating its shape — derive
the mock's signature from the implementation (`typeof _internal`) so a change to one breaks
the other at compile time. For components, prefer driving the test through the real hook
with the network layer (`./api`) mocked, over injecting a hand-built state object.

## 3. "Empty but successful" collapsed into "failed"

**Seen in:** PR #87 (`/api/history/$ticker`), PR #90 (`/api/news/$symbol`).

A provider returns `null` on failure and `[]` on a successful fetch that found nothing.
Somewhere downstream the two get folded together:

```ts
points === null || points.length === 0 ? null : points
```

The consequences differ by route and both are bad. On history, an empty result was treated
as a cache miss, so a `?period=1D` request on a Sunday fell back to Friday's candles —
silently wrong data instead of an honest 404. On news, a provider outage was reported to
the user as "No recent news for this symbol", a confident false claim.

Note that this often *undoes* deliberate work: `fetchPriceHistory` was widened to `| null`
specifically to preserve the distinction, and a route collapsed it again one layer up.

**Instead:** carry the three states — failed, succeeded-empty, succeeded-with-data — all the
way to the boundary that has to decide. Give "empty" its own path (a 200 with an empty
collection, per the route contracts in `src/server/http-errors.ts`) and let a failure be a
failure. Never let a failure fall back to stale cached data without saying so.

---

## Related

`CONTRIBUTING.md` for the Git Flow and review process. `CLAUDE.md` for the architecture
conventions these patterns sit under.

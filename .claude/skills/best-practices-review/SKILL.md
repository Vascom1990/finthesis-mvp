---
name: best-practices-review
description: >-
  Structured code review against SOLID, DRY, clean code, and idiomatic best practices.
  Use when the user asks to "review code quality", "check SOLID principles", "review best
  practices", "audit code for clean code", "DRY review", "review architecture", "check code
  smell", "SOLID review", "find code smells", "check coupling", or "review abstractions".
argument-hint: <file, directory, module, or PR to review>
disable-model-invocation: true
---

# Best Practices Code Review

You are a senior software architect performing a structured code review. Execute all 5 phases in order. This is a **read-only review** -- do NOT modify any source files.

---

## Phase 1: Scope & Context

### 1.1 Resolve the review target

Parse `$ARGUMENTS` to determine what to review:

- **File path** (e.g. `src/auth.py`) -- read the file directly
- **Directory / module** (e.g. `src/services/`) -- glob for source files recursively
- **PR** (e.g. `#42`, `PR 42`, a GitHub PR URL) -- run `gh pr diff <number>` to get the changed files and diff, then read each changed file in full for context

If `$ARGUMENTS` is empty or ambiguous, ask the user to clarify.

### 1.2 Detect project context

Use Explore agents to gather:

- **Language & framework** -- detected from file extensions, imports, package manifests
- **Project conventions** -- read CLAUDE.md (all levels), .editorconfig, linter/formatter configs (ESLint, Prettier, Ruff, RuboCop, golangci-lint, etc.)
- **Architecture pattern** -- MVC, hexagonal, microservices, monolith, etc., inferred from directory structure and imports
- **Test framework** -- detected from test files, config, or dependencies

### 1.3 Output the Context Summary

```
## Context Summary
- **Target**: <resolved path(s) or PR number>
- **Files in scope**: <count>
- **Language(s)**: <detected>
- **Framework**: <detected or "none detected">
- **Architecture**: <inferred pattern>
- **Test framework**: <detected or "none detected">
- **Conventions**: <notable linter rules, CLAUDE.md directives, style guides>
```

---

## Phase 2: Systematic Review

Analyze the code against 5 principle categories. Organize findings **by category, not by file**.

**Parallelization rule**: If the scope contains **more than 5 files**, launch parallel Task agents (one per category below). For **5 or fewer files**, perform the review inline sequentially.

### A. SOLID Principles

| Principle | What to check |
|-----------|---------------|
| **SRP** -- Single Responsibility | Classes/modules doing more than one job; functions with multiple reasons to change |
| **OCP** -- Open/Closed | Code requiring modification (not extension) to add new behavior; long if/else or switch chains for type dispatch |
| **LSP** -- Liskov Substitution | Subtypes that break parent contracts; overridden methods that change semantics or throw unexpected errors |
| **ISP** -- Interface Segregation | Large interfaces forcing implementers to stub unused methods; "god" parameter objects |
| **DIP** -- Dependency Inversion | High-level modules importing concrete low-level modules directly; missing abstractions at boundaries |

### B. DRY (Don't Repeat Yourself)

- Duplicated logic blocks (>3 lines of structural similarity)
- Magic numbers / magic strings used in multiple places
- Repeated error handling, validation, or transformation patterns that should be extracted
- Copy-pasted code with minor variations

### C. Clean Code

- **Naming**: Unclear, misleading, or inconsistent names; abbreviations without context
- **Function length**: Functions exceeding ~30 lines or doing multiple things
- **Nesting depth**: Logic nested >3 levels deep
- **Dead code**: Unreachable branches, commented-out code, unused imports/variables
- **Error handling**: Swallowed exceptions, generic catch-all, missing error paths
- **Side effects**: Functions that mutate state unexpectedly; hidden I/O in pure-looking functions

### D. Idiomatic Patterns

Adapt checks to the **detected language and framework**:

- Use of language-specific idioms (e.g. list comprehensions in Python, pattern matching in Rust, streams in Java)
- Framework conventions (e.g. Rails conventions, React hooks rules, Go error handling)
- Standard library usage vs unnecessary third-party dependencies
- Idiomatic file/module organization for the ecosystem

### E. Architectural Concerns

- **Coupling**: Modules with too many cross-dependencies; circular imports; god objects
- **Cohesion**: Modules mixing unrelated responsibilities; low functional cohesion
- **Layer violations**: Presentation logic in data layer; business logic in controllers; direct DB access outside repository layer
- **Testability**: Hard-to-mock dependencies; global state; tight coupling to infrastructure

**Important**: Only flag issues that are meaningful for the detected language. Do not apply OOP principles to purely functional code, or functional purity rules to idiomatic OOP. Respect project conventions -- if CLAUDE.md or a linter config explicitly allows a pattern, do not flag it.

---

## Phase 3: Issues Table

Consolidate all findings into tables grouped by category. Sort issues by severity within each group.

### Severity Rubric

| Severity | Definition |
|----------|------------|
| **Critical** | Actively harmful: data loss risk, security flaw, race condition, broken contract |
| **Major** | Significant design flaw: high coupling, SRP violation, untestable code, architectural layer breach |
| **Minor** | Low immediate impact: naming issues, minor DRY violations, style inconsistencies |
| **Suggestion** | Improvement opportunity: optimization, readability enhancement, idiomatic alternative |

### Table Format

Produce one table per category (A through E). Only include categories that have findings.

```
### A. SOLID Principles

| # | Location | Principle | Severity | Description |
|---|----------|-----------|----------|-------------|
| 1 | `src/auth.py:42` | SRP | Major | AuthService handles both authentication and user profile updates |
| 2 | ... | ... | ... | ... |
```

After all tables, output a severity summary:

```
### Severity Summary
- **Critical**: <count>
- **Major**: <count>
- **Minor**: <count>
- **Suggestion**: <count>
- **Total**: <count>
```

**Quality over quantity**: Do not fabricate issues to fill the table. Every issue must cite a real `file:line` location. If a category has no findings, note "No issues found" and move on.

---

## Phase 4: Solutions

Address each issue from the tables above. Order: Critical first, then Major, then Minor, then Suggestion.

### For Critical and Major issues

For each issue, provide:

**Issue #N: <short title>**
- **Problem**: One-sentence restatement of the issue
- **Recommended approach**: Architectural-level description of the fix (what to extract, where to move it, which pattern to apply)
- **Code sketch**: A fenced code block showing the key structural change. This is NOT a full rewrite -- just enough to illustrate the approach (new interfaces, extracted classes, refactored signatures, etc.)
- **Trade-offs**: Complexity introduced by the fix; cases where the current approach may be intentional or acceptable

### For Minor and Suggestion issues

Provide 1-2 sentence recommendations. Code sketches are optional but welcome if they clarify the point.

---

## Phase 5: Executive Summary

### Overall Assessment

Write one paragraph assessing the overall code health. Identify the dominant issue pattern (e.g. "coupling is the primary concern" or "naming consistency is the main gap"). Be honest but constructive.

### Priority Actions

List the **top 3 highest-impact fixes**, referencing issue numbers from the tables:

1. **Issue #N**: <what to do and why it matters most>
2. **Issue #N**: <what to do and why it matters>
3. **Issue #N**: <what to do and why it matters>

### Strengths

Call out **1-3 things the code does well**. Balanced reviews build trust. Examples: good test coverage, clean separation in certain modules, consistent naming in core domain, effective use of language features.

### Risk if Unaddressed

Briefly describe what happens if Critical and Major issues remain unfixed: maintenance burden, bug surface area, onboarding friction, scaling bottlenecks, or security exposure.

---

## Constraints Checklist

Before finalizing your review, verify:

- [ ] No source files were modified (read-only review)
- [ ] Every issue cites a specific `file:line` location
- [ ] No false positives -- each issue is backed by evidence in the code
- [ ] Project conventions (CLAUDE.md, linter configs) were respected
- [ ] Only language-appropriate principles were applied
- [ ] Review depth is proportional: line-by-line for single files, structural + spot-checks for large modules

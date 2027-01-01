---
name: review-workflow
description: >-
  The review gates for THIS repository: gate commands, constraints, single-test
  command. Use before every commit and when integrating a lane. Extends the
  user-level `review-gates` skill — follow that first; this wins on conflict.
---

# Review workflow

Extends `~/.claude/skills/review-gates`. Only what's specific here.

| When | Command |
|---|---|
| While iterating | `npm run gate:fast` |
| Before each commit | `npm run gate` |
| Prove a new test fails first | `node --test --test-name-pattern "<name>" test/unit/<file>.test.ts` |

The pre-commit hook runs `gate:fast` (type check, unit tests, design checks 3–5); `npm install`
installs it. Only the full gate builds, smoke-tests `npm run serve` and checks the budget.

## Gate 2 here: two reviewers, in parallel, per batch (UI and tech alike)

| Reviewer | Checks against | Also owns |
|---|---|---|
| **Design** | [Design system](../../../docs/design-system.md) (every section the code touches + the Checks list) and the PRD's user-facing requirements | strings, states, accessibility, tokens |
| **Engineering** | [System design](../../../docs/system-design.md) contracts and the PRD's functional requirements and failure conditions | functional correctness, code quality, tests |

Both use the `reviewer` agent (`.claude/agents/reviewer.md`: read-only tools, Sonnet, 8 calls,
≤ 10-line report). Findings are fixed forward (a new commit), never by reverting. A doc-vs-doc
conflict goes to Sarah, not into code.

**Keep reviews cheap** (Sarah, 2027-01-01):
- Batch under ~150 changed source lines: Gate 1 plus **one** `reviewer` with both lenses. Two
  reviewers from ~150 lines up.
- Diff without tests, fixtures and lockfiles:
  `git diff <base>..HEAD -- src scripts ':!test' ':!*.json' > <scratch>/batch.diff`.
- Brief lists what the gate enforces so it isn't re-checked (the agent file says it too).
- Paste only the doc sections the diff touches.

## Reviewer briefs (Gate 1 lens and every Gate 2 helper)

Three docs define "correct" here. The brief's `## Decisions` pastes, for the code under review:

| Doc | Paste | Reviewer reports |
|---|---|---|
| [PRD](../../../prd.md) | the requirements it implements (ranges, units, precision, states) | each met / not met |
| [System design](../../../docs/system-design.md) | the contracts it implements (types, functions, rules) | deviations |
| [Design system](../../../docs/design-system.md) | the sections it touches (numbers, states, time, a11y, type…) and the Checks list | violations, and checks not yet enforced |

A section that doesn't apply is named as "n/a", never silently left out. The report ends with
one line per doc: `PRD: ok | n findings` and so on.

Constraints: those in `CLAUDE.md`. Visual sign-off is the user's; helpers take no
screenshots.

# AGENTS.md — Working rules for this repository

This file tells coding agents how to work here. Read it before changing code.

## 1. Project status

- **Phase 0** complete and reviewed (input spike, state-machine prototype, metrics replay harness).
- **Phase 1** complete and reviewed: pure engine in `src/engine/`, plain-data storage schema/migrations/retention in `src/storage/`, Node-only tests.
- **Phase 2 storage and input adapters** implemented: `src/storage/indexeddb.ts` (five stores, migration/retention on open, snapshot import/export) and `src/input/adapter.ts` (dead keys, AltGr, timestamp timing).
- **Phase 2 practice experience** implemented in `src/features/practice/`: natural German/English live typing, center-focused word flow, session controls, correction feedback, live metrics, pause/resume, minimal view, completion, and persistence.
- **Phase 3 adaptive coach and code mode** in progress: per-profile history now drives ranking, focus hysteresis, mastery/review state, and curated Java, JavaScript, TypeScript, and HTML/CSS practice.
- Follow the active milestone in `docs/IMPLEMENTATION_PLAN.md`. Remaining Phase 2 product requirements and Phase 3 pilot/content-volume work are still tracked; do not reimplement the engine or adapters.
- `phase0/` is disposable; do not treat it as the final architecture.

## 2. Commands

```bash
npm install
npm run dev        # Vite dev server
npm run build      # TypeScript build + Vite production build
npm test           # Vitest run (added in Phase 0)
npm run test:watch # Vitest watch
npm run lint       # oxlint
npm run test:browser  # real Chromium IndexedDB check
npm run test:practice # real Chromium practice flow
```

If a command is missing, add it to `package.json` rather than inventing a second toolchain.

## 3. Target layout

```
src/
  app/          shell, routes, composition
  features/     practice, stats, settings, onboarding
  engine/       pure training logic
  input/        browser input adapter
  storage/      IndexedDB
  ui/           presentational components
  content/      word lists, snippets
phase0/         disposable spike code
docs/           the six documents
```

## 4. Non-negotiable boundaries

- `src/engine/` must not import React, DOM APIs, IndexedDB, `window`, `document`, or browser globals.
- `src/engine/` must not call `Date.now()` or `Math.random()`. Inject time and randomness.
- `src/input/` is the only place that sees `KeyboardEvent`.
- `src/ui/` is presentational; no training logic.
- No circular imports.
- No new dependency without a concrete need and a note in the PR/commit.

## 5. Metrics and behavior rules

- Default mode is **insert-and-correct**: wrong characters are inserted, marked, and must be removed with Backspace before continuing.
- Errors are immutable records; corrections never erase them.
- A repair never increases first-pass accuracy.
- Correction time counts toward session speed.
- A session cannot finish with uncorrected text.
- Statistics must show sample size and respect the gates in `docs/TRAINING_ENGINE.md`.
- Do not add confidence intervals, shrinkage, regression, or AI scoring unless the simulator/pilot demonstrates a benefit.

## 6. Testing requirements

- Every engine change needs unit tests.
- State-machine changes need transition tests, including error/repeat/blocked/idle cases.
- Metric changes need a fixture with hand-computed expected values.
- Generation changes need a golden test (seed + content version → exact text).
- Replay must be deterministic.
- Run `npm test` and `npm run build` before declaring work done.
- Browser-only behavior is validated manually in Phase 0 and with Playwright later.

## 7. Definition of done

A task is done only when:

1. behavior matches `docs/SPECIFICATION.md`;
2. algorithms match `docs/TRAINING_ENGINE.md`;
3. boundaries in §4 still hold;
4. tests pass;
5. `npm run build` passes;
6. docs are updated if a decision changed;
7. user-visible, design, or behavior changes are recorded in `src/content/changelog.ts` (see §12);
8. no unrelated refactor is mixed in.

## 8. Documentation map

| File | Owns |
|---|---|
| `docs/VISION.md` | Problem, user, principles, non-goals, experimental success |
| `docs/SPECIFICATION.md` | User-visible behavior, screens, acceptance criteria |
| `docs/ARCHITECTURE.md` | Stack, modules, data flow, storage, input adapter, testing |
| `docs/TRAINING_ENGINE.md` | Event model, formulas, ranking, planner, thresholds |
| `docs/IMPLEMENTATION_PLAN.md` | Phases, tasks, exit criteria, risks |
| `docs/phase-0-memo.md` | Phase 0 findings, verified Swiss key map, dead-key behaviour, required adapter changes |
| `docs/AGENTS.md` | This file |

Do not duplicate a fact in two documents. Link to the owner.

## 9. Code style

- TypeScript strict; no `any` unless isolated and justified.
- Prefer small pure functions and explicit types.
- Name things after the domain: `InsertWrong`, `CorrectBackspace`, `firstPassAccuracy`, `focusKey`.
- Avoid premature abstractions; one clear module is better than three generic layers.
- No enterprise patterns (DI containers, repositories for everything, event buses) without a demonstrated need.

## 10. Current open decisions

Provisional defaults are recorded in `docs/SPECIFICATION.md` §11. Do not silently change them. The important ones:

- English variant (en-GB provisional).
- Clean-state Backspace (no-op provisional).
- Target WPM and session length.
- Profile granularity.
- Raw event retention.

If a decision materially affects architecture, stop and ask before implementing.

## 11. Do not

- Keep implementation scoped to the active milestone; adaptive training and code practice are approved Phase 3 work.
- Do not add a backend, accounts, telemetry, or cloud sync.
- Do not add letter-unlock progression.
- Do not copy code or content from Keybr/Monkeytype; both are copyleft.
- Do not claim to measure which finger was used.
- Do not hide errors or retroactively improve accuracy.
- Do not add a feature because it is easy; add it because it improves training quality.

## 12. Changelog requirement (Settings → Changelog)

Every agent must record its changes in `src/content/changelog.ts` so they appear on the **Settings → Changelog** page in the app:

- Prepend a new `ChangelogEntry` to `CHANGELOG` in `src/content/changelog.ts` for any user-visible, UI/design, settings, or behavior change.
- Include `id`, `version`, ISO `date` (`YYYY-MM-DD`), a short human-readable `title`, a plain-language `summary`, and `changes` items (`area`, short `title`, user-facing `description`, and optional `files`).
- Write for the typist, not for a git log: describe what feels or works better in plain words, and keep raw file paths in `files` so they stay collapsed under Technical details.

# 10finger — Architecture

**Status:** Phase 1 complete; practice experience delivered; adaptive planning and code profiles implemented. Product requirements and validation still open are tracked in `IMPLEMENTATION_PLAN.md` §2.1; this document describes architecture, not a claim that v1 acceptance is complete.
**Related:** `SPECIFICATION.md` owns behavior; `TRAINING_ENGINE.md` owns algorithms and formulas.

---

## 1. Stack

| Concern | Choice |
|---|---|
| UI | React 19 + TypeScript |
| Build/dev | Vite |
| Tests | Vitest (unit/property), Playwright (E2E, later) |
| Lint | oxlint (scaffold default) + TypeScript checks |
| Storage | IndexedDB |
| Distribution | PWA first; Tauri later, optional |
| Backend | None |

No monorepo, no workspaces, no separate packages in v1.

## 2. Repository layout

Target layout:

```
10finger/
  src/
    app/              shell, routes, composition root
    features/
      practice/
      stats/
      settings/
      onboarding/
    engine/           pure training logic
      index.ts        public surface
      types.ts        shared vocabulary
      session.ts      insert-and-correct state machine
      metrics.ts      session metrics
      stats.ts        per-key/bigram estimates, ranking
      planner.ts      session plan
      generator.ts    deterministic exercise selection
      layout.ts       Swiss layout table and finger guidance
      prng.ts         seeded randomness and hashes
      simulate.ts     simulated typist harness
    input/            browser input adapter (Phase 2)
    storage/          schema, migrations, retention, IndexedDB adapter
      schema.ts
      migrations.ts
      retention.ts
    ui/               presentational components, tokens
    content/          word lists, snippets, metadata
  phase0/             disposable spike code (keyboard + replay harness)
  docs/
```

Phase 1 production modules live in `src/engine/` and `src/storage/`. The Phase 2
browser adapters live in `src/input/` and `src/storage/indexeddb.ts`. The
practice screen composes these through `src/features/practice/`; the engine
remains independent of React, browser APIs, and storage.

## 3. Module boundaries

| Module | Responsibility | May import |
|---|---|---|
| `engine/` | State machine, metrics, stats, ranking, planner, generation | `engine/` only; plain types |
| `content/` | Versioned data packs, snippets, tags | types only |
| `input/` | DOM capture, normalization, composition handling | browser APIs, engine types |
| `storage/` | IndexedDB, migrations, export/import | engine types |
| `features/` | Practice/stats/settings composition | engine, input, storage, ui |
| `ui/` | Visual components and tokens | React only |
| `app/` | Wiring and routes | all |

Hard rules:

- `engine/` contains no React, DOM, IndexedDB, `window`, `document`, `Date.now`, or `Math.random`.
- Time and randomness are injected as values/functions.
- The engine runs in Node for tests.
- Import direction is one-way; no cycles.
- Enforced with ESLint/oxlint restricted imports plus an import-graph test. The rule is documented in `AGENTS.md`.

## 4. Data flow

```
keydown / input / focus / blur
        │
   input adapter ──► normalized InputEvent
        │
   engine.applyInput(state, event) ──► SessionState
        │
   practice feature state ──► React snapshot
        │
   on finish ──► atomic session + summary + event snapshot ──► IndexedDB
```

- The engine is synchronous and pure (`state + event → state`).
- The engine owns typing state and metrics; React renders its snapshots and forwards normalized events.
- The practice view derives word ranges from the generated exercise and uses the engine's character position and first-attempt ledger for cursor placement and visual states. Word flow changes do not modify engine or input behavior.
- In code profiles, the active line's horizontal offset follows the character
  cursor, keeping it near the typing lane center while nearby source lines
  remain visible.
- Starting a session loads the local summary and saved-plan snapshot, reduces statistics for that profile, derives mastery/review state, then calls the pure planner and generator. The snapshot is read before input starts, so each plan is based on completed history only.
- Learning state is replayed from completed profile summaries and saved plans; it is not stored as a second mutable ledger. Code profiles have independent history. Their content units carry snippet ids and line order so generation keeps curated lines together. Each completed code session stores its snippet ids, which the generator excludes over the next forty completed sessions.
- Completed sessions are committed atomically to the `sessions`, `summaries`, and `events` stores. Active-session autosave/recovery is not implemented yet.
- No network calls at runtime.

## 5. Engine API (implemented)

```ts
createSession(config: SessionConfig): SessionState
applyInput(state: SessionState, event: InputEvent): SessionState
finishSession(state: SessionState, meta: SessionMeta): SessionSummary
summariseSession(state: SessionState, meta: SessionMeta): SessionSummary
computeSessionMetrics(state: SessionState): SessionMetrics
reduceStats(summaries: SessionSummary[], options: ReduceOptions): ProfileStats
deriveLearningState(history: LearningHistoryEntry[], profileId: string, now: number): ProfileLearningState
planNextSession(input: PlanInput): SessionPlan
generateExercise(plan: SessionPlan, content: ContentPack, options?: GenerateOptions): Exercise
simulateSession(target: string, skill: TypistSkill, options: SimulateOptions): InputEvent[]
```

All functions are pure and deterministic. `finishSession` rejects a state with unresolved text. Time and randomness are injected; `SessionSummary` carries the wall-clock `startedAtEpoch` supplied by the caller.

## 6. Persistence

IndexedDB schema v2 stores:

| Store | Contents | Retention |
|---|---|---|
| `sessions` | Session metadata, plan, exercise hash, served code snippet ids | Forever |
| `summaries` | Metrics, per-key/bigram deltas, error ledger, confusion pairs, repair latencies | Forever |
| `events` | Raw normalized events for replay/debugging | 30 days |
| `settings` | Profile settings, UI preferences | Forever |
| `meta` | Schema version, content versions, migration state | Forever |

- Lifetime aggregates are rebuilt from summaries; raw events are not required for history.
- Export: versioned JSON (all stores) and CSV (aggregates).
- Import validates schema version and content hashes before writing.
- Migrations are forward-only; failure opens read-only and prompts export, never deletes data.

### 6.1 IndexedDB adapter

`src/storage/indexeddb.ts` implements the adapter on top of the plain records in
`schema.ts`:

```ts
openStorage(options?): Promise<StorageAdapter>
deleteStorage(options?): Promise<void>
```

- Object stores use out-of-line keys: session id, summary id, session id for
  events, and the singleton keys `app` / `meta`.
- `openStorage` creates missing stores, reads the whole database as a
  `DatabaseSnapshot`, runs `migrateSnapshot`, and applies 30-day retention
  before returning. A fresh database therefore comes back migrated with default
  settings and a meta record.
- `StorageAdapter` exposes typed get/put/list methods for each store,
  `loadSnapshot` / `saveSnapshot`, `applyRetention`, `exportSnapshot`,
  `importSnapshot`, and `close`.
- `importSnapshot` validates the snapshot, migrates it to the current schema
  version, prunes expired raw events, and then replaces all stores in one
  transaction. Invalid or downgrade imports throw before writing anything.
- The `IDBFactory` is injectable so the same code runs against the browser,
  `fake-indexeddb` in Node, and a real Chromium page.


## 7. Input adapter

The adapter is the only browser-aware typing code.

- Hidden `<textarea>` receives committed text.
- `keydown` supplies physical `code`, modifiers, `repeat`, and timestamp.
- `input` supplies committed characters.
- AltGr detection: `getModifierState("AltGraph")` on the symbol keydown, plus Ctrl+Alt fallback.
- The adapter emits a stable `InputEvent`; the engine never sees a `KeyboardEvent`.
- Escape is handled at the adapter boundary and invokes a pause callback with the monotonic event timestamp.
- Composition/IME input is not currently normalized. The verified Swiss Windows Chromium capture produced no composition events; other browser/IME behavior remains unvalidated.
- Layout calibration compares expected and produced characters and warns on mismatch.
- Key repeat is flagged; repeats cannot create phantom insertions or errors.

### 7.1 Dead keys (verified in Phase 0, see `phase-0-memo.md` §5)

On Windows Chromium with Swiss German, dead keys emit **no composition events**. The adapter must not be built on `compositionstart/update/end`. Instead:

```text
keydown key="Dead"        → record pending = { code, layer, t }; emit nothing
input  (committed text)   → for each committed unit:
                              accent unit  → attribute to pending.code; clear pending
                              other unit   → attribute to the current keydown's code
compositionstart/update/end → not used by the current adapter
```

Hard requirements:

- A single keydown may commit **zero** units (the dead key) or **two** units (accent, then the following character). Never assume one `insert` per keypress.
- Never synthesise an `insert` for a dead-key keydown.
- `key` is `"Dead"` for all five accents; the character is known only from committed text, never from `key`.
- Ignore `repeat` on modifiers and dead keys.
- Clear a stale pending dead key on `blur`.
- Use `event.timeStamp` for timing. Handler wall clock lagged it by up to ~30 ms in the Phase 0 capture.

### 7.2 Verified platform facts

- Physical mapping is scan-code driven and confirmed for all twelve required characters (`phase-0-memo.md` §3). `{`/`}` sit on `Quote`/`Backslash`; `[`/`]` on `BracketLeft`/`BracketRight`; `\` on `IntlBackslash`.
- AltGr produces `ControlLeft` then `AltRight` (`key="AltGraph"`) keydowns before the symbol key, with `AltGraph` true on the symbol keydown.
- `beforeinput` precedes `input` by ~7–11 ms for one commit; the textarea value is current at `input`.

Remaining risks:

- Composed dead-key pairs (`^`+`a` → `â`) unobserved; may appear as composition.
- Gecko/Firefox-family behaviour unvalidated.
- Backspace and session end while a dead key is pending.

## 8. Determinism

- Seeded PRNG (small, auditable implementation; no `Math.random` in `engine/`).
- Injected clock (`now` passed in).
- Content packs carry a version and hash.
- `generateExercise(plan, content, seed)` is pure; golden tests fix seed + version → exact text.
- Code exercise generation accepts recent snippet ids as data; the practice layer sources them from the forty most recent completed sessions for that profile.
- Session stores seed, content version, and exercise hash for reproducibility.

## 9. Testing strategy

| Layer | Tool | What |
|---|---|---|
| Engine unit | Vitest | State machine transitions, metrics, ranking, planner |
| Property | Vitest + fast-check (when needed) | Invariants, replay determinism |
| Golden | Vitest | Seed + content → exact exercise |
| Replay | Vitest | Fixture event stream → exact metrics |
| Simulation | Vitest/Node | Synthetic typists converge to injected weaknesses |
| Storage adapter | Vitest + `fake-indexeddb` | Store round-trips, migration on open, retention, import/export |
| Browser persistence | Playwright + Chromium | Real IndexedDB transactions, close/reopen, retention, export/import (`npm run test:browser`) |
| Practice browser flow | Playwright + Chromium | Input, correction, pause/resume, completion, and persistence (`npm run test:practice`) |
| E2E | Playwright | Remaining practice and export/import flows |
| Manual | Browser matrix | Swiss layout, AltGr, dead keys, composition |

The engine test suite runs in a Node environment. Browser-only tests are isolated under `src/input/` and E2E. `fake-indexeddb` is a dev dependency used only by
`src/storage/indexeddb.test.ts`; it implements the IndexedDB specification in
Node so the adapter logic is covered by `npm test`. The Playwright check uses
the already-present `playwright-core` and requires
`npx playwright-core install chromium`; it is kept out of `npm test` so the
normal suite does not depend on an installed browser.

## 10. Performance budget

- Input-to-render p95 < 16 ms on the reference laptop.
- No layout thrash per keystroke; text rendered as memoized spans/words.
- Session state updates batched via `requestAnimationFrame` or store subscription.
- Initial JS budget: keep under ~250 KB gzipped for the MVP shell (excluding content packs, loaded on demand).
- Content packs lazy-loaded per profile.

## 11. PWA and Tauri

- PWA: service worker, offline cache, installable, no backend.
- Tauri: later option for distribution or OS-level input needs. The engine and content are platform-neutral.
- Do not abstract storage twice. Define repository interfaces in `engine/`/`storage/`; implement IndexedDB first.

**Extraction trigger:** extract `src/engine` and `src/content` into packages only when a second consumer exists (Tauri/CLI), or when independent versioning is genuinely needed. Until then, the module boundary is enough.

## 12. Privacy and security

- No telemetry, no accounts, no runtime network requests.
- Strict CSP in production; no third-party scripts.
- Export/import is local file based.
- Delete-all is explicit, confirmed, and reports scope.
- No secrets or credentials in the app.

## 13. Current status

- Vite/React/TS scaffold installed.
- Phase 0 complete and reviewed: diagnostic page, layout probe, state-machine prototype, metrics replay harness under `phase0/`.
- Findings and required adapter changes recorded in `phase-0-memo.md`. The layout probe artifact was corrected to emit real Unicode with Chromium's physical `KeyY`/`KeyZ` naming.
- Phase 1 complete: pure engine in `src/engine/`, plain-data storage schema/migrations/retention in `src/storage/`, Node-only tests, boundary scan, golden generation, simulated typists.
- Phase 2 storage complete: `src/storage/indexeddb.ts` implements the five-store IndexedDB adapter on top of the schema, runs migrations and retention on open, and supports snapshot export/import. Covered by `fake-indexeddb` unit tests and a real Chromium check (`npm run test:browser`).
- Phase 2 input adapter complete: `src/input/adapter.ts` normalizes keydown/input/composition/blur, including Swiss dead keys and AltGr, without exposing DOM events to the engine.
- Phase 1 review complete. Blur/focus pauses are recorded in the session ledger and excluded from active time.
- Phase 2 practice experience implemented and visually redesigned: natural-language live typing, center-focused word flow, time/word-count setup, metrics, error feedback, pause/resume, minimal view, completion summary, and atomic persistence. Remaining Phase 2 product requirements are listed in `IMPLEMENTATION_PLAN.md`.
- Adaptive planning and code practice are implemented: saved profile history drives ranking, focus hysteresis, mastery, spaced review, and focus explanations. Java, JavaScript, TypeScript, and HTML/CSS profiles use authored tagged content and ordered snippet generation.
- Remaining requirements and validation are tracked in `IMPLEMENTATION_PLAN.md` §2.1, including statistics, onboarding/baseline, export/import UI and CSV, PWA/offline, active-session recovery, accessibility, browser/performance checks, code-content audit, and real-use evaluation. The 40-session content target is documented; the separate eight-week target needs definition.

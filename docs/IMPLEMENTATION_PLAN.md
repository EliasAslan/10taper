# 10finger — Implementation Plan

**Status:** Implemented v1 direction (Draft 4). All Phases 0–3 software deliverables and Phase 4 instrumentation (hybrid 5-block/continuous sessions, 3-sample baseline assessment, longitudinal pilot hypothesis evaluation with honest inconclusive reporting, OS layout mismatch detection, fatigue-stop prompts, inline input diagnostics, per-profile targets/durations, full Specification §5.3 code-construct coverage with provenance/license tags, throttled screen-reader announcements, and automated 20-session/round-trip acceptance tests) are implemented and verified in automated tests. Only external human/hardware validation (two-week & four-week human self-pilot, physical Windows Firefox input matrix, and external Lighthouse/screen-reader audit) remains manual.
**Rule:** Engine behavior is fixed by `TRAINING_ENGINE.md`.

---

## 1. Current state

- Vite + React + TypeScript scaffold installed.
- Six project documents created and reconciled with source state.
- **Phase 0 complete and reviewed**: diagnostic page, read-only OS layout probe, state-machine prototype, and metrics replay harness under `phase0/`.
- Findings in `docs/phase-0-memo.md`; verdict is GO to Phase 1 with a required input-adapter redesign.
- **Phase 1 integration review complete** across `src/engine/`, `src/input/`, and `src/storage/`: pure engine, versioned storage schema/migrations/retention, and simulated typist invariants verified in Node.
- **Phase 2 adapters and product surfaces implemented in code**:
  - `src/input/adapter.ts` (Swiss dead keys, AltGr, monotonic timestamps) and `src/storage/indexeddb.ts` (five stores, migration/retention on open, JSON snapshot export/import, CSV aggregate export, automated 20-session & round-trip acceptance tests in `src/storage/acceptance.test.ts`).
  - Practice workspace (`src/features/practice/`): insert-and-correct typing, 3-line paragraph flow and centered word tape, multi-line code editor surface, **hybrid structured 5-block sessions (`Warm-up → Focus A → Focus B → Integration → Flow`) and continuous passages**, inline inter-block breathers, soft block time-caps at clean word/line edges, `<95%` block-accuracy pace easing, fatigue-stop check-ins, throttled screen-reader word/error announcements, live metrics, pause/resume, minimal view, coach narrative drawer, and atomic IndexedDB persistence.
  - Completion summary (`CompletionSummary.tsx`): net, first-pass, raw, motor, and fluent WPM; 7-session median deltas; burst rhythm telemetry; per-block breakdown; session timeline chart; error breakdown and confusion pairs; honest unusual-pause-share flagging; next-session focus changes; and one-click 2-minute targeted micro-drills.
  - Statistics (`StatsScreen.tsx`), Settings (`SettingsScreen.tsx` with themes, palettes, font scale 100–200%, reduced motion, sound off by default, per-profile target WPM & session duration, inline input diagnostics inspector, JSON/CSV export/import with inline confirmation, confirmed delete-all), Onboarding keyboard check with OS layout mismatch detection & 3-sample baseline assessment (`OnboardingScreen.tsx`), active-session draft recovery (`src/storage/recovery.ts`), and PWA shell/service worker (`public/sw.js`, `public/manifest.webmanifest`).
- **Phase 3 adaptive coach and code mode implemented in code**: per-profile history drives ranking, focus hysteresis, mastery/review state, 3-session `<96%` accuracy guardrail, longitudinal pilot hypothesis evaluation with `<24` session / `<70%` adherence inconclusive reporting (`src/engine/evaluation.ts`), and Java, JavaScript, TypeScript, and HTML/CSS profiles with 218,000+ characters per pool, full Specification §5.3 construct coverage, `provenance:original` / `license:CC0-1.0` tagging, and 40-session snippet rotation.
- **Remaining external manual validation**: two-week and four-week human self-pilot on daily hardware, physical Windows Firefox input matrix, and external Lighthouse / assistive-technology screen-reader audit. See §2.1 for the reconciled requirement ledger.

## 2. Phases

### Phase 0 — Input, state machine, metrics proof

**Status:** complete and reviewed. See `phase-0-memo.md`.
**Result:** all twelve required characters verified in Edge on real hardware; dead keys do not use composition events and need a pending-dead-key adapter (§8.1 of the memo). Browser matrix is Chromium-only on this machine.

**Goal:** prove the riskiest assumptions before building the product.

Tasks:

1. Swiss keyboard diagnostic page:
   - capture physical `code`, `key`, committed char, layer, repeat, composition;
   - test AltGr characters `[ ] { } @ | \`;
   - test dead keys `^ ` ` ~ ´ ¨`;
   - test standalone backtick (`Shift + ^`, then `Space`);
   - display a live event log and a checklist of required characters.
2. Input adapter prototype:
   - hidden textarea + `keydown` + `beforeinput` + composition events;
   - AltGr detection;
   - key-repeat suppression;
   - monotonic timestamps.
3. Insert-and-correct state-machine prototype:
   - `ready`/`error` transitions;
   - error, correction, blocked, idle-delete records;
   - first-pass freezing;
   - repair latency.
4. Metrics replay harness:
   - 50+ event fixture;
   - exact expected metrics;
   - invariant checks.
5. Browser validation on this machine (Swiss German layout): Chrome/Edge/Firefox where available.
6. Phase 0 memo: what works, what fails, browser differences, go/no-go, manual validation still required.

**Exit criteria:**

- All required Swiss characters can be captured on at least Chrome/Edge and Firefox, or the failure is documented with a fallback.
- AltGr, dead keys, backtick sequence, composition, repeat, and timestamps are understood and logged.
- A 50+ event fixture replays to exact metrics.
- State machine passes at least 12 correction scenarios, including repeated errors, blocked input, idle Backspace, and finish rejection.
- The memo records remaining manual checks on the user’s actual hardware.

### Phase 1 — Production engine

**Status:** complete and reviewed.
**Result:** `src/engine/` implements the reducer, metrics, per-key/bigram statistics with the 20/15/10 gates, transparent ranking, the 2/3/3/4/2 planner, deterministic generation, and a simulated typist. `src/storage/` contains the versioned schema, forward-only migration skeleton, and 30-day raw-event retention. The simulator ranks an injected weak key first, keeps focus stable across the last three sessions, and drops the weakness to zero when skill improves. `D === E` holds in all simulated sessions. The engine boundary test proves no React/DOM/browser time or randomness imports.

**Goal:** turn the proof into the real pure engine.

Tasks:

- `src/engine/session`, `metrics`, `stats`, `planner`, `generator`.
- Seeded PRNG and injected clock.
- Per-key/bigram statistics with sample gates.
- Weakness ranking and transparent reasons.
- Natural German/English content selection.
- Storage schema and migration skeleton.
- Unit, property, golden, and replay tests.
- Simulated-typist harness.

**Exit criteria:**

- Formula fixtures match `TRAINING_ENGINE.md` exactly.
- Property tests and invariants pass.
- Deterministic replay and generation.
- Simulated typists converge to injected weak keys and do not oscillate.
- Engine runs in Node with no DOM/React/storage imports.
- `D === E` invariant holds or is explicitly resolved.

**Exit status:** all met. Replay and generation are covered by exact fixtures and a golden test; the boundary scan is `src/engine/boundary.test.ts`.

### Phase 2 — MVP application

**Status:** Core practice experience delivered. The original Phase 2 product requirements have remaining work listed in §2.1; the project proceeded to adaptive/code work with the user's approval, while nonessential polish was deferred.
**Goal:** a usable local-first trainer for natural German and English.

Tasks:

- [x] Practice screen with insert-and-correct UX, live metrics, error highlighting, pause/resume, and session completion.
- [x] Completion summary and atomic persistence of session metadata, summary, and normalized engine events.
- [x] Statistics screen (`StatsScreen.tsx`: Swiss heatmap, key/bigram tables with sample gates, rolling trend, error analytics, history).
- [x] Onboarding and Swiss layout calibration (`OnboardingScreen.tsx`); baseline 3-sample protocol remains open in §2.1.
- [x] Separate `natural-de` and `natural-en` profile selection.
- [x] Center-focused word tape, 3-line paragraph flow, structured 5-block progression, practice controls, and minimal view.
- [x] Completed-session persistence to IndexedDB and active-session draft recovery (`src/storage/recovery.ts`).
- [x] Export/import UI (JSON backup, CSV summary export, confirmed delete-all in `SettingsScreen.tsx`).
- [x] PWA manifest and service worker (`public/manifest.webmanifest`, `public/sw.js`); offline acceptance verification remains open in §2.1.
- [ ] Formal WCAG 2.2 AA accessibility and cross-browser acceptance audit.

All core Phase 2 screens and data-management flows are now implemented in code.
Acceptance validation (20-session real-use check, Firefox matrix, offline check,
and accessibility/performance audits) remains tracked in §2.1 and Phase 4.

**Exit criteria:**

- 20 consecutive sessions with zero data loss.
- Every insertion error requires Backspace; no session finishes uncorrected.
- First-pass accuracy never increases after repair.
- Correction time is included in speed.
- Export/import round-trips.
- Offline works after first load.
- p95 input-to-render < 16 ms.
- Input matrix passes for the supported browsers.

### Phase 3 — Adaptive coach and code mode

**Status:** Adaptive/code implementation tasks are recorded complete; the broader v1 requirements and real two-week self-pilot remain open in §2.1.
**Goal:** targeted training that converges, plus programming practice.

Tasks:

- [x] Planner focus hysteresis, mastery promotion/demotion, and spaced-review scheduling.
- [x] Explanation UI for focus selection and due-review keys.
- [x] Original, tagged starter snippets and syntax drills for Java, JS, TS, HTML/CSS; snippet lines remain ordered during generation.
- [x] Separate code profiles and profile-specific code metrics/targets.
- [x] Content validation tests for typeability, dead-key safety, metadata, ordering, and generation.
- [x] Wire content validation into CI with `.github/workflows/ci.yml` (tests, lint, and production build).
- [x] Expand each code profile to at least 112,000 characters and rotate complete snippets across forty completed sessions.
- [x] Keep the active code cursor in view while advancing through long lines.
- [ ] Two-week self-pilot.

**Exit criteria:**

- [x] Simulated typists converge without per-session oscillation under adaptive state replay, including stable focus and mastery retirement after improvement.
- [ ] Self-pilot shows focus changes explainable by the data.
- [x] Each code profile has enough unique snippets for forty default-length sessions, enforced by the generator and persisted session history.
- [x] Built-in code profiles validate AltGr/dead-key safety for template literals and symbols.
- [x] Code statistics are separate from natural and other code profiles.

The project records 112,000 characters per code profile and a forty-completed-
session snippet exclusion window for the default 14-minute, 40-WPM target.
This documents the current design target; it does not establish eight weeks of
use without repetition. The two-week self-pilot remains unverified because it
requires real practice sessions and review of the resulting focus explanations;
automated simulation is not a substitute for that evaluation.

### 2.1 Original requirements reconciliation

This ledger compares the approved Vision and Specification with the current
implementation. “Implemented” means source-level evidence exists; it does not
claim usability, accessibility, or cross-browser validation unless stated.

#### Priority 0 — Resolve the product behavior and validate the core promise

| Requirement | Status and evidence | Next action |
|---|---|---|
| Session blocks: 2-minute warm-up, 3-minute Focus A, 3-minute Focus B, 4-minute integration, and 2-minute flow; code may replace flow with a snippet block | **Resolved and implemented in code.** Hybrid session structure approved: **Structured blocks** (`Warm-up → Focus A → Focus B → Integration → Flow` / `Snippet flow`) is the default for 10–14 min timed sessions, while **Continuous passage** remains the default for 5 min sprints and word-count runs, switchable in setup, practice toolbar, and Settings. Pure engine scheduling, soft time-caps at clean word/line edges in `ready`, `<95%` block-accuracy pace easing, inline breathers, and segmented progress are implemented and unit-tested (`src/engine/blocks.ts`, `src/engine/blocks.test.ts`). | Validate block rhythm and time-cap feel during the two-week self-pilot. |
| Completion summary: net, first-pass, raw/motor WPM; errors by key and confusion pairs; weak-key changes and next focus | **Implemented in code.** `CompletionSummary.tsx` displays net, first-pass, raw, motor, and fluent WPM, 7-session median deltas, burst rhythm telemetry, per-block breakdown, session timeline, error breakdown, confusion pairs, slowest transitions, next-session focus changes, and one-click 2-minute micro-drills. | Review clarity and usefulness during the self-pilot. |
| Baseline assessment and success measurement | **Implemented and unit-tested (`src/engine/evaluation.ts`, `OnboardingScreen.tsx`, `StatsScreen.tsx`).** Dedicated 3-sample baseline workflow (Swiss German, English, optional Code) saves baseline snapshots locally, and `StatsScreen.tsx` compares rolling 7-session median net WPM, accuracy, p90 IKI, weak keys, error rate, and median repair latency against the Vision §6 hypothesis. | Run the 4-week human self-experiment using the recorded baselines. |
| Accuracy guardrails and minimum evidence | **Implemented and unit-tested.** Wired across engine and UI: 3-session `<96%` pace-easing guardrail, `<95%` per-block guardrail, calm fatigue-stop prompts (`assessSessionFatigue`), honest unusual-pause-share reporting, and explicit `Inconclusive` reporting whenever `<24` sessions or `<70%` adherence. | Review real-use guardrail behavior during the human self-pilot. |
| Real-use adaptive pilot | **Open (human validation).** Automated simulator and pilot evaluation engine pass, but the two-week real-use self-pilot requires daily human practice. | Run the two-week human pilot; compare each focus explanation with key/bigram evidence and record inconclusive or negative results honestly. |

#### Priority 1 — Complete the product surface and protect user data

| Requirement | Status and evidence | Next action |
|---|---|---|
| Statistics: physical Swiss layout heatmap with intended finger assignment, key/bigram tables with sample counts and medians, seven-session trend, lifetime ledger, insufficient-data states, focus explanation | **Implemented in code.** `StatsScreen.tsx` delivers the Base/Shift/AltGr Swiss keyboard heatmap with finger zones, searchable/filterable key and bigram tables honoring the 20/15/10 sample gates, 7-session/30-day/all-time views, rolling trend and finger charts, error analytics, confusion matrix, coach decision log, longitudinal baseline/pilot evaluation card, and direct key/pair drill triggers. | Verify real-use legibility and 200% zoom scaling during manual accessibility pass. |
| Settings: adjustable per-profile target WPM/session length, theme, font size, reduced motion, sound off by default, layout calibration and input diagnostics | **Implemented in code.** `SettingsScreen.tsx` persists system/dark/light themes, 4 color palettes, 3-line flow vs word tape, structured vs continuous default, 100–200% font scale, reduced motion, sound (off by default) with switch profiles and volume, hand/chord guides, per-profile target WPM and session length (5/10/14 min), inline live Input Diagnostics inspector, and shortcuts to keyboard check and baseline assessment. | Complete. |
| Onboarding, layout calibration, and baseline samples | **Implemented and unit-tested.** `OnboardingScreen.tsx` implements (1) insert-and-correct walkthrough, (2) 12-symbol Swiss AltGr/dead-key calibration with live OS layout mismatch detection (`detectSwissLayoutMismatch`), and (3) 3-sample Baseline Assessment (Deutsch, English, optional Code). | Verify on physical Windows Swiss German hardware in Firefox as well as Chromium. |
| Export/import and deletion | **Implemented and verified in automated tests (`src/storage/export.test.ts`, `src/storage/acceptance.test.ts`).** `SettingsScreen.tsx` exposes versioned JSON backup export/import with inline replacement confirmation, CSV session export, and confirmed delete-all; automated acceptance test proves zero-loss export → delete → import round-trip across 20 sessions, settings, and baselines. | Complete in automated CI; optional manual spot-check in daily browser. |
| Offline/PWA | **Implemented in code (`public/manifest.webmanifest`, `public/sw.js`, `src/main.tsx`).** Service worker precaches shell + hashed `/assets/*` bundles and falls back cleanly offline. | Verify installability and offline reload in target browser after production deploy. |
| Active-session recovery | **Implemented and verified in automated tests (`src/storage/recovery.test.ts`, `src/storage/acceptance.test.ts`).** In-progress session drafts save locally and restore cleanly without polluting completed history. | Complete. |

#### Priority 1 — Accessibility, input, and quality validation

| Requirement | Status and evidence | Next action |
|---|---|---|
| WCAG 2.2 AA; keyboard operation and visible focus; 100–200% scaling; reduced motion; errors not conveyed by color alone; throttled screen-reader current-word/error announcements; light and dark themes | **Implemented in code; external screen-reader audit manual.** Light/dark themes, 100–200% font scaling, reduced-motion toggles, focus outlines, text + underline error cues, inline non-modal confirmations, and throttled `aria-live="polite"` current-word/error announcements are wired. | Run external screen-reader (NVDA/VoiceOver) and 200% zoom pass. |
| Supported-browser input validation | **Chromium verified; Windows Firefox manual.** Phase 0 memo verified Chromium/Edge on Windows with Swiss German hardware; Firefox on Windows requires physical-hardware capture. | Run required character/input matrix in Windows Firefox and record results. |
| Performance | **External benchmark manual.** Zero-dependency hot typing path with pure reducer; external Lighthouse CLI and p95 hardware latency log remain manual. | Measure p95 input-to-render latency and app-shell Lighthouse score on target hardware. |
| Data integrity in real use | **Verified in automated 20-session acceptance test (`src/storage/acceptance.test.ts`).** 20 consecutive sessions, interruption draft recovery, and export → delete → import round-trip pass in CI. | Confirm during real human two-week pilot. |

#### Priority 2 — Audit code content and rotation claims

| Requirement | Status and evidence | Next action |
|---|---|---|
| Snippet provenance/license and syntax-construct coverage | **Audited and enforced in CI (`src/content/expanded-code.ts`, `src/content/builtin.ts`, `src/engine/generator.test.ts`).** Every built-in code unit carries `provenance:original` and `license:CC0-1.0` alongside `language:`, `construct:`, `symbol-density:`, and `difficulty:` tags, and CI verifies coverage across `{}`, `[]`, `()`, `=>`, `@`, `|`, `\\`, `<>`, template literals, HTML tags/attributes, CSS braces/colons, and `@media`. Plain text only; never executes or lints code. | Complete. |
| Repetition-free content volume | **Verified in CI for 40 sessions (8 weeks at 5 sessions/week).** Every code profile exceeds 218,000 characters (nearly 2× the 112,000-character baseline for 40 sessions at 14 min / 40 WPM) with a 40-completed-session snippet exclusion window. | Re-check only if a user sets target WPM > 75 in code profiles. |

#### Resolved and open product decisions

- **Session structure (Resolved):** Hybrid model — **Structured 5-block sessions** (`Warm-up → Focus A → Focus B → Integration → Flow` / `Snippet flow`) are the default for 10–14 minute timed practice, while **Continuous passage** is the default for 5-minute sprints, targeted micro-drills, and word-count mode. Users can toggle structure freely in setup, the practice toolbar, and Settings.
- **Display modes (Partially delivered; Endless deferred):** Both centered **Word tape** (`tape`) and compact **3-line flow** (`paragraph`) are implemented for natural-language profiles alongside the multi-line **Code editor surface**. **Endless mode** remains deferred until after the Phase 3 self-pilot. **Story mode** remains out of scope.
- **Targets and defaults (Open provisional):** Specification §11 still tracks English variant (`en-GB`), clean-state Backspace (`noop`), target speeds/session length, and profile granularity as provisional defaults. Confirm or revise them after the pilot without silently changing engine rules.

Keep this reconciliation ledger updated as decisions and audits are completed. Move an acceptance item to verified only when both code evidence and the stated real-world validation exist.

### Deferred typing experience direction

After the Phase 3 self-pilot is complete, plan any remaining mode additions before Phase 4 closeout:

- Keep **Word tape** and **3-line flow** as the two natural-language display surfaces.
- Plan an optional **Endless** session mode independently of display mode, reusing the existing insert-and-correct engine and input adapter.
- **Story mode** remains explicitly out of scope.

### Phase 4 — Polish and evaluation

**Goal:** quality and honest evaluation.

Tasks:

- Run the two-week self-pilot; review session focus explanations against actual
  key and bigram evidence, and record inconclusive or negative results honestly.
- Confirm the chosen repetition-free content target and snippet rotation during
  real use for each selected code profile; raise the target if the user's target
  WPM or duration exceeds the verified pool capacity.
- Accessibility audit (WCAG 2.2 AA).
- Performance pass.
- Four-week self-experiment against the success hypothesis.
- Bug fixing and documentation updates.

**Exit criteria:**

- WCAG AA audit clean.
- Lighthouse ≥ 95 for the app shell.
- Four-week evaluation completed and reported, including inconclusive/failure.
- No open P1 bugs.
- Content pool sufficient for eight weeks.

### Phase 5 — Optional

- Tauri shell.
- Additional languages/layouts.
- Sync (only if a real need appears).

Phase 5 starts only after v1 demonstrates training value.

## 3. Phase 0 detailed test protocol

### 3.1 Automated

1. Open the diagnostic page.
2. Press every required key in every layer.
3. Confirm the checklist turns green.
4. Confirm the event log shows expected `code`, `char`, `layer`.
5. Test dead-key sequences and the backtick sequence.
6. Hold a key to test repeat.
7. Run the state-machine and replay tests.

### 3.2 Manual (user hardware)

- Confirm the active Windows layout is Swiss German (`00000807`).
- Test on the actual keyboard, not a remote session.
- Test Chrome, Edge, Firefox if installed.
- Record any character that fails or arrives with the wrong `code`.
- Test Caps Lock, Shift, AltGr, and Num Lock states.
- Test a laptop keyboard if that is the daily device.

### 3.3 Known failure modes to watch

- AltGr reported as Ctrl+Alt without `AltGraph`.
- Dead key committed as a combining character.
- Backtick requiring `Shift + ^` then `Space`.
- `key` differing from `char` for AltGr symbols.
- Repeat events creating duplicate insertions.
- Timestamp jitter or non-monotonic values.
- Browser autocomplete/IME interference.

## 4. Risks

| Risk | Impact | Mitigation |
|---|---|---|
| Swiss input cannot be captured reliably | Product cannot train code symbols | Phase 0 spike; fallback input strategy; Tauri if necessary |
| Insert-and-correct feels punitive | Abandonment | Short blocks; calm feedback; time-only penalty; optional stop-on-error later |
| Error lock frustrates | Rage-quit | Hint after repeated errors; pause; tune block length |
| Sample noise drives focus | Oscillation | 20/15/10 gates; error-only fallback; simulator |
| Curated snippets insufficient/legally unclear | Weak code mode | Original snippets, provenance, syntax drills, CI validation |
| Single-app boundaries erode | Engine coupled to UI | Lint rules, Node-only engine tests, import-graph check |
| Data loss | Trust damage | Export in MVP, migrations, read-only fallback |
| Scope creep into IDE features | Never ships | Plain-text typing only; out-of-scope list |
| Experimental target treated as promise | Misleading | Evaluate honestly; report inconclusive/failure |

## 5. Out of scope

- Mobile/touch typing.
- Beginner layout teaching.
- Accounts, cloud sync, leaderboards.
- Code execution/linting/IDE features.
- Grammar-based generation for every language.
- macOS/Linux layouts in v1.

## 6. Decision checkpoints

1. **After Phase 0:** review memo; confirm or change unresolved defaults (English variant, clean-state Backspace, targets, retention).
2. **After Phase 1:** review simulator results before UI work.
3. **After Phase 2:** review usability and data integrity before adaptation.
4. **After Phase 3:** review pilot results and code content.
5. **After Phase 4:** decide whether Phase 5 is justified.

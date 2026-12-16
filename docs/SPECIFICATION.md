# 10finger — Specification

**Status:** Approved direction (Draft 2).
**Scope:** User-visible behavior and product requirements. Metric formulas live in `TRAINING_ENGINE.md`; implementation boundaries live in `ARCHITECTURE.md`.
**Provisional defaults** are marked *(provisional)* and can change before Phase 2 without an architecture change.

---

## 1. Modes and profiles

### 1.1 Modes

| Mode | Profiles | Content |
|---|---|---|
| Natural German | `natural-de` | Swiss Standard German: `ss`, no `ß`; Swiss punctuation and capitals. |
| Natural English | `natural-en` | English; variant *(provisional: en-GB)*. |
| Code | `code-java`, `code-js`, `code-ts`, `code-html-css` | Separate per-language statistics; curated realistic snippets and targeted syntax exercises. Plain text only. |

### 1.2 Profiles

- Separate statistics per profile, with a combined overview.
- A profile stores settings, current estimates, lifetime ledger, session history, and plan history.
- Code profiles are independent: JavaScript performance does not directly change the Java ranking.
- The physical-key baseline (layout, finger assignment) is shared.

### 1.3 Target settings *(provisional)*

- Natural target: **60 WPM** at **≥ 98 % first-pass accuracy**.
- Code target: **40 WPM** at **≥ 99 % first-pass accuracy**.
- Default session: **12–15 minutes**, 5 days/week.
- All targets adjustable per profile.

## 2. Session lifecycle

1. **Start.** The first keystroke starts the clock. No countdown by default.
2. **Warm-up (2 min).** Mastered material at target speed. Purpose: rhythm.
3. **Focus A (3 min).** Primary weak key plus its highest-scoring bigrams, inside real words/snippets.
4. **Focus B (3 min).** Secondary weak key, preferably a different hand/finger.
5. **Integration (4 min).** Mixed content containing focus material and due review items.
6. **Flow (2 min).** Mastered material only; ends on a competent note.
7. **Summary.** Results, changes, and the next focus.

Code sessions replace the final flow block with a snippet flow block. Blocks are soft time-capped at clean word or source-line boundaries in the `ready` state (never interrupting an uncorrected typo); overruns end the current block cleanly rather than terminating the session. Between blocks, the clock pauses for a calm inline transition summary with no countdown pressure (`Enter` or `Space` continues). If a block ends below 95% first-pass accuracy (with at least 15 attempts), the transition gently eases the next block's pace guidance.

**Session structure (resolved):** Timed sessions of 10–14 minutes default to **Structured blocks** (`Warm-up → Focus A → Focus B → Integration → Flow`); quick 5-minute sprints, targeted 2-minute micro-drills, and word-count runs default to **Continuous passage**. Users may toggle between Structured blocks and Continuous passage for timed sessions in setup, the practice toolbar, and Settings.

The planner uses saved summaries and session plans for the selected profile.
Mastery, due reviews, and focus hysteresis are derived separately per profile.

### 2.1 Pauses

- Tab/window blur pauses the clock and is recorded as a pause.
- A pause longer than 1000 ms inside a session is a **hesitation** for statistics; it is excluded from active typing time.
- Sessions with an unusual pause share are flagged in the summary, not silently normalized.

## 3. Input and correction behavior

### 3.1 Default: insert-and-correct

The default training mode is **insert-and-correct**. It is stricter than free typing and softer than stop-on-error.

| State | Input | Result |
|---|---|---|
| `ready` | Correct character | Commit; caret advances; position is first-attempt correct. |
| `ready` | Wrong character | Commit the wrong character visibly; caret advances; position is first-attempt wrong; one error is recorded; state → `error`. |
| `error` | Backspace | Delete the pending wrong character; caret returns; one correction is recorded; state → `ready`. |
| `error` | Character key | Not inserted; recorded as `blockedInput`; hint: “Backspace to correct.” |
| `error` | Backspace held/repeated | First repeat deletes; later repeats are flagged and ignored. |
| `ready` | Backspace | No-op *(provisional)*; recorded as `idleDelete`. |
| Any | Blur | Pause timer; record pause. |

Rules:

- Only one pending error exists at a time. The user cannot type past an error.
- A session cannot end until the caret is at the end, in `ready`, with all text correct.
- Dead keys are judged only when a completed character is committed. An unresolved dead key is not an error.
- Key repeat never creates phantom insertions or errors.

### 3.2 Backspace and repeated corrections

- Every wrong insertion is an immutable error event, even after the character is deleted.
- Every correction backspace is an immutable correction event linked to the error it removed.
- If the user retypes the same position incorrectly, that is a new error; the position’s first attempt remains failed.
- The eventual correct insertion is a **repair**, not a new first attempt. It does not improve first-pass accuracy.
- An idle Backspace in `ready` changes no text and is recorded only for diagnostics.
- A character key pressed in `error` is blocked, not counted as an error.

### 3.3 Permanent record

- The session summary stores every error: expected character/key, actual character/key, position, layer, timestamp, attempt index, and repair latency.
- Corrections never edit or remove these records.
- Confusion pairs (actual → expected) are retained for targeted practice.
- Lifetime aggregates are rebuilt from session summaries and never decay. Current skill estimates use a 30-day window.

### 3.4 Optional later mode

**Stop-on-error** (wrong keys rejected before insertion) is a later optional training mode for users who want maximum accuracy pressure. It is not the default and is not part of v1.

## 4. Screens

### 4.1 Practice

- A dark (and optional light) distraction-free typing surface.
- **Natural-language profiles** offer two monospace display layouts: a **3-line paragraph flow** and a center-focused **Word tape** where the active word stays prominent while neighboring words recede smoothly.
- **Code profiles** use a minimalistic multi-line code editor surface with exact indentation, line numbers, muted semantic syntax coloring, `↵` newline hints, and block-by-block progression (advancing cleanly to the next snippet block once a block's final line is completed).
- Correctly typed characters brighten, untyped characters remain muted, and incorrect insertions are highlighted in red. The cursor remains aligned to the engine's character position.
- The startpage and compact practice controls offer profile selection, time or word count mode where supported, session length, session structure (`5 blocks` vs `Continuous` for timed sessions), sound toggle (off by default), restart, pause/resume, and a minimal view that hides secondary controls and metrics. Code profiles use time-based sessions.
- The current plan explains why each key is in focus, lists due review keys, and surfaces targeted weak bigrams (`Today’s plan`). Focus selection uses the profile's stored history; code-language profiles never share their performance statistics.
- When the last three completed sessions in a profile fall below 96% first-pass accuracy, an accuracy guardrail eases the effective target pace by 10% until precision recovers.
- In Structured block mode, a quiet stage readout and segmented progress track indicate the active stage (`Warm-up`, `Focus A`, `Focus B`, `Integration`, `Flow`/`Snippet flow`) and remaining block time without competing with the typing lane. Word mode uses the exact selected word count in continuous passage flow.
- The word flow reduces its visible neighbors on narrow screens and honors
  reduced-motion preferences.
- In code profiles, Enter commits the newline between source lines so typing can
  progress from one line and snippet to the next.
- The active code cursor stays near the center of the typing lane as a long
  source line advances; surrounding lines remain available as context.
- Wrong characters are inserted and marked (accent underline and subtle tint), with a calm “Backspace to correct” hint.
- After two repeated errors at the same position, show a faint expected-key/finger hint. Never auto-correct.
- A compact live HUD shows elapsed time, net WPM, first-pass accuracy, errors and corrections; progress remains quiet.
- Escape opens a pause panel; leaving the session requires confirmation.

### 4.2 Summary

- Net WPM, first-pass accuracy, and repair cost.
- First-pass WPM and raw/motor WPM as secondary.
- Errors by key and confusion pairs.
- Weak-key changes and the next planned focus.
- No confetti, no grade, no “failed.”

### 4.3 Statistics

- Per-key heatmap on the physical Swiss layout, with **intended finger assignment**.
- Key and bigram tables with sample counts and medians.
- Rolling 7-session trend; lifetime ledger separate.
- “Collecting data (n / threshold)” states instead of invented scores.
- Explanation of why a key is in focus.

### 4.4 Settings

- Profile selection; target WPM; session length; theme; font size; reduced motion; sound off by default.
- Layout calibration and input diagnostics.
- Export/import; delete data (with confirmation).

### 4.5 Onboarding

- Short explanation of insert-and-correct.
- Layout calibration: type a set of characters including `[ ] { } @ \ | ^ ` ~ ´ ¨`.
- Baseline assessment: three short samples (German, English, code if enabled).

## 5. Content requirements

### 5.1 Natural German

- Swiss Standard German; `ss` instead of `ß`; no German-only characters that the layout cannot produce.
- Frequency-banded words, natural sentences, punctuation and capitals.
- No generated nonsense in the main practice stream; pseudo-words only for explicit drills, if ever.

### 5.2 Natural English

- Consistent variant *(provisional: en-GB)*; punctuation constrained to producible characters.
- Frequency-banded words and natural sentences.

### 5.3 Code

- Curated, realistic, self-contained snippets of 5–20 lines. Snippet lines are
  selected as a unit and kept in source order.
- Tagged by language, constructs, symbol density, difficulty, and
  provenance/license.
- Targeted syntax exercises for weak symbols and layers: `{}`, `[]`, `()`, `=>`, `@`, `|`, `\`, `<>`, template literals, HTML tags/attributes, CSS braces/colons.
- The built-in code packs contain original Java, JavaScript, TypeScript, and
  HTML/CSS examples. Each profile has a deterministic, original template-family
  pool with at least 112,000 characters, sized for forty 14-minute sessions at
  the default 40 WPM target.
- Plain text only: no execution, no linting, no project files.
- Code WPM counts committed characters, not physical keypresses. A dead-key character such as `^` costs two keypresses but one unit, so code WPM understates finger effort (`phase-0-memo.md` §8.4).
- Automated tests validate built-in snippet typeability and dead-key safety;
  syntax parsing/compilation is not yet configured in CI. The app never runs
  snippets.
- Complete snippet IDs are stored locally and excluded from the next forty
  completed sessions; a generated session also avoids reusing snippets within
  that exercise. Schema migration starts rotation tracking for new sessions.
- No free-form grammar-based code generator in v1. The built-in pool expands
  bounded, authored snippet families into typeable examples; revisit broader
  generation only if this pool cannot cover a language.

## 6. Keyboard and layout

- Canonical v1: Swiss German `KBDSG` (`00000807`) on Windows, ISO keyboard.
- Physical key identity from `KeyboardEvent.code`; produced character from the text input event, not `key`.
- AltGr, dead keys, key repeat, and timestamps are handled by the input adapter. Composition/IME input is not currently normalized; the verified Swiss Windows Chromium capture produced no composition events, and other browser/IME behavior remains unvalidated.
- Calibration warns if the OS layout does not match the profile.
- Other layouts/languages are later; the data model keeps layout metadata per session.

## 7. Accessibility

- WCAG 2.2 AA in light and dark themes.
- Full keyboard operation, visible focus, font scaling 100–200 %, reduced motion.
- Errors are not conveyed by color alone.
- Screen-reader mode announces the current word and error state at a throttled rate.
- No timing pressure for navigation; only the exercise clock is timed.

## 8. Privacy and data

- Local-only by default; no analytics, no accounts, no network calls at runtime.
- Export/import as versioned JSON; CSV for aggregates.
- Raw events retained 30 days; session summaries and the error ledger retained until the user deletes them.
- Delete-all requires explicit confirmation and reports what will be removed.

## 9. Acceptance criteria (product level)

- Every insertion error requires Backspace before the user can continue.
- Corrected text never increases first-pass accuracy.
- Correction time is included in session speed.
- A session cannot finish with uncorrected text.
- All required Swiss characters are capturable on Chrome, Edge, and Firefox on Windows.
- Statistics show sample size; no focus key is selected below its sample gate.
- Export/import round-trips without loss.
- Offline use works after first load.
- The practice screen is usable at 200 % font size with a screen reader.

## 10. Out of scope for v1

- Mobile/touch typing.
- Beginner layout teaching and letter unlocking.
- Cloud sync, accounts, leaderboards, social features.
- IDE features, code execution, linting.
- Grammar-based code generation for every language.
- macOS/Linux keyboard layouts (architecture must allow them later).

## 11. Open decisions

| Decision | Provisional default | Impact |
|---|---|---|
| English variant | en-GB | Content packs, punctuation |
| Clean-state Backspace | No-op | UX, metric simplicity |
| Blocked keys in speed metrics | Excluded, reported separately | Fairness |
| Target WPM / session length | 60 natural, 40 code; 12–15 min | Planner, mastery |
| Profile granularity | Separate profiles + combined view | Stats isolation |
| Code language order | Java → JS/TS → HTML/CSS | Content effort |
| OS/browser scope | Windows + Swiss German first | Phase 0 matrix |
| Error hint timing | After 2 repeated errors | UX tone |
| Newline/tab as one unit | Yes | Code WPM comparability |
| Raw event retention | 30 days | Storage vs replay |

Changes to these defaults are cheap before Phase 2 and must be recorded here and in `IMPLEMENTATION_PLAN.md`.

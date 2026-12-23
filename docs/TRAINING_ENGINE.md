# 10finger — Training Engine

**Status:** Approved direction (Draft 2). This document is the single source of truth for event semantics, metrics, and training algorithms.
**Related:** `SPECIFICATION.md` owns user-visible behavior; `ARCHITECTURE.md` owns module boundaries.

---

## 1. Scope

The engine is pure TypeScript. It owns:

- the insert-and-correct state machine;
- session metrics;
- per-key and per-bigram estimates;
- weakness ranking;
- session planning;
- mastery and review state;
- deterministic exercise selection.

It does not own rendering, storage, or browser input capture.

## 2. Event model

### 2.1 Normalized input events

The input adapter emits only these:

```ts
type InputEvent =
  | {
      kind: "insert";
      t: number;            // monotonic ms
      code: string;         // physical key, e.g. "BracketLeft"
      key: string;          // layout key label, diagnostic only
      char: string;         // one committed text unit
      layer: "base" | "shift" | "altgr" | "dead" | "other";
      repeat: boolean;
      fromDeadKey: boolean; // this unit was flushed from a pending dead key
      composition: boolean;
    }
  | {
      kind: "deadKey";
      t: number;
      code: string;
      key: string;          // "Dead"
      layer: "base" | "shift" | "altgr" | "dead" | "other";
      repeat: boolean;
    }
  | { kind: "backspace"; t: number; repeat: boolean }
  | { kind: "blur"; t: number }
  | { kind: "focus"; t: number };
```

Rules:

- `char` is one committed text unit. A dead-key sequence is emitted only when the composed character is committed.
- An unresolved dead key produces no `insert`.
- One physical keypress may commit **zero** units (a dead key) or **two** units (the accent, then the following character). The adapter emits one `insert` per committed unit, so the engine must not assume one event per keypress.
- On Windows Chromium, dead keys produce no composition events and `composition` is `false` for them (`phase-0-memo.md` §5).
- `repeat` is true for OS key-repeat events.
- `t` comes from `event.timeStamp`, not from handler time; the adapter enforces monotonicity.

### 2.2 Recorded engine events

The engine records immutable events for the summary:

```ts
type RecordedEvent =
  | InsertCorrect
  | InsertWrong
  | CorrectBackspace
  | IdleDelete
  | BlockedInput
  | Pause;
```

`InsertWrong` fields:

```ts
{
  seq, t, position,
  expectedChar, actualChar,
  actualCode, layer, fromDeadKey,
  attemptIndexAtPosition,
  firstAttempt: true,
  repairLatencyMs?: number   // pause-adjusted; filled when the position is finally correct
}
```

`CorrectBackspace` fields:

```ts
{ seq, t, position, deletedChar, deletedExpected, linkedErrorSeq, cycleMs }
```

`BlockedInput` fields:

```ts
{ seq, t, position, attemptedCode, attemptedChar }
```

`seq` is a monotonic session-local identity; it replaces a separate `id`.
`expectedCode` is not stored because `layout.ts` owns the authoritative
character → key mapping.

## 3. Insert-and-correct state machine

States: `ready`, `error`, `finished`.

| From | Event | To | Effect |
|---|---|---|---|
| `ready` | `insert`, char matches expected | `ready` | Commit correct; position++; mark first attempt correct if unset. |
| `ready` | `insert`, char differs | `error` | Commit wrong; position++; mark first attempt wrong; record `InsertWrong`; `E++`. |
| `error` | `backspace` | `ready` | Delete pending wrong unit; position--; record `CorrectBackspace`; `D++`. |
| `error` | `insert` | `error` | No text change; record `BlockedInput`; `B++`. |
| `error` | repeat backspace | `error` | Flag and ignore after the first; no new correction. |
| `ready` | `backspace` | `ready` | No-op; record `IdleDelete`; `I++`. |
| `ready` | `insert` completing the last unit | `finished` | Commit; finish allowed. |
| `error` | finish request | `error` | Rejected; the pending error must be corrected. |

Invariants:

- At most one pending wrong unit.
- `position` equals the number of committed units.
- `buffer` is always the committed prefix of the target, except the single wrong unit in `error`.
- `finished` requires `position === target.length` and state `ready`.
- The final buffer equals the target exactly.
- In v1, `D === E` for single-unit errors; tests assert this. Multi-unit compositions are logged and flagged if the invariant breaks.

## 4. Metrics

### 4.1 Notation

| Symbol | Meaning |
|---|---|
| `N` | Number of target units (space, newline, tab count as one unit each). |
| `F` | Units whose first insertion attempt was correct. |
| `E` | Wrong insertion attempts, including repeats. |
| `D` | Correction backspaces that removed a pending error. |
| `I` | Idle backspaces. |
| `B` | Blocked character attempts in `error`. |
| `T_wall` | Minutes from first keystroke to final correct unit, including corrections; explicit pauses and time beyond the five-second inactivity grace period are excluded. |
| `T_active` | Minutes of intervals ≤ 1000 ms; longer gaps are not active typing time, even if they remain inside the five-second WPM grace period. |
| `targetTime` | `60000 / (5 × targetWPM)` ms per unit. At 60 WPM: 200 ms. |

### 4.2 Session formulas

```
netWPM           = N / 5 / T_wall
rawWPM           = (N + E) / 5 / T_wall
firstPassWPM     = F / 5 / T_wall
fluencyWPM       = F / 5 / T_active
motorWPM         = (N + E + D) / 5 / T_wall

firstPassAcc     = F / N
keystrokeAcc     = N / (N + E)
errorRate        = E / N
backspacesPer100 = 100 × D / N
blockedPer100    = 100 × B / N
idleDeletePer100 = 100 × I / N
```

Notes:

- `netWPM` uses completed text. Because the final text is always correct, errors are penalized only through the time they consume. Recorded pauses are subtracted from elapsed session time.
- The live `Net pace` HUD uses the same pause-adjusted denominator as saved `netWPM`. Per-block speed uses active time (short gaps included, long pauses excluded) and is labelled **active WPM** so the two readings are not mistaken for the same metric.
- The practice UI automatically pauses after **5 seconds without typing**. The input adapter stays attached, and the next typing event resumes the session. The inactivity delay itself is part of the session; time after the pause is recorded and excluded from WPM.
- `firstPassWPM` is the honest training speed and the primary input to weakness ranking.
- `rawWPM` counts wrong insertions but not corrections; `motorWPM` counts both.
- `keystrokeAcc` equals `N/(N+E)` under the v1 invariant that each position has exactly one correct insertion.
- `backspacesPer100` equals `errorRate` in the simple case; it is retained because multi-unit errors could diverge.

### 4.3 Repair metrics

For each position with at least one error:

```
repairLatency = time of final correct insertion − time of first wrong insertion − overlapping recorded pause time
```

Report median and p90. `errorTimeShare = sum(pause-adjusted repairLatency) / T_wall`, valid because errors are sequential (one pending at a time). The engine treats gaps over five seconds as pauses but charges the first five seconds to net WPM; the UI auto-pauses at that same threshold.

### 4.4 Worked example

`N = 100`, `T_wall = 1 min`, five positions wrong, one of them wrong twice: `E = 6`, `F = 95`, `D = 6`.

```
netWPM           = 100 / 5 / 1 = 20.0
rawWPM           = 106 / 5 / 1 = 21.2
firstPassWPM     =  95 / 5 / 1 = 19.0
motorWPM         = 112 / 5 / 1 = 22.4
firstPassAcc     = 95 / 100    = 95.0 %
keystrokeAcc     = 100 / 106   = 94.3 %
errorRate        =  6 / 100    =  6.0 %
backspacesPer100 =  6.0
```

The twice-wrong position remains a first-pass failure. The repair does not change `F`.

## 5. Valid timing samples

An interval between position `i−1` and `i` is valid only if:

1. both positions are first-attempt correct;
2. they are consecutive with no error, backspace, or blocked input between them;
3. the interval is in `[30 ms, 1000 ms]`;
4. `i` is not the first position.

Other intervals are excluded from timing. An interval outside the range is recorded as a **hesitation** and attributed to the upcoming key and the preceding bigram; an interval invalidated by an error or repair is dropped entirely, so a repaired position never makes the next key look slow. Repair cost is represented through error rate instead.

`T_active` includes all intervals ≤ 1000 ms, including repair-time intervals, but excludes longer pauses.

## 6. Per-key and per-bigram statistics

### 6.1 Keys

For each expected key:

- `occurrences`: positions where the key was expected.
- `errors`: wrong attempts at those positions.
- `attempts = occurrences + errors`.
- `timingSamples`: valid intervals ending at that key.
- `medianTime`.
- `errorRate = errors / attempts`.
- `confusionPairs`: actual key → expected key counts.
- `lastPracticed`.

Gates: **20 attempts** before a key can be a focus key; **15 timing samples** before its speed term is trusted.

### 6.2 Bigrams

For each expected ordered pair `(a, b)`:

- `occurrences`, `errors`, `attempts`, `timingSamples`.
- `medianTime`.
- `expectedTime = (median(a) + median(b)) / 2`; if one key lacks data, use the profile median.
- `bigramSpeedGap = medianTime / expectedTime − 1`.
- Gate: **10 attempts**.

### 6.3 Estimation policy (v1)

- Use the **median**, not the mean.
- Use a 30-day window for current estimates; fall back to all-time if insufficient and label it.
- Do not trim beyond the valid-sample window; do not shrink; do not fit regressions.
- Show sample counts wherever a statistic is displayed.

### 6.4 v1 vs later

**v1**

- Median timing.
- Error rates.
- Bigram timing and error counts.
- Minimum sample gates.
- Transparent weighted ranking.
- Two-session mastery hysteresis.
- Deterministic replay and simulated typists.

**Later, only with demonstrated benefit**

- Wilson intervals and lower confidence bounds.
- Shrinkage/Bayesian estimates.
- Log-normal timing model.
- Ridge regression for bigram residuals.
- EWMA recency weighting.
- Change-point detection.
- Consistency (`cv`/`kogasa`).
- Rhythm autocorrelation.
- Learning-curve prediction.

Adoption rule: an advanced method must improve convergence, oscillation, or calibration in the simulator or a real pilot, and remain explainable in one sentence. Otherwise it stays out.

## 7. Weakness ranking

### 7.1 Key score

For a key with `attempts ≥ 20`:

```
speedGap = clamp(medianTime / targetTime − 1, 0, 2)
errorGap = clamp(errorRate / 0.05, 0, 2)

if timingSamples ≥ 15:
    score = 0.60 × speedGap + 0.40 × errorGap
else:
    score = 0.40 × errorGap
```

Examples:

- target speed, 0 % errors → 0.
- 1.5× target, 5 % errors → 0.70.
- target speed, 10 % errors → 0.80.
- 3× target, 5 % errors → 1.60.

Errors carry substantial weight because the product is accuracy-first. A key with sparse timing data cannot claim a speed problem it has not measured.

### 7.2 Bigram score

For a bigram with `attempts ≥ 10`:

```
expectedTime = (median(a) + median(b)) / 2
speedGap     = clamp(medianTime / expectedTime − 1, 0, 2)
score        = 0.60 × speedGap + 0.40 × errorGap
```

### 7.3 Selection

- Rank keys by score; take at most **2 focus keys**.
- Prefer different hands/fingers using the intended-finger map.
- Tie-break: least recently practiced, then higher text coverage, then deterministic key order.
- Focus keys must be producible in the selected content class.
- Bigrams come from the focus keys’ highest-scoring transitions.

### 7.4 Explanation

Every selected key must produce a human-readable reason:

> `ü` — 1.7× target time, 4 % errors, 42 attempts, 31 timing samples, last practiced 9 days ago.

No unexplained scores.

## 8. Session planner

Default 12–15 minute session:

| Block | Time | Content |
|---|---|---|
| Warm-up | 2 min | Mastered keys at target; no focus. |
| Focus A | 3 min | Primary weak key + top bigrams + highest-priority difficult words. |
| Focus B | 3 min | Secondary weak key, different finger/hand + next word priorities. |
| Integration | 4 min | Focus material, difficult words + due review, mixed. |
| Flow | 2 min | Mastered material; ends competent. |

Rules:

- Never more than 30 % unfamiliar material.
- If block accuracy < 95 %, shorten the block and lower the target.
- Move one difficulty lever at a time: word frequency, punctuation, capitalization, digit density, AltGr/dead-key density, snippet complexity.
- A key stays in focus until mastered or marked “accepted limitation” after six sessions without improvement.
- Natural-language profiles select up to four difficult words, while code profiles select up to four difficult whitespace-delimited code tokens, from the last 12 completed sessions. A word occurrence counts once as affected if it contains a first-pass error, or multiple transitions slower than 1.6× the profile median. Repeated evidence is recency-weighted and requires at least two weighted appearances; raw error counts alone do not decide the target.
- Word targets are placed in focus and integration blocks; warm-up and flow remain broader fluency work. Code token targets bias selection toward curated snippets containing the identifiers or syntax tokens that repeatedly caused trouble; key and transition targets remain active too.
- The plan uses recent completed summaries, per-key and per-bigram timing/error statistics, mastery/review state, and the user's pace history. The configured baseline is stored separately from the adapted target so +2 WPM progression can continue across sessions; changing the configured target resets that progression. It is deterministic and stored with the session.

## 9. Mastery and hysteresis

- **Candidate:** median ≤ `targetTime`, error rate ≤ 2 %, attempts ≥ 40, across two consecutive sessions.
- **Mastered:** promoted; leaves focus, enters review.
- **Demotion:** two consecutive sessions with median > 1.1× target or error rate > 4 %.
- **Target speed:** +2 WPM after three consecutive completed sessions at ≥97.5% first-pass accuracy and at/above the current target pace; reduce the target by 10% after three consecutive sessions below 96%; otherwise hold.

Initial thresholds; tune with the simulator.

Implementation notes:

- Learning state is derived deterministically from completed summaries and
  their stored plans, independently for each profile; no separate mutable
  mastery ledger is required.
- A candidate session must have at least 20 attempts and 15 valid timing
  samples for that key. Two consecutive qualifying sessions promote the key
  once they contribute at least 40 attempts in total.
- The previous focus keys remain ahead of newly ranked keys until they are
  mastered or accepted after six focus sessions without a score improvement.
- Demotion checks use the documented 20-attempt and 15-timing-sample gates.

## 10. Spaced review

- Reviewed items: 1, 3, 7, 14, 30 days.
- Success extends; failure returns the item to focus.
- Review is woven into the integration block, not a separate queue.

Implementation notes:

- A due key is included in the integration block and increases selection
  weight for matching content. Reviews extend after at least five attempts,
  with no more than 2 % errors and no measured median above target; a failed
  review returns the key to focus. The interval advances through 1, 3, 7, 14,
  and 30 days and remains at 30 days thereafter.

## 11. Content selection and generation

```
plan + content pack + seed + recent snippet ids
  → filter by allowed characters/layers
  → score by focus coverage and naturalness
  → select deterministically
  → post-check (forbidden chars, length, duplicates)
  → Exercise { text, metadata, snippetIds, hash }
```

- Pure function; no I/O, no clock, no `Math.random`.
- Hard post-checks: no `ß` in German; no characters unreachable on the configured layout; no duplicates in a short window; **no dead-key character (`^` `` ` `` `~` `´` `¨`) immediately before a composable letter** in code content (`[^a]`, `` `a ``), because the layout would compose the pair into one character and the target could never be typed (`phase-0-memo.md` §8.3).
- If the pool is too small, relax naturalness before focus coverage, and record that in metadata.
- Code mode uses curated snippets and syntax drills; no grammar generation in v1.
- Code content lines carry a snippet id and source order. The generator selects
  and emits the complete snippet in order, and content tests validate Swiss
  typeability, dead-key safety, metadata, group order, and deterministic output.
- Code generation accepts excluded snippet ids from the profile's forty most
  recent completed sessions. The practice app stores the selected ids with
  each session record and also uses a full-exercise recent window, preventing
  repeats within the session. Schema v2 backfills an empty id list for older
  records; rotation starts with sessions completed after that migration.
- Each built-in code profile has at least 112,000 unique characters of
  expanded content. This is the default target for forty 14-minute sessions
  at 40 WPM; a higher custom target or longer usage period needs more content.

## 12. Determinism and simulation

- Seeded PRNG; injected clock.
- Golden tests: seed + content version → exact text.
- Replay tests: event fixture → exact metrics.
- Simulated typists: per-key base times, error probabilities, repair behavior. Assertions:
  - injected weak keys rise to the top;
  - focus converges within a few sessions;
  - focus does not change every session;
  - mastery is reached when simulated skill improves.
- Simulation is the gatekeeper for adding statistical complexity.

## 13. Configuration defaults

| Setting | Default | Notes |
|---|---|---|
| Natural target | 60 WPM | Adjustable |
| Code target | 40 WPM | Adjustable |
| Session length | 12–15 min | 2/3/3/4/2 |
| Engine long-gap threshold | 1000 ms | Records long gaps as pauses in event replay |
| Key attempts gate | 20 | |
| Key timing gate | 15 | |
| Bigram attempts gate | 10 | |
| Key speed weight | 0.60 | |
| Key error weight | 0.40 | |
| Error reference | 5 % | `errorGap` normalization |
| Mastery error | 2 % | |
| Demotion error | 4 % | |
| Mastery attempts | 40 | |
| Target step | 2 WPM | |
| Raw retention | 30 days | Summaries forever |

## 14. Engine invariants (tested)

1. `0 ≤ firstPassAcc ≤ 1`.
2. `F + positionsWithWrongFirstAttempt = N`.
3. `D === E` in v1 for single-unit errors.
4. Final buffer equals target; no session finishes in `error`.
5. A repair never changes `F`.
6. Replaying the same events yields identical metrics.
7. `generateExercise` with the same seed/content version yields identical text.
8. No `engine/` module imports DOM, React, storage, or browser globals.

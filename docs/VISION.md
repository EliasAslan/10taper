# 10finger — Vision

**Status:** Approved direction (Draft 2). Provisional defaults are marked in the other documents and can change before Phase 2.
**Owner:** Product.
**Related:** `SPECIFICATION.md`, `TRAINING_ENGINE.md`.

---

## 1. The problem

The target user already touch-types. The bottleneck is not knowing where the keys are; it is **automaticity under accuracy pressure**:

- a small set of keys that are consistently slower;
- transitions between specific keys that never become fluid;
- error-prone Shift, AltGr, and dead-key sequences;
- speed that collapses as soon as punctuation, capitals, or code symbols appear.

Most typing tools solve a different problem:

- beginner tutors unlock letters and teach the layout;
- speed tests measure but do not coach, and encourage retrying until the number looks good;
- gamified apps add pressure and noise that compete with the task.

10finger is a quiet improvement coach: it observes real typing, ranks the specific weaknesses that limit this user, generates short targeted practice, and reports progress honestly.

## 2. Target user

One motivated adult touch typist at **30–50 WPM** who wants **50–60 WPM with high accuracy** in:

- German (Swiss Standard German, `ss`, no `ß`);
- English;
- code: Java, JavaScript/TypeScript, HTML/CSS.

The user types on a Swiss German QWERTZ keyboard, works at a desktop, and is willing to spend 12–15 focused minutes a day.

## 3. Product promise

> “Give me 10–15 focused minutes that fix what is actually slowing me down, and show me honestly whether I am improving.”

The product is a training instrument, not a course, a game, or a social network.

## 4. Principles

1. **Accuracy before speed.** Speed is a consequence of clean, automatic movement. A fast, inaccurate session is a failed session.
2. **Errors are permanent data.** A mistake is inserted, marked, and corrected; the correction removes the character from the text, never from the record.
3. **Train transitions and layers.** Real typing is bigrams, trigrams, modifier layers, and rhythm — not isolated letters.
4. **Deterministic and inspectable.** Same profile, content version, and seed produce the same exercise. No opaque AI in the training loop.
5. **Minimal surface.** One text block, one task, one next action. No dashboards during typing.
6. **Local-first.** Offline, no account, no telemetry. Data is exportable.
7. **Honest statistics.** Show sample size. Say “not enough data” instead of inventing a score.

## 5. What this is not

- Not a beginner layout course; no letter unlocking.
- Not a mobile or touch-typing app.
- Not a social product; no leaderboards, streaks-as-pressure, or achievements.
- Not a code editor or IDE; code mode is typing practice with plain text.
- Not an AI lesson generator; generation is deterministic and content-driven.
- Not a cloud service; no mandatory backend or account.

## 6. Experimental success criteria

This is a **hypothesis to test**, not a guarantee or marketing claim.

> 12–15 minutes/day, 5 days/week, for 8–12 weeks produces a **+10–15 WPM** improvement in rolling net WPM while holding **≥ 98 % first-pass accuracy**.

**Primary measure:** rolling median net WPM over the last seven sessions, compared with the baseline assessment.

**Secondary measures:** p90 inter-key interval, number of weak keys, error rate, median repair latency.

**Guardrails:** if first-pass accuracy falls below 96 % for three sessions, reduce difficulty. If pain or fatigue appears, stop.

**Inconclusive:** fewer than 24 sessions or under 70 % adherence. Report it honestly; do not tune the metric to manufacture success.

## 7. Tone

Calm, precise, adult. No cheerleading, no shame, no mascots. Feedback describes what happened and what to try next. Progress is shown as evidence, not as a promise.

## 8. Open product decisions

Tracked in `SPECIFICATION.md` §12. The important ones:

- English variant: en-GB vs en-US.
- Whether clean-state Backspace is a no-op (provisional) or deletes text.
- Exact target speeds and default session length.
- Profile granularity.

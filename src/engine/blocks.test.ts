import { describe, expect, it } from 'vitest'
import {
  activeBlockIndexForPosition,
  applyInput,
  buildBlockSchedule,
  buildBlockTransition,
  computeBlockActiveMs,
  computeBlockPerformance,
  computeSessionMetrics,
  createContentPack,
  createSession,
  finishSession,
  generateExercise,
  isAtSoftBlockTimeCap,
  planNextSession,
  reduceStats,
  trimCappedBlockTail,
  type InputEvent,
  type SessionState,
} from './index'

const TEST_PACK = createContentPack({
  id: 'test-natural-en',
  profileId: 'natural-en',
  language: 'en',
  version: '1.0.0',
  separator: ' ',
  units: [
    { text: 'quiet', band: 1 },
    { text: 'steady', band: 1 },
    { text: 'rhythm', band: 1 },
    { text: 'focus', band: 1 },
    { text: 'typing', band: 1 },
    { text: 'letter', band: 1 },
    { text: 'motion', band: 1 },
    { text: 'clean', band: 1 },
    { text: 'window', band: 2 },
    { text: 'balance', band: 2 },
    { text: 'pattern', band: 2 },
    { text: 'practice', band: 2 },
    { text: 'fluent', band: 2 },
    { text: 'garden', band: 2 },
    { text: 'silver', band: 2 },
    { text: 'forest', band: 2 },
    { text: 'quartz', band: 3 },
    { text: 'zephyr', band: 3 },
  ],
})

function insert(char: string, t: number): InputEvent {
  return {
    kind: 'insert',
    t,
    code: 'KeyA',
    key: char,
    char,
    layer: 'base',
    repeat: false,
    fromDeadKey: false,
    composition: false,
  }
}

function backspace(t: number): InputEvent {
  return { kind: 'backspace', t, repeat: false }
}

function typeRange(
  initial: SessionState,
  endExclusive: number,
  startT: number,
  stepMs = 150,
  wrongAtPositions: ReadonlySet<number> = new Set(),
): { state: SessionState; t: number } {
  let state = initial
  let t = startT
  while (state.position < endExclusive && state.phase !== 'finished') {
    const expected = state.target[state.position]!
    if (wrongAtPositions.has(state.position)) {
      const wrongChar = expected === 'x' ? 'z' : 'x'
      state = applyInput(state, insert(wrongChar, t))
      t += stepMs
      state = applyInput(state, backspace(t))
      t += stepMs
    }
    state = applyInput(state, insert(expected, t))
    t += stepMs
  }
  return { state, t }
}

describe('structured session blocks', () => {
  it('builds a 5-block schedule aligned to non-separator block starts and scaled durations', () => {
    const profile = reduceStats([], { profileId: 'natural-en', now: 1_000 })
    const plan = planNextSession({
      profile,
      kind: 'natural',
      now: 1_000,
      seed: 42,
      targetWpm: 60,
    })
    const exercise = generateExercise(plan, TEST_PACK, { unitBudget: 600 })
    const schedule = buildBlockSchedule(plan, exercise, 10)

    expect(schedule).toHaveLength(5)
    expect(schedule.map((b) => b.kind)).toEqual([
      'warmup',
      'focusA',
      'focusB',
      'integration',
      'flow',
    ])

    // Total scheduled time matches requested 10 minutes within rounding.
    const totalMs = schedule.reduce((sum, b) => sum + b.targetMs, 0)
    expect(Math.abs(totalMs - 10 * 60_000)).toBeLessThan(20)

    // Contiguous coverage from 0 to exercise.units.length.
    expect(schedule[0]?.start).toBe(0)
    expect(schedule[schedule.length - 1]?.end).toBe(exercise.units.length)
    for (let i = 0; i < schedule.length - 1; i += 1) {
      expect(schedule[i]!.end).toBe(schedule[i + 1]!.start)
      // Each subsequent block starts directly on a real character, not a space.
      expect(exercise.units[schedule[i + 1]!.start]).not.toBe(' ')
    }
  })

  it('tracks per-block metrics and triggers the <95% accuracy guardrail', () => {
    const profile = reduceStats([], { profileId: 'natural-en', now: 1_000 })
    const plan = planNextSession({
      profile,
      kind: 'natural',
      now: 1_000,
      seed: 7,
      targetWpm: 60,
    })
    const exercise = generateExercise(plan, TEST_PACK, { unitBudget: 500 })
    const schedule = buildBlockSchedule(plan, exercise, 14)

    const block0 = schedule[0]!
    const block1 = schedule[1]!

    // Complete block 0 cleanly (100% accuracy).
    const initial = createSession({ target: exercise.text })
    const after0 = typeRange(initial, block0.end, 100, 150)
    expect(activeBlockIndexForPosition(schedule, after0.state.position)).toBe(1)

    const perf0 = computeBlockPerformance(after0.state, block0, {
      planTargetWpm: plan.targetWpm,
    })
    expect(perf0.errors).toBe(0)
    expect(perf0.firstPassAccuracy).toBe(1)
    expect(perf0.guardrailTriggered).toBe(false)
    expect(perf0.easedTargetWpm).toBeNull()

    // Complete block 1 with >5% errors so accuracy drops below 95%.
    const wrongPositions = new Set<number>()
    const block1Len = block1.end - block1.start
    const errorCount = Math.max(4, Math.ceil(block1Len * 0.1))
    for (let i = 0; i < errorCount; i += 1) {
      wrongPositions.add(block1.start + i * 2)
    }
    const after1 = typeRange(after0.state, block1.end, after0.t, 150, wrongPositions)
    const transition = buildBlockTransition(after1.state, schedule, 1, {
      planTargetWpm: plan.targetWpm,
      completedByTimeCap: false,
    })

    expect(transition).not.toBeNull()
    expect(transition!.completedBlock.errors).toBe(errorCount)
    expect(transition!.completedBlock.firstPassAccuracy).toBeLessThan(0.95)
    expect(transition!.completedBlock.guardrailTriggered).toBe(true)
    expect(transition!.completedBlock.easedTargetWpm).toBe(54)
    expect(transition!.guardrailNote).toContain('below 95%')
    expect(transition!.nextBlock?.kind).toBe('focusB')
  })

  it('never triggers soft time-cap in error state and preserves D === E after trimming', () => {
    const profile = reduceStats([], { profileId: 'natural-en', now: 1_000 })
    const plan = planNextSession({
      profile,
      kind: 'natural',
      now: 1_000,
      seed: 19,
      targetWpm: 60,
    })
    const exercise = generateExercise(plan, TEST_PACK, { unitBudget: 600 })
    const schedule = buildBlockSchedule(plan, exercise, 14)

    const block0 = schedule[0]!
    // Find the first space inside block 0 so we stop right after committing it.
    const firstSpace = exercise.units.indexOf(' ', block0.start + 1)
    expect(firstSpace).toBeGreaterThan(block0.start)
    expect(firstSpace + 1).toBeLessThan(block0.end)

    let state = createSession({ target: exercise.text })
    // Inject one real error + repair in block 0 before the word boundary.
    const typed = typeRange(state, firstSpace + 1, 100, 180, new Set([block0.start + 1]))
    state = typed.state

    // If we introduce an uncorrected error at the next position, soft cap MUST be false.
    const nextExpected = state.target[state.position]!
    const errorState = applyInput(
      state,
      insert(nextExpected === 'q' ? 'w' : 'q', typed.t),
    )
    expect(errorState.phase).toBe('error')
    expect(
      isAtSoftBlockTimeCap(errorState, block0, block0.targetMs + 5_000, ' ', false),
    ).toBe(false)

    // Back in clean ready state right after the space, soft time-cap triggers.
    expect(
      isAtSoftBlockTimeCap(state, block0, block0.targetMs + 5_000, ' ', false),
    ).toBe(true)

    const trimmed = trimCappedBlockTail(exercise, state, schedule, 0, ' ')
    expect(trimmed.removedUnits).toBeGreaterThan(0)
    expect(trimmed.state.phase).toBe('ready')
    expect(trimmed.state.position).toBe(trimmed.schedule[0]!.end)
    expect(trimmed.state.position).toBe(trimmed.schedule[1]!.start)
    expect(trimmed.exercise.text).not.toContain('  ')
    expect(trimmed.exercise.units[trimmed.state.position]).not.toBe(' ')

    // Type the rest of the trimmed exercise to completion and verify D === E.
    const finished = typeRange(
      trimmed.state,
      trimmed.state.target.length,
      typed.t + 500,
      140,
    )
    expect(finished.state.phase).toBe('finished')
    const metrics = computeSessionMetrics(finished.state)
    expect(metrics.errors).toBe(1)
    expect(metrics.corrections).toBe(1)
    expect(metrics.corrections).toBe(metrics.errors)

    const summary = finishSession(finished.state, {
      id: 'cap-test',
      profileId: 'natural-en',
      kind: 'natural',
      contentId: trimmed.exercise.contentId,
      contentVersion: trimmed.exercise.contentVersion,
      exerciseHash: trimmed.exercise.hash,
      seed: trimmed.exercise.seed,
      startedAtEpoch: 1_000,
    })
    expect(summary.completed).toBe(true)
    expect(summary.reachedUnits).toBe(trimmed.state.target.length)
  })

  it('finishes cleanly on final-block soft time-cap without trailing spaces', () => {
    const profile = reduceStats([], { profileId: 'natural-en', now: 1_000 })
    const plan = planNextSession({
      profile,
      kind: 'natural',
      now: 1_000,
      seed: 23,
      targetWpm: 60,
    })
    const exercise = generateExercise(plan, TEST_PACK, { unitBudget: 500 })
    const schedule = buildBlockSchedule(plan, exercise, 14)
    const lastIdx = schedule.length - 1
    const lastBlock = schedule[lastIdx]!

    // Find a space inside the final block and stop right BEFORE it (word end).
    const spaceInLast = exercise.units.indexOf(' ', lastBlock.start + 1)
    expect(spaceInLast).toBeGreaterThan(lastBlock.start)

    const initial = createSession({ target: exercise.text })
    const typed = typeRange(initial, spaceInLast, 100, 140)
    const activeMs = computeBlockActiveMs(
      typed.state,
      lastBlock.start,
      lastBlock.end,
    )
    expect(activeMs).toBeGreaterThan(0)
    expect(
      isAtSoftBlockTimeCap(
        typed.state,
        lastBlock,
        lastBlock.targetMs + 1_000,
        ' ',
        true,
      ),
    ).toBe(true)

    const trimmed = trimCappedBlockTail(
      exercise,
      typed.state,
      schedule,
      lastIdx,
      ' ',
    )
    expect(trimmed.state.phase).toBe('finished')
    expect(trimmed.exercise.text.endsWith(' ')).toBe(false)
    expect(trimmed.state.buffer.join('')).toBe(trimmed.exercise.text)
  })
})

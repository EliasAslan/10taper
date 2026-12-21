import { describe, expect, it } from 'vitest'
import { computeLiveNetWpm, computeRhythmTelemetry, computeSessionMetrics } from './metrics'
import {
  applyInput,
  committedText,
  createSession,
  finishSession,
  summariseSession,
} from './session'
import { DEFAULTS } from './stats'
import type {
  BackspaceInput,
  DeadKeyInput,
  InputEvent,
  InsertInput,
  SessionMeta,
  SessionState,
} from './types'

function insert(
  t: number,
  char: string,
  overrides: Partial<InsertInput> = {},
): InsertInput {
  return {
    kind: 'insert',
    t,
    code: `Key${char.toUpperCase()}`,
    key: char,
    char,
    layer: 'base',
    repeat: false,
    fromDeadKey: false,
    composition: false,
    ...overrides,
  }
}

function backspace(t: number, repeat = false): BackspaceInput {
  return { kind: 'backspace', t, repeat }
}

function deadKey(t: number, code = 'Equal'): DeadKeyInput {
  return { kind: 'deadKey', t, code, key: 'Dead', layer: 'dead', repeat: false }
}

function replay(target: string, events: readonly InputEvent[]): SessionState {
  return events.reduce(
    (state, event) => applyInput(state, event),
    createSession({ target }),
  )
}

const META: SessionMeta = {
  id: 's1',
  profileId: 'natural-en',
  kind: 'natural',
  contentId: 'natural-en',
  contentVersion: '0.1.0',
  exerciseHash: 'abc',
  seed: 1,
  startedAtEpoch: 1_000_000,
}

describe('insert-and-correct transitions', () => {
  it('inserts matching characters and finishes', () => {
    const state = replay('ab', [insert(1000, 'a'), insert(1100, 'b')])

    expect(state.phase).toBe('finished')
    expect(state.position).toBe(2)
    expect(committedText(state)).toBe('ab')
    expect(state.firstAttempts).toEqual(['correct', 'correct'])
    expect(() => finishSession(state, META)).not.toThrow()
  })

  it('commits a wrong character, then blocks input until Backspace', () => {
    const wrong = replay('ab', [insert(1000, 'x')])
    expect(wrong.phase).toBe('error')
    expect(committedText(wrong)).toBe('x')
    expect(wrong.position).toBe(1)
    expect(wrong.buffer).toEqual(['x'])
    expect(wrong.firstAttempts[0]).toBe('wrong')

    const blocked = applyInput(wrong, insert(1100, 'a'))
    expect(blocked.phase).toBe('error')
    expect(blocked.position).toBe(1)
    expect(committedText(blocked)).toBe('x')
    expect(blocked.events.at(-1)).toMatchObject({
      kind: 'blockedInput',
      position: 1,
      attemptedChar: 'a',
    })

    const corrected = applyInput(blocked, backspace(1200))
    expect(corrected.phase).toBe('ready')
    expect(corrected.position).toBe(0)
    expect(committedText(corrected)).toBe('')
    expect(corrected.events.at(-1)).toMatchObject({
      kind: 'correctBackspace',
      position: 0,
      deletedChar: 'x',
      cycleMs: 200,
    })

    const done = [insert(1300, 'a'), insert(1400, 'b')].reduce(
      (state, event) => applyInput(state, event),
      corrected,
    )
    expect(done.phase).toBe('finished')
    expect(committedText(done)).toBe('ab')

    const metrics = computeSessionMetrics(done)
    expect(metrics.errors).toBe(1)
    expect(metrics.corrections).toBe(1)
    expect(metrics.firstAttemptCorrect).toBe(1)
    // Repair never turns the failed position into a first-pass success.
    expect(metrics.firstPassAccuracy).toBeCloseTo(0.5, 10)
  })

  it('records every error immutably across repeated attempts', () => {
    const state = replay('a', [
      insert(1000, 'x'),
      backspace(1050),
      insert(1100, 'y'),
      backspace(1150),
      insert(1200, 'a'),
    ])

    expect(state.phase).toBe('finished')
    const errors = state.events.filter((event) => event.kind === 'insertWrong')
    expect(errors).toHaveLength(2)
    expect(errors.map((event) => (event as { actualChar: string }).actualChar)).toEqual([
      'x',
      'y',
    ])
    expect(state.errorCountAtPosition[0]).toBe(2)
    expect(state.firstAttempts[0]).toBe('wrong')

    const metrics = computeSessionMetrics(state)
    expect(metrics.errors).toBe(2)
    expect(metrics.corrections).toBe(2)
    expect(metrics.firstAttemptCorrect).toBe(0)
    // D === E for single-unit errors in v1.
    expect(metrics.corrections).toBe(metrics.errors)

    const summary = summariseSession(state, META)
    expect(summary.completed).toBe(true)
    expect(summary.errors).toHaveLength(2)
  })

  it('ignores repeated Backspace so one error yields one correction', () => {
    const state = replay('a', [
      insert(1000, 'x'),
      backspace(1050, true),
      backspace(1100, true),
      backspace(1150),
      insert(1200, 'a'),
    ])

    const corrections = state.events.filter(
      (event) => event.kind === 'correctBackspace',
    )
    expect(corrections).toHaveLength(1)
    expect(state.position).toBe(1)
  })

  it('treats clean-state Backspace as a recorded no-op', () => {
    const state = applyInput(createSession({ target: 'ab' }), backspace(1000))

    expect(state.phase).toBe('ready')
    expect(state.position).toBe(0)
    expect(state.startedAt).toBeNull()
    expect(state.events.at(-1)).toMatchObject({
      kind: 'idleDelete',
      position: 0,
    })
  })

  it('rejects finishing before the target is complete or while in error', () => {
    const partial = replay('ab', [insert(1000, 'a')])
    expect(() => finishSession(partial, META)).toThrow(/cannot finish/i)

    const errored = replay('ab', [insert(1000, 'x')])
    expect(() => finishSession(errored, META)).toThrow(/cannot finish/i)
  })

  it('ignores repeated insertions without creating phantom units', () => {
    const state = replay('ab', [
      insert(1000, 'a', { repeat: true }),
      insert(1050, 'a'),
      insert(1100, 'b'),
    ])
    expect(state.phase).toBe('finished')
    expect(state.position).toBe(2)
    expect(state.events.filter((event) => event.kind === 'insertCorrect')).toHaveLength(2)
  })

  it('blocks dead keys while in error', () => {
    const state = replay('ab', [insert(1000, 'x'), deadKey(1050)])
    expect(state.events.at(-1)).toMatchObject({ kind: 'blockedInput' })
    expect(state.timing.pendingDeadKey).toBeNull()
  })
})

describe('timing', () => {
  it('measures intervals between first-attempt-correct units', () => {
    const state = replay('abc', [
      insert(1000, 'a'),
      insert(1200, 'b'),
      insert(1300, 'c'),
    ])
    expect(state.samples).toEqual([
      { from: 0, to: 1, ms: 200 },
      { from: 1, to: 2, ms: 100 },
    ])
    expect(state.hesitations).toEqual([])
  })

  it('drops intervals that start at a repaired position', () => {
    const state = replay('abc', [
      insert(1000, 'a'),
      insert(1100, 'x'),
      backspace(1150),
      insert(1200, 'b'),
      insert(1300, 'c'),
    ])
    // a→b was interrupted by the error; b was not a first-attempt success.
    expect(state.samples).toEqual([])
    expect(state.phase).toBe('finished')
  })

  it('counts out-of-range intervals as hesitations', () => {
    const state = replay('ac', [
      insert(1000, 'a'),
      insert(1010, 'c'),
    ])
    expect(state.samples).toEqual([])
    expect(state.hesitations).toEqual([
      { position: 1, ms: 10, reason: 'tooFast' },
    ])
  })

  it('keeps a 2.5-second thinking gap in WPM without counting it as active typing', () => {
    const state = replay('ab', [
      insert(1000, 'a'),
      insert(3500, 'b'),
    ])
    expect(state.events.some((event) => event.kind === 'pause')).toBe(false)
    expect(state.activeMs).toBe(0)
    expect(computeSessionMetrics(state).wallMs).toBe(2500)
    expect(state.hesitations).toContainEqual({
      position: 1,
      ms: 2500,
      reason: 'tooSlow',
    })
  })

  it('excludes only time beyond the five-second pause grace period', () => {
    const state = replay('ab', [
      insert(1000, 'a'),
      insert(7500, 'b'),
    ])
    const pause = state.events.find((event) => event.kind === 'pause')
    expect(pause).toMatchObject({ durationMs: 1500 })
    expect(state.activeMs).toBe(0)
    expect(computeSessionMetrics(state).wallMs).toBe(5000)
  })

  it('excludes recorded pauses from error repair latency and error time share', () => {
    const started = replay('ab', [
      insert(1000, 'a'),
      insert(1100, 'x'),
    ])
    const blurred = applyInput(started, { kind: 'blur', t: 1200 })
    const focused = applyInput(blurred, { kind: 'focus', t: 5200 })
    const corrected = applyInput(focused, backspace(5300))
    const finished = applyInput(corrected, insert(5400, 'b'))

    const wrong = finished.events.find((event) => event.kind === 'insertWrong')
    const correction = finished.events.find((event) => event.kind === 'correctBackspace')
    expect(wrong).toMatchObject({ repairLatencyMs: 300 })
    expect(correction).toMatchObject({ cycleMs: 200 })

    const metrics = computeSessionMetrics(finished)
    expect(metrics.wallMs).toBe(400)
    expect(metrics.repairLatencyMedianMs).toBe(300)
    expect(metrics.errorTimeShare).toBeCloseTo(0.75, 10)
  })

  it('records blur duration as a pause and excludes it from active time', () => {
    const started = replay('ab', [insert(1000, 'a')])
    const blurred = applyInput(started, { kind: 'blur', t: 1100 })
    const focused = applyInput(blurred, { kind: 'focus', t: 3100 })
    const state = applyInput(focused, insert(3200, 'b'))

    expect(state.events.filter((event) => event.kind === 'pause')).toEqual([
      {
        kind: 'pause',
        seq: 2,
        t: 3100,
        position: 1,
        durationMs: 2000,
      },
    ])
    expect(state.activeMs).toBe(200)
    expect(state.hesitations).toContainEqual({
      position: 1,
      ms: 2000,
      reason: 'tooSlow',
    })
    expect(computeSessionMetrics(state).wallMs).toBe(200)
    expect(computeSessionMetrics(state).pauses).toBe(1)
    expect(computeLiveNetWpm(state, 3200, true)).toBe(120)
  })

  it('charges the following character from the dead-key press', () => {
    const state = replay('^a', [
      deadKey(1000),
      insert(1050, '^', {
        code: 'Equal',
        layer: 'dead',
        fromDeadKey: true,
      }),
      insert(1250, 'a', { code: 'KeyA' }),
    ])

    expect(state.phase).toBe('finished')
    // The accent unit itself produces no interval; `a` is measured from the
    // dead-key keydown at 1000, not from the commit at 1050.
    expect(state.samples).toEqual([{ from: 0, to: 1, ms: 250 }])
    expect(state.activeMs).toBe(250)
  })
})

describe('live WPM consistency', () => {
  it('uses wall-clock time just like the saved net WPM', () => {
    const state = replay('abcdef', [
      insert(1000, 'a'),
      insert(1200, 'b'),
      insert(1400, 'c'),
    ])

    // Three characters in one second = 36 WPM. Active-time WPM would be
    // 90 here because the active clock only contains the two 200ms intervals.
    expect(computeLiveNetWpm(state, 2000, true)).toBeCloseTo(36, 10)
  })

  it('stops the live wall clock at the start of a pause', () => {
    const typed = replay('abcdef', [
      insert(1000, 'a'),
      insert(1200, 'b'),
      insert(1400, 'c'),
    ])
    const paused = applyInput(typed, { kind: 'blur', t: 2000 })
    expect(computeLiveNetWpm(paused, 5000, false)).toBeCloseTo(36, 10)
  })

  it('does not count an uncorrected wrong character as completed text', () => {
    const state = replay('abc', [insert(1000, 'a'), insert(1200, 'x')])
    expect(computeLiveNetWpm(state, 1400, true)).toBeCloseTo(30, 10)
  })
})

describe('metrics fixture', () => {
  it('matches hand-computed values exactly', () => {
    const state = replay('abc', [
      insert(1000, 'a'),
      insert(1200, 'b'),
      insert(1300, 'x'),
      backspace(1400),
      insert(1500, 'c'),
    ])
    const metrics = computeSessionMetrics(state)

    expect(metrics.completed).toBe(true)
    expect(metrics.targetUnits).toBe(3)
    expect(metrics.firstAttemptCorrect).toBe(2)
    expect(metrics.errors).toBe(1)
    expect(metrics.corrections).toBe(1)
    expect(metrics.blocked).toBe(0)
    expect(metrics.idleDeletes).toBe(0)
    expect(metrics.wallMs).toBe(500)
    expect(metrics.activeMs).toBe(500)

    // Minutes = 500 / 60000. All WPM values use the 5-character word.
    expect(metrics.netWPM).toBeCloseTo(72, 8)
    expect(metrics.rawWPM).toBeCloseTo(96, 8)
    expect(metrics.firstPassWPM).toBeCloseTo(48, 8)
    expect(metrics.fluencyWPM).toBeCloseTo(48, 8)
    expect(metrics.motorWPM).toBeCloseTo(120, 8)

    expect(metrics.firstPassAccuracy).toBeCloseTo(2 / 3, 10)
    expect(metrics.keystrokeAccuracy).toBeCloseTo(3 / 4, 10)
    expect(metrics.errorRate).toBeCloseTo(1 / 3, 10)
    expect(metrics.backspacesPer100).toBeCloseTo(100 / 3, 10)
    expect(metrics.blockedPer100).toBe(0)
    expect(metrics.idleDeletesPer100).toBe(0)

    expect(metrics.repairLatencyMedianMs).toBe(200)
    expect(metrics.repairLatencyP90Ms).toBe(200)
    expect(metrics.errorTimeShare).toBeCloseTo(0.4, 10)
  })
})

describe('defaults', () => {
  it('uses the documented gate values', () => {
    expect(DEFAULTS.keyAttemptsGate).toBe(20)
    expect(DEFAULTS.timingSamplesGate).toBe(15)
    expect(DEFAULTS.bigramAttemptsGate).toBe(10)
    expect(DEFAULTS.windowDays).toBe(30)
  })
})

describe('regression fixes: clock monotonicity, pre-start focus, repeats, incomplete metrics, dead-key samples', () => {
  it('keeps timestamps monotonic across focus/blur after tab reload', () => {
    const partial = replay('abcd', [insert(45_000, 'a'), insert(45_200, 'b')])
    // Simulated reload: new tab performance.now() starts at 1200ms
    const focused = applyInput(partial, { kind: 'focus', t: 1200 })
    const finished = replayFrom(focused, [insert(1400, 'c'), insert(1600, 'd')])
    const metrics = computeSessionMetrics(finished)
    expect(finished.phase).toBe('finished')
    expect(metrics.wallMs).toBeGreaterThanOrEqual(200)
    expect(metrics.netWPM).toBeGreaterThan(0)
  })

  it('does not bill pre-start focus idle time to activeMs', () => {
    const s0 = applyInput(createSession({ target: 'ab' }), { kind: 'focus', t: 1000 })
    const s1 = applyInput(s0, insert(1800, 'a'))
    const s2 = applyInput(s1, insert(1950, 'b'))
    expect(s2.activeMs).toBe(150)
  })

  it('does not start clock or inflate activeMs on ignored repeat events', () => {
    const s0 = applyInput(createSession({ target: 'ab' }), insert(500, 'a', { repeat: true }))
    expect(s0.startedAt).toBeNull()
    expect(s0.activeMs).toBe(0)
  })

  it('evaluates incomplete session metrics against reachedUnits instead of full targetUnits', () => {
    const longTarget = 'a'.repeat(400)
    const partial = replay(longTarget, [
      insert(1000, 'a'),
      insert(1200, 'a'),
      insert(1400, 'a'),
      insert(1600, 'a'),
      insert(1800, 'a'),
    ])
    const metrics = computeSessionMetrics(partial)
    expect(metrics.completed).toBe(false)
    // 5 chars = 1 word in 800ms = 75 WPM (not 6000 WPM!)
    expect(metrics.netWPM).toBeCloseTo(75, 5)
    expect(metrics.firstPassAccuracy).toBe(1)
  })

  it('records timing samples into dead-key characters and computes rhythm telemetry', () => {
    const state = replay('a^bcdefg', [
      insert(1000, 'a'),
      deadKey(1140),
      insert(1190, '^', { code: 'Equal', layer: 'dead', fromDeadKey: true }),
      insert(1320, 'b'),
      insert(1440, 'c'),
      insert(1560, 'd'),
      insert(1680, 'e'),
      insert(2150, 'f'),
      insert(2270, 'g'),
    ])
    expect(state.samples[0]).toEqual({ from: 0, to: 1, ms: 140 })
    const rhythm = computeRhythmTelemetry(state.samples, state.hesitations)
    expect(rhythm.potentialWPM).not.toBeNull()
    expect(rhythm.rhythmConsistency).not.toBeNull()
  })
})

function replayFrom(initial: SessionState, events: readonly InputEvent[]): SessionState {
  return events.reduce((state, event) => applyInput(state, event), initial)
}

import { describe, expect, it } from 'vitest'
import { buildEnterAndCorrectFixture } from '../fixtures/enterAndCorrect'
import { computeSessionMetrics } from './metrics'
import {
  applyInput,
  committedText,
  createSession,
  finishSession,
} from './sessionMachine'
import type { InputEvent, InsertInput, SessionState } from './types'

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
    composition: false,
    ...overrides,
  }
}

function replay(target: string, events: InputEvent[]): SessionState {
  return events.reduce((state, event) => applyInput(state, event), createSession(target))
}

describe('insert-and-correct fixture', () => {
  const fixture = buildEnterAndCorrectFixture()

  it('has at least 50 events', () => {
    expect(fixture.events.length).toBeGreaterThanOrEqual(50)
    expect(fixture.events.length).toBe(58)
  })

  it('finishes with the exact target text', () => {
    const state = replay(fixture.target, fixture.events)
    expect(state.phase).toBe('finished')
    expect(state.position).toBe(fixture.target.length)
    expect(committedText(state)).toBe(fixture.target)
    expect(finishSession(state)).toBe(state)
  })

  it('records counts and permanently freezes first attempts', () => {
    const state = replay(fixture.target, fixture.events)
    const expected = fixture.expected

    expect(state.firstAttempts.filter((a) => a === 'correct')).toHaveLength(
      expected.firstAttemptCorrect,
    )
    expect(state.firstAttempts.filter((a) => a === 'wrong')).toHaveLength(
      expected.firstAttemptWrongPositions.length,
    )
    expect(state.firstAttempts.filter((a) => a === 'unset')).toHaveLength(0)
    expect(state.errors).toHaveLength(expected.errors)
    expect(state.corrections).toHaveLength(expected.corrections)
    expect(state.blocked).toHaveLength(expected.blocked)
    expect(state.idleDeletes).toHaveLength(expected.idleDeletes)

    for (const position of expected.firstAttemptWrongPositions) {
      expect(state.firstAttempts[position]).toBe('wrong')
    }
    expect(state.corrections.length).toBe(state.errors.length)
  })

  it('records repair latency per error without changing first-pass accuracy', () => {
    const state = replay(fixture.target, fixture.events)
    const latencies = state.errors.map((error) => error.repairLatencyMs)
    expect(latencies).toEqual(fixture.expected.repairLatenciesMs)

    const metrics = computeSessionMetrics(state)
    expect(metrics.firstPassAccuracy).toBeCloseTo(36 / 40, 10)
    expect(metrics.firstPassWPM).toBeLessThan(metrics.netWPM)
  })

  it('replays deterministically', () => {
    const first = replay(fixture.target, fixture.events)
    const second = replay(fixture.target, fixture.events)
    expect(second).toEqual(first)
    expect(computeSessionMetrics(second)).toEqual(computeSessionMetrics(first))
  })
})

describe('insert-and-correct transitions', () => {
  it('rejects finish while an error is pending', () => {
    const state = applyInput(createSession('a'), insert(1000, 'x'))
    expect(state.phase).toBe('error')
    expect(() => finishSession(state)).toThrow(/cannot finish/i)
  })

  it('blocks character input until Backspace is pressed', () => {
    const wrong = applyInput(createSession('ab'), insert(1000, 'x'))
    const blocked = applyInput(wrong, insert(1100, 'b'))

    expect(blocked.position).toBe(1)
    expect(committedText(blocked)).toBe('x')
    expect(blocked.errors).toHaveLength(1)
    expect(blocked.blocked).toHaveLength(1)
    expect(blocked.phase).toBe('error')

    const corrected = applyInput(blocked, { kind: 'backspace', t: 1200, repeat: false })
    expect(corrected.position).toBe(0)
    expect(committedText(corrected)).toBe('')
    expect(corrected.phase).toBe('ready')
    expect(corrected.corrections).toHaveLength(1)

    const repaired = applyInput(corrected, insert(1300, 'a'))
    const finished = applyInput(repaired, insert(1400, 'b'))
    expect(finished.phase).toBe('finished')
    expect(committedText(finished)).toBe('ab')
    expect(finished.firstAttempts).toEqual(['wrong', 'correct'])
  })

  it('does not let a repair improve first-pass accuracy', () => {
    let state = createSession('a')
    state = applyInput(state, insert(1000, 'x'))
    state = applyInput(state, { kind: 'backspace', t: 1100, repeat: false })
    state = applyInput(state, insert(1200, 'a'))

    expect(state.phase).toBe('finished')
    expect(state.firstAttempts).toEqual(['wrong'])
    expect(state.errors[0]?.repairLatencyMs).toBe(200)
    expect(computeSessionMetrics(state).firstPassAccuracy).toBe(0)
  })

  it('records a second wrong attempt at the same position separately', () => {
    let state = createSession('a')
    state = applyInput(state, insert(1000, 'x'))
    state = applyInput(state, { kind: 'backspace', t: 1100, repeat: false })
    state = applyInput(state, insert(1200, 'y'))
    state = applyInput(state, { kind: 'backspace', t: 1300, repeat: false })
    state = applyInput(state, insert(1400, 'a'))

    expect(state.errors).toHaveLength(2)
    expect(state.errors.map((error) => error.attemptIndexAtPosition)).toEqual([1, 2])
    expect(state.errors.map((error) => error.repairLatencyMs)).toEqual([400, 200])
    expect(state.corrections).toHaveLength(2)
    expect(state.firstAttempts).toEqual(['wrong'])
  })

  it('ignores repeated insert events', () => {
    let state = createSession('a')
    state = applyInput(state, insert(1000, 'a', { repeat: true }))
    expect(committedText(state)).toBe('')
    expect(state.position).toBe(0)
    expect(state.firstAttempts).toEqual(['unset'])

    state = applyInput(state, insert(1100, 'a'))
    expect(state.phase).toBe('finished')
  })

  it('treats Backspace in ready as an idle no-op', () => {
    const state = applyInput(createSession('a'), {
      kind: 'backspace',
      t: 1000,
      repeat: false,
    })
    expect(state.position).toBe(0)
    expect(committedText(state)).toBe('')
    expect(state.idleDeletes).toHaveLength(1)
    expect(state.corrections).toHaveLength(0)
  })

  it('does not count blocked input as an error', () => {
    let state = createSession('a')
    state = applyInput(state, insert(1000, 'x'))
    state = applyInput(state, insert(1100, 'a'))
    state = applyInput(state, insert(1200, 'x'))
    expect(state.errors).toHaveLength(1)
    expect(state.blocked).toHaveLength(2)
  })

  it('handles an error at the final position', () => {
    let state = createSession('ab')
    state = applyInput(state, insert(1000, 'a'))
    state = applyInput(state, insert(1100, 'x'))
    state = applyInput(state, { kind: 'backspace', t: 1200, repeat: false })
    state = applyInput(state, insert(1300, 'b'))
    expect(state.phase).toBe('finished')
    expect(committedText(state)).toBe('ab')
  })

  it('ignores repeat Backspace after the first correction', () => {
    let state = createSession('a')
    state = applyInput(state, insert(1000, 'x'))
    state = applyInput(state, { kind: 'backspace', t: 1100, repeat: false })
    state = applyInput(state, { kind: 'backspace', t: 1200, repeat: true })
    expect(state.idleDeletes).toHaveLength(0)
    expect(state.corrections).toHaveLength(1)
    expect(state.position).toBe(0)
  })

  it('does not count time across a blur as active typing', () => {
    let state = createSession('ab')
    state = applyInput(state, insert(1000, 'a'))
    state = applyInput(state, { kind: 'blur', t: 1100 })
    state = applyInput(state, { kind: 'focus', t: 5000 })
    state = applyInput(state, insert(5100, 'b'))

    expect(state.activeMs).toBe(200)
    const metrics = computeSessionMetrics(state)
    expect(metrics.wallMs).toBe(4100)
    expect(metrics.activeMs).toBe(200)
  })
})

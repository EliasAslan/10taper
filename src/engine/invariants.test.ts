import { describe, expect, it } from 'vitest'
import { applyInput, committedText, createSession, summariseSession } from './session'
import { simulateSession, type TypistSkill } from './simulate'
import type { InputEvent, SessionMeta, SessionState } from './types'

/**
 * Deterministic property sweep. No extra dependency: a fixed matrix of
 * targets, skills, and seeds exercises the invariants in
 * `docs/TRAINING_ENGINE.md` §3 and §5 without `Math.random`.
 */

const TARGETS = [
  'the quick brown fox',
  'const x = [1, 2];',
  'a^b',
  'üben öffnen',
  'if (ok) { return; }',
]

const SKILLS: TypistSkill[] = [
  { baseMs: 90, jitter: 0, defaultErrorRate: 0 },
  { baseMs: 140, jitter: 0.2, defaultErrorRate: 0.02 },
  { baseMs: 220, jitter: 0.1, defaultErrorRate: 0.08, repairMs: 400 },
  {
    baseMs: 130,
    jitter: 0.25,
    defaultErrorRate: 0,
    keySpeed: { a: 2.5, e: 0.6 },
    keyErrorRate: { a: 0.25, e: 0.1 },
  },
  {
    baseMs: 180,
    jitter: 0,
    defaultErrorRate: 0,
    keyErrorRate: { '^': 0.5, '[': 0.5 },
  },
]

function meta(index: number): SessionMeta {
  return {
    id: `s${index}`,
    profileId: 'natural-en',
    kind: 'natural',
    contentId: 'natural-en',
    contentVersion: '0.1.0',
    exerciseHash: 'invariant',
    seed: index,
    startedAtEpoch: 1_700_000_000_000 + index,
  }
}

function replay(target: string, events: readonly InputEvent[]): SessionState {
  return events.reduce(
    (state, event) => applyInput(state, event),
    createSession({ target }),
  )
}

function assertInvariants(state: SessionState, target: string): void {
  expect(state.position).toBe(state.buffer.length)
  expect(state.position).toBeLessThanOrEqual(state.target.length)
  expect(state.target.join('')).toBe(target)

  if (state.phase === 'finished') {
    expect(state.position).toBe(state.target.length)
    expect(committedText(state)).toBe(target)
  }

  for (const sample of state.samples) {
    expect(sample.to).toBe(sample.from + 1)
    expect(sample.ms).toBeGreaterThanOrEqual(30)
    expect(sample.ms).toBeLessThanOrEqual(1000)
    expect(state.firstAttempts[sample.from]).toBe('correct')
    expect(state.firstAttempts[sample.to]).toBe('correct')
  }

  for (const error of state.events) {
    if (error.kind !== 'insertWrong') continue
    expect(error.position).toBeGreaterThanOrEqual(0)
    expect(error.position).toBeLessThan(state.target.length)
    expect(error.actualChar).not.toBe(error.expectedChar)
  }
}

describe('invariants across simulated sessions', () => {
  let index = 0

  for (const target of TARGETS) {
    for (const skill of SKILLS) {
      for (let seed = 0; seed < 6; seed += 1) {
        index += 1
        const sessionIndex = index
        it(`target ${JSON.stringify(target)} skill #${SKILLS.indexOf(skill)} seed ${seed}`, () => {
          const events = simulateSession(target, skill, { seed })
          const state = replay(target, events)
          assertInvariants(state, target)

          const summary = summariseSession(state, meta(sessionIndex))
          expect(summary.completed).toBe(true)

          // Errors are immutable and each one is repaired exactly once in v1.
          const errors = state.events.filter((event) => event.kind === 'insertWrong')
          expect(summary.metrics.errors).toBe(errors.length)
          if (summary.metrics.errors > 0) {
            expect(summary.metrics.corrections).toBe(summary.metrics.errors)
          }

          // First-pass accuracy counts first attempts only, never repairs.
          const wrongPositions = new Set(
            errors.map((error) => (error as { position: number }).position),
          )
          const correctFirstAttempts = state.firstAttempts.filter(
            (attempt) => attempt === 'correct',
          ).length
          expect(summary.metrics.firstAttemptCorrect).toBe(correctFirstAttempts)
          expect(summary.metrics.firstPassAccuracy).toBeCloseTo(
            correctFirstAttempts / state.target.length,
            10,
          )
          for (const position of wrongPositions) {
            expect(state.firstAttempts[position]).toBe('wrong')
          }

          // Replay is deterministic.
          const replayAgain = summariseSession(replay(target, events), meta(sessionIndex))
          expect(replayAgain.metrics).toEqual(summary.metrics)
          expect(replayAgain.errors).toEqual(summary.errors)
          expect(replayAgain.samples).toEqual(summary.samples)
        })
      }
    }
  }
})

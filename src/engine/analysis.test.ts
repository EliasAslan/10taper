import { describe, expect, it } from 'vitest'
import {
  buildCoachNarrative,
  buildConfusionMatrix,
  buildSessionTimeline,
  classifyErrors,
} from './analysis'
import type { ProfileLearningState } from './adaptation'
import type { SessionPlan } from './planner'
import type { ProfileStats } from './stats'
import type { InsertWrongEvent } from './types'

function makeError(overrides: Partial<InsertWrongEvent> = {}): InsertWrongEvent {
  return {
    kind: 'insertWrong',
    seq: 1,
    t: 100,
    position: 2,
    expectedChar: 'e',
    actualChar: 'r',
    actualCode: 'KeyR',
    layer: 'base',
    attemptIndexAtPosition: 1,
    fromDeadKey: false,
    firstAttempt: true,
    ...overrides,
  }
}

describe('engine analysis', () => {
  it('computes position-chunk timeline and robust P50/P90 consistency', () => {
    const target = 'the quick brown fox jumps over the lazy dog again'
    const samples = Array.from({ length: 20 }, (_, i) => ({
      from: i,
      to: i + 1,
      ms: i === 19 ? 240 : 200,
    }))
    const errors = [makeError({ position: 5, expectedChar: 'u', actualChar: 'i' })]

    const timeline = buildSessionTimeline({ target, samples, errors })
    expect(timeline.chunks.length).toBeGreaterThanOrEqual(4)
    expect(timeline.p50Ms).toBe(200)
    expect(timeline.p90Ms).toBe(200)
    expect(timeline.consistencyPct).toBe(100)
    expect(timeline.chunks.reduce((sum, c) => sum + c.errors, 0)).toBe(1)
  })

  it('returns null consistency below the 15-sample gate', () => {
    const timeline = buildSessionTimeline({
      target: 'short text',
      samples: [{ from: 0, to: 1, ms: 180 }],
      errors: [],
    })
    expect(timeline.consistencyPct).toBeNull()
  })

  it('classifies observable error categories honestly', () => {
    const errors: InsertWrongEvent[] = [
      // Layer slip: same key (KeyA), expected 'A', actual 'a'
      makeError({
        position: 0,
        expectedChar: 'A',
        actualChar: 'a',
        actualCode: 'KeyA',
      }),
      // Adjacent key: expected 'e' (KeyE), actual 'r' (KeyR)
      makeError({
        position: 2,
        expectedChar: 'e',
        actualChar: 'r',
        actualCode: 'KeyR',
      }),
      // Opposite hand: expected 'a' (left), actual 'l' (right)
      makeError({
        position: 4,
        expectedChar: 'a',
        actualChar: 'l',
        actualCode: 'KeyL',
      }),
    ]
    const breakdown = classifyErrors(errors, 'A e a')
    expect(breakdown.total).toBe(3)
    expect(breakdown.counts.layerSlip).toBe(1)
    expect(breakdown.counts.adjacentKey).toBe(1)
    expect(breakdown.counts.oppositeHand).toBe(1)
  })

  it('builds a compact sparse confusion matrix', () => {
    const errors = [
      makeError({ expectedChar: 'e', actualChar: 'r', actualCode: 'KeyR' }),
      makeError({ expectedChar: 'e', actualChar: 'r', actualCode: 'KeyR' }),
      makeError({ expectedChar: 'a', actualChar: 's', actualCode: 'KeyS' }),
    ]
    const matrix = buildConfusionMatrix(errors, 8)
    expect(matrix.expectedKeys).toEqual(['e', 'a'])
    expect(matrix.actualKeys).toEqual(['r', 's'])
    expect(matrix.counts.e?.r).toBe(2)
    expect(matrix.maxCell).toBe(2)
    expect(matrix.topPairs[0]?.count).toBe(2)
  })

  it('builds an auditable coach narrative from real plan and stats', () => {
    const stats: ProfileStats = {
      profileId: 'natural-en',
      now: 1_000_000,
      windowDays: 30,
      totalSessions: 4,
      windowSessions: 4,
      totalUnits: 1200,
      keys: [
        {
          key: 'r',
          occurrences: 40,
          errors: 3,
          attempts: 43,
          timingSamples: 30,
          hesitations: 1,
          medianTimeMs: 245,
          errorRate: 3 / 43,
          confusions: { e: 2 },
          lastPracticed: 999_000,
          sessions: 4,
          scope: 'window',
        },
      ],
      bigrams: [],
      profileMedianMs: 195,
    }
    const plan: SessionPlan = {
      profileId: 'natural-en',
      kind: 'natural',
      seed: 1,
      createdAt: 1_000_000,
      targetWpm: 60,
      blocks: [],
      focus: [{ key: 'r', score: 0.72, reason: 'Slow (245 ms) and 7.0% error' }],
      reviewKeys: ['k'],
      bigrams: ['tr'],
      notes: [],
    }
    const learningState: ProfileLearningState = {
      profileId: 'natural-en',
      keys: [
        {
          key: 'k',
          status: 'mastered',
          candidateSessions: 0,
          reviewIntervalDays: 3,
          dueAt: 1_000_000 + 3 * 86_400_000,
          sessionsSinceFocusImprovement: 0,
        },
      ],
      focusKeys: ['r'],
      reviewKeys: ['k'],
      acceptedLimitations: [],
    }

    const narrative = buildCoachNarrative({
      profileLabel: 'English',
      stats,
      plan,
      learningState,
      guardrailActive: false,
      now: 1_000_000,
    })
    expect(narrative.headline).toContain('"r"')
    expect(narrative.entries.some((e) => e.kind === 'focus')).toBe(true)
    expect(narrative.entries.some((e) => e.kind === 'bigram')).toBe(true)
    expect(narrative.entries.some((e) => e.kind === 'review')).toBe(true)
    expect(narrative.entries.some((e) => e.kind === 'mastered')).toBe(true)
  })
})

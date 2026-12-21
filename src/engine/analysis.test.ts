import { describe, expect, it } from 'vitest'
import {
  buildCoachNarrative,
  buildConfusionMatrix,
  buildErrorReport,
  buildSessionTimeline,
  classifyErrors,
  extractWordAtPosition,
} from './analysis'
import type { ProfileLearningState } from './adaptation'
import { createContentPack, generateExercise } from './generator'
import { planTargetedDrill, type SessionPlan } from './planner'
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

  it('does not label an opposite-hand mistake as a same-finger sequence', () => {
    const error = makeError({
      position: 1,
      expectedChar: 'e',
      actualChar: 'l',
      actualCode: 'KeyL',
    })
    const breakdown = classifyErrors([error], 'de')
    expect(breakdown.counts.oppositeHand).toBe(1)
    expect(breakdown.counts.sameFingerSequence).toBe(0)
  })

  it('uses same-finger sequence only when the mistaken key uses that same finger', () => {
    const error = makeError({
      position: 1,
      expectedChar: 'e',
      actualChar: 'c',
      actualCode: 'KeyC',
    })
    const breakdown = classifyErrors([error], 'de')
    expect(breakdown.counts.sameFingerSequence).toBe(1)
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

  it('extracts the exact word around an error position and ignores whitespace', () => {
    const units = Array.from('steady flow through')
    expect(extractWordAtPosition(units, 2)).toBe('steady')
    expect(extractWordAtPosition(units, 6)).toBeNull()
    expect(extractWordAtPosition(units, 14)).toBe('through')
  })

  it('builds a deep error report with top missed keys, words, contexts, and drill prescription', () => {
    const summaries = [
      {
        target: 'through the night through',
        errors: [
          makeError({ position: 2, expectedChar: 'r', actualChar: 'e', actualCode: 'KeyE' }),
          makeError({ position: 20, expectedChar: 'r', actualChar: 'e', actualCode: 'KeyE' }),
          makeError({ position: 10, expectedChar: 'e', actualChar: 'r', actualCode: 'KeyR' }),
        ],
      },
      {
        target: 'clean session',
        errors: [],
      },
    ]

    const report = buildErrorReport(summaries)
    expect(report.totalErrors).toBe(3)
    expect(report.totalSessions).toBe(2)
    expect(report.sessionsWithErrors).toBe(1)
    expect(report.cleanSessions).toBe(1)
    expect(report.avgErrorsPerSession).toBe(1.5)
    expect(report.totalCharacters).toBe(38)
    expect(report.errorsPer100Chars).toBeCloseTo((3 / 38) * 100, 5)
    expect(report.dominantCategory).toBe('adjacentKey')
    expect(report.coachingTip).toBeTruthy()

    expect(report.topMissedKeys[0]).toMatchObject({
      expected: 'r',
      count: 2,
      opportunities: 2,
      errorsPer100: 100,
      topSubstitution: { actual: 'e', count: 2 },
    })
    expect(report.topMissedWords[0]).toMatchObject({
      word: 'through',
      count: 2,
      missedChars: ['r'],
      topSlip: { expected: 'r', actual: 'e', count: 2 },
    })
    expect(report.topErrorContexts[0]).toMatchObject({
      bigram: 'hr',
      prevChar: 'h',
      expectedChar: 'r',
      count: 2,
      opportunities: 2,
      errorsPer100: 100,
      topActual: 'e',
    })
    expect(report.recommendedDrill).not.toBeNull()
    expect(report.recommendedDrill?.focusKeys).toContain('r')
    expect(report.recommendedDrill?.targetWords).toContain('through')
    expect(report.recommendedDrill?.bigrams).toContain('hr')
  })

  it('returns an empty error report when sessions have zero mistakes', () => {
    const report = buildErrorReport([{ target: 'steady flow', errors: [] }])
    expect(report.totalErrors).toBe(0)
    expect(report.cleanSessions).toBe(1)
    expect(report.dominantCategory).toBeNull()
    expect(report.coachingTip).toBeNull()
    expect(report.recommendedDrill).toBeNull()
  })

  it('weights targeted mistake words into drill generation deterministically', () => {
    const pack = createContentPack({
      id: 'test-en',
      profileId: 'natural-en',
      language: 'en',
      version: '1',
      separator: ' ',
      units: [
        { text: 'through', band: 1 },
        { text: 'thought', band: 1 },
        { text: 'alpha', band: 1 },
        { text: 'beta', band: 1 },
        { text: 'gamma', band: 1 },
        { text: 'delta', band: 1 },
        { text: 'omega', band: 1 },
        { text: 'sigma', band: 1 },
      ],
    })
    const plan = planTargetedDrill({
      profileId: 'natural-en',
      kind: 'natural',
      focusKeys: ['r'],
      bigrams: ['hr'],
      targetWords: ['through'],
      now: 1_000,
      seed: 42,
    })
    const ex1 = generateExercise(plan, pack, { unitBudget: 240, recentWindow: 2 })
    const ex2 = generateExercise(plan, pack, { unitBudget: 240, recentWindow: 2 })
    expect(ex1.text).toBe(ex2.text)
    expect(ex1.words.filter((w) => w === 'through').length).toBeGreaterThanOrEqual(3)
  })
})

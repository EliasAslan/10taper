import { describe, expect, it } from 'vitest'
import {
  BASELINE_SAMPLES,
  assessSessionFatigue,
  baselineSampleForProfile,
  buildBaselineRecord,
  detectSwissLayoutMismatch,
  endsWithDeadKey,
  evaluatePilotProgress,
  hasForbiddenDeadKeySequence,
  isTypeable,
  type BlockPerformance,
  type SessionSummary,
} from './index'

const ALL_LAYERS = ['base', 'shift', 'altgr', 'dead'] as const
const DAY_MS = 86_400_000
const START_EPOCH = 1_700_000_000_000

function makeSummary(overrides: {
  id: string
  profileId?: string
  dayOffset?: number
  netWPM?: number
  firstPassAccuracy?: number
  errors?: number
  reachedUnits?: number
  repairLatencyMedianMs?: number | null
}): SessionSummary {
  const errorsCount = overrides.errors ?? 2
  const reachedUnits = overrides.reachedUnits ?? 250
  const startedAtEpoch = START_EPOCH + (overrides.dayOffset ?? 0) * DAY_MS
  return {
    id: overrides.id,
    profileId: overrides.profileId ?? 'natural-en',
    kind: (overrides.profileId ?? 'natural-en').startsWith('code')
      ? 'code'
      : 'natural',
    contentId: overrides.profileId ?? 'natural-en',
    contentVersion: '0.2.0',
    exerciseHash: 'a1b2c3d4',
    seed: 1,
    startedAtEpoch,
    durationMs: 60_000,
    completed: true,
    reachedUnits,
    activeMs: 60_000,
    target: 'steady typing rhythm '.repeat(12).trim(),
    metrics: {
      completed: true,
      targetUnits: reachedUnits,
      reachedUnits,
      activeMs: 60_000,
      wallMs: 60_000,
      firstAttemptCorrect: Math.max(0, reachedUnits - errorsCount),
      errors: errorsCount,
      corrections: errorsCount,
      blocked: 0,
      idleDeletes: 0,
      pauses: 0,
      hesitations: 0,
      firstPassAccuracy: overrides.firstPassAccuracy ?? 0.99,
      keystrokeAccuracy: overrides.firstPassAccuracy ?? 0.99,
      errorRate: errorsCount / Math.max(1, reachedUnits),
      backspacesPer100: (errorsCount / Math.max(1, reachedUnits)) * 100,
      blockedPer100: 0,
      idleDeletesPer100: 0,
      netWPM: overrides.netWPM ?? 55,
      rawWPM: (overrides.netWPM ?? 55) + 1,
      motorWPM: (overrides.netWPM ?? 55) + 2,
      firstPassWPM: (overrides.netWPM ?? 55) - 0.5,
      fluencyWPM: (overrides.netWPM ?? 55) + 1,
      repairLatencyMedianMs:
        overrides.repairLatencyMedianMs !== undefined
          ? overrides.repairLatencyMedianMs
          : 210,
      repairLatencyP90Ms:
        overrides.repairLatencyMedianMs !== undefined
          ? overrides.repairLatencyMedianMs
          : 260,
      errorTimeShare: 0.04,
    },
    errors: Array.from({ length: errorsCount }, (_, idx) => ({
      kind: 'insertWrong' as const,
      seq: idx + 1,
      t: idx * 200,
      position: idx,
      expectedChar: idx % 2 === 0 ? 'k' : 'z',
      actualChar: 'j',
      actualCode: 'KeyJ',
      layer: 'base' as const,
      attemptIndexAtPosition: 1,
      fromDeadKey: false,
      firstAttempt: true,
    })),
    samples: Array.from({ length: 40 }, (_, idx) => ({
      from: idx,
      to: idx + 1,
      ms: 140 + (idx % 10) * 15,
    })),
    hesitations: [],
  }
}

describe('baseline samples and layout mismatch detection', () => {
  it('ships Swiss-typeable, dead-key-safe baseline passages for every profile', () => {
    const expectedIds = [
      'natural-de',
      'natural-en',
      'code-java',
      'code-js',
      'code-ts',
      'code-html-css',
    ]
    for (const profileId of expectedIds) {
      const sample = baselineSampleForProfile(profileId)
      expect(sample, profileId).not.toBeNull()
      expect(isTypeable(sample!.target, ALL_LAYERS), profileId).toBe(true)
      expect(hasForbiddenDeadKeySequence(sample!.target), profileId).toBe(false)
      expect(endsWithDeadKey(sample!.target), profileId).toBe(false)
      expect(sample!.target.includes('ß'), profileId).toBe(false)
      expect(sample!.target.length).toBeGreaterThanOrEqual(140)
    }
    expect(BASELINE_SAMPLES).toHaveLength(expectedIds.length)
  })

  it('detects QWERTY vs Swiss German OS layout mismatches and ignores valid Swiss keys', () => {
    // Valid Swiss German QWERTZ keys
    expect(
      detectSwissLayoutMismatch({ code: 'KeyY', char: 'z', layer: 'base' }),
    ).toBeNull()
    expect(
      detectSwissLayoutMismatch({ code: 'KeyZ', char: 'y', layer: 'base' }),
    ).toBeNull()
    expect(
      detectSwissLayoutMismatch({ code: 'BracketLeft', char: '[', layer: 'altgr' }),
    ).toBeNull()
    // Dead-key flush ignored
    expect(
      detectSwissLayoutMismatch({
        code: 'Space',
        char: '^',
        layer: 'base',
        fromDeadKey: true,
      }),
    ).toBeNull()

    // QWERTY mismatch on KeyY
    const qwertyY = detectSwissLayoutMismatch({
      code: 'KeyY',
      char: 'y',
      layer: 'base',
    })
    expect(qwertyY).not.toBeNull()
    expect(qwertyY!.likelyQwerty).toBe(true)
    expect(qwertyY!.expected).toBe('z')
    expect(qwertyY!.actual).toBe('y')

    // QWERTY mismatch on BracketLeft
    const qwertyBracket = detectSwissLayoutMismatch({
      code: 'BracketLeft',
      char: '[',
      layer: 'base',
    })
    expect(qwertyBracket).not.toBeNull()
    expect(qwertyBracket!.likelyQwerty).toBe(true)
    expect(qwertyBracket!.expected).toBe('ü')
  })
})

describe('pilot hypothesis evaluation and inconclusive reporting', () => {
  it('reports no-baseline when no baseline is recorded yet', () => {
    const result = evaluatePilotProgress({
      profileId: 'natural-en',
      kind: 'natural',
      targetWpm: 60,
      baseline: null,
      summaries: [makeSummary({ id: 's1', dayOffset: 0, netWPM: 45 })],
      now: START_EPOCH + 2 * DAY_MS,
    })
    expect(result.status).toBe('no-baseline')
    expect(result.inconclusiveReasons.length).toBeGreaterThan(0)
  })

  it('reports inconclusive honestly when fewer than 24 sessions or <70% adherence', () => {
    const baseSummary = makeSummary({
      id: 'base',
      dayOffset: 0,
      netWPM: 42,
      firstPassAccuracy: 0.96,
      errors: 5,
    })
    const baseline = buildBaselineRecord({
      profileId: 'natural-en',
      sampleId: 'baseline-natural-en-v1',
      summary: baseSummary,
      recordedAt: START_EPOCH,
    })

    // Only 10 sessions — even with +14 WPM gain, must be inconclusive!
    const tenSessions = Array.from({ length: 10 }, (_, idx) =>
      makeSummary({
        id: `s-${idx}`,
        dayOffset: idx,
        netWPM: 56,
        firstPassAccuracy: 0.99,
      }),
    )
    const tooFew = evaluatePilotProgress({
      profileId: 'natural-en',
      kind: 'natural',
      targetWpm: 60,
      baseline,
      summaries: tenSessions,
      now: START_EPOCH + 10 * DAY_MS,
    })
    expect(tooFew.status).toBe('inconclusive')
    expect(tooFew.wpmDelta).toBeCloseTo(14, 1)
    expect(tooFew.inconclusiveReasons.some((r) => r.includes('24'))).toBe(true)

    // 25 sessions clustered on only 5 days over 60 days (<70% adherence) -> inconclusive!
    const lowAdherenceSessions = Array.from({ length: 25 }, (_, idx) =>
      makeSummary({
        id: `la-${idx}`,
        dayOffset: Math.floor(idx / 5) * 12,
        netWPM: 58,
        firstPassAccuracy: 0.99,
      }),
    )
    const lowAdherence = evaluatePilotProgress({
      profileId: 'natural-en',
      kind: 'natural',
      targetWpm: 60,
      baseline,
      summaries: lowAdherenceSessions,
      now: START_EPOCH + 60 * DAY_MS,
    })
    expect(lowAdherence.status).toBe('inconclusive')
    expect(lowAdherence.adherence).toBeLessThan(0.7)
    expect(
      lowAdherence.inconclusiveReasons.some((r) => r.includes('Adherence')),
    ).toBe(true)
  })

  it('reports hypothesis met when >=24 sessions, >=70% adherence, +10 WPM, and >=98% accuracy', () => {
    const baseSummary = makeSummary({
      id: 'base',
      dayOffset: 0,
      netWPM: 44,
      firstPassAccuracy: 0.96,
      errors: 6,
      repairLatencyMedianMs: 280,
    })
    const baseline = buildBaselineRecord({
      profileId: 'natural-en',
      sampleId: 'baseline-natural-en-v1',
      summary: baseSummary,
      recordedAt: START_EPOCH,
    })

    // 28 daily sessions across 35 days (28 / 25 expected -> 100% adherence)
    const sessions = Array.from({ length: 28 }, (_, idx) =>
      makeSummary({
        id: `m-${idx}`,
        dayOffset: idx + Math.floor(idx / 5),
        netWPM: 46 + idx * 0.45,
        firstPassAccuracy: 0.988,
        errors: 1,
        repairLatencyMedianMs: 185,
      }),
    )
    const result = evaluatePilotProgress({
      profileId: 'natural-en',
      kind: 'natural',
      targetWpm: 60,
      baseline,
      summaries: sessions,
      now: START_EPOCH + 35 * DAY_MS,
    })
    expect(result.status).toBe('met')
    expect(result.inconclusiveReasons).toEqual([])
    expect(result.wpmDelta).toBeGreaterThanOrEqual(10)
    expect(result.rollingAccuracy).toBeGreaterThanOrEqual(0.98)
    expect(result.repairLatencyDeltaMs).toBeLessThan(0)
    expect(result.sessionsProgressPct).toBe(100)
    expect(result.wpmGainProgressPct).toBe(100)
    expect(result.accuracyDeltaPct).toBeGreaterThan(0)
    expect(result.baselineAgeDays).toBe(35)
    expect(result.nextMilestone).toContain('Target reached')
  })

  it('suggests stopping calmly when fatigue signals appear', () => {
    const tiredBlocks: BlockPerformance[] = [
      {
        index: 0,
        kind: 'focusA',
        label: 'Focus A',
        start: 0,
        end: 120,
        targetUnits: 120,
        completedUnits: 120,
        attemptedUnits: 120,
        firstAttemptCorrect: 110,
        activeMs: 180_000,
        errors: 10,
        netWPM: 40,
        firstPassAccuracy: 0.91,
        completedByTimeCap: false,
        guardrailTriggered: true,
        easedTargetWpm: 36,
      },
      {
        index: 1,
        kind: 'focusB',
        label: 'Focus B',
        start: 120,
        end: 235,
        targetUnits: 115,
        completedUnits: 115,
        attemptedUnits: 115,
        firstAttemptCorrect: 104,
        activeMs: 180_000,
        errors: 11,
        netWPM: 38,
        firstPassAccuracy: 0.9,
        completedByTimeCap: false,
        guardrailTriggered: true,
        easedTargetWpm: 36,
      },
    ]

    expect(
      assessSessionFatigue({ activeMs: 16 * 60_000, blockPerformances: [] })
        .shouldSuggestStop,
    ).toBe(true)
    expect(
      assessSessionFatigue({
        activeMs: 6 * 60_000,
        blockPerformances: tiredBlocks,
      }).shouldSuggestStop,
    ).toBe(true)
    expect(
      assessSessionFatigue({ activeMs: 5 * 60_000, blockPerformances: [] })
        .shouldSuggestStop,
    ).toBe(false)
  })
})

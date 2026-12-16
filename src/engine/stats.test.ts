import { describe, expect, it } from 'vitest'
import {
  DEFAULTS,
  keyScore,
  rankWeakBigrams,
  rankWeakKeys,
  reduceStats,
  selectFocusKeys,
  targetTimeMs,
  type BigramStats,
  type KeyRank,
  type KeyStats,
  type ProfileStats,
} from './stats'
import type {
  Hesitation,
  InsertWrongEvent,
  SessionMetrics,
  SessionSummary,
  TimingSample,
} from './types'

const NOW = 1_700_000_000_000
const DAY = 86_400_000

function zeroMetrics(): SessionMetrics {
  return {
    completed: true,
    targetUnits: 0,
    reachedUnits: 0,
    firstAttemptCorrect: 0,
    errors: 0,
    corrections: 0,
    blocked: 0,
    idleDeletes: 0,
    hesitations: 0,
    pauses: 0,
    wallMs: 0,
    activeMs: 0,
    netWPM: 0,
    rawWPM: 0,
    firstPassWPM: 0,
    fluencyWPM: 0,
    motorWPM: 0,
    firstPassAccuracy: 0,
    keystrokeAccuracy: 0,
    errorRate: 0,
    backspacesPer100: 0,
    blockedPer100: 0,
    idleDeletesPer100: 0,
    repairLatencyMedianMs: null,
    repairLatencyP90Ms: null,
    errorTimeShare: 0,
  }
}

interface SummaryInput {
  id?: string
  profileId?: string
  startedAtEpoch?: number
  target: string
  completed?: boolean
  reachedUnits?: number
  errors?: Array<{ position: number; actualChar: string }>
  samples?: TimingSample[]
  hesitations?: Hesitation[]
}

function makeSummary(input: SummaryInput): SessionSummary {
  const target = Array.from(input.target)
  const errors: InsertWrongEvent[] = (input.errors ?? []).map((error, index) => ({
    kind: 'insertWrong',
    seq: index + 1,
    t: 1000 + index,
    position: error.position,
    expectedChar: target[error.position] ?? '',
    actualChar: error.actualChar,
    actualCode: `Key${error.actualChar.toUpperCase()}`,
    layer: 'base',
    attemptIndexAtPosition: 1,
    fromDeadKey: false,
    firstAttempt: true,
  }))

  return {
    id: input.id ?? 's1',
    profileId: input.profileId ?? 'natural-en',
    kind: 'natural',
    contentId: 'natural-en',
    contentVersion: '0.1.0',
    exerciseHash: 'hash',
    seed: 1,
    startedAtEpoch: input.startedAtEpoch ?? NOW - 1000,
    durationMs: 60_000,
    activeMs: 60_000,
    target: input.target,
    reachedUnits: input.reachedUnits ?? target.length,
    completed: input.completed ?? true,
    metrics: zeroMetrics(),
    errors,
    samples: input.samples ?? [],
    hesitations: input.hesitations ?? [],
  }
}

function keyStats(overrides: Partial<KeyStats> = {}): KeyStats {
  return {
    key: 'a',
    occurrences: 20,
    errors: 1,
    attempts: 21,
    timingSamples: 20,
    hesitations: 0,
    medianTimeMs: 200,
    errorRate: 0.05,
    confusions: {},
    lastPracticed: null,
    sessions: 1,
    scope: 'window',
    ...overrides,
  }
}

function bigramStats(overrides: Partial<BigramStats> = {}): BigramStats {
  return {
    bigram: 'ab',
    occurrences: 20,
    errors: 0,
    attempts: 20,
    timingSamples: 20,
    hesitations: 0,
    medianTimeMs: 300,
    expectedTimeMs: 200,
    errorRate: 0,
    sessions: 1,
    scope: 'window',
    ...overrides,
  }
}

function profileWith(
  keys: KeyStats[],
  bigrams: BigramStats[] = [],
): ProfileStats {
  return {
    profileId: 'natural-en',
    now: NOW,
    windowDays: 30,
    totalSessions: 1,
    windowSessions: 1,
    totalUnits: 100,
    keys,
    bigrams,
    profileMedianMs: 200,
  }
}

function rank(
  key: string,
  score: number,
  hand: KeyRank['hand'],
  finger: KeyRank['finger'],
): KeyRank {
  return {
    key,
    score,
    speedGap: 0,
    errorGap: 0,
    reason: '',
    hand,
    finger,
    stats: keyStats({ key }),
  }
}

describe('target time', () => {
  it('matches the documented 200 ms at 60 WPM', () => {
    expect(targetTimeMs(60)).toBe(200)
    expect(targetTimeMs(40)).toBe(300)
  })
})

describe('weakness scoring examples from TRAINING_ENGINE §7.1', () => {
  const options = { targetWpm: 60, now: NOW }

  it('scores target speed with no errors as zero', () => {
    expect(
      keyScore(keyStats({ medianTimeMs: 200, errorRate: 0 }), 60, options).score,
    ).toBe(0)
  })

  it('scores 1.5× target with 5 % errors as 0.70', () => {
    const scored = keyScore(
      keyStats({ medianTimeMs: 300, errorRate: 0.05, timingSamples: 20 }),
      60,
      options,
    )
    expect(scored.score).toBeCloseTo(0.7, 10)
    expect(scored.speedGap).toBeCloseTo(0.5, 10)
    expect(scored.errorGap).toBeCloseTo(1, 10)
  })

  it('scores target speed with 10 % errors as 0.80', () => {
    const scored = keyScore(
      keyStats({ medianTimeMs: 200, errorRate: 0.1, timingSamples: 20 }),
      60,
      options,
    )
    expect(scored.score).toBeCloseTo(0.8, 10)
    expect(scored.speedGap).toBe(0)
    expect(scored.errorGap).toBeCloseTo(2, 10)
  })

  it('scores 3× target with 5 % errors as 1.60', () => {
    const scored = keyScore(
      keyStats({ medianTimeMs: 600, errorRate: 0.05, timingSamples: 20 }),
      60,
      options,
    )
    expect(scored.speedGap).toBeCloseTo(2, 10)
    expect(scored.errorGap).toBeCloseTo(1, 10)
    expect(scored.score).toBeCloseTo(1.6, 10)
  })

  it('ignores speed until the timing gate is met', () => {
    const scored = keyScore(
      keyStats({ medianTimeMs: 600, errorRate: 0.05, timingSamples: 14 }),
      60,
      options,
    )
    expect(scored.speedGap).toBeCloseTo(2, 10)
    expect(scored.score).toBeCloseTo(0.4, 10)
  })
})

describe('key aggregation and scope', () => {
  it('uses the 30-day window once the attempt gate is met', () => {
    const recent = makeSummary({
      id: 'recent',
      target: 'a'.repeat(25),
      startedAtEpoch: NOW - DAY,
    })
    const profile = reduceStats([recent], { now: NOW, profileId: 'natural-en' })
    const key = profile.keys.find((entry) => entry.key === 'a')

    expect(key).toBeDefined()
    expect(key?.attempts).toBe(25)
    expect(key?.scope).toBe('window')
    expect(profile.windowSessions).toBe(1)
  })

  it('falls back to all-time when the window has too few attempts', () => {
    const old = makeSummary({
      id: 'old',
      target: 'a'.repeat(10),
      startedAtEpoch: NOW - 90 * DAY,
    })
    const profile = reduceStats([old], { now: NOW, profileId: 'natural-en' })
    const key = profile.keys.find((entry) => entry.key === 'a')

    expect(key?.attempts).toBe(10)
    expect(key?.scope).toBe('all-time')
    expect(profile.windowSessions).toBe(0)
    expect(profile.totalSessions).toBe(1)
  })

  it('counts errors as attempts and records confusions', () => {
    const summary = makeSummary({
      id: 'errors',
      target: 'a'.repeat(25),
      errors: [
        { position: 0, actualChar: 's' },
        { position: 1, actualChar: 's' },
        { position: 2, actualChar: 'q' },
      ],
    })
    const profile = reduceStats([summary], { now: NOW, profileId: 'natural-en' })
    const key = profile.keys.find((entry) => entry.key === 'a')

    expect(key?.occurrences).toBe(25)
    expect(key?.errors).toBe(3)
    expect(key?.attempts).toBe(28)
    expect(key?.confusions).toEqual({ s: 2, q: 1 })
    expect(key?.errorRate).toBeCloseTo(3 / 28, 10)
  })

  it('attributes timing samples to the upcoming key and bigram', () => {
    const samples: TimingSample[] = []
    for (let to = 1; to <= 11; to += 1) {
      samples.push({ from: to - 1, to, ms: 100 })
    }
    const summary = makeSummary({
      id: 'bigrams',
      target: 'ab'.repeat(6),
      samples,
    })
    const profile = reduceStats([summary], { now: NOW, profileId: 'natural-en' })

    const ab = profile.bigrams.find((entry) => entry.bigram === 'ab')
    expect(ab?.timingSamples).toBe(6)
    expect(ab?.medianTimeMs).toBe(100)
    expect(ab?.expectedTimeMs).toBe(100)
    expect(ab?.attempts).toBe(6)
  })
})

describe('key ranking', () => {
  const options = { targetWpm: 60, now: NOW }

  it('excludes keys below the attempt gate', () => {
    const profile = profileWith([
      keyStats({ key: 'a', attempts: 19 }),
      keyStats({ key: 'b', attempts: 20, medianTimeMs: 400 }),
    ])
    const ranks = rankWeakKeys(profile, options)
    expect(ranks.map((entry) => entry.key)).toEqual(['b'])
  })

  it('ranks by score, then least recently practiced', () => {
    const profile = profileWith([
      keyStats({ key: 'a', errorRate: 0.1, medianTimeMs: 200, lastPracticed: NOW - DAY }),
      keyStats({ key: 'b', errorRate: 0.1, medianTimeMs: 200, lastPracticed: NOW - 9 * DAY }),
    ])
    const ranks = rankWeakKeys(profile, options)
    expect(ranks[0]?.key).toBe('b')
    expect(ranks[0]?.score).toBeCloseTo(0.8, 10)
  })

  it('explains every selected key with sample counts', () => {
    const profile = profileWith([
      keyStats({ key: 'ü', attempts: 42, timingSamples: 31, medianTimeMs: 340, errorRate: 0.04, lastPracticed: NOW - 9 * DAY }),
    ])
    const [first] = rankWeakKeys(profile, options)
    expect(first?.reason).toContain('ü')
    expect(first?.reason).toContain('42 attempts')
    expect(first?.reason).toContain('31 timing samples')
    expect(first?.reason).toContain('last practiced 9 days ago')
    expect(first?.hand).toBe('right')
  })

  it('uses intended-finger diversity for two focus keys', () => {
    const ranks = [
      rank('a', 1.5, 'left', 'pinky'),
      rank('b', 1.4, 'left', 'pinky'),
      rank('p', 1.3, 'right', 'pinky'),
    ]
    expect(selectFocusKeys(ranks, 2).map((entry) => entry.key)).toEqual(['a', 'p'])
    expect(selectFocusKeys(ranks, 1).map((entry) => entry.key)).toEqual(['a'])
    expect(selectFocusKeys([], 2)).toEqual([])
  })
})

describe('bigram ranking', () => {
  const options = { targetWpm: 60, now: NOW }

  it('applies the bigram gate and focus filter', () => {
    const profile = profileWith(
      [],
      [
        bigramStats({ bigram: 'ab', attempts: 12 }),
        bigramStats({ bigram: 'ac', attempts: 9 }),
        bigramStats({ bigram: 'cd', attempts: 30 }),
      ],
    )
    const ranks = rankWeakBigrams(profile, ['a'], options)
    expect(ranks.map((entry) => entry.bigram)).toEqual(['ab'])
  })

  it('computes the speed gap against the expected time', () => {
    const profile = profileWith([], [
      bigramStats({ bigram: 'ab', attempts: 20, medianTimeMs: 300, expectedTimeMs: 200, errorRate: 0.05 }),
    ])
    const [first] = rankWeakBigrams(profile, [], options)
    expect(first?.speedGap).toBeCloseTo(0.5, 10)
    expect(first?.score).toBeCloseTo(0.7, 10)
    expect(first?.reason).toContain('1.5× expected time')
  })

  it('does not rank bigrams without enough attempts', () => {
    const profile = profileWith([], [bigramStats({ attempts: DEFAULTS.bigramAttemptsGate - 1 })])
    expect(rankWeakBigrams(profile, [], options)).toEqual([])
  })
})

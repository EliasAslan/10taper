import { describe, expect, it } from 'vitest'
import {
  defaultTargetWpm,
  layersFor,
  planNextSession,
  totalMinutes,
} from './planner'
import { DEFAULTS, reduceStats, type KeyStats, type ProfileStats } from './stats'
import type { ProfileLearningState } from './adaptation'

const NOW = 1_700_000_000_000

function key(overrides: Partial<KeyStats> & { key: string }): KeyStats {
  return {
    occurrences: 30,
    errors: 1,
    attempts: 31,
    timingSamples: 25,
    hesitations: 0,
    medianTimeMs: 200,
    errorRate: 0.03,
    confusions: {},
    lastPracticed: NOW - 1_000,
    sessions: 4,
    scope: 'window',
    ...overrides,
  }
}

function profile(keys: KeyStats[], bigrams: ProfileStats['bigrams'] = []): ProfileStats {
  return {
    profileId: 'natural-en',
    now: NOW,
    windowDays: 30,
    totalSessions: 8,
    windowSessions: 8,
    totalUnits: 400,
    keys,
    bigrams,
    profileMedianMs: 220,
  }
}

describe('session planner', () => {
  it('uses the documented 2/3/3/4/2 block structure', () => {
    const plan = planNextSession({
      profile: profile([]),
      kind: 'natural',
      now: NOW,
      seed: 1,
    })
    expect(plan.blocks.map((block) => block.minutes)).toEqual([2, 3, 3, 4, 2])
    expect(totalMinutes(plan)).toBe(14)
  })

  it('selects typeable focus keys and their bigrams', () => {
    const plan = planNextSession({
      profile: profile(
        [
          key({ key: 'q', medianTimeMs: 500, errorRate: 0.1 }),
          key({ key: 'p', medianTimeMs: 400, errorRate: 0.05 }),
          // High score but not producible with base+shift.
          key({ key: '[', medianTimeMs: 800, errorRate: 0.2 }),
        ],
        [
          {
            bigram: 'qu',
            occurrences: 12,
            errors: 0,
            attempts: 12,
            timingSamples: 12,
            hesitations: 0,
            medianTimeMs: 400,
            expectedTimeMs: 250,
            errorRate: 0.05,
            sessions: 3,
            scope: 'window',
          },
        ],
      ),
      kind: 'natural',
      now: NOW,
      seed: 9,
    })

    expect(plan.focus.map((entry) => entry.key)).toEqual(['q', 'p'])
    expect(plan.bigrams).toEqual(['qu'])
    expect(plan.blocks.find((block) => block.kind === 'focusA')?.focusKeys).toEqual(['q'])
    expect(plan.blocks.find((block) => block.kind === 'focusB')?.focusKeys).toEqual(['p'])
    expect(plan.blocks.find((block) => block.kind === 'integration')?.focusKeys).toEqual([
      'q',
      'p',
    ])
    expect(plan.blocks.every((block) => block.allowedLayers.includes('altgr'))).toBe(false)
    expect(plan.notes).toEqual([])
  })

  it('allows AltGr focus keys in code mode', () => {
    const plan = planNextSession({
      profile: profile([
        key({ key: '[', medianTimeMs: 800, errorRate: 0.2 }),
        key({ key: 'q', medianTimeMs: 500, errorRate: 0.1 }),
      ]),
      kind: 'code',
      now: NOW,
      seed: 2,
    })
    expect(plan.focus.map((entry) => entry.key)).toContain('[')
    expect(plan.blocks.every((block) => block.allowedLayers.includes('altgr'))).toBe(true)
  })

  it('keeps focus hysteresis and puts due reviews in integration only', () => {
    const learningState: ProfileLearningState = {
      profileId: 'natural-en',
      keys: [],
      focusKeys: ['p'],
      reviewKeys: ['q'],
      acceptedLimitations: ['x'],
    }
    const plan = planNextSession({
      profile: profile([
        key({ key: 'q', medianTimeMs: 500, errorRate: 0.1 }),
        key({ key: 'p', medianTimeMs: 300, errorRate: 0.05 }),
        key({ key: 'x', medianTimeMs: 800, errorRate: 0.2 }),
      ]),
      kind: 'natural',
      now: NOW,
      seed: 11,
      learningState,
    })

    expect(plan.focus.map((entry) => entry.key)[0]).toBe('p')
    expect(plan.focus.map((entry) => entry.key)).not.toContain('x')
    expect(plan.reviewKeys).toEqual(['q'])
    expect(plan.blocks.find((block) => block.kind === 'integration')).toMatchObject({
      focusKeys: plan.focus.map((entry) => entry.key),
      reviewKeys: ['q'],
    })
    expect(
      plan.blocks
        .filter((block) => block.kind !== 'integration')
        .every((block) => block.reviewKeys.length === 0),
    ).toBe(true)
  })

  it('does not put mastered keys back in focus when they remain historically weak', () => {
    const plan = planNextSession({
      profile: profile([
        key({ key: 'q', medianTimeMs: 900, errorRate: 0.3 }),
        key({ key: 'p', medianTimeMs: 500, errorRate: 0.1 }),
      ]),
      kind: 'natural',
      now: NOW,
      seed: 12,
      learningState: {
        profileId: 'natural-en',
        keys: [
          {
            key: 'q',
            status: 'mastered',
            candidateSessions: 2,
            reviewIntervalDays: 1,
            dueAt: NOW + 1000,
            sessionsSinceFocusImprovement: 0,
          },
        ],
        focusKeys: ['q'],
        reviewKeys: [],
        acceptedLimitations: [],
      },
    })

    expect(plan.focus.map((entry) => entry.key)).not.toContain('q')
  })

  it('produces a baseline plan with a note when there is no history', () => {
    const empty = reduceStats([], { now: NOW })
    const plan = planNextSession({
      profile: empty,
      kind: 'natural',
      now: NOW,
      seed: 3,
    })

    expect(plan.focus).toEqual([])
    expect(plan.bigrams).toEqual([])
    expect(plan.notes.join(' ')).toMatch(/baseline/i)
    expect(plan.blocks).toHaveLength(5)
  })

  it('exposes target speeds and allowed layers per content class', () => {
    expect(defaultTargetWpm('natural')).toBe(DEFAULTS.naturalTargetWpm)
    expect(defaultTargetWpm('code')).toBe(DEFAULTS.codeTargetWpm)
    expect(layersFor('natural')).toEqual(['base', 'shift'])
    expect(layersFor('code')).toEqual(['base', 'shift', 'altgr', 'dead'])
  })
})

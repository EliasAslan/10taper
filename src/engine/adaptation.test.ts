import { describe, expect, it } from 'vitest'
import { deriveLearningState, type LearningHistoryEntry } from './adaptation'
import { applyInput, createSession, summariseSession } from './session'
import { planNextSession } from './planner'
import { reduceStats } from './stats'
import { simulateSession, type TypistSkill } from './simulate'
import type {
  InsertWrongEvent,
  SessionMetrics,
  SessionSummary,
  TimingSample,
} from './types'

const DAY = 86_400_000
const START = 1_800_000_000_000
const TARGET = 'aq'.repeat(20)

function metrics(): SessionMetrics {
  return {
    completed: true,
    targetUnits: 40,
    reachedUnits: 40,
    firstAttemptCorrect: 40,
    errors: 0,
    corrections: 0,
    blocked: 0,
    idleDeletes: 0,
    hesitations: 0,
    pauses: 0,
    wallMs: 60_000,
    activeMs: 60_000,
    netWPM: 8,
    rawWPM: 8,
    firstPassWPM: 8,
    fluencyWPM: 8,
    motorWPM: 8,
    firstPassAccuracy: 1,
    keystrokeAccuracy: 1,
    errorRate: 0,
    backspacesPer100: 0,
    blockedPer100: 0,
    idleDeletesPer100: 0,
    repairLatencyMedianMs: null,
    repairLatencyP90Ms: null,
    errorTimeShare: 0,
  }
}

function makeSession(
  id: string,
  startedAtEpoch: number,
  options: { errors?: number; medianTimeMs?: number } = {},
): LearningHistoryEntry {
  const errors: InsertWrongEvent[] = Array.from(
    { length: options.errors ?? 0 },
    (_, index) => ({
      kind: 'insertWrong',
      seq: index + 1,
      t: index + 1,
      position: index,
      expectedChar: 'a',
      actualChar: 'b',
      actualCode: 'KeyB',
      layer: 'base',
      attemptIndexAtPosition: 1,
      fromDeadKey: false,
      firstAttempt: true,
    }),
  )
  const timingSamples: TimingSample[] = Array.from({ length: 39 }, (_, index) => ({
    from: index,
    to: index + 1,
    ms: options.medianTimeMs ?? 200,
  }))
  const summary: SessionSummary = {
    id,
    profileId: 'code-js',
    kind: 'code',
    contentId: 'code-js',
    contentVersion: '1',
    exerciseHash: id,
    seed: 1,
    startedAtEpoch,
    durationMs: 60_000,
    activeMs: 60_000,
    target: 'a'.repeat(40),
    reachedUnits: 40,
    completed: true,
    metrics: metrics(),
    errors,
    samples: timingSamples,
    hesitations: [],
  }
  return {
    summary,
    plan: {
      targetWpm: 60,
      focus: [{ key: 'a', score: 0.8 }],
    },
  }
}

describe('adaptive mastery and spaced review', () => {
  it('keeps focus stable on an injected weakness, then retires it after simulated improvement', () => {
    const weakSkill: TypistSkill = {
      baseMs: 120,
      jitter: 0,
      keySpeed: { q: 3 },
      keyErrorRate: { q: 0.18 },
      defaultErrorRate: 0,
      repairMs: 350,
    }
    const improvedSkill: TypistSkill = {
      baseMs: 120,
      jitter: 0,
      keySpeed: { q: 1 },
      keyErrorRate: {},
      defaultErrorRate: 0,
      repairMs: 350,
    }
    const history: LearningHistoryEntry[] = []
    const focusHistory: string[][] = []

    const appendSession = (
      index: number,
      skill: TypistSkill,
    ): void => {
      const now = START + index * DAY
      const stats = reduceStats(
        history.map((entry) => entry.summary),
        { profileId: 'code-js', now },
      )
      const learning = deriveLearningState(history, 'code-js', now)
      const plan = planNextSession({
        profile: stats,
        kind: 'code',
        now,
        seed: index + 10,
        targetWpm: 60,
        learningState: learning,
      })
      const events = simulateSession(TARGET, skill, {
        seed: index + 40,
      })
      const state = events.reduce(
        (current, event) => applyInput(current, event),
        createSession({ target: TARGET }),
      )
      const summary = summariseSession(state, {
        id: `adaptive-${index}`,
        profileId: 'code-js',
        kind: 'code',
        contentId: 'code-js',
        contentVersion: '1',
        exerciseHash: `adaptive-${index}`,
        seed: index + 40,
        startedAtEpoch: now,
      })
      history.push({ summary, plan })
      focusHistory.push(plan.focus.map(({ key }) => key))
    }

    for (let index = 0; index < 5; index += 1) {
      appendSession(index, weakSkill)
    }
    expect(focusHistory.slice(2).every((focus) => focus[0] === 'q')).toBe(true)

    appendSession(5, improvedSkill)
    appendSession(6, improvedSkill)
    const now = START + DAY * 7
    const state = deriveLearningState(history, 'code-js', now)
    const nextPlan = planNextSession({
      profile: reduceStats(
        history.map((entry) => entry.summary),
        { profileId: 'code-js', now },
      ),
      kind: 'code',
      now,
      seed: 99,
      targetWpm: 60,
      learningState: state,
    })

    expect(state.keys.find((entry) => entry.key === 'q')?.status).toBe('mastered')
    expect(nextPlan.focus.map(({ key }) => key)).not.toContain('q')
  })

  it('promotes only after two qualifying sessions and schedules review', () => {
    const history = [
      makeSession('one', START),
      makeSession('two', START + DAY),
    ]

    const state = deriveLearningState(history, 'code-js', START + DAY)

    expect(state.keys[0]).toMatchObject({
      key: 'a',
      status: 'mastered',
      candidateSessions: 2,
      reviewIntervalDays: 1,
      dueAt: START + DAY * 2,
    })
    expect(state.reviewKeys).toEqual([])
  })

  it('extends a successful review to the next spaced interval', () => {
    const dueAt = START + DAY * 2
    const history = [
      makeSession('one', START),
      makeSession('two', START + DAY),
      makeSession('review', dueAt),
    ]

    const state = deriveLearningState(history, 'code-js', dueAt + 1)

    expect(state.keys[0]).toMatchObject({
      status: 'mastered',
      reviewIntervalDays: 3,
      dueAt: dueAt + DAY * 3,
    })
  })

  it('resets candidate streaks when the key is absent from an intervening session', () => {
    const gap = makeSession('gap', START + DAY)
    gap.summary.target = 'b'.repeat(40)
    const history = [
      makeSession('one', START),
      gap,
      makeSession('three', START + DAY * 2),
    ]

    const state = deriveLearningState(history, 'code-js', START + DAY * 2)

    expect(state.keys[0]).toMatchObject({
      key: 'a',
      status: 'candidate',
      candidateSessions: 1,
      dueAt: null,
    })
  })

  it('returns a mastered key to focus after a failed due review', () => {
    const dueAt = START + DAY * 2
    const history = [
      makeSession('one', START),
      makeSession('two', START + DAY),
      makeSession('review', dueAt, { errors: 3 }),
    ]

    const state = deriveLearningState(history, 'code-js', dueAt)

    expect(state.keys[0]?.status).toBe('focus')
    expect(state.keys[0]?.dueAt).toBeNull()
  })

  it('marks a focus key as an accepted limitation after six sessions without improvement', () => {
    const history = Array.from({ length: 7 }, (_, index) =>
      makeSession(`session-${index}`, START + index * DAY, {
        errors: 4,
        medianTimeMs: 400,
      }),
    )

    const state = deriveLearningState(
      history,
      'code-js',
      START + DAY * 7,
    )

    expect(state.acceptedLimitations).toContain('a')
    expect(state.focusKeys).not.toContain('a')
  })

  it('ignores sessions from other profiles and incomplete sessions', () => {
    const unrelated = makeSession('other', START)
    unrelated.summary.profileId = 'code-java'
    const incomplete = makeSession('unfinished', START + DAY)
    incomplete.summary.completed = false

    const state = deriveLearningState(
      [unrelated, incomplete],
      'code-js',
      START + DAY,
    )

    expect(state.keys).toEqual([])
    expect(state.focusKeys).toEqual([])
  })
})

import { targetTimeMs } from './stats'
import type { SessionSummary } from './types'

const DAY_MS = 86_400_000
const REVIEW_INTERVALS = [1, 3, 7, 14, 30] as const

export interface LearningPlanRecord {
  targetWpm: number
  focus: readonly { key: string; score: number }[]
}

export interface LearningHistoryEntry {
  summary: SessionSummary
  plan: LearningPlanRecord | null
}

export type LearningStatus = 'focus' | 'candidate' | 'mastered' | 'accepted'

export interface KeyLearningState {
  key: string
  status: LearningStatus
  candidateSessions: number
  reviewIntervalDays: number | null
  dueAt: number | null
  sessionsSinceFocusImprovement: number
  /** FSRS-inspired continuous memory stability in days. */
  stabilityDays?: number
  /** Estimated recall/fluency probability in [0, 1] at `now`. */
  retrievability?: number
}

export interface ProfileLearningState {
  profileId: string
  keys: KeyLearningState[]
  focusKeys: string[]
  reviewKeys: string[]
  acceptedLimitations: string[]
}

interface MutableKeyState {
  key: string
  status: LearningStatus
  candidateSessions: number
  previousCandidateAttempts: number
  cleanCumulativeAttempts: number
  cleanCumulativeTimings: number
  cleanCumulativeSessions: number
  reviewIntervalIndex: number
  dueAt: number | null
  consecutiveDemotions: number
  sessionsSinceFocusImprovement: number
  bestFocusScore: number | null
  stabilityDays: number
  difficulty: number
  lastSeenAt: number | null
}

interface KeyPerformance {
  occurrences: number
  errors: number
  timings: number[]
}

/**
 * Replays completed profile sessions to derive mastery, review, and focus
 * hysteresis state. The summary and saved plan are the durable source of truth.
 */
export function deriveLearningState(
  history: readonly LearningHistoryEntry[],
  profileId: string,
  now: number,
): ProfileLearningState {
  const states = new Map<string, MutableKeyState>()
  const sessions = history
    .filter(
      ({ summary }) =>
        summary.profileId === profileId && summary.completed,
    )
    .slice()
    .sort((a, b) => {
      if (a.summary.startedAtEpoch !== b.summary.startedAtEpoch) {
        return a.summary.startedAtEpoch - b.summary.startedAtEpoch
      }
      return a.summary.id.localeCompare(b.summary.id)
    })

  for (const { summary, plan } of sessions) {
    const performance = collectPerformance(summary)
    const targetWpm =
      plan?.targetWpm ?? (summary.kind === 'code' ? 40 : 60)

    for (const state of states.values()) {
      if (performance.has(state.key)) continue
      if (state.status === 'candidate') {
        state.status = 'focus'
        state.candidateSessions = 0
        state.previousCandidateAttempts = 0
      }
      if (state.status === 'mastered') state.consecutiveDemotions = 0
    }

    for (const [key, result] of performance) {
      const state = getState(states, key)
      const attempts = result.occurrences + result.errors
      const errorRate = attempts > 0 ? result.errors / attempts : 0
      const medianTime = median(result.timings)
      const targetTime = targetTimeMs(targetWpm)
      const qualifies =
        attempts >= 20 &&
        result.timings.length >= 15 &&
        errorRate <= 0.02 &&
        medianTime !== null &&
        medianTime <= targetTime

      // Rare keys & dead keys may only appear 4–14 times per session; track
      // cumulative clean performance across sessions so they can still graduate.
      const cleanAppearance =
        attempts >= 4 &&
        errorRate <= 0.02 &&
        (result.timings.length === 0
          ? result.errors === 0
          : medianTime !== null && medianTime <= targetTime)

      updateFsrsMemory(
        state,
        summary.startedAtEpoch,
        attempts,
        errorRate,
        medianTime,
        targetTime,
      )

      if (state.status === 'accepted') {
        if (qualifies || (cleanAppearance && state.cleanCumulativeSessions >= 2)) {
          state.status = 'candidate'
          state.candidateSessions = 1
          state.previousCandidateAttempts = attempts
        }
        continue
      }

      if (state.status === 'mastered') {
        const due = state.dueAt !== null && summary.startedAtEpoch >= state.dueAt
        const failedReview =
          due &&
          attempts >= 5 &&
          (errorRate > 0.02 ||
            (result.timings.length >= 15 &&
              medianTime !== null &&
              medianTime > targetTime))
        const successfulReview = due && attempts >= 5 && !failedReview
        if (failedReview) {
          state.status = 'focus'
          state.candidateSessions = 0
          state.previousCandidateAttempts = 0
          state.cleanCumulativeAttempts = 0
          state.cleanCumulativeTimings = 0
          state.cleanCumulativeSessions = 0
          state.reviewIntervalIndex = 0
          state.dueAt = null
          state.consecutiveDemotions = 0
          continue
        }
        if (successfulReview) {
          state.reviewIntervalIndex = Math.min(
            state.reviewIntervalIndex + 1,
            REVIEW_INTERVALS.length - 1,
          )
          state.dueAt =
            summary.startedAtEpoch +
            REVIEW_INTERVALS[state.reviewIntervalIndex]! * DAY_MS
        }

        const demotionSignal =
          (attempts >= 20 && errorRate > 0.04) ||
          (result.timings.length >= 15 &&
            medianTime !== null &&
            medianTime > targetTime * 1.1)
        state.consecutiveDemotions = demotionSignal
          ? state.consecutiveDemotions + 1
          : 0
        if (state.consecutiveDemotions >= 2) {
          state.status = 'focus'
          state.candidateSessions = 0
          state.previousCandidateAttempts = 0
          state.cleanCumulativeAttempts = 0
          state.cleanCumulativeTimings = 0
          state.cleanCumulativeSessions = 0
          state.reviewIntervalIndex = 0
          state.dueAt = null
          state.consecutiveDemotions = 0
        }
      } else {
        if (cleanAppearance) {
          state.cleanCumulativeAttempts += attempts
          state.cleanCumulativeTimings += result.timings.length
          state.cleanCumulativeSessions += 1
        } else if (errorRate > 0.03 || (medianTime !== null && medianTime > targetTime * 1.15)) {
          state.cleanCumulativeAttempts = 0
          state.cleanCumulativeTimings = 0
          state.cleanCumulativeSessions = 0
        }

        state.candidateSessions = qualifies
          ? state.candidateSessions + 1
          : 0
        const promotedStandard =
          qualifies &&
          state.candidateSessions >= 2 &&
          state.previousCandidateAttempts + attempts >= 40
        const promotedCumulativeRare =
          !qualifies &&
          cleanAppearance &&
          state.cleanCumulativeSessions >= 3 &&
          state.cleanCumulativeAttempts >= 30 &&
          (state.cleanCumulativeTimings >= 15 || result.timings.length === 0)

        if (promotedStandard || promotedCumulativeRare) {
          state.status = 'mastered'
          state.reviewIntervalIndex = 0
          state.dueAt = summary.startedAtEpoch + DAY_MS
          state.consecutiveDemotions = 0
        }
        state.previousCandidateAttempts = qualifies ? attempts : 0
        if (state.status !== 'mastered') {
          state.status = qualifies ? 'candidate' : 'focus'
        }
      }
    }

    for (const focus of plan?.focus ?? []) {
      const state = getState(states, focus.key)
      if (state.status === 'mastered' || state.status === 'accepted') continue
      // A key with near-zero weakness score is already performing at target:
      // never count healthy sessions toward `acceptedLimitations`.
      if (focus.score <= 0.02) {
        state.bestFocusScore = focus.score
        state.sessionsSinceFocusImprovement = 0
        continue
      }
      if (state.bestFocusScore === null || focus.score < state.bestFocusScore) {
        state.bestFocusScore = focus.score
        state.sessionsSinceFocusImprovement = 0
      } else {
        state.sessionsSinceFocusImprovement += 1
      }
      if (state.sessionsSinceFocusImprovement >= 6) {
        state.status = 'accepted'
      }
    }
  }

  const keys: KeyLearningState[] = [...states.values()]
    .map((state) => {
      const retrievability = computeRetrievability(
        state.lastSeenAt,
        now,
        state.stabilityDays,
      )
      return {
        key: state.key,
        status: state.status,
        candidateSessions: state.candidateSessions,
        reviewIntervalDays:
          state.status === 'mastered'
            ? REVIEW_INTERVALS[state.reviewIntervalIndex]!
            : null,
        dueAt: state.dueAt,
        sessionsSinceFocusImprovement: state.sessionsSinceFocusImprovement,
        stabilityDays: Number(state.stabilityDays.toFixed(2)),
        retrievability: Number(retrievability.toFixed(3)),
      }
    })
    .sort((a, b) => compareKeys(a.key, b.key))
  const lastPlan = [...sessions].reverse().find((entry) => entry.plan !== null)
    ?.plan
  const eligibleFocus = new Set(
    keys
      .filter((state) => state.status === 'focus' || state.status === 'candidate')
      .map((state) => state.key),
  )

  return {
    profileId,
    keys,
    focusKeys: (lastPlan?.focus ?? [])
      .map(({ key }) => key)
      .filter((key) => eligibleFocus.has(key)),
      reviewKeys: keys
      .filter(
        (state) =>
          state.status === 'mastered' &&
          ((state.dueAt !== null && state.dueAt <= now) ||
            (state.retrievability !== undefined && state.retrievability < 0.88)),
      )
      .sort((a, b) => {
        const ra = a.retrievability ?? 1
        const rb = b.retrievability ?? 1
        if (a.dueAt !== b.dueAt) return (a.dueAt ?? 0) - (b.dueAt ?? 0)
        if (ra !== rb) return ra - rb
        return compareKeys(a.key, b.key)
      })
      .map(({ key }) => key),
    acceptedLimitations: keys
      .filter((state) => state.status === 'accepted')
      .map(({ key }) => key),
  }
}

function collectPerformance(
  summary: SessionSummary,
): Map<string, KeyPerformance> {
  const units = Array.from(summary.target)
  const reached = Math.max(0, Math.min(summary.reachedUnits, units.length))
  const performance = new Map<string, KeyPerformance>()
  const get = (key: string): KeyPerformance => {
    let result = performance.get(key)
    if (result === undefined) {
      result = { occurrences: 0, errors: 0, timings: [] }
      performance.set(key, result)
    }
    return result
  }

  for (let position = 0; position < reached; position += 1) {
    const key = units[position]
    if (key !== undefined) get(key).occurrences += 1
  }
  for (const error of summary.errors) {
    if (error.position < 0 || error.position >= reached) continue
    const key = units[error.position]
    if (key !== undefined) get(key).errors += 1
  }
  for (const sample of summary.samples) {
    if (sample.to < 0 || sample.to >= reached) continue
    const key = units[sample.to]
    if (key !== undefined) get(key).timings.push(sample.ms)
  }
  return performance
}

function getState(
  states: Map<string, MutableKeyState>,
  key: string,
): MutableKeyState {
  let state = states.get(key)
  if (state === undefined) {
    state = {
      key,
      status: 'focus',
      candidateSessions: 0,
      previousCandidateAttempts: 0,
      cleanCumulativeAttempts: 0,
      cleanCumulativeTimings: 0,
      cleanCumulativeSessions: 0,
      reviewIntervalIndex: 0,
      dueAt: null,
      consecutiveDemotions: 0,
      sessionsSinceFocusImprovement: 0,
      bestFocusScore: null,
      stabilityDays: 0.75,
      difficulty: 5,
      lastSeenAt: null,
    }
    states.set(key, state)
  }
  return state
}

/**
 * FSRS-inspired continuous motor memory update.
 * Scales stability update by sample confidence `min(1, attempts / 15)` so
 * even 4-attempt exposures inform retrievability without wild swings.
 */
function updateFsrsMemory(
  state: MutableKeyState,
  epoch: number,
  attempts: number,
  errorRate: number,
  medianTime: number | null,
  targetTime: number,
): void {
  const confidence = Math.min(1, attempts / 15)
  const r = computeRetrievability(state.lastSeenAt, epoch, state.stabilityDays)
  const speedRatio =
    medianTime !== null && targetTime > 0 ? medianTime / targetTime : 1
  const clean = errorRate <= 0.02 && speedRatio <= 1.05
  const lapse = errorRate > 0.05 || speedRatio > 1.25

  if (lapse) {
    state.difficulty = Math.min(10, state.difficulty + 0.8 * confidence)
    const decayed = Math.max(0.4, state.stabilityDays * 0.45)
    state.stabilityDays =
      state.stabilityDays * (1 - confidence) + decayed * confidence
  } else if (clean) {
    state.difficulty = Math.max(1, state.difficulty - 0.35 * confidence)
    const growth =
      1 +
      (2.1 - 0.14 * state.difficulty) *
        Math.pow(state.stabilityDays, -0.22) *
        (1.35 - 0.35 * r)
    const grown = Math.min(180, state.stabilityDays * growth)
    state.stabilityDays =
      state.stabilityDays * (1 - confidence) + grown * confidence
  }
  state.lastSeenAt = epoch
}

export function computeRetrievability(
  lastSeenAt: number | null,
  now: number,
  stabilityDays: number,
): number {
  if (lastSeenAt === null || stabilityDays <= 0) return 0
  const elapsedDays = Math.max(0, (now - lastSeenAt) / DAY_MS)
  return 1 / (1 + elapsedDays / (9 * stabilityDays))
}

function median(values: readonly number[]): number | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  const lower = sorted[middle - 1]
  const upper = sorted[middle]
  if (sorted.length % 2 === 1) return upper ?? null
  return lower === undefined || upper === undefined
    ? null
    : (lower + upper) / 2
}

function compareKeys(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

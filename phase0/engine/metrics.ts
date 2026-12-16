import type { SessionState } from './types'

export interface SessionMetrics {
  targetUnits: number
  firstAttemptCorrect: number
  errors: number
  corrections: number
  idleDeletes: number
  blocked: number
  wallMs: number
  activeMs: number
  netWPM: number
  rawWPM: number
  firstPassWPM: number
  fluencyWPM: number
  motorWPM: number
  firstPassAccuracy: number
  keystrokeAccuracy: number
  errorRate: number
  backspacesPer100: number
  blockedPer100: number
  idleDeletesPer100: number
  repairLatencyMedianMs: number | null
  repairLatencyP90Ms: number | null
  errorTimeShare: number
}

export function computeSessionMetrics(state: SessionState): SessionMetrics {
  const targetUnits = state.target.length
  const firstAttemptCorrect = state.firstAttempts.filter(
    (attempt) => attempt === 'correct',
  ).length
  const errors = state.errors.length
  const corrections = state.corrections.length
  const idleDeletes = state.idleDeletes.length
  const blocked = state.blocked.length

  const wallMs =
    state.startedAt !== null && state.endedAt !== null
      ? Math.max(0, state.endedAt - state.startedAt)
      : 0
  const wallMinutes = wallMs / 60_000
  const activeMinutes = state.activeMs / 60_000

  const perMinute = (units: number, minutes: number): number =>
    minutes > 0 ? units / 5 / minutes : 0

  const repairLatencies = state.errors
    .map((error) => error.repairLatencyMs)
    .filter((value): value is number => typeof value === 'number')

  const repairWindows = state.repairCompletedAt.map((completedAt, position) => {
    const firstErrorAt = state.firstErrorAtPosition[position]
    return completedAt !== null && firstErrorAt !== null
      ? completedAt - firstErrorAt
      : 0
  })

  const repairWindowTotal = repairWindows.reduce((sum, value) => sum + value, 0)

  return {
    targetUnits,
    firstAttemptCorrect,
    errors,
    corrections,
    idleDeletes,
    blocked,
    wallMs,
    activeMs: state.activeMs,
    netWPM: perMinute(targetUnits, wallMinutes),
    rawWPM: perMinute(targetUnits + errors, wallMinutes),
    firstPassWPM: perMinute(firstAttemptCorrect, wallMinutes),
    fluencyWPM: perMinute(firstAttemptCorrect, activeMinutes),
    motorWPM: perMinute(targetUnits + errors + corrections, wallMinutes),
    firstPassAccuracy: targetUnits > 0 ? firstAttemptCorrect / targetUnits : 0,
    keystrokeAccuracy:
      targetUnits + errors > 0 ? targetUnits / (targetUnits + errors) : 0,
    errorRate: targetUnits > 0 ? errors / targetUnits : 0,
    backspacesPer100:
      targetUnits > 0 ? (100 * corrections) / targetUnits : 0,
    blockedPer100: targetUnits > 0 ? (100 * blocked) / targetUnits : 0,
    idleDeletesPer100:
      targetUnits > 0 ? (100 * idleDeletes) / targetUnits : 0,
    repairLatencyMedianMs: median(repairLatencies),
    repairLatencyP90Ms: percentile(repairLatencies, 0.9),
    errorTimeShare: wallMs > 0 ? repairWindowTotal / wallMs : 0,
  }
}

export function median(values: number[]): number | null {
  if (values.length === 0) {
    return null
  }
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  if (sorted.length % 2 === 1) {
    return sorted[middle] ?? null
  }
  const lower = sorted[middle - 1]
  const upper = sorted[middle]
  return lower !== undefined && upper !== undefined ? (lower + upper) / 2 : null
}

export function percentile(values: number[], p: number): number | null {
  if (values.length === 0) {
    return null
  }
  const sorted = [...values].sort((a, b) => a - b)
  const index = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil(p * sorted.length) - 1),
  )
  return sorted[index] ?? null
}

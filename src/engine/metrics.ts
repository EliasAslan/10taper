import type { Hesitation, SessionMetrics, SessionState, TimingSample } from './types'

/**
 * Session metrics. Formulas are owned by `docs/TRAINING_ENGINE.md` §4.
 * Percentages are fractions in `[0, 1]`; WPM values use the five-character
 * word convention.
 */
/**
 * Live net WPM uses the same wall-clock basis as the completed-session metric.
 * While running, `now` is the current monotonic timestamp. While paused, the
 * clock stops at pauseStartedAt (or the last input timestamp for an inter-block
 * transition). A pending incorrect character is not counted as completed text.
 */
export function computeLiveNetWpm(
  state: SessionState,
  now: number,
  running: boolean,
): number {
  if (state.startedAt === null) return 0
  const end = state.phase === 'finished'
    ? (state.endedAt ?? state.lastEventAt ?? state.startedAt)
    : running
      ? Math.max(state.startedAt, now)
      : (state.timing.pauseStartedAt ?? state.lastEventAt ?? state.startedAt)
  const elapsedMs = Math.max(0, end - state.startedAt)
  const completedPauseMs = state.events.reduce(
    (total, event) => total + (event.kind === 'pause' ? event.durationMs : 0),
    0,
  )
  const wallMs = Math.max(0, elapsedMs - completedPauseMs)
  const correctUnits = Math.max(
    0,
    state.position - (state.phase === 'error' ? 1 : 0),
  )
  return wallMs > 0 ? (correctUnits * 60_000) / (5 * wallMs) : 0
}

export function computeSessionMetrics(state: SessionState): SessionMetrics {
  const targetUnits = state.target.length
  const firstAttemptCorrect = state.firstAttempts.filter(
    (attempt) => attempt === 'correct',
  ).length

  let errors = 0
  let corrections = 0
  let blocked = 0
  let idleDeletes = 0
  let pauses = 0

  for (const event of state.events) {
    switch (event.kind) {
      case 'insertWrong':
        errors += 1
        break
      case 'correctBackspace':
        corrections += 1
        break
      case 'blockedInput':
        blocked += 1
        break
      case 'idleDelete':
        idleDeletes += 1
        break
      case 'pause':
        pauses += 1
        break
      default:
        break
    }
  }

  const start = state.startedAt ?? 0
  const end = state.endedAt ?? state.lastEventAt ?? start
  const elapsedMs = Math.max(0, end - start)
  const pausedMs = state.events.reduce(
    (total, event) => total + (event.kind === 'pause' ? event.durationMs : 0),
    0,
  )
  const wallMs = Math.max(0, elapsedMs - pausedMs)
  const wallMinutes = wallMs / 60_000
  const activeMinutes = state.activeMs / 60_000

  const perMinute = (units: number, minutes: number): number =>
    minutes > 0 ? units / 5 / minutes : 0

  const repairLatencies = state.events
    .filter(
      (event) =>
        event.kind === 'insertWrong' && event.repairLatencyMs !== undefined,
    )
    .map((event) => (event as { repairLatencyMs: number }).repairLatencyMs)

  let errorWindowMs = 0
  for (let position = 0; position < targetUnits; position += 1) {
    const firstErrorAt = state.firstErrorAtPosition[position]
    const repairedAt = state.repairCompletedAt[position]
    if (firstErrorAt !== null && firstErrorAt !== undefined && repairedAt !== null && repairedAt !== undefined) {
      errorWindowMs += Math.max(0, repairedAt - firstErrorAt)
    }
  }

  const completed =
    state.phase === 'finished' && state.position === targetUnits
  const evaluatedUnits = completed ? targetUnits : state.position
  const committedCorrectUnits = completed
    ? targetUnits
    : Math.max(0, state.position - (state.phase === 'error' ? 1 : 0))

  return {
    completed,
    targetUnits,
    reachedUnits: state.position,
    firstAttemptCorrect,
    errors,
    corrections,
    blocked,
    idleDeletes,
    hesitations: state.hesitations.length,
    pauses,
    wallMs,
    activeMs: state.activeMs,
    netWPM: perMinute(committedCorrectUnits, wallMinutes),
    rawWPM: perMinute(committedCorrectUnits + errors, wallMinutes),
    firstPassWPM: perMinute(firstAttemptCorrect, wallMinutes),
    fluencyWPM: perMinute(firstAttemptCorrect, activeMinutes),
    motorWPM: perMinute(committedCorrectUnits + errors + corrections, wallMinutes),
    firstPassAccuracy:
      evaluatedUnits > 0 ? firstAttemptCorrect / evaluatedUnits : 0,
    keystrokeAccuracy:
      committedCorrectUnits + errors > 0
        ? committedCorrectUnits / (committedCorrectUnits + errors)
        : 0,
    errorRate: evaluatedUnits > 0 ? errors / evaluatedUnits : 0,
    backspacesPer100:
      evaluatedUnits > 0 ? (100 * corrections) / evaluatedUnits : 0,
    blockedPer100: evaluatedUnits > 0 ? (100 * blocked) / evaluatedUnits : 0,
    idleDeletesPer100:
      evaluatedUnits > 0 ? (100 * idleDeletes) / evaluatedUnits : 0,
    repairLatencyMedianMs: median(repairLatencies),
    repairLatencyP90Ms: percentile(repairLatencies, 0.9),
    errorTimeShare: wallMs > 0 ? errorWindowMs / wallMs : 0,
  }
}

export interface RhythmTelemetry {
  /** Estimated WPM during fluent motor bursts (excluding hesitations). */
  potentialWPM: number | null
  /** 0..1 metronomic stability score derived from 1 - IQR / median. */
  rhythmConsistency: number | null
  /** Average number of consecutive fluent characters typed between hesitations. */
  meanBurstLength: number | null
  /** Count of intervals flagged as hesitations (> 1.6x median or > 1000ms). */
  hesitationCount: number
  /** Recent sample intervals with burst classification for post-session strips. */
  intervals: ReadonlyArray<{ ms: number; isHesitation: boolean }>
}

/**
 * Decomposes timing samples into fluent motor bursts vs hesitations.
 * Works on both live sessions and historical stored SessionSummary records.
 */
export function computeRhythmTelemetry(
  samples: readonly TimingSample[],
  hesitations: readonly Hesitation[] = [],
): RhythmTelemetry {
  if (samples.length < 5) {
    return {
      potentialWPM: null,
      rhythmConsistency: null,
      meanBurstLength: null,
      hesitationCount: hesitations.filter((h) => h.reason === 'tooSlow').length,
      intervals: samples.map((s) => ({ ms: s.ms, isHesitation: false })),
    }
  }

  const times = samples.map((s) => s.ms)
  const med = median(times) ?? 200
  const p25 = percentile(times, 0.25) ?? med
  const p75 = percentile(times, 0.75) ?? med
  const iqr = Math.max(0, p75 - p25)
  const consistency = med > 0 ? Math.max(0, Math.min(1, 1 - iqr / med)) : null

  const burstThreshold = Math.max(med * 1.6, med + 90)
  const slowPositionSet = new Set(
    hesitations.filter((h) => h.reason === 'tooSlow').map((h) => h.position),
  )

  const fluentMs: number[] = []
  const burstLengths: number[] = []
  const intervals: Array<{ ms: number; isHesitation: boolean }> = []
  let currentBurst = 1
  let hesitationCount = slowPositionSet.size

  for (let i = 0; i < samples.length; i += 1) {
    const sample = samples[i]
    if (sample === undefined) continue
    const prev = i > 0 ? samples[i - 1] : undefined
    const brokenChain = prev !== undefined && sample.from !== prev.to
    const isSlowSample = sample.ms > burstThreshold

    if (brokenChain) {
      burstLengths.push(currentBurst)
      currentBurst = 1
    }

    if (isSlowSample) {
      if (!slowPositionSet.has(sample.to)) {
        hesitationCount += 1
      }
      intervals.push({ ms: sample.ms, isHesitation: true })
      burstLengths.push(currentBurst)
      currentBurst = 1
    } else {
      fluentMs.push(sample.ms)
      intervals.push({ ms: sample.ms, isHesitation: false })
      currentBurst += 1
    }
  }
  burstLengths.push(currentBurst)

  const fluentMeanMs = mean(fluentMs)
  const potentialWPM =
    fluentMeanMs !== null && fluentMeanMs > 0
      ? 60_000 / (5 * fluentMeanMs)
      : null
  const meanBurstLength = mean(burstLengths)

  return {
    potentialWPM,
    rhythmConsistency: consistency,
    meanBurstLength,
    hesitationCount,
    intervals,
  }
}

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  if (sorted.length % 2 === 1) return sorted[middle] ?? null
  const lower = sorted[middle - 1]
  const upper = sorted[middle]
  return lower !== undefined && upper !== undefined ? (lower + upper) / 2 : null
}

export function percentile(
  values: readonly number[],
  p: number,
): number | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const clamped = Math.min(1, Math.max(0, p))
  const index = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil(clamped * sorted.length) - 1),
  )
  return sorted[index] ?? null
}

export function mean(values: readonly number[]): number | null {
  if (values.length === 0) return null
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

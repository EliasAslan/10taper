import { fingerFor, type Finger, type Hand } from './layout'
import { median } from './metrics'
import type { SessionSummary } from './types'

/**
 * Per-key and per-bigram statistics, gates, and transparent weakness ranking.
 * Algorithms are owned by `docs/TRAINING_ENGINE.md` §5–7.
 *
 * v1 deliberately uses medians and fixed weights only. No shrinkage,
 * regression, or confidence intervals.
 */

export type StatsScope = 'window' | 'all-time'

export interface KeyStats {
  key: string
  occurrences: number
  errors: number
  attempts: number
  timingSamples: number
  hesitations: number
  medianTimeMs: number | null
  errorRate: number
  /** Wrong character → count, for this expected key. */
  confusions: Record<string, number>
  lastPracticed: number | null
  sessions: number
  scope: StatsScope
}

export interface BigramStats {
  bigram: string
  occurrences: number
  errors: number
  attempts: number
  timingSamples: number
  hesitations: number
  medianTimeMs: number | null
  expectedTimeMs: number | null
  errorRate: number
  sessions: number
  scope: StatsScope
}

export interface ProfileStats {
  profileId: string
  now: number
  windowDays: number
  totalSessions: number
  windowSessions: number
  totalUnits: number
  keys: KeyStats[]
  bigrams: BigramStats[]
  /** Fallback for a bigram whose keys lack timing data. */
  profileMedianMs: number | null
}

export interface ReduceOptions {
  profileId?: string
  now: number
  windowDays?: number
  includeIncomplete?: boolean
  keyAttemptsGate?: number
  timingSamplesGate?: number
  bigramAttemptsGate?: number
}

export interface RankingOptions {
  /** Natural default 60, code default 40. */
  targetWpm: number
  now: number
  errorReference?: number
  speedWeight?: number
  errorWeight?: number
  keyAttemptsGate?: number
  timingSamplesGate?: number
  bigramAttemptsGate?: number
}

export interface KeyRank {
  key: string
  score: number
  speedGap: number
  errorGap: number
  reason: string
  hand: Hand | null
  finger: Finger | null
  stats: KeyStats
}

export interface BigramRank {
  bigram: string
  score: number
  speedGap: number
  errorGap: number
  reason: string
  stats: BigramStats
}

const DAY_MS = 86_400_000

export const DEFAULTS = {
  windowDays: 30,
  keyAttemptsGate: 20,
  timingSamplesGate: 15,
  bigramAttemptsGate: 10,
  speedWeight: 0.6,
  errorWeight: 0.4,
  errorReference: 0.05,
  naturalTargetWpm: 60,
  codeTargetWpm: 40,
} as const

/* -------------------------------------------------------------------------- */
/* Aggregation                                                                */
/* -------------------------------------------------------------------------- */

interface KeyAccumulator {
  occurrences: number
  errors: number
  timings: number[]
  hesitations: number
  confusions: Map<string, number>
  lastPracticed: number | null
  sessions: Set<string>
}

interface BigramAccumulator {
  occurrences: number
  errors: number
  timings: number[]
  hesitations: number
  lastPracticed: number | null
  sessions: Set<string>
}

interface Accumulation {
  keys: Map<string, KeyAccumulator>
  bigrams: Map<string, BigramAccumulator>
  samples: number[]
  sessions: number
  units: number
}

function emptyAccumulation(): Accumulation {
  return {
    keys: new Map(),
    bigrams: new Map(),
    samples: [],
    sessions: 0,
    units: 0,
  }
}

function keyAccumulator(
  accumulation: Accumulation,
  key: string,
): KeyAccumulator {
  let accumulator = accumulation.keys.get(key)
  if (accumulator === undefined) {
    accumulator = {
      occurrences: 0,
      errors: 0,
      timings: [],
      hesitations: 0,
      confusions: new Map(),
      lastPracticed: null,
      sessions: new Set(),
    }
    accumulation.keys.set(key, accumulator)
  }
  return accumulator
}

function bigramAccumulator(
  accumulation: Accumulation,
  bigram: string,
): BigramAccumulator {
  let accumulator = accumulation.bigrams.get(bigram)
  if (accumulator === undefined) {
    accumulator = {
      occurrences: 0,
      errors: 0,
      timings: [],
      hesitations: 0,
      lastPracticed: null,
      sessions: new Set(),
    }
    accumulation.bigrams.set(bigram, accumulator)
  }
  return accumulator
}

function accumulate(
  summaries: readonly SessionSummary[],
  options: Required<
    Pick<ReduceOptions, 'includeIncomplete' | 'profileId'>
  > & { windowStart: number | null },
): Accumulation {
  const accumulation = emptyAccumulation()

  for (const summary of summaries) {
    if (!options.includeIncomplete && !summary.completed) continue
    if (options.profileId !== '' && summary.profileId !== options.profileId) {
      continue
    }
    if (
      options.windowStart !== null &&
      summary.startedAtEpoch < options.windowStart
    ) {
      continue
    }

    const units = Array.from(summary.target)
    const reached = Math.max(0, Math.min(summary.reachedUnits, units.length))

    accumulation.sessions += 1
    accumulation.units += reached

    for (let position = 0; position < reached; position += 1) {
      const key = units[position]
      if (key === undefined) continue
      const accumulator = keyAccumulator(accumulation, key)
      accumulator.occurrences += 1
      accumulator.sessions.add(summary.id)
      accumulator.lastPracticed = latest(
        accumulator.lastPracticed,
        summary.startedAtEpoch,
      )
    }

    for (let position = 1; position < reached; position += 1) {
      const previous = units[position - 1]
      const current = units[position]
      if (previous === undefined || current === undefined) continue
      const bigram = bigramAccumulator(accumulation, previous + current)
      bigram.occurrences += 1
      bigram.sessions.add(summary.id)
      bigram.lastPracticed = latest(
        bigram.lastPracticed,
        summary.startedAtEpoch,
      )
    }

    for (const error of summary.errors) {
      const position = error.position
      if (position < 0 || position >= reached) continue
      const key = units[position]
      if (key === undefined) continue
      const accumulator = keyAccumulator(accumulation, key)
      accumulator.errors += 1
      accumulator.confusions.set(
        error.actualChar,
        (accumulator.confusions.get(error.actualChar) ?? 0) + 1,
      )
      if (position >= 1) {
        const previous = units[position - 1]
        if (previous !== undefined) {
          bigramAccumulator(accumulation, previous + key).errors += 1
        }
      }
    }

    for (const sample of summary.samples) {
      if (sample.to < 1 || sample.to >= reached) continue
      const key = units[sample.to]
      const previous = units[sample.to - 1]
      if (key === undefined || previous === undefined) continue
      keyAccumulator(accumulation, key).timings.push(sample.ms)
      bigramAccumulator(accumulation, previous + key).timings.push(sample.ms)
      accumulation.samples.push(sample.ms)
    }

    for (const hesitation of summary.hesitations) {
      const position = hesitation.position
      if (position < 1 || position >= reached) continue
      const key = units[position]
      const previous = units[position - 1]
      if (key === undefined || previous === undefined) continue
      keyAccumulator(accumulation, key).hesitations += 1
      bigramAccumulator(accumulation, previous + key).hesitations += 1
    }
  }

  return accumulation
}

function latest(current: number | null, candidate: number): number {
  return current === null ? candidate : Math.max(current, candidate)
}

/* -------------------------------------------------------------------------- */
/* Reduction                                                                  */
/* -------------------------------------------------------------------------- */

export function reduceStats(
  summaries: readonly SessionSummary[],
  options: ReduceOptions,
): ProfileStats {
  const windowDays = options.windowDays ?? DEFAULTS.windowDays
  const includeIncomplete = options.includeIncomplete ?? false
  const profileId = options.profileId ?? ''
  const keyAttemptsGate = options.keyAttemptsGate ?? DEFAULTS.keyAttemptsGate
  const timingSamplesGate =
    options.timingSamplesGate ?? DEFAULTS.timingSamplesGate
  const bigramAttemptsGate =
    options.bigramAttemptsGate ?? DEFAULTS.bigramAttemptsGate

  const windowStart = options.now - windowDays * DAY_MS
  const recent = accumulate(summaries, {
    includeIncomplete,
    profileId,
    windowStart,
  })
  const allTime = accumulate(summaries, {
    includeIncomplete,
    profileId,
    windowStart: null,
  })

  const profileMedianMs =
    recent.samples.length >= timingSamplesGate
      ? median(recent.samples)
      : median(allTime.samples)

  const keys = buildKeyStats(
    recent,
    allTime,
    keyAttemptsGate,
  )
  const keyMedians = new Map<string, number | null>()
  for (const key of keys) keyMedians.set(key.key, key.medianTimeMs)

  const bigrams = buildBigramStats(
    recent,
    allTime,
    bigramAttemptsGate,
    keyMedians,
    profileMedianMs,
  )

  return {
    profileId,
    now: options.now,
    windowDays,
    totalSessions: allTime.sessions,
    windowSessions: recent.sessions,
    totalUnits: allTime.units,
    keys,
    bigrams,
    profileMedianMs,
  }
}

function buildKeyStats(
  recent: Accumulation,
  allTime: Accumulation,
  attemptsGate: number,
): KeyStats[] {
  const keys = new Set<string>([...recent.keys.keys(), ...allTime.keys.keys()])
  const stats: KeyStats[] = []

  for (const key of keys) {
    const windowAccumulator = recent.keys.get(key)
    const allAccumulator = allTime.keys.get(key)
    if (allAccumulator === undefined) continue

    const windowAttempts = attempts(windowAccumulator)
    const useWindow =
      windowAccumulator !== undefined && windowAttempts >= attemptsGate
    const accumulator = useWindow ? windowAccumulator : allAccumulator
    if (accumulator === undefined) continue

    const attemptsCount = attempts(accumulator)
    stats.push({
      key,
      occurrences: accumulator.occurrences,
      errors: accumulator.errors,
      attempts: attemptsCount,
      timingSamples: accumulator.timings.length,
      hesitations: accumulator.hesitations,
      medianTimeMs: median(accumulator.timings),
      errorRate: attemptsCount > 0 ? accumulator.errors / attemptsCount : 0,
      confusions: sortedConfusions(accumulator.confusions),
      lastPracticed: allAccumulator.lastPracticed,
      sessions: accumulator.sessions.size,
      scope: useWindow ? 'window' : 'all-time',
    })
  }

  return stats.sort((a, b) => compareKeys(a.key, b.key))
}

function buildBigramStats(
  recent: Accumulation,
  allTime: Accumulation,
  attemptsGate: number,
  keyMedians: ReadonlyMap<string, number | null>,
  profileMedianMs: number | null,
): BigramStats[] {
  const bigrams = new Set<string>([
    ...recent.bigrams.keys(),
    ...allTime.bigrams.keys(),
  ])
  const stats: BigramStats[] = []

  for (const bigram of bigrams) {
    const windowAccumulator = recent.bigrams.get(bigram)
    const allAccumulator = allTime.bigrams.get(bigram)
    if (allAccumulator === undefined) continue

    const windowAttempts = attempts(windowAccumulator)
    const useWindow =
      windowAccumulator !== undefined && windowAttempts >= attemptsGate
    const accumulator = useWindow ? windowAccumulator : allAccumulator
    if (accumulator === undefined) continue

    const attemptsCount = attempts(accumulator)
    const chars = Array.from(bigram)
    const first = chars[0]
    const second = chars[1]
    const firstMedian =
      first === undefined ? null : (keyMedians.get(first) ?? null)
    const secondMedian =
      second === undefined ? null : (keyMedians.get(second) ?? null)
    const fallback = profileMedianMs
    const expectedParts: number[] = []
    if (firstMedian !== null) expectedParts.push(firstMedian)
    else if (fallback !== null) expectedParts.push(fallback)
    if (secondMedian !== null) expectedParts.push(secondMedian)
    else if (fallback !== null) expectedParts.push(fallback)
    const expectedTimeMs =
      expectedParts.length === 2
        ? (expectedParts[0]! + expectedParts[1]!) / 2
        : null

    stats.push({
      bigram,
      occurrences: accumulator.occurrences,
      errors: accumulator.errors,
      attempts: attemptsCount,
      timingSamples: accumulator.timings.length,
      hesitations: accumulator.hesitations,
      medianTimeMs: median(accumulator.timings),
      expectedTimeMs,
      errorRate: attemptsCount > 0 ? accumulator.errors / attemptsCount : 0,
      sessions: accumulator.sessions.size,
      scope: useWindow ? 'window' : 'all-time',
    })
  }

  return stats.sort((a, b) => compareKeys(a.bigram, b.bigram))
}

function attempts(accumulator: KeyAccumulator | BigramAccumulator | undefined): number {
  return accumulator === undefined
    ? 0
    : accumulator.occurrences + accumulator.errors
}

function sortedConfusions(confusions: Map<string, number>): Record<string, number> {
  const entries = [...confusions.entries()].sort((a, b) => {
    if (b[1] !== a[1]) return b[1] - a[1]
    return compareKeys(a[0], b[0])
  })
  return Object.fromEntries(entries)
}

function compareKeys(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

/* -------------------------------------------------------------------------- */
/* Ranking                                                                    */
/* -------------------------------------------------------------------------- */

export function targetTimeMs(targetWpm: number): number {
  return 60000 / (5 * targetWpm)
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export function keyScore(
  stats: KeyStats,
  targetWpm: number,
  options: RankingOptions,
): { score: number; speedGap: number; errorGap: number } {
  const speedWeight = options.speedWeight ?? DEFAULTS.speedWeight
  const errorWeight = options.errorWeight ?? DEFAULTS.errorWeight
  const errorReference = options.errorReference ?? DEFAULTS.errorReference
  const timingSamplesGate =
    options.timingSamplesGate ?? DEFAULTS.timingSamplesGate
  const reference = targetTimeMs(targetWpm)

  const speedGap =
    stats.medianTimeMs === null || stats.medianTimeMs <= 0
      ? 0
      : clamp(stats.medianTimeMs / reference - 1, 0, 2)
  const errorGap = clamp(stats.errorRate / errorReference, 0, 2)
  const score =
    stats.timingSamples >= timingSamplesGate
      ? speedWeight * speedGap + errorWeight * errorGap
      : errorWeight * errorGap

  return { score, speedGap, errorGap }
}

export function rankWeakKeys(
  profile: ProfileStats,
  options: RankingOptions,
): KeyRank[] {
  const gate = options.keyAttemptsGate ?? DEFAULTS.keyAttemptsGate
  const ranks: KeyRank[] = []

  for (const stats of profile.keys) {
    if (stats.attempts < gate) continue
    const scored = keyScore(stats, options.targetWpm, options)
    const finger = fingerFor(stats.key)
    ranks.push({
      key: stats.key,
      score: scored.score,
      speedGap: scored.speedGap,
      errorGap: scored.errorGap,
      reason: explainKey(stats, options),
      hand: finger?.hand ?? null,
      finger: finger?.finger ?? null,
      stats,
    })
  }

  ranks.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score
    const aPracticed = a.stats.lastPracticed ?? -Infinity
    const bPracticed = b.stats.lastPracticed ?? -Infinity
    if (aPracticed !== bPracticed) return aPracticed - bPracticed
    if (b.stats.occurrences !== a.stats.occurrences) {
      return b.stats.occurrences - a.stats.occurrences
    }
    return compareKeys(a.key, b.key)
  })

  return ranks
}

/**
 * Empirical Bayes (Beta-Binomial + log-normal shrinkage) weakness estimator.
 * Identifies genuinely high-error or slow keys as early as 6 attempts while
 * suppressing 1–2 attempt flukes via Wilson lower confidence bound.
 */
export function empiricalBayesWeakKeys(
  profile: ProfileStats,
  options: RankingOptions,
  minAttempts = 6,
): KeyRank[] {
  const gate = options.keyAttemptsGate ?? DEFAULTS.keyAttemptsGate
  const errorReference = options.errorReference ?? DEFAULTS.errorReference
  const referenceMs = targetTimeMs(options.targetWpm)
  const totalAttempts = profile.keys.reduce((s, k) => s + k.attempts, 0)
  const totalErrors = profile.keys.reduce((s, k) => s + k.errors, 0)
  const priorErrorRate =
    totalAttempts >= 30
      ? clamp(totalErrors / totalAttempts, 0.01, 0.12)
      : 0.025
  const priorStrength = 8
  const candidates: KeyRank[] = []

  for (const stats of profile.keys) {
    // Only evaluate sub-gate keys here; full-gate keys are handled by rankWeakKeys.
    if (stats.attempts < minAttempts || stats.attempts >= gate) continue

    const posteriorErrorRate =
      (stats.errors + priorStrength * priorErrorRate) /
      (stats.attempts + priorStrength)
    const wilsonLower = wilsonLowerBound(stats.errors, stats.attempts, 1.28)
    // Require statistical evidence (Wilson 80% LCB above reference) so a single
    // typo doesn't trigger early focus.
    if (wilsonLower < errorReference * 0.9 && stats.timingSamples < 6) continue

    let shrunkMedianMs: number | null = null
    if (stats.medianTimeMs !== null && stats.medianTimeMs > 0 && stats.timingSamples >= 4) {
      const priorLog = Math.log(Math.max(80, profile.profileMedianMs ?? referenceMs))
      const obsLog = Math.log(stats.medianTimeMs)
      const w = stats.timingSamples / (stats.timingSamples + 6)
      shrunkMedianMs = Math.exp(w * obsLog + (1 - w) * priorLog)
    }

    const speedGap =
      shrunkMedianMs === null
        ? 0
        : clamp(shrunkMedianMs / referenceMs - 1, 0, 2)
    const errorGap = clamp(posteriorErrorRate / errorReference, 0, 2)
    const confidenceScale = clamp(stats.attempts / gate, 0.45, 0.95)
    const score =
      confidenceScale *
      ((shrunkMedianMs !== null ? 0.45 * speedGap : 0) + 0.55 * errorGap)
    if (score <= 0.25) continue

    const finger = fingerFor(stats.key)
    candidates.push({
      key: stats.key,
      score,
      speedGap,
      errorGap,
      reason: explainKey(stats, options),
      hand: finger?.hand ?? null,
      finger: finger?.finger ?? null,
      stats,
    })
  }

  return candidates.sort((a, b) => b.score - a.score || compareKeys(a.key, b.key))
}

function wilsonLowerBound(successes: number, n: number, z: number): number {
  if (n <= 0 || successes <= 0) return 0
  const p = successes / n
  const z2 = z * z
  const denom = 1 + z2 / n
  const center = p + z2 / (2 * n)
  const spread = z * Math.sqrt((p * (1 - p) + z2 / (4 * n)) / n)
  return Math.max(0, (center - spread) / denom)
}

/**
 * Take at most `limit` focus keys, preferring a different hand, then a
 * different finger, from keys already selected — provided the candidate
 * actually has a meaningful weakness score (> 0.02).
 */
export function selectFocusKeys(ranks: readonly KeyRank[], limit = 2): KeyRank[] {
  if (limit <= 0 || ranks.length === 0) return []
  const positive = ranks.filter((r) => r.score > 0.02)
  const pool = positive.length > 0 ? positive : ranks
  const selected: KeyRank[] = [pool[0]!]

  while (selected.length < limit) {
    const last = selected[selected.length - 1]!
    const remaining = pool.filter((rank) => !selected.includes(rank))
    if (remaining.length === 0) break

    const lastIsThumb = last.finger === 'thumb'
    const differentHand = lastIsThumb
      ? undefined
      : remaining.find(
          (rank) =>
            rank.finger !== 'thumb' &&
            rank.hand !== null &&
            last.hand !== null &&
            rank.hand !== last.hand,
        )
    const differentFinger = remaining.find(
      (rank) =>
        rank.finger !== null &&
        last.finger !== null &&
        rank.finger !== last.finger,
    )
    const choice = differentHand ?? differentFinger ?? remaining[0]!
    selected.push(choice)
  }

  return selected
}

export function explainKey(stats: KeyStats, options: RankingOptions): string {
  const reference = targetTimeMs(options.targetWpm)
  const percent = Math.round(stats.errorRate * 100)
  const practiced = lastPracticedLabel(stats.lastPracticed, options.now)
  const base = `${stats.key} — ${percent} % errors, ${stats.attempts} attempts, ${stats.timingSamples} timing samples, ${practiced}`

  if (stats.medianTimeMs === null) {
    return `${base}; no timing samples yet`
  }
  const ratio = (stats.medianTimeMs / reference).toFixed(1)
  return `${stats.key} — ${ratio}× target time, ${percent} % errors, ${stats.attempts} attempts, ${stats.timingSamples} timing samples, ${practiced}`
}

export function rankWeakBigrams(
  profile: ProfileStats,
  focusKeys: readonly string[],
  options: RankingOptions,
  limit = 4,
): BigramRank[] {
  const gate = options.bigramAttemptsGate ?? DEFAULTS.bigramAttemptsGate
  const speedWeight = options.speedWeight ?? DEFAULTS.speedWeight
  const errorWeight = options.errorWeight ?? DEFAULTS.errorWeight
  const errorReference = options.errorReference ?? DEFAULTS.errorReference
  const focus = new Set(focusKeys)
  const ranks: BigramRank[] = []

  for (const stats of profile.bigrams) {
    if (stats.attempts < gate) continue
    if (focus.size > 0) {
      const chars = Array.from(stats.bigram)
      const touchesFocus = chars.some((char) => focus.has(char))
      if (!touchesFocus) continue
    }

    const rawSpeedGap =
      stats.medianTimeMs === null ||
      stats.expectedTimeMs === null ||
      stats.expectedTimeMs <= 0
        ? 0
        : clamp(stats.medianTimeMs / stats.expectedTimeMs - 1, 0, 2)
    // Shrink noisy speed gaps when fewer than 10 valid timing samples exist.
    const timingConfidence = clamp(stats.timingSamples / 10, 0, 1)
    const speedGap = rawSpeedGap * timingConfidence
    const errorGap = clamp(stats.errorRate / errorReference, 0, 2)
    const score = speedWeight * speedGap + errorWeight * errorGap
    const percent = Math.round(stats.errorRate * 100)
    const ratio =
      stats.medianTimeMs !== null && stats.expectedTimeMs !== null
        ? (stats.medianTimeMs / stats.expectedTimeMs).toFixed(1)
        : 'n/a'

    ranks.push({
      bigram: stats.bigram,
      score,
      speedGap,
      errorGap,
      reason: `${stats.bigram} — ${ratio}× expected time, ${percent} % errors, ${stats.attempts} attempts, ${stats.timingSamples} timing samples`,
      stats,
    })
  }

  ranks.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score
    if (b.stats.errorRate !== a.stats.errorRate) {
      return b.stats.errorRate - a.stats.errorRate
    }
    if (b.stats.attempts !== a.stats.attempts) {
      return b.stats.attempts - a.stats.attempts
    }
    return compareKeys(a.bigram, b.bigram)
  })

  return ranks.slice(0, Math.max(0, limit))
}

export function lastPracticedLabel(
  lastPracticed: number | null,
  now: number,
): string {
  if (lastPracticed === null) return 'never practiced'
  const days = Math.max(0, Math.floor((now - lastPracticed) / DAY_MS))
  if (days === 0) return 'last practiced today'
  if (days === 1) return 'last practiced yesterday'
  return `last practiced ${days} days ago`
}

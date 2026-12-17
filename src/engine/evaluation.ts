import type { BlockPerformance } from './blocks'
import { median, percentile } from './metrics'
import { rankWeakKeys, reduceStats } from './stats'
import type { SessionKind, SessionSummary } from './types'

/**
 * Pure baseline assessment, longitudinal hypothesis evaluation, and
 * fatigue-guardrail logic (`docs/VISION.md` §6, `docs/SPECIFICATION.md` §4.5).
 */

export const PILOT_MIN_SESSIONS = 24
export const PILOT_MIN_ADHERENCE = 0.7
export const PILOT_EXPECTED_DAYS_PER_WEEK = 5
export const PILOT_TARGET_WPM_GAIN_MIN = 10
export const PILOT_TARGET_WPM_GAIN_MAX = 15
export const FATIGUE_ACTIVE_MS_THRESHOLD = 15 * 60_000

export interface BaselineSampleSpec {
  id: string
  profileId: string
  label: string
  kind: SessionKind
  target: string
}

export interface BaselineRecord {
  profileId: string
  recordedAt: number
  sampleId: string
  sampleChars: number
  netWPM: number
  firstPassAccuracy: number
  p90IkiMs: number | null
  errorRate: number
  medianRepairLatencyMs: number | null
  weakKeyCount: number
}

export type PilotVerdict =
  | 'no-baseline'
  | 'inconclusive'
  | 'met'
  | 'on-track'
  | 'below-target'

export interface PilotEvaluation {
  profileId: string
  status: PilotVerdict
  statusLabel: string
  completedSessions: number
  minSessionsRequired: number
  activeDays: number
  expectedDays: number
  adherence: number | null
  minAdherenceRequired: number
  inconclusiveReasons: string[]
  baseline: BaselineRecord | null
  rollingWpm: number | null
  rollingAccuracy: number | null
  targetAccuracy: number
  wpmDelta: number | null
  accuracyDeltaPct: number | null
  wpmGainProgressPct: number | null
  sessionsProgressPct: number
  baselineAgeDays: number | null
  nextMilestone: string
  targetWpmGainRange: readonly [number, number]
  p90IkiMs: number | null
  p90IkiDeltaMs: number | null
  weakKeyCount: number
  weakKeyDelta: number | null
  errorRate: number | null
  errorRateDelta: number | null
  medianRepairLatencyMs: number | null
  repairLatencyDeltaMs: number | null
  accuracyGuardrailActive: boolean
}

export interface FatigueAssessment {
  shouldSuggestStop: boolean
  reason: string | null
}

/**
 * Deterministic, Swiss-German-typeable baseline samples for the 3-sample
 * protocol: Natural German, Natural English, and optional Code profile.
 */
export const BASELINE_SAMPLES: readonly BaselineSampleSpec[] = [
  {
    id: 'baseline-natural-de-v1',
    profileId: 'natural-de',
    label: 'Deutsch (Schweiz)',
    kind: 'natural',
    target:
      'Ruhiges Tippen entsteht durch klare Abläufe, saubere Fingerwege und gleichmässigen Rhythmus. Wer heute langsam und genau übt, spart morgen viel Zeit bei jeder Korrektur. Kurze, regelmässige Einheiten festigen präzise Bewegungen ohne Hektik.',
  },
  {
    id: 'baseline-natural-en-v1',
    profileId: 'natural-en',
    label: 'English',
    kind: 'natural',
    target:
      'Steady typing comes from calm rhythm, clean finger paths, and honest accuracy. Practise at a pace where each character lands cleanly before pressing faster. Short, regular sessions build reliable habits without rushing through difficult transitions.',
  },
  {
    id: 'baseline-code-java-v1',
    profileId: 'code-java',
    label: 'Java',
    kind: 'code',
    target: [
      'record MetricRow(String label, int score) {',
      '  boolean isClean() {',
      '    return score >= 98 || label.equals("ready");',
      '  }',
      '}',
      'var rows = List.of(new MetricRow("core", 99));',
      'System.out.println(rows.get(0).isClean());',
    ].join('\n'),
  },
  {
    id: 'baseline-code-js-v1',
    profileId: 'code-js',
    label: 'JavaScript',
    kind: 'code',
    target: [
      'const rows = [{ id: 1, label: "core", score: 98 }];',
      'const ready = rows',
      '  .filter((row) => row.score >= 98)',
      '  .map((row) => `${row.id}: ${row.label}`);',
      'const first = ready[0] ?? "none";',
      'console.log(first);',
    ].join('\n'),
  },
  {
    id: 'baseline-code-ts-v1',
    profileId: 'code-ts',
    label: 'TypeScript',
    kind: 'code',
    target: [
      'type CheckResult<T> =',
      '  | { ok: true; value: T }',
      '  | { ok: false; error: string };',
      'function formatCheck(result: CheckResult<number>): string {',
      '  if (!result.ok) return result.error;',
      '  return `${result.value}: ok`;',
      '}',
    ].join('\n'),
  },
  {
    id: 'baseline-code-html-css-v1',
    profileId: 'code-html-css',
    label: 'HTML/CSS',
    kind: 'code',
    target: [
      '<section class="panel" aria-label="Summary">',
      '  <h2>Steady pace</h2>',
      '  <p>Clean rhythm first.</p>',
      '</section>',
      '.panel {',
      '  display: grid;',
      '  gap: 12px;',
      '  max-width: 720px;',
      '}',
    ].join('\n'),
  },
]

export function baselineSampleForProfile(
  profileId: string,
): BaselineSampleSpec | null {
  return BASELINE_SAMPLES.find((sample) => sample.profileId === profileId) ?? null
}

/**
 * Extracts a baseline record from a completed baseline sample summary.
 */
export function buildBaselineRecord(input: {
  profileId: string
  sampleId: string
  summary: SessionSummary
  recordedAt: number
}): BaselineRecord {
  const { summary } = input
  const ikis = summary.samples.map((sample) => sample.ms)
  const p90IkiMs = percentile(ikis, 0.9)
  const sampleChars = Math.max(1, summary.reachedUnits)
  const errorRate = summary.metrics.errors / sampleChars
  const distinctErrorKeys = new Set(summary.errors.map((e) => e.expectedChar))

  return {
    profileId: input.profileId,
    recordedAt: input.recordedAt,
    sampleId: input.sampleId,
    sampleChars,
    netWPM: summary.metrics.netWPM,
    firstPassAccuracy: summary.metrics.firstPassAccuracy,
    p90IkiMs,
    errorRate,
    medianRepairLatencyMs: summary.metrics.repairLatencyMedianMs,
    weakKeyCount: distinctErrorKeys.size,
  }
}

/**
 * Evaluates longitudinal training progress against the Vision §6 hypothesis:
 * +10–15 WPM rolling 7-session median net WPM vs baseline while holding
 * >=98% natural (>=99% code) first-pass accuracy, reporting Inconclusive
 * honestly whenever <24 sessions or <70% adherence.
 */
export function evaluatePilotProgress(input: {
  profileId: string
  kind: SessionKind
  targetWpm: number
  baseline: BaselineRecord | null
  summaries: readonly SessionSummary[]
  now: number
}): PilotEvaluation {
  const completed = [...input.summaries]
    .filter((s) => s.completed && s.profileId === input.profileId)
    .sort((a, b) => a.startedAtEpoch - b.startedAtEpoch)

  const targetAccuracy = input.kind === 'code' ? 0.99 : 0.98
  const recentSeven = completed.slice(-7)
  const recentThree = completed.slice(-3)

  const rollingWpm =
    recentSeven.length > 0
      ? median(recentSeven.map((s) => s.metrics.netWPM))
      : null
  const rollingAccuracy =
    recentSeven.length > 0
      ? median(recentSeven.map((s) => s.metrics.firstPassAccuracy))
      : null

  const recentIkis = recentSeven.flatMap((s) => s.samples.map((x) => x.ms))
  const p90IkiMs = percentile(recentIkis, 0.9)

  const recentUnits = recentSeven.reduce((acc, s) => acc + s.reachedUnits, 0)
  const recentErrors = recentSeven.reduce((acc, s) => acc + s.metrics.errors, 0)
  const errorRate = recentUnits > 0 ? recentErrors / recentUnits : null

  const repairMedians = recentSeven
    .map((s) => s.metrics.repairLatencyMedianMs)
    .filter((v): v is number => v !== null)
  const medianRepairLatencyMs = median(repairMedians)

  const stats30d = reduceStats(completed, {
    profileId: input.profileId,
    now: input.now,
  })
  const weakKeyCount = rankWeakKeys(stats30d, {
    targetWpm: input.targetWpm,
    now: input.now,
  }).filter((item) => item.score > 0.01).length

  const accuracyGuardrailActive =
    recentThree.length === 3 &&
    recentThree.every((s) => s.metrics.firstPassAccuracy < 0.96)

  // Adherence: distinct UTC practice days against 5 days/week cadence since start.
  const distinctDays = new Set(
    completed.map((s) => Math.floor(s.startedAtEpoch / 86_400_000)),
  )
  const activeDays = distinctDays.size

  const earliestEpoch =
    input.baseline !== null && completed.length > 0
      ? Math.min(input.baseline.recordedAt, completed[0]!.startedAtEpoch)
      : input.baseline !== null
        ? input.baseline.recordedAt
        : completed.length > 0
          ? completed[0]!.startedAtEpoch
          : null

  let expectedDays = 0
  let adherence: number | null = null
  if (earliestEpoch !== null && input.now >= earliestEpoch) {
    const spanDays = Math.max(
      1,
      Math.floor((input.now - earliestEpoch) / 86_400_000) + 1,
    )
    expectedDays = Math.max(
      1,
      Math.round((spanDays / 7) * PILOT_EXPECTED_DAYS_PER_WEEK),
    )
    adherence = Math.min(1, activeDays / expectedDays)
  }

  const inconclusiveReasons: string[] = []
  if (completed.length < PILOT_MIN_SESSIONS) {
    inconclusiveReasons.push(
      `Fewer than ${PILOT_MIN_SESSIONS} completed sessions (${completed.length} / ${PILOT_MIN_SESSIONS}).`,
    )
  }
  if (adherence === null || adherence < PILOT_MIN_ADHERENCE) {
    const pct = adherence === null ? 0 : Math.round(adherence * 100)
    inconclusiveReasons.push(
      `Adherence below ${Math.round(PILOT_MIN_ADHERENCE * 100)}% (${pct}% across ${activeDays}/${Math.max(1, expectedDays)} expected days).`,
    )
  }

  const wpmDelta =
    input.baseline !== null && rollingWpm !== null
      ? rollingWpm - input.baseline.netWPM
      : null
  const accuracyDeltaPct =
    input.baseline !== null && rollingAccuracy !== null
      ? (rollingAccuracy - input.baseline.firstPassAccuracy) * 100
      : null
  const wpmGainProgressPct =
    wpmDelta !== null
      ? Math.max(
          0,
          Math.min(100, Math.round((wpmDelta / PILOT_TARGET_WPM_GAIN_MIN) * 100)),
        )
      : null
  const sessionsProgressPct = Math.min(
    100,
    Math.round((completed.length / PILOT_MIN_SESSIONS) * 100),
  )
  const baselineAgeDays =
    input.baseline !== null && input.now >= input.baseline.recordedAt
      ? Math.floor((input.now - input.baseline.recordedAt) / 86_400_000)
      : null
  const p90IkiDeltaMs =
    input.baseline !== null &&
    input.baseline.p90IkiMs !== null &&
    p90IkiMs !== null
      ? p90IkiMs - input.baseline.p90IkiMs
      : null
  const weakKeyDelta =
    input.baseline !== null ? weakKeyCount - input.baseline.weakKeyCount : null
  const errorRateDelta =
    input.baseline !== null && errorRate !== null
      ? errorRate - input.baseline.errorRate
      : null
  const repairLatencyDeltaMs =
    input.baseline !== null &&
    input.baseline.medianRepairLatencyMs !== null &&
    medianRepairLatencyMs !== null
      ? medianRepairLatencyMs - input.baseline.medianRepairLatencyMs
      : null

  let status: PilotVerdict
  let statusLabel: string
  if (input.baseline === null) {
    status = 'no-baseline'
    statusLabel = 'Baseline not recorded'
  } else if (inconclusiveReasons.length > 0) {
    status = 'inconclusive'
    statusLabel = 'Inconclusive'
  } else if (
    wpmDelta !== null &&
    rollingAccuracy !== null &&
    wpmDelta >= PILOT_TARGET_WPM_GAIN_MIN &&
    rollingAccuracy >= targetAccuracy
  ) {
    status = 'met'
    statusLabel = 'Hypothesis met'
  } else if (
    wpmDelta !== null &&
    rollingAccuracy !== null &&
    wpmDelta >= 5 &&
    rollingAccuracy >= targetAccuracy - 0.01
  ) {
    status = 'on-track'
    statusLabel = 'Trending toward target'
  } else {
    status = 'below-target'
    statusLabel = 'Below hypothesis target'
  }

  let nextMilestone: string
  if (input.baseline === null) {
    nextMilestone =
      'Record a short baseline sample to start tracking speed and accuracy gains.'
  } else if (completed.length === 0) {
    nextMilestone =
      'Complete your first practice session to compare against your baseline.'
  } else if (completed.length < PILOT_MIN_SESSIONS) {
    const remaining = PILOT_MIN_SESSIONS - completed.length
    nextMilestone = `Complete ${remaining} more ${remaining === 1 ? 'session' : 'sessions'} to reach the ${PILOT_MIN_SESSIONS}-session evaluation gate.`
  } else if (adherence === null || adherence < PILOT_MIN_ADHERENCE) {
    nextMilestone = `Practice on regular days to lift adherence above ${Math.round(PILOT_MIN_ADHERENCE * 100)}%.`
  } else if (rollingAccuracy !== null && rollingAccuracy < targetAccuracy) {
    const gap = ((targetAccuracy - rollingAccuracy) * 100).toFixed(1)
    nextMilestone = `Raise rolling first-pass accuracy by ${gap}% to hold ≥${Math.round(targetAccuracy * 100)}%.`
  } else if (wpmDelta !== null && wpmDelta < PILOT_TARGET_WPM_GAIN_MIN) {
    const gap = (PILOT_TARGET_WPM_GAIN_MIN - wpmDelta).toFixed(1)
    nextMilestone = `Build +${gap} more WPM over baseline while holding ≥${Math.round(targetAccuracy * 100)}% accuracy.`
  } else {
    nextMilestone =
      'Target reached — keep practicing steadily to lock in your speed and accuracy.'
  }

  return {
    profileId: input.profileId,
    status,
    statusLabel,
    completedSessions: completed.length,
    minSessionsRequired: PILOT_MIN_SESSIONS,
    activeDays,
    expectedDays,
    adherence,
    minAdherenceRequired: PILOT_MIN_ADHERENCE,
    inconclusiveReasons,
    baseline: input.baseline,
    rollingWpm,
    rollingAccuracy,
    targetAccuracy,
    wpmDelta,
    accuracyDeltaPct,
    wpmGainProgressPct,
    sessionsProgressPct,
    baselineAgeDays,
    nextMilestone,
    targetWpmGainRange: [PILOT_TARGET_WPM_GAIN_MIN, PILOT_TARGET_WPM_GAIN_MAX],
    p90IkiMs,
    p90IkiDeltaMs,
    weakKeyCount,
    weakKeyDelta,
    errorRate,
    errorRateDelta,
    medianRepairLatencyMs,
    repairLatencyDeltaMs,
    accuracyGuardrailActive,
  }
}

/**
 * Calm fatigue / strain check-in (`docs/VISION.md` §6: "If pain or fatigue
 * appears, stop."). Never forces termination; surfaces a quiet prompt.
 */
export function assessSessionFatigue(input: {
  activeMs: number
  blockPerformances: readonly BlockPerformance[]
  wallMs?: number
  pauses?: number
}): FatigueAssessment {
  if (input.activeMs >= FATIGUE_ACTIVE_MS_THRESHOLD) {
    return {
      shouldSuggestStop: true,
      reason:
        'You have passed 15 active minutes. If your hands feel stiff or tired, stopping clean protects accuracy.',
    }
  }
  const len = input.blockPerformances.length
  if (
    len >= 2 &&
    input.blockPerformances[len - 1]!.guardrailTriggered &&
    input.blockPerformances[len - 2]!.guardrailTriggered
  ) {
    return {
      shouldSuggestStop: true,
      reason:
        'Two consecutive blocks finished under 95% accuracy. Take a short break or stop here so fatigue does not train errors.',
    }
  }
  if (
    input.wallMs !== undefined &&
    input.wallMs > 0 &&
    (input.pauses ?? 0) >= 3 &&
    (input.wallMs - input.activeMs) / input.wallMs > 0.3
  ) {
    return {
      shouldSuggestStop: true,
      reason:
        'Frequent pauses suggest fading focus. Pausing for the day or ending early keeps sessions clean.',
    }
  }
  return { shouldSuggestStop: false, reason: null }
}

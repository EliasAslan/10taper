import type { ProfileLearningState } from './adaptation'
import { charToKey, fingerFor } from './layout'
import { median, percentile } from './metrics'
import type { SessionPlan } from './planner'
import { DEFAULTS, targetTimeMs, type ProfileStats } from './stats'
import type { InsertWrongEvent, SessionSummary } from './types'

/**
 * Pure error analysis, position-chunk session timelines, sparse confusion
 * matrices, and auditable coach narratives.
 *
 * Strictly pure: no DOM, React, storage, `Date.now()`, or `Math.random()`.
 * Never claims to measure which physical finger was used — labels are strictly
 * observable physical key geometry or *intended* finger assignment.
 */

export interface TimelineChunk {
  index: number
  start: number
  end: number
  progressPct: number
  wpm: number | null
  errors: number
  errorKeys: string[]
}

export interface SessionTimeline {
  chunks: TimelineChunk[]
  consistencyPct: number | null
  p50Ms: number | null
  p90Ms: number | null
  sampleCount: number
}

const DAY_MS = 86_400_000

export function buildSessionTimeline(
  summary: Pick<SessionSummary, 'target' | 'samples' | 'errors'>,
): SessionTimeline {
  const sampleValues = summary.samples.map((sample) => sample.ms)
  const p50Ms = median(sampleValues)
  const p90Ms = percentile(sampleValues, 0.9)

  let consistencyPct: number | null = null
  if (
    sampleValues.length >= DEFAULTS.timingSamplesGate &&
    p50Ms !== null &&
    p90Ms !== null &&
    p50Ms > 0
  ) {
    const spread = Math.max(0, (p90Ms - p50Ms) / p50Ms)
    consistencyPct = Math.round(100 * (1 - Math.min(1, spread)))
  }

  const totalLen = Array.from(summary.target).length
  if (totalLen === 0) {
    return {
      chunks: [],
      consistencyPct,
      p50Ms,
      p90Ms,
      sampleCount: sampleValues.length,
    }
  }

  const chunkCount = Math.min(16, Math.max(4, Math.ceil(totalLen / 45)))
  const chunkSize = Math.max(1, Math.ceil(totalLen / chunkCount))
  const chunks: TimelineChunk[] = []

  for (let i = 0; i < chunkCount; i += 1) {
    const start = i * chunkSize
    if (start >= totalLen) break
    const end = Math.min(totalLen, start + chunkSize)

    const chunkSamples = summary.samples
      .filter((sample) => sample.to >= start && sample.to < end)
      .map((sample) => sample.ms)
    const chunkMedian = median(chunkSamples)
    const wpm =
      chunkMedian !== null && chunkMedian > 0 ? 12_000 / chunkMedian : null

    const chunkErrors = summary.errors.filter(
      (error) => error.position >= start && error.position < end,
    )
    const errorKeys = [...new Set(chunkErrors.map((e) => e.expectedChar))]

    chunks.push({
      index: i,
      start,
      end,
      progressPct: Math.round((end / totalLen) * 100),
      wpm,
      errors: chunkErrors.length,
      errorKeys,
    })
  }

  return {
    chunks,
    consistencyPct,
    p50Ms,
    p90Ms,
    sampleCount: sampleValues.length,
  }
}

/* -------------------------------------------------------------------------- */
/* Observable Error Classification                                            */
/* -------------------------------------------------------------------------- */

export type ErrorCategory =
  | 'layerSlip'
  | 'adjacentKey'
  | 'sameFingerSequence'
  | 'oppositeHand'
  | 'other'

export interface ErrorBreakdown {
  total: number
  counts: Record<ErrorCategory, number>
}

const SWISS_GRID: readonly (readonly string[])[] = [
  [
    'Backquote',
    'Digit1',
    'Digit2',
    'Digit3',
    'Digit4',
    'Digit5',
    'Digit6',
    'Digit7',
    'Digit8',
    'Digit9',
    'Digit0',
    'Minus',
    'Equal',
  ],
  [
    'KeyQ',
    'KeyW',
    'KeyE',
    'KeyR',
    'KeyT',
    'KeyY',
    'KeyU',
    'KeyI',
    'KeyO',
    'KeyP',
    'BracketLeft',
    'BracketRight',
  ],
  [
    'KeyA',
    'KeyS',
    'KeyD',
    'KeyF',
    'KeyG',
    'KeyH',
    'KeyJ',
    'KeyK',
    'KeyL',
    'Semicolon',
    'Quote',
    'Backslash',
  ],
  [
    'IntlBackslash',
    'KeyZ',
    'KeyX',
    'KeyC',
    'KeyV',
    'KeyB',
    'KeyN',
    'KeyM',
    'Comma',
    'Period',
    'Slash',
  ],
  ['Space'],
]

const CODE_COORDS = new Map<string, { row: number; col: number }>()
SWISS_GRID.forEach((row, rowIndex) => {
  row.forEach((code, colIndex) => {
    CODE_COORDS.set(code, { row: rowIndex, col: colIndex })
  })
})
CODE_COORDS.set('Tab', { row: 1, col: -1 })
CODE_COORDS.set('Enter', { row: 2, col: 12 })

export type BiomechanicalTag =
  | 'alternating'
  | 'inwardRoll'
  | 'outwardRoll'
  | 'sameFinger'
  | 'lateralStretch'
  | 'altgrSwitch'
  | 'shiftSwitch'

export interface BiomechanicalTransition {
  multiplier: number
  tag: BiomechanicalTag
  label: string
}

const FINGER_RANK: Record<string, number> = {
  pinky: 0,
  ring: 1,
  middle: 2,
  index: 3,
  thumb: 4,
}

/**
 * Deterministic anatomical transition multiplier between two characters on
 * the Swiss German layout. Separates unavoidable hand biomechanics (same-finger
 * jumps, AltGr chords) from genuine motor hesitation.
 */
export function describeTransition(
  fromChar: string,
  toChar: string,
): BiomechanicalTransition {
  const a = charToKey(fromChar)
  const b = charToKey(toChar)
  if (a === null || b === null) {
    return { multiplier: 1, tag: 'alternating', label: 'Standard transition' }
  }

  let layerBonus = 0
  let layerTag: BiomechanicalTag | null = null
  if (a.layer !== b.layer) {
    if (a.layer === 'altgr' || b.layer === 'altgr' || a.dead || b.dead) {
      layerBonus = 0.35
      layerTag = 'altgrSwitch'
    } else if (a.layer === 'shift' || b.layer === 'shift') {
      layerBonus = 0.16
      layerTag = 'shiftSwitch'
    }
  }

  if (a.finger === 'thumb' || b.finger === 'thumb' || a.hand !== b.hand) {
    if (layerTag === 'altgrSwitch') {
      return {
        multiplier: 1 + layerBonus,
        tag: 'altgrSwitch',
        label: 'AltGr layer chord',
      }
    }
    if (layerTag === 'shiftSwitch') {
      return {
        multiplier: 1 + layerBonus,
        tag: 'shiftSwitch',
        label: 'Shift chord',
      }
    }
    return { multiplier: 1, tag: 'alternating', label: 'Alternating hands' }
  }

  const posA = CODE_COORDS.get(a.code)
  const posB = CODE_COORDS.get(b.code)
  const dRow = posA !== undefined && posB !== undefined ? Math.abs(posA.row - posB.row) : 0
  const dCol = posA !== undefined && posB !== undefined ? Math.abs(posA.col - posB.col) : 0

  if (a.finger === b.finger) {
    if (a.code === b.code && a.layer === b.layer) {
      return { multiplier: 1.08 + layerBonus, tag: 'sameFinger', label: 'Double tap' }
    }
    return {
      multiplier: 1.42 + 0.14 * dRow + layerBonus,
      tag: 'sameFinger',
      label: dRow > 0 ? 'Same-finger row jump' : 'Same-finger step',
    }
  }

  if (dRow >= 2 || dCol >= 3) {
    return {
      multiplier: 1.28 + layerBonus,
      tag: layerTag ?? 'lateralStretch',
      label: layerTag === 'altgrSwitch' ? 'AltGr reach' : 'Lateral reach',
    }
  }

  const rankA = FINGER_RANK[a.finger] ?? 2
  const rankB = FINGER_RANK[b.finger] ?? 2
  if (rankB > rankA) {
    return {
      multiplier: 1.04 + layerBonus,
      tag: layerTag ?? 'inwardRoll',
      label: layerTag === 'altgrSwitch' ? 'AltGr chord' : 'Inward roll',
    }
  }
  return {
    multiplier: 1.11 + layerBonus,
    tag: layerTag ?? 'outwardRoll',
    label: layerTag === 'altgrSwitch' ? 'AltGr chord' : 'Outward roll',
  }
}

export function classifyError(
  error: InsertWrongEvent,
  targetUnits?: readonly string[],
): ErrorCategory {
  const expected = charToKey(error.expectedChar)
  const actual = charToKey(error.actualChar)
  const actualCode = error.actualCode || actual?.code || ''

  if (expected !== null && expected.code === actualCode) {
    return 'layerSlip'
  }

  if (expected !== null) {
    const expPos = CODE_COORDS.get(expected.code)
    const actPos = CODE_COORDS.get(actualCode)
    if (expPos !== undefined && actPos !== undefined) {
      const dr = Math.abs(expPos.row - actPos.row)
      const dc = Math.abs(expPos.col - actPos.col)
      if (dr <= 1 && dc <= 1) {
        return 'adjacentKey'
      }
    }
  }

  const expectedFinger = fingerFor(error.expectedChar)
  const actualFinger = fingerFor(error.actualChar)
  if (
    expectedFinger !== null &&
    actualFinger !== null &&
    expectedFinger.finger !== 'thumb' &&
    actualFinger.finger !== 'thumb' &&
    expectedFinger.hand !== actualFinger.hand
  ) {
    return 'oppositeHand'
  }

  // This label is only justified when the previous intended key and the
  // mistyped key both use the same finger as the expected key.
  if (targetUnits !== undefined && error.position > 0) {
    const prevChar = targetUnits[error.position - 1]
    const prevFinger = prevChar !== undefined ? fingerFor(prevChar) : null
    if (
      prevFinger !== null &&
      expectedFinger !== null &&
      actualFinger !== null &&
      expectedFinger.finger !== 'thumb' &&
      prevFinger.hand === expectedFinger.hand &&
      prevFinger.finger === expectedFinger.finger &&
      actualFinger.hand === expectedFinger.hand &&
      actualFinger.finger === expectedFinger.finger
    ) {
      return 'sameFingerSequence'
    }
  }

  return 'other'
}

export function classifySummaryErrors(
  summaries: readonly Pick<SessionSummary, 'errors' | 'target'>[],
): ErrorBreakdown {
  const counts: Record<ErrorCategory, number> = {
    layerSlip: 0,
    adjacentKey: 0,
    sameFingerSequence: 0,
    oppositeHand: 0,
    other: 0,
  }
  let total = 0
  for (const summary of summaries) {
    const units = Array.from(summary.target)
    for (const error of summary.errors) {
      counts[classifyError(error, units)] += 1
      total += 1
    }
  }
  return { total, counts }
}

export function classifyErrors(
  errors: readonly InsertWrongEvent[],
  target?: string,
): ErrorBreakdown {
  const counts: Record<ErrorCategory, number> = {
    layerSlip: 0,
    adjacentKey: 0,
    sameFingerSequence: 0,
    oppositeHand: 0,
    other: 0,
  }
  const units = target !== undefined ? Array.from(target) : undefined
  for (const error of errors) {
    counts[classifyError(error, units)] += 1
  }
  return { total: errors.length, counts }
}

/* -------------------------------------------------------------------------- */
/* Compact Sparse Confusion Matrix                                            */
/* -------------------------------------------------------------------------- */

export interface ConfusionPair {
  expected: string
  actual: string
  count: number
  category: ErrorCategory
}

export interface SparseConfusionMatrix {
  expectedKeys: string[]
  actualKeys: string[]
  counts: Record<string, Record<string, number>>
  maxCell: number
  totalErrors: number
  topPairs: ConfusionPair[]
}

export function buildConfusionMatrix(
  errors: readonly InsertWrongEvent[],
  limit = 8,
  target?: string,
): SparseConfusionMatrix {
  const targetUnits = target !== undefined ? Array.from(target) : undefined
  const expectedTotals = new Map<string, number>()
  const pairMap = new Map<
    string,
    { expected: string; actual: string; count: number; sample: InsertWrongEvent }
  >()

  for (const error of errors) {
    expectedTotals.set(
      error.expectedChar,
      (expectedTotals.get(error.expectedChar) ?? 0) + 1,
    )
    const key = `${error.expectedChar}\u0000${error.actualChar}`
    const existing = pairMap.get(key)
    if (existing === undefined) {
      pairMap.set(key, {
        expected: error.expectedChar,
        actual: error.actualChar,
        count: 1,
        sample: error,
      })
    } else {
      existing.count += 1
    }
  }

  const expectedKeys = [...expectedTotals.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([ch]) => ch)

  const expectedSet = new Set(expectedKeys)
  const actualTotals = new Map<string, number>()
  for (const pair of pairMap.values()) {
    if (!expectedSet.has(pair.expected)) continue
    actualTotals.set(
      pair.actual,
      (actualTotals.get(pair.actual) ?? 0) + pair.count,
    )
  }

  const actualKeys = [...actualTotals.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([ch]) => ch)

  const actualSet = new Set(actualKeys)
  const counts: Record<string, Record<string, number>> = {}
  let maxCell = 0

  for (const exp of expectedKeys) {
    counts[exp] = {}
  }

  for (const pair of pairMap.values()) {
    if (!expectedSet.has(pair.expected) || !actualSet.has(pair.actual)) continue
    const row = counts[pair.expected]
    if (row !== undefined) {
      row[pair.actual] = pair.count
      if (pair.count > maxCell) maxCell = pair.count
    }
  }

  const topPairs: ConfusionPair[] = [...pairMap.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, 10)
    .map((pair) => ({
      expected: pair.expected,
      actual: pair.actual,
      count: pair.count,
      category: classifyError(pair.sample, targetUnits),
    }))

  return {
    expectedKeys,
    actualKeys,
    counts,
    maxCell,
    totalErrors: errors.length,
    topPairs,
  }
}

/* -------------------------------------------------------------------------- */
/* Auditable Coach Narrative                                                  */
/* -------------------------------------------------------------------------- */

export interface CoachNarrativeEntry {
  kind: 'focus' | 'bigram' | 'words' | 'review' | 'mastered' | 'guardrail' | 'pace' | 'baseline'
  title: string
  detail: string
}

export interface CoachNarrative {
  headline: string
  entries: CoachNarrativeEntry[]
}

export interface CoachNarrativeInput {
  profileLabel: string
  stats: ProfileStats
  plan: SessionPlan
  learningState: ProfileLearningState
  guardrailActive: boolean
  now: number
}

function formatKey(key: string): string {
  if (key === ' ') return 'Space'
  if (key === '\n') return 'Enter'
  if (key === '\t') return 'Tab'
  return key
}

export function buildCoachNarrative(
  input: CoachNarrativeInput,
): CoachNarrative {
  const { profileLabel, stats, plan, learningState, guardrailActive, now } =
    input
  const entries: CoachNarrativeEntry[] = []
  const targetMs = Math.round(targetTimeMs(plan.targetWpm))
  const keyStatsByChar = new Map(stats.keys.map((k) => [k.key, k]))

  if (guardrailActive) {
    entries.push({
      kind: 'guardrail',
      title: 'Pace eased 10%',
      detail: `Your last 3 completed ${profileLabel} sessions were under 96% accuracy. Target speed is set to ${plan.targetWpm} WPM (${targetMs} ms/key) until accuracy recovers.`,
    })
  }

  if (plan.paceReason && !guardrailActive) {
    entries.push({
      kind: 'pace',
      title: 'Target pace adjusted',
      detail: plan.paceReason,
    })
  }

  if (plan.focus.length > 0) {
    for (const focus of plan.focus) {
      const stat = keyStatsByChar.get(focus.key)
      const metricsNote =
        stat !== undefined
          ? `${(stat.errorRate * 100).toFixed(1)}% errors, ${
              stat.medianTimeMs !== null
                ? `${Math.round(stat.medianTimeMs)} ms median vs ${targetMs} ms target`
                : `${stat.timingSamples}/${DEFAULTS.timingSamplesGate} timed presses`
            } (${stat.attempts} attempts)`
          : focus.reason
      entries.push({
        kind: 'focus',
        title: `Focus on "${formatKey(focus.key)}"`,
        detail: `${metricsNote}.`,
      })
    }
  } else {
    const highestAttempts = stats.keys.reduce(
      (max, item) => Math.max(max, item.attempts),
      0,
    )
    entries.push({
      kind: 'baseline',
      title: 'Building your baseline',
      detail: `No key in ${profileLabel} has 20 attempts yet (highest: ${highestAttempts}/${DEFAULTS.keyAttemptsGate}). Practicing balanced text first.`,
    })
  }

  const plannedWords = [...new Set(
    plan.blocks.flatMap((block) => block.targetWords ?? []),
  )]
  const plannedTerms = [...new Set(
    plan.blocks.flatMap((block) => block.targetTerms ?? []),
  )]
  const plannedTargets = plan.kind === 'code' ? plannedTerms : plannedWords
  if (plannedTargets.length > 0) {
    entries.push({
      kind: 'words',
      title: plan.kind === 'code' ? 'Revisiting difficult code tokens' : 'Revisiting difficult words',
      detail: `These ${plan.kind === 'code' ? 'tokens' : 'words'} repeatedly contained first-pass errors or unusually slow transitions in your recent sessions: ${plannedTargets.join(', ')}.`,
    })
  }

  if (plan.bigrams.length > 0) {
    const shown = plan.bigrams
      .slice(0, 5)
      .map((b) => b.replace(/ /g, '␣'))
      .join(', ')
    entries.push({
      kind: 'bigram',
      title: 'Practicing tricky letter pairs',
      detail: plan.kind === 'code'
        ? `Selecting more snippets with ${shown} to smooth out slow or error-prone transitions.`
        : `Adding more words with ${shown} to smooth out slow or error-prone transitions.`,
    })
  }

  if (plan.reviewKeys.length > 0) {
    entries.push({
      kind: 'review',
      title: 'Due for review',
      detail: `Re-checking mastered ${
        plan.reviewKeys.length === 1 ? 'key' : 'keys'
      } ${plan.reviewKeys.map(formatKey).join(', ')} to confirm ≤2% errors and ≤${targetMs} ms speed.`,
    })
  }

  const masteredScheduled = learningState.keys
    .filter((k) => k.status === 'mastered' && k.dueAt !== null)
    .sort((a, b) => (a.dueAt ?? 0) - (b.dueAt ?? 0))
    .slice(0, 4)

  if (masteredScheduled.length > 0) {
    const summary = masteredScheduled
      .map((k) => {
        const days = Math.max(0, Math.ceil(((k.dueAt ?? now) - now) / DAY_MS))
        return `${formatKey(k.key)} (${days === 0 ? 'due now' : `in ${days}d`})`
      })
      .join(', ')
    entries.push({
      kind: 'mastered',
      title: 'Graduated keys',
      detail: `Scheduled for review: ${summary}.`,
    })
  }

  const headline =
    plan.focus.length > 0
      ? `Focusing on ${plan.focus.map((f) => `"${formatKey(f.key)}"`).join(' and ')} based on ${stats.windowSessions} recent ${profileLabel} ${stats.windowSessions === 1 ? 'session' : 'sessions'}.`
      : plannedTargets.length > 0
        ? `Reinforcing ${plannedTargets.length} difficult ${plan.kind === 'code' ? 'code tokens' : 'words'} identified from recent sessions.`
        : `Balanced ${profileLabel} practice while building 20 attempts per key.`

  return { headline, entries }
}

/* -------------------------------------------------------------------------- */
/* Deep Error Report & Remediation Prescription                               */
/* -------------------------------------------------------------------------- */

export interface MissedKeyEntry {
  expected: string
  count: number
  opportunities: number
  errorsPer100: number
  sharePct: number
  topSubstitution: { actual: string; count: number } | null
  category: ErrorCategory
}

export interface MissedWordEntry {
  word: string
  count: number
  missedChars: string[]
  topSlip: { expected: string; actual: string; count: number } | null
}

export interface ErrorContextEntry {
  bigram: string
  prevChar: string
  expectedChar: string
  count: number
  opportunities: number
  errorsPer100: number
  topActual: string
}

export interface ErrorDrillPrescription {
  focusKeys: string[]
  bigrams: string[]
  targetWords: string[]
  label: string
  reason: string
}

export interface ErrorReport {
  totalErrors: number
  totalCharacters: number
  errorsPer100Chars: number
  totalSessions: number
  sessionsWithErrors: number
  cleanSessions: number
  avgErrorsPerSession: number
  breakdown: ErrorBreakdown
  dominantCategory: ErrorCategory | null
  coachingTip: string | null
  confusionMatrix: SparseConfusionMatrix
  topMissedKeys: MissedKeyEntry[]
  topMissedWords: MissedWordEntry[]
  topErrorContexts: ErrorContextEntry[]
  recommendedDrill: ErrorDrillPrescription | null
}

const CATEGORY_COACHING_TIPS: Record<ErrorCategory, string> = {
  layerSlip:
    'Hold Shift or AltGr a beat earlier before pressing the target key so the modifier latches cleanly.',
  adjacentKey:
    'Lighten speed slightly on outer-row reaches and return fingers to the home row between words.',
  sameFingerSequence:
    'Give consecutive same-finger jumps an extra fraction of a beat instead of rushing the second press.',
  oppositeHand:
    'Keep left and right hand alternation even so the opposite hand does not fire ahead of sequence.',
  other:
    'Slow down slightly on unfamiliar patterns and let clean first-pass hits set the pace.',
}

export function errorCategoryCoachingTip(category: ErrorCategory): string {
  return CATEGORY_COACHING_TIPS[category]
}

function isWhitespace(ch: string | undefined): boolean {
  return ch === undefined || ch === ' ' || ch === '\n' || ch === '\t' || ch === '\r'
}

/**
 * Extracts the contiguous non-whitespace word or token containing `position`.
 * Returns null when the error occurred on whitespace itself or out of bounds.
 */
export function extractWordAtPosition(
  units: readonly string[],
  position: number,
): string | null {
  if (position < 0 || position >= units.length) return null
  if (isWhitespace(units[position])) return null

  let start = position
  while (start > 0 && !isWhitespace(units[start - 1])) {
    start -= 1
  }
  let end = position + 1
  while (end < units.length && !isWhitespace(units[end])) {
    end += 1
  }

  const raw = units.slice(start, end).join('')
  if (raw.length < 2 || raw.length > 36) return null
  return raw
}

export function buildErrorReport(
  summaries: readonly Pick<SessionSummary, 'errors' | 'target'>[],
  options: { limit?: number } = {},
): ErrorReport {
  const limit = options.limit ?? 8
  const counts: Record<ErrorCategory, number> = {
    layerSlip: 0,
    adjacentKey: 0,
    sameFingerSequence: 0,
    oppositeHand: 0,
    other: 0,
  }

  let totalErrors = 0
  let totalCharacters = 0
  let sessionsWithErrors = 0

  const missedKeyMap = new Map<
    string,
    {
      count: number
      subs: Map<string, number>
      categories: Map<ErrorCategory, number>
    }
  >()

  const missedWordMap = new Map<
    string,
    {
      count: number
      chars: Map<string, number>
      slips: Map<string, { expected: string; actual: string; count: number }>
    }
  >()

  const keyOpportunityMap = new Map<string, number>()
  const contextOpportunityMap = new Map<string, number>()

  const contextMap = new Map<
    string,
    {
      prevChar: string
      expectedChar: string
      count: number
      actuals: Map<string, number>
    }
  >()

  // Track confusion pairs with accurate per-summary target classification
  const expectedTotals = new Map<string, number>()
  const pairMap = new Map<
    string,
    {
      expected: string
      actual: string
      count: number
      categories: Map<ErrorCategory, number>
    }
  >()

  for (const summary of summaries) {
    if (summary.errors.length > 0) {
      sessionsWithErrors += 1
    }
    const units = Array.from(summary.target)
    totalCharacters += units.length

    // Denominators matter: raw error counts over-rank common characters and
    // long passages. Count every opportunity before examining error events.
    for (let position = 0; position < units.length; position += 1) {
      const char = units[position]
      if (char !== undefined) {
        keyOpportunityMap.set(char, (keyOpportunityMap.get(char) ?? 0) + 1)
      }
      const prev = units[position - 1]
      if (position > 0 && prev !== undefined && char !== undefined && prev !== '\n' && char !== '\n') {
        const bigram = `${prev}${char}`
        contextOpportunityMap.set(bigram, (contextOpportunityMap.get(bigram) ?? 0) + 1)
      }
    }

    for (const error of summary.errors) {
      totalErrors += 1
      const category = classifyError(error, units)
      counts[category] += 1

      // 1. Most-missed keys
      let keyEntry = missedKeyMap.get(error.expectedChar)
      if (keyEntry === undefined) {
        keyEntry = {
          count: 0,
          subs: new Map(),
          categories: new Map(),
        }
        missedKeyMap.set(error.expectedChar, keyEntry)
      }
      keyEntry.count += 1
      keyEntry.subs.set(
        error.actualChar,
        (keyEntry.subs.get(error.actualChar) ?? 0) + 1,
      )
      keyEntry.categories.set(
        category,
        (keyEntry.categories.get(category) ?? 0) + 1,
      )

      // 2. Confusion pairs
      expectedTotals.set(
        error.expectedChar,
        (expectedTotals.get(error.expectedChar) ?? 0) + 1,
      )
      const pairKey = `${error.expectedChar}\u0000${error.actualChar}`
      let pairEntry = pairMap.get(pairKey)
      if (pairEntry === undefined) {
        pairEntry = {
          expected: error.expectedChar,
          actual: error.actualChar,
          count: 0,
          categories: new Map(),
        }
        pairMap.set(pairKey, pairEntry)
      }
      pairEntry.count += 1
      pairEntry.categories.set(
        category,
        (pairEntry.categories.get(category) ?? 0) + 1,
      )

      // 3. Most-missed words / tokens
      const word = extractWordAtPosition(units, error.position)
      if (word !== null) {
        let wordEntry = missedWordMap.get(word)
        if (wordEntry === undefined) {
          wordEntry = {
            count: 0,
            chars: new Map(),
            slips: new Map(),
          }
          missedWordMap.set(word, wordEntry)
        }
        wordEntry.count += 1
        wordEntry.chars.set(
          error.expectedChar,
          (wordEntry.chars.get(error.expectedChar) ?? 0) + 1,
        )
        const slipKey = `${error.expectedChar}\u0000${error.actualChar}`
        const existingSlip = wordEntry.slips.get(slipKey)
        if (existingSlip === undefined) {
          wordEntry.slips.set(slipKey, {
            expected: error.expectedChar,
            actual: error.actualChar,
            count: 1,
          })
        } else {
          existingSlip.count += 1
        }
      }

      // 4. Error context bigrams (prevChar -> expectedChar)
      if (error.position > 0 && error.position < units.length) {
        const prevChar = units[error.position - 1]
        if (
          prevChar !== undefined &&
          prevChar !== '\n' &&
          error.expectedChar !== '\n'
        ) {
          const bigram = `${prevChar}${error.expectedChar}`
          let ctxEntry = contextMap.get(bigram)
          if (ctxEntry === undefined) {
            ctxEntry = {
              prevChar,
              expectedChar: error.expectedChar,
              count: 0,
              actuals: new Map(),
            }
            contextMap.set(bigram, ctxEntry)
          }
          ctxEntry.count += 1
          ctxEntry.actuals.set(
            error.actualChar,
            (ctxEntry.actuals.get(error.actualChar) ?? 0) + 1,
          )
        }
      }
    }
  }

  const pickTopCategory = (map: Map<ErrorCategory, number>): ErrorCategory => {
    let best: ErrorCategory = 'other'
    let bestCount = -1
    for (const [cat, c] of map.entries()) {
      if (c > bestCount) {
        best = cat
        bestCount = c
      }
    }
    return best
  }

  // Build accurately classified sparse confusion matrix
  const expectedKeys = [...expectedTotals.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([ch]) => ch)
  const expectedSet = new Set(expectedKeys)

  const actualTotals = new Map<string, number>()
  for (const pair of pairMap.values()) {
    if (!expectedSet.has(pair.expected)) continue
    actualTotals.set(
      pair.actual,
      (actualTotals.get(pair.actual) ?? 0) + pair.count,
    )
  }
  const actualKeys = [...actualTotals.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([ch]) => ch)
  const actualSet = new Set(actualKeys)

  const matrixCounts: Record<string, Record<string, number>> = {}
  for (const exp of expectedKeys) {
    matrixCounts[exp] = {}
  }
  let maxCell = 0
  for (const pair of pairMap.values()) {
    if (!expectedSet.has(pair.expected) || !actualSet.has(pair.actual)) continue
    const row = matrixCounts[pair.expected]
    if (row !== undefined) {
      row[pair.actual] = pair.count
      if (pair.count > maxCell) maxCell = pair.count
    }
  }

  const topPairs: ConfusionPair[] = [...pairMap.values()]
    .sort(
      (a, b) =>
        b.count - a.count ||
        a.expected.localeCompare(b.expected) ||
        a.actual.localeCompare(b.actual),
    )
    .slice(0, 10)
    .map((pair) => ({
      expected: pair.expected,
      actual: pair.actual,
      count: pair.count,
      category: pickTopCategory(pair.categories),
    }))

  const confusionMatrix: SparseConfusionMatrix = {
    expectedKeys,
    actualKeys,
    counts: matrixCounts,
    maxCell,
    totalErrors,
    topPairs,
  }

  const topMissedKeys: MissedKeyEntry[] = [...missedKeyMap.entries()]
    .sort((a, b) => {
      const aOpp = keyOpportunityMap.get(a[0]) ?? 0
      const bOpp = keyOpportunityMap.get(b[0]) ?? 0
      const aRate = aOpp >= 5 ? a[1].count / aOpp : -1
      const bRate = bOpp >= 5 ? b[1].count / bOpp : -1
      return bRate - aRate || b[1].count - a[1].count || a[0].localeCompare(b[0])
    })
    .slice(0, limit)
    .map(([expected, entry]) => {
      const topSub = [...entry.subs.entries()].sort(
        (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
      )[0]
      return {
        expected,
        count: entry.count,
        opportunities: keyOpportunityMap.get(expected) ?? 0,
        errorsPer100: (entry.count / Math.max(1, keyOpportunityMap.get(expected) ?? 0)) * 100,
        sharePct: totalErrors > 0 ? (entry.count / totalErrors) * 100 : 0,
        topSubstitution:
          topSub !== undefined ? { actual: topSub[0], count: topSub[1] } : null,
        category: pickTopCategory(entry.categories),
      }
    })

  const topMissedWords: MissedWordEntry[] = [...missedWordMap.entries()]
    .sort((a, b) => b[1].count - a[1].count || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([word, entry]) => {
      const missedChars = [...entry.chars.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .map(([ch]) => ch)
        .slice(0, 3)
      const topSlip =
        [...entry.slips.values()].sort(
          (a, b) => b.count - a.count || a.expected.localeCompare(b.expected),
        )[0] ?? null
      return {
        word,
        count: entry.count,
        missedChars,
        topSlip,
      }
    })

  const topErrorContexts: ErrorContextEntry[] = [...contextMap.entries()]
    .sort((a, b) => {
      const aOpp = contextOpportunityMap.get(a[0]) ?? 0
      const bOpp = contextOpportunityMap.get(b[0]) ?? 0
      const aRate = aOpp >= 3 ? a[1].count / aOpp : -1
      const bRate = bOpp >= 3 ? b[1].count / bOpp : -1
      return bRate - aRate || b[1].count - a[1].count || a[0].localeCompare(b[0])
    })
    .slice(0, limit)
    .map(([bigram, entry]) => {
      const topActual =
        [...entry.actuals.entries()].sort(
          (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
        )[0]?.[0] ?? ''
      return {
        bigram,
        prevChar: entry.prevChar,
        expectedChar: entry.expectedChar,
        count: entry.count,
        opportunities: contextOpportunityMap.get(bigram) ?? 0,
        errorsPer100: (entry.count / Math.max(1, contextOpportunityMap.get(bigram) ?? 0)) * 100,
        topActual,
      }
    })

  const breakdown: ErrorBreakdown = { total: totalErrors, counts }
  const dominantCategory: ErrorCategory | null =
    totalErrors === 0
      ? null
      : (
          [
            'adjacentKey',
            'layerSlip',
            'sameFingerSequence',
            'oppositeHand',
            'other',
          ] as const
        ).reduce<ErrorCategory>(
          (best, cat) => (counts[cat] > counts[best] ? cat : best),
          'adjacentKey',
        )

  const coachingTip =
    dominantCategory !== null ? CATEGORY_COACHING_TIPS[dominantCategory] : null

  const drillFocusKeys = topMissedKeys
    .map((k) => k.expected)
    .filter((ch) => !isWhitespace(ch))
    .slice(0, 3)
  const drillBigrams = topErrorContexts
    .map((ctx) => ctx.bigram)
    .filter((b) => !b.includes(' '))
    .slice(0, 4)
  const drillWords = topMissedWords.map((w) => w.word).slice(0, 6)

  const recommendedDrill: ErrorDrillPrescription | null =
    drillFocusKeys.length > 0 || drillWords.length > 0
      ? {
          focusKeys: drillFocusKeys,
          bigrams: drillBigrams,
          targetWords: drillWords,
          label: 'Mistake remediation drill',
          reason:
            drillFocusKeys.length > 0
              ? `Targets your most missed keys (${drillFocusKeys.map(formatKey).join(', ')})${
                  drillWords.length > 0
                    ? ` and ${drillWords.length} frequently missed ${drillWords.length === 1 ? 'word' : 'words'}`
                    : ''
                }`
              : `Targets your ${drillWords.length} most missed words`,
        }
      : null

  const totalSessions = summaries.length
  return {
    totalErrors,
    totalCharacters,
    errorsPer100Chars: totalCharacters > 0 ? (totalErrors / totalCharacters) * 100 : 0,
    totalSessions,
    sessionsWithErrors,
    cleanSessions: Math.max(0, totalSessions - sessionsWithErrors),
    avgErrorsPerSession: totalSessions > 0 ? totalErrors / totalSessions : 0,
    breakdown,
    dominantCategory,
    coachingTip,
    confusionMatrix,
    topMissedKeys,
    topMissedWords,
    topErrorContexts,
    recommendedDrill,
  }
}

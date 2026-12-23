import { isTypeable, type AllowedLayer } from './layout'
import {
  DEFAULTS,
  empiricalBayesWeakKeys,
  rankWeakBigrams,
  rankWeakKeys,
  selectFocusKeys,
  type RankingOptions,
} from './stats'
import type { ProfileStats } from './stats'
import type { ProfileLearningState } from './adaptation'
import type { SessionKind, SessionSummary } from './types'

/**
 * Session planning. The block structure is owned by
 * `docs/TRAINING_ENGINE.md` §8; this module only builds a deterministic,
 * explainable plan from current statistics.
 */

export type BlockKind = 'warmup' | 'focusA' | 'focusB' | 'integration' | 'flow'

export interface SessionPlanBlock {
  kind: BlockKind
  minutes: number
  focusKeys: string[]
  reviewKeys: string[]
  bigrams: string[]
  targetWords?: string[]
  targetTerms?: string[]
  allowedLayers: AllowedLayer[]
}

export interface FocusKey {
  key: string
  score: number
  reason: string
}

export interface SessionPlan {
  profileId: string
  kind: SessionKind
  seed: number
  createdAt: number
  targetWpm: number
  blocks: SessionPlanBlock[]
  focus: FocusKey[]
  reviewKeys: string[]
  bigrams: string[]
  notes: string[]
  paceReason?: string
  /** User-configured baseline, used to distinguish adaptation from a settings change. */
  configuredTargetWpm?: number
}

export interface PlanInput {
  profile: ProfileStats
  kind: SessionKind
  now: number
  seed: number
  targetWpm?: number
  learningState?: ProfileLearningState
  /** Recent completed runs used to select difficult words, not just weak keys. */
  summaries?: readonly SessionSummary[]
  paceReason?: string | null
  configuredTargetWpm?: number
}

const BLOCKS: ReadonlyArray<{ kind: BlockKind; minutes: number }> = [
  { kind: 'warmup', minutes: 2 },
  { kind: 'focusA', minutes: 3 },
  { kind: 'focusB', minutes: 3 },
  { kind: 'integration', minutes: 4 },
  { kind: 'flow', minutes: 2 },
]

export function layersFor(kind: SessionKind): AllowedLayer[] {
  return kind === 'code'
    ? ['base', 'shift', 'altgr', 'dead']
    : ['base', 'shift']
}

export function defaultTargetWpm(kind: SessionKind): number {
  return kind === 'code'
    ? DEFAULTS.codeTargetWpm
    : DEFAULTS.naturalTargetWpm
}

export function planNextSession(input: PlanInput): SessionPlan {
  const targetWpm = input.targetWpm ?? defaultTargetWpm(input.kind)
  const allowedLayers = layersFor(input.kind)
  const rankingOptions: RankingOptions = {
    targetWpm,
    now: input.now,
    keyAttemptsGate: DEFAULTS.keyAttemptsGate,
    timingSamplesGate: DEFAULTS.timingSamplesGate,
    bigramAttemptsGate: DEFAULTS.bigramAttemptsGate,
    speedWeight: DEFAULTS.speedWeight,
    errorWeight: DEFAULTS.errorWeight,
    errorReference: DEFAULTS.errorReference,
  }

  // Focus must be producible by the profile's content class.
  const accepted = new Set(input.learningState?.acceptedLimitations ?? [])
  const mastered = new Set(
    input.learningState?.keys
      .filter((key) => key.status === 'mastered')
      .map((key) => key.key) ?? [],
  )
  const gatedRanks = rankWeakKeys(input.profile, rankingOptions).filter(
    (rank) =>
      rank.score > 0.01 &&
      isTypeable(rank.key, allowedLayers) &&
      !accepted.has(rank.key) &&
      !mastered.has(rank.key),
  )
  const earlyRanks =
    gatedRanks.length >= 2
      ? []
      : empiricalBayesWeakKeys(input.profile, rankingOptions).filter(
          (rank) =>
            isTypeable(rank.key, allowedLayers) &&
            !accepted.has(rank.key) &&
            !mastered.has(rank.key),
        )
  const ranks = [...gatedRanks, ...earlyRanks]
  const rankByKey = new Map(ranks.map((rank) => [rank.key, rank]))
  const stickyRanks = (input.learningState?.focusKeys ?? [])
    .map((key) => rankByKey.get(key))
    .filter((rank) => rank !== undefined)
  const focusRanks = selectFocusKeys(
    [
      ...stickyRanks,
      ...ranks.filter((rank) => !stickyRanks.includes(rank)),
    ],
    2,
  )
  const focus: FocusKey[] = focusRanks.map((rank) => ({
    key: rank.key,
    score: rank.score,
    reason: rank.reason,
  }))
  const focusKeys = focus.map((entry) => entry.key)
  const reviewKeys = (input.learningState?.reviewKeys ?? [])
    .filter((key) => isTypeable(key, allowedLayers))
    .slice(0, 4)

  const allBigrams =
    focusKeys.length === 0
      ? []
      : rankWeakBigrams(input.profile, focusKeys, rankingOptions, 4).map(
          (rank) => rank.bigram,
        )

  // Select words from actual recent performance. A word is difficult when
  // it repeatedly contains a first-pass error or unusually slow transitions.
  // Recency weighting lets the plan adapt when the user's skill changes.
  const rankedTerms = rankDifficultTerms(
    input.summaries ?? [],
    input.profile.profileId,
    input.profile.profileMedianMs,
    4,
  ).filter((term) => isTypeable(term, allowedLayers))
  const targetWords = input.kind === 'natural' ? rankedTerms : []
  const targetTerms = input.kind === 'code' ? rankedTerms : []

  const notes: string[] = []
  if (input.paceReason) notes.push(input.paceReason)
  if (input.profile.totalSessions === 0) {
    notes.push('First session: no historical statistics yet.')
  }
  if (focus.length === 0) {
    notes.push(
      accepted.size > 0 || mastered.size > 0
        ? 'Balanced practice: focus keys are mastered or paused.'
        : `Baseline session: building ${DEFAULTS.keyAttemptsGate} attempts per key.`,
    )
  } else if (focus.length === 1) {
    notes.push('Focusing on a single key ready for targeted practice.')
  }
  if (targetWords.length > 0) {
    notes.push(`Reinforcing recent difficult words: ${targetWords.join(', ')}.`)
  }
  if (targetTerms.length > 0) {
    notes.push(`Revisiting difficult code tokens: ${targetTerms.join(', ')}.`)
  }
  if (reviewKeys.length > 0) {
    notes.push(`Due for review: ${reviewKeys.join(', ')}.`)
  }
  if (accepted.size > 0) {
    notes.push(
      `Temporarily paused keys: ${[...accepted].sort().join(', ')}.`,
    )
  }

  const blocks: SessionPlanBlock[] = BLOCKS.map((block) => {
    switch (block.kind) {
      case 'focusA':
        return {
          ...block,
          focusKeys: focusKeys.slice(0, 1),
          reviewKeys: [],
          bigrams: filterBigrams(allBigrams, focusKeys.slice(0, 1)),
          ...(targetWords.length > 0 ? { targetWords: targetWords.slice(0, 2) } : {}),
          ...(targetTerms.length > 0 ? { targetTerms: targetTerms.slice(0, 2) } : {}),
          allowedLayers,
        }
      case 'focusB':
        return {
          ...block,
          focusKeys: focusKeys.slice(1, 2),
          reviewKeys: [],
          bigrams: filterBigrams(allBigrams, focusKeys.slice(1, 2)),
          ...(targetWords.length > 2 ? { targetWords: targetWords.slice(2, 4) } : {}),
          ...(targetTerms.length > 2 ? { targetTerms: targetTerms.slice(2, 4) } : {}),
          allowedLayers,
        }
      case 'integration':
        return {
          ...block,
          focusKeys,
          reviewKeys,
          bigrams: allBigrams,
          ...(targetWords.length > 0 ? { targetWords } : {}),
          ...(targetTerms.length > 0 ? { targetTerms } : {}),
          allowedLayers,
        }
      case 'warmup':
      case 'flow':
      default:
        return {
          ...block,
          focusKeys: [],
          reviewKeys: [],
          bigrams: [],
          allowedLayers,
        }
    }
  })

  return {
    profileId: input.profile.profileId,
    kind: input.kind,
    seed: input.seed,
    createdAt: input.now,
    targetWpm,
    blocks,
    focus,
    reviewKeys,
    bigrams: allBigrams,
    notes,
    ...(input.paceReason ? { paceReason: input.paceReason } : {}),
    configuredTargetWpm: input.configuredTargetWpm ?? input.targetWpm ?? defaultTargetWpm(input.kind),
  }
}


interface TokenRange {
  value: string
  start: number
  end: number
}

function extractWordRanges(
  units: readonly string[],
  reached: number,
): TokenRange[] {
  const ranges: TokenRange[] = []
  let start = 0
  while (start < reached) {
    while (start < reached && /\s/u.test(units[start] ?? '')) start += 1
    if (start >= reached) break
    let end = start
    while (end < reached && !/\s/u.test(units[end] ?? '')) end += 1
    ranges.push({ value: units.slice(start, end).join(''), start, end })
    start = Math.max(end + 1, start + 1)
  }
  return ranges
}

/** Identifier/operator-aware tokenization for code profiles; punctuation-only
 * single-character keys remain the responsibility of key and bigram stats. */
function extractCodeTokenRanges(
  units: readonly string[],
  reached: number,
): TokenRange[] {
  const text = units.slice(0, reached).join('')
  const pattern = /[A-Za-z_$][A-Za-z0-9_$]*|===|!==|=>|==|!=|<=|>=|&&|\|\||\+\+|--|\?\?|\?\./gu
  const offsetToUnit = new Map<number, number>()
  let utf16Offset = 0
  for (let position = 0; position < reached; position += 1) {
    offsetToUnit.set(utf16Offset, position)
    utf16Offset += units[position]?.length ?? 0
  }
  const ranges: TokenRange[] = []
  for (const match of text.matchAll(pattern)) {
    const index = match.index ?? 0
    const value = match[0]
    const start = offsetToUnit.get(index) ?? index
    ranges.push({ value, start, end: start + Array.from(value).length })
  }
  return ranges
}

interface WordDifficulty {
  opportunities: number
  affected: number
}

/**
 * Ranks words by repeated trouble, not raw error count. Each occurrence is
 * counted once even if several mistakes happened inside it. Slow words are
 * included only when multiple transitions are clearly slower than the user's
 * own profile median. The newest sessions carry the most weight.
 */
export function rankDifficultTerms(
  summaries: readonly SessionSummary[],
  profileId: string,
  baselineMedianMs: number | null,
  limit = 4,
): string[] {
  const recent = summaries
    .filter((summary) => summary.profileId === profileId && summary.completed)
    .slice()
    .sort((a, b) => b.startedAtEpoch - a.startedAtEpoch || a.id.localeCompare(b.id))
    .slice(0, 12)
    .reverse()
  const scores = new Map<string, WordDifficulty>()

  for (let index = 0; index < recent.length; index += 1) {
    const summary = recent[index]!
    const recencyWeight = Math.pow(0.88, recent.length - 1 - index)
    const units = Array.from(summary.target)
    const reached = Math.max(0, Math.min(summary.reachedUnits, units.length))
    const errors = new Set(
      summary.errors
        .filter((event) => event.position >= 0 && event.position < reached)
        .map((event) => event.position),
    )
    const slowSamples = new Map<number, number>()
    if (baselineMedianMs !== null && baselineMedianMs > 0) {
      for (const sample of summary.samples) {
        if (sample.to >= 0 && sample.to < reached && sample.ms > baselineMedianMs * 1.6) {
          slowSamples.set(sample.to, (slowSamples.get(sample.to) ?? 0) + 1)
        }
      }
    }

    const tokens =
      summary.kind === 'code'
        ? extractCodeTokenRanges(units, reached)
        : extractWordRanges(units, reached)

    for (const token of tokens) {
      if (token.value.length < 2 || token.value.length > 24) continue
      let errorCount = 0
      let slowCount = 0
      for (let position = token.start; position < token.end; position += 1) {
        if (errors.has(position)) errorCount += 1
        slowCount += slowSamples.get(position) ?? 0
      }
      const entry = scores.get(token.value) ?? { opportunities: 0, affected: 0 }
      entry.opportunities += recencyWeight
      // Errors are strong evidence; repeated slow transitions are weaker
      // evidence and should not overfit a single hesitation.
      if (errorCount > 0 || slowCount >= 2) {
        entry.affected += recencyWeight * (errorCount > 0 ? 1 : 0.65)
      }
      scores.set(token.value, entry)
    }
  }

  return [...scores.entries()]
    .filter(([, value]) => value.opportunities >= 1.8 && value.affected > 0)
    .map(([word, value]) => {
      const confidence = value.opportunities / (value.opportunities + 2)
      const smoothedRate = (value.affected + 0.35) / (value.opportunities + 2)
      return { word, score: smoothedRate * confidence, evidence: value.affected }
    })
    .sort((a, b) => b.score - a.score || b.evidence - a.evidence || a.word.localeCompare(b.word))
    .slice(0, Math.max(0, limit))
    .map(({ word }) => word)
}

export function totalMinutes(plan: SessionPlan): number {
  return plan.blocks.reduce((sum, block) => sum + block.minutes, 0)
}

function filterBigrams(
  bigrams: readonly string[],
  focusKeys: readonly string[],
): string[] {
  if (focusKeys.length === 0) return []
  const focus = new Set(focusKeys)
  return bigrams.filter((bigram) =>
    Array.from(bigram).some((char) => focus.has(char)),
  )
}

export interface PaceProgressionDecision {
  action: 'advance' | 'ease' | 'hold'
  recommendedWpm: number
  reason: string | null
}

/**
 * Closed-loop target-pace controller (Zone of Proximal Development: 96–98.5%
 * first-pass accuracy). Evaluates the 3 most recent completed sessions.
 */
export function evaluatePaceProgression(
  summaries: readonly Pick<
    SessionSummary,
    'profileId' | 'completed' | 'startedAtEpoch' | 'metrics'
  >[],
  profileId: string,
  currentTargetWpm: number,
): PaceProgressionDecision {
  const recent = summaries
    .filter((s) => s.profileId === profileId && s.completed)
    .slice()
    .sort((a, b) => b.startedAtEpoch - a.startedAtEpoch)
    .slice(0, 3)

  if (recent.length < 3) {
    return { action: 'hold', recommendedWpm: currentTargetWpm, reason: null }
  }

  if (recent.every((s) => s.metrics.firstPassAccuracy < 0.96)) {
    const eased = Math.max(20, Math.round(currentTargetWpm * 0.9))
    return {
      action: 'ease',
      recommendedWpm: eased,
      reason: `Last 3 sessions were under 96% accuracy — easing target to ${eased} WPM.`,
    }
  }

  if (
    recent.every(
      (s) =>
        s.metrics.firstPassAccuracy >= 0.975 &&
        s.metrics.netWPM >= currentTargetWpm,
    )
  ) {
    const next = Math.min(180, currentTargetWpm + 2)
    if (next > currentTargetWpm) {
      return {
        action: 'advance',
        recommendedWpm: next,
        reason: `3 clean sessions at ${currentTargetWpm}+ WPM and ≥97.5% accuracy — ready for ${next} WPM.`,
      }
    }
  }

  return { action: 'hold', recommendedWpm: currentTargetWpm, reason: null }
}

export interface TargetedDrillInput {
  profileId: string
  kind: SessionKind
  focusKeys: readonly string[]
  bigrams?: readonly string[]
  targetWords?: readonly string[]
  targetWpm?: number
  configuredTargetWpm?: number
  minutes?: number
  now: number
  seed: number
}

/**
 * Builds an interleaved contextual micro-drill plan (~2 minutes default):
 * short anchor warm-up → focused interleaved target block → calm flow close.
 */
export function planTargetedDrill(input: TargetedDrillInput): SessionPlan {
  const allowedLayers = layersFor(input.kind)
  const targetWpm = input.targetWpm ?? defaultTargetWpm(input.kind)
  const totalMins = Math.max(1, input.minutes ?? 2)
  const validKeys = [...new Set(input.focusKeys)].filter((k) =>
    isTypeable(k, allowedLayers),
  )
  const validBigrams = [...new Set(input.bigrams ?? [])].filter((b) =>
    isTypeable(b, allowedLayers),
  )
  const validTargetWords = [...new Set(input.targetWords ?? [])]
    .filter((w) => w.length >= 2 && isTypeable(w, allowedLayers))
    .slice(0, 8)

  const focus: FocusKey[] = validKeys.slice(0, 4).map((key) => ({
    key,
    score: 1,
    reason: 'Targeted micro-drill',
  }))

  const blocks: SessionPlanBlock[] = [
    {
      kind: 'warmup',
      minutes: Number((totalMins * 0.15).toFixed(2)),
      focusKeys: [],
      reviewKeys: [],
      bigrams: [],
      allowedLayers,
    },
    {
      kind: 'integration',
      minutes: Number((totalMins * 0.7).toFixed(2)),
      focusKeys: validKeys,
      reviewKeys: [],
      bigrams: validBigrams,
      ...(validTargetWords.length > 0 ? { targetWords: validTargetWords } : {}),
      allowedLayers,
    },
    {
      kind: 'flow',
      minutes: Number((totalMins * 0.15).toFixed(2)),
      focusKeys: [],
      reviewKeys: [],
      bigrams: [],
      allowedLayers,
    },
  ]

  return {
    profileId: input.profileId,
    kind: input.kind,
    seed: input.seed,
    createdAt: input.now,
    targetWpm,
    blocks,
    focus,
    reviewKeys: [],
    bigrams: validBigrams,
    notes: ['Interleaved targeted micro-drill.'],
    configuredTargetWpm: input.configuredTargetWpm ?? input.targetWpm ?? defaultTargetWpm(input.kind),
  }
}

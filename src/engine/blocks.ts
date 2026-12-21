import type { BlockKind, SessionPlan } from './planner'
import { totalMinutes } from './planner'
import { hashString } from './prng'
import type {
  Exercise,
  ExerciseBlockRange,
  SessionKind,
  SessionState,
} from './types'

/**
 * Pure session-block scheduling, per-block performance summaries, soft
 * time-cap overrun trimming, and <95% block accuracy guardrail evaluation.
 *
 * Semantics are owned by `docs/SPECIFICATION.md` §2 and
 * `docs/TRAINING_ENGINE.md` §8. No DOM, React, storage, or ambient clock.
 */

export type SessionStructure = 'structured' | 'continuous'

export interface BlockScheduleEntry {
  index: number
  kind: BlockKind
  label: string
  /** Inclusive unit index in `exercise.units`. */
  start: number
  /** Exclusive unit index in `exercise.units`. */
  end: number
  /** Allocated target duration in milliseconds. */
  targetMs: number
  focusKeys: string[]
  reviewKeys: string[]
  bigrams: string[]
  targetWords?: string[]
  targetTerms?: string[]
}

export interface BlockPerformance {
  index: number
  kind: BlockKind
  label: string
  start: number
  end: number
  targetUnits: number
  completedUnits: number
  attemptedUnits: number
  firstAttemptCorrect: number
  errors: number
  activeMs: number
  netWPM: number
  firstPassAccuracy: number
  completedByTimeCap: boolean
  guardrailTriggered: boolean
  easedTargetWpm: number | null
}

export interface BlockTransitionSummary {
  completedBlock: BlockPerformance
  nextBlock: BlockScheduleEntry | null
  guardrailNote: string | null
}

export function blockLabel(kind: BlockKind, sessionKind: SessionKind): string {
  switch (kind) {
    case 'warmup':
      return 'Warm-up'
    case 'focusA':
      return 'Focus A'
    case 'focusB':
      return 'Focus B'
    case 'integration':
      return 'Integration'
    case 'flow':
      return sessionKind === 'code' ? 'Snippet flow' : 'Flow'
  }
}

export function blockGoalSummary(
  block: Pick<BlockScheduleEntry, 'kind' | 'focusKeys' | 'reviewKeys' | 'bigrams' | 'targetWords' | 'targetTerms'>,
  sessionKind: SessionKind,
): string {
  const keys = block.focusKeys.map(formatToken).join(', ')
  const reviews = block.reviewKeys.map(formatToken).join(', ')
  const words = block.targetWords?.join(', ') ?? ''
  const terms = block.targetTerms?.join(', ') ?? ''
  const targets = words || terms
  const targetLabel = sessionKind === 'code' ? 'difficult tokens' : 'difficult words'
  const contextPhrase = sessionKind === 'code' ? 'inside realistic code context' : 'inside natural transitions'
  switch (block.kind) {
    case 'warmup':
      return 'Familiar rhythm at your target pace.'
    case 'focusA':
      return keys !== '' && targets !== ''
        ? `Primary weak key (${keys}) and ${targetLabel} (${targets}) ${contextPhrase}.`
        : keys !== ''
          ? `Primary weak key (${keys}) ${contextPhrase}.`
          : targets !== ''
            ? `Rebuilding ${targetLabel} (${targets}) with clean first-pass typing.`
            : 'Building clean first-pass rhythm on primary material.'
    case 'focusB':
      return keys !== '' && targets !== ''
        ? `Secondary weak key (${keys}) and ${targetLabel} (${targets}) with balanced hand alternation.`
        : keys !== ''
          ? `Secondary weak key (${keys}) with balanced hand alternation.`
          : targets !== ''
            ? `Reinforcing ${targetLabel} (${targets}) with balanced rhythm.`
            : 'Reinforcing balanced hand alternation and accuracy.'
    case 'integration':
      if (keys !== '' && reviews !== '' && targets !== '') {
        return `Mixing focus (${keys}), ${targetLabel} (${targets}) and due review (${reviews}).`
      }
      if (targets !== '' && keys !== '') {
        return `Integrating ${targetLabel} (${targets}) with focus keys (${keys}).`
      }
      if (targets !== '') {
        return sessionKind === 'code'
          ? `Revisiting ${targetLabel} (${targets}) in realistic snippets.`
          : `Revisiting ${targetLabel} (${targets}) in mixed, natural typing.`
      }
      if (keys !== '' && reviews !== '') {
        return `Mixing focus (${keys}) with due review (${reviews}).`
      }
      if (keys !== '') {
        return `Weaving focus keys (${keys}) back into full passages.`
      }
      if (reviews !== '') {
        return `Weaving due review keys (${reviews}) into full passages.`
      }
      return 'Mixed integration across the active profile.'
    case 'flow':
      return sessionKind === 'code'
        ? 'Complete realistic code snippets to close cleanly.'
        : 'Mastered material to finish on a confident rhythm.'
  }
}

function formatToken(token: string): string {
  if (token === ' ') return 'Space'
  if (token === '\n') return 'Enter'
  if (token === '\t') return 'Tab'
  return token
}

/**
 * Builds an ordered block schedule aligned with `exercise.blockRanges`, scaling
 * block time allocations proportionally when the user picks a custom duration.
 */
export function buildBlockSchedule(
  plan: SessionPlan,
  exercise: Exercise,
  requestedMinutes?: number,
): BlockScheduleEntry[] {
  const planMinutes = Math.max(1, totalMinutes(plan))
  const totalTargetMinutes =
    requestedMinutes !== undefined && requestedMinutes > 0
      ? requestedMinutes
      : planMinutes
  const scale = totalTargetMinutes / planMinutes

  const ranges: readonly ExerciseBlockRange[] =
    exercise.blockRanges !== undefined && exercise.blockRanges.length > 0
      ? exercise.blockRanges
      : [
          {
            kind: 'integration',
            start: 0,
            end: exercise.units.length,
            focusKeys: plan.focus.map((f) => f.key),
          },
        ]

  // Match each range to the corresponding plan block in order.
  let planCursor = 0
  const rawSchedule = ranges.map((range, index) => {
    let matchedBlock = plan.blocks[planCursor]
    for (let probe = planCursor; probe < plan.blocks.length; probe += 1) {
      if (plan.blocks[probe]?.kind === range.kind) {
        matchedBlock = plan.blocks[probe]
        planCursor = probe + 1
        break
      }
    }
    const rawMinutes = matchedBlock?.minutes ?? totalTargetMinutes / ranges.length
    const targetMs = Math.max(15_000, Math.round(rawMinutes * scale * 60_000))
    return {
      index,
      kind: range.kind,
      label: blockLabel(range.kind, plan.kind),
      start: range.start,
      end: range.end,
      targetMs,
      focusKeys: [...(matchedBlock?.focusKeys ?? range.focusKeys)],
      reviewKeys: [...(matchedBlock?.reviewKeys ?? [])],
      bigrams: [...(matchedBlock?.bigrams ?? [])],
      ...((matchedBlock?.targetWords?.length ?? 0) > 0
        ? { targetWords: [...(matchedBlock?.targetWords ?? [])] }
        : {}),
      ...((matchedBlock?.targetTerms?.length ?? 0) > 0
        ? { targetTerms: [...(matchedBlock?.targetTerms ?? [])] }
        : {}),
    }
  })

  // Attach any leading separator between consecutive blocks to the end of the
  // preceding block so each new block starts directly on a real word/line char.
  for (let i = 0; i < rawSchedule.length - 1; i += 1) {
    const current = rawSchedule[i]!
    const next = rawSchedule[i + 1]!
    const boundaryChar = exercise.units[current.end]
    if (
      (boundaryChar === ' ' || boundaryChar === '\n') &&
      next.start === current.end &&
      next.end > next.start + 1
    ) {
      current.end += 1
      next.start += 1
    }
  }

  return rawSchedule
}

/**
 * Returns the active block index for a given cursor position in `units`.
 * When `position` is at the end of the session, returns the final block index.
 */
export function activeBlockIndexForPosition(
  schedule: readonly BlockScheduleEntry[],
  position: number,
): number {
  if (schedule.length === 0) return 0
  for (let i = 0; i < schedule.length; i += 1) {
    const block = schedule[i]!
    if (position < block.end) return i
  }
  return schedule.length - 1
}

/**
 * Computes active typing milliseconds spent inside a specific unit range
 * `[start, end)` from the recorded engine event stream.
 */
export function computeBlockActiveMs(
  state: SessionState,
  start: number,
  end: number,
  liveTailMs = 0,
  isCurrentBlock = false,
): number {
  let activeMs = 0
  let prevT: number | null = null
  const threshold = state.pauseThresholdMs

  for (const event of state.events) {
    if (event.kind === 'pause') {
      prevT = event.t
      continue
    }
    if (event.kind === 'deadKeyPress') {
      if (prevT !== null && isCurrentBlock && state.position >= start && state.position < end) {
        const delta = event.t - prevT
        if (delta > 0 && delta <= threshold) activeMs += delta
      }
      prevT = event.t
      continue
    }
    const pos = event.position
    if (prevT !== null && pos >= start && pos < end) {
      const delta = event.t - prevT
      if (delta > 0 && delta <= threshold) {
        activeMs += delta
      }
    }
    prevT = event.t
  }

  if (isCurrentBlock && liveTailMs > 0) {
    activeMs += liveTailMs
  }
  return activeMs
}

/**
 * Computes transparent per-block performance metrics and evaluates the
 * `TRAINING_ENGINE.md` §8 block guardrail (<95% first-pass accuracy).
 */
export function computeBlockPerformance(
  state: SessionState,
  block: BlockScheduleEntry,
  options: {
    planTargetWpm: number
    completedByTimeCap?: boolean
    liveTailMs?: number
    isCurrentBlock?: boolean
  },
): BlockPerformance {
  const clampedStart = Math.max(0, Math.min(state.target.length, block.start))
  const clampedEnd = Math.max(clampedStart, Math.min(state.target.length, block.end))
  const targetUnits = clampedEnd - clampedStart

  const committedEnd = Math.max(
    0,
    state.position - (state.phase === 'error' ? 1 : 0),
  )
  const completedUnits = Math.max(
    0,
    Math.min(committedEnd, clampedEnd) - clampedStart,
  )

  let attemptedUnits = 0
  let firstAttemptCorrect = 0
  for (let i = clampedStart; i < clampedEnd; i += 1) {
    const attempt = state.firstAttempts[i]
    if (attempt === 'correct') {
      attemptedUnits += 1
      firstAttemptCorrect += 1
    } else if (attempt === 'wrong') {
      attemptedUnits += 1
    }
  }

  let errors = 0
  for (const event of state.events) {
    if (
      event.kind === 'insertWrong' &&
      event.position >= clampedStart &&
      event.position < clampedEnd
    ) {
      errors += 1
    }
  }

  const activeMs = computeBlockActiveMs(
    state,
    clampedStart,
    clampedEnd,
    options.liveTailMs ?? 0,
    options.isCurrentBlock ?? false,
  )
  const minutes = activeMs / 60_000
  const netWPM = minutes > 0 ? completedUnits / 5 / minutes : 0
  const firstPassAccuracy =
    attemptedUnits > 0 ? firstAttemptCorrect / attemptedUnits : 1

  const guardrailTriggered = attemptedUnits >= 15 && firstPassAccuracy < 0.95
  const easedTargetWpm = guardrailTriggered
    ? Math.max(20, Math.round(options.planTargetWpm * 0.9))
    : null

  return {
    index: block.index,
    kind: block.kind,
    label: block.label,
    start: clampedStart,
    end: clampedEnd,
    targetUnits,
    completedUnits,
    attemptedUnits,
    firstAttemptCorrect,
    errors,
    activeMs,
    netWPM,
    firstPassAccuracy,
    completedByTimeCap: options.completedByTimeCap ?? false,
    guardrailTriggered,
    easedTargetWpm,
  }
}

/**
 * Returns true when a block has reached its time cap AND the typist is at a
 * clean word or line boundary in `ready` state (never mid-word or mid-error).
 *
 * - For non-final blocks, triggers right after a separator is committed so the
 *   next block begins cleanly on its first character.
 * - For the final block, triggers right before a separator (at the end of a
 *   completed word/line) so the finished session never ends on a trailing space.
 */
export function isAtSoftBlockTimeCap(
  state: SessionState,
  block: BlockScheduleEntry,
  blockActiveMs: number,
  separator: string,
  isFinalBlock = false,
): boolean {
  if (state.phase !== 'ready') return false
  if (blockActiveMs < block.targetMs) return false
  if (state.position <= block.start || state.position >= block.end) return false
  if (isFinalBlock) {
    const nextChar = state.target[state.position]
    const prevChar = state.target[state.position - 1]
    return (
      (nextChar === separator || nextChar === ' ' || nextChar === '\n') &&
      prevChar !== separator &&
      prevChar !== ' ' &&
      prevChar !== '\n'
    )
  }
  const justCommitted = state.target[state.position - 1]
  return justCommitted === separator || justCommitted === ' ' || justCommitted === '\n'
}

export interface TrimmedBlockResult {
  exercise: Exercise
  state: SessionState
  schedule: BlockScheduleEntry[]
  removedUnits: number
}

/**
 * Cleanly trims untyped surplus characters `[state.position, block.end)` when a
 * block ends on its time cap at a word/line boundary.
 *
 * Preserves every engine invariant:
 * - Only operates in `ready` state when `block.start < state.position < block.end`.
 * - Every recorded event, timing sample, and hesitation lies strictly before
 *   `state.position`, so historical indices never shift.
 * - `state.buffer` continues to match `state.target.slice(0, state.position)`
 *   and `D === E` holds unchanged.
 */
export function trimCappedBlockTail(
  exercise: Exercise,
  state: SessionState,
  schedule: readonly BlockScheduleEntry[],
  blockIndex: number,
  separator: string,
): TrimmedBlockResult {
  const block = schedule[blockIndex]
  if (
    block === undefined ||
    state.phase !== 'ready' ||
    state.position <= block.start ||
    state.position >= block.end
  ) {
    return {
      exercise,
      state,
      schedule: [...schedule],
      removedUnits: 0,
    }
  }

  const cutStart = state.position
  let cutEnd = block.end
  // Guard against creating a double separator if the next block starts with one.
  if (
    cutStart > 0 &&
    state.target[cutStart - 1] === separator &&
    cutEnd < state.target.length &&
    state.target[cutEnd] === separator
  ) {
    cutEnd += 1
  }
  const removedUnits = cutEnd - cutStart

  // Remove the untyped tail `[cutStart, cutEnd)` from `state.target` and parallel arrays.
  const nextTarget = [
    ...state.target.slice(0, cutStart),
    ...state.target.slice(cutEnd),
  ]
  const nextFirstAttempts = [
    ...state.firstAttempts.slice(0, cutStart),
    ...state.firstAttempts.slice(cutEnd),
  ]
  const nextErrorCounts = [
    ...state.errorCountAtPosition.slice(0, cutStart),
    ...state.errorCountAtPosition.slice(cutEnd),
  ]
  const nextFirstErrors = [
    ...state.firstErrorAtPosition.slice(0, cutStart),
    ...state.firstErrorAtPosition.slice(cutEnd),
  ]
  const nextRepairs = [
    ...state.repairCompletedAt.slice(0, cutStart),
    ...state.repairCompletedAt.slice(cutEnd),
  ]

  const isNowFinished = state.position === nextTarget.length
  const nextState: SessionState = {
    ...state,
    target: nextTarget,
    firstAttempts: nextFirstAttempts,
    errorCountAtPosition: nextErrorCounts,
    firstErrorAtPosition: nextFirstErrors,
    repairCompletedAt: nextRepairs,
    phase: isNowFinished ? 'finished' : state.phase,
    endedAt: isNowFinished ? (state.lastEventAt ?? state.startedAt ?? 0) : state.endedAt,
  }

  const nextSchedule: BlockScheduleEntry[] = schedule.map((entry, idx) => {
    if (idx < blockIndex) return { ...entry }
    if (idx === blockIndex) {
      return { ...entry, end: cutStart }
    }
    return {
      ...entry,
      start: Math.max(cutStart, entry.start - removedUnits),
      end: Math.max(cutStart, entry.end - removedUnits),
    }
  })

  const nextText = nextTarget.join('')
  const nextWords = nextText === '' ? [] : nextText.split(separator)
  const nextBlockRanges: ExerciseBlockRange[] = nextSchedule.map((entry) => ({
    kind: entry.kind,
    start: entry.start,
    end: entry.end,
    focusKeys: [...entry.focusKeys],
  }))

  // Reconcile code snippetBlocks if present so line counts match `nextWords`.
  let nextSnippetBlocks = exercise.snippetBlocks
  if (exercise.snippetBlocks !== undefined) {
    const keptLines = nextWords.length
    const rebuilt: { id: string; lineCount: number }[] = []
    let remaining = keptLines
    for (const sb of exercise.snippetBlocks) {
      if (remaining <= 0) break
      const take = Math.min(sb.lineCount, remaining)
      rebuilt.push({ id: sb.id, lineCount: take })
      remaining -= take
    }
    nextSnippetBlocks = rebuilt
  }

  const nextExercise: Exercise = {
    ...exercise,
    text: nextText,
    units: nextTarget,
    words: nextWords,
    blockRanges: nextBlockRanges,
    snippetBlocks: nextSnippetBlocks,
    hash: hashString(`${exercise.contentId}|${exercise.seed}|${nextText}`),
  }

  return {
    exercise: nextExercise,
    state: nextState,
    schedule: nextSchedule,
    removedUnits,
  }
}

/**
 * Evaluates a completed block and returns the calm transition summary for the
 * UI breather panel, including any <95% accuracy pace-easing note.
 */
export function buildBlockTransition(
  state: SessionState,
  schedule: readonly BlockScheduleEntry[],
  completedIndex: number,
  options: {
    planTargetWpm: number
    completedByTimeCap: boolean
  },
): BlockTransitionSummary | null {
  const block = schedule[completedIndex]
  if (block === undefined) return null

  const completedBlock = computeBlockPerformance(state, block, {
    planTargetWpm: options.planTargetWpm,
    completedByTimeCap: options.completedByTimeCap,
  })
  const nextBlock = schedule[completedIndex + 1] ?? null

  const guardrailNote =
    completedBlock.guardrailTriggered && completedBlock.easedTargetWpm !== null
      ? `First-pass accuracy dipped below 95% (${(completedBlock.firstPassAccuracy * 100).toFixed(1)}%). Take a breath and aim around ${completedBlock.easedTargetWpm} WPM on the next block.`
      : null

  return {
    completedBlock,
    nextBlock,
    guardrailNote,
  }
}

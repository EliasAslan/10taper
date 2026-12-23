/**
 * Shared vocabulary for the pure training engine.
 *
 * Times are monotonic milliseconds taken from `event.timeStamp` (see
 * `docs/ARCHITECTURE.md` §7). The engine never reads a clock or a random
 * source; callers inject wall-clock time and seeds.
 */

/** Default delay before an idle gap is treated as a pause. */
export const DEFAULT_PAUSE_THRESHOLD_MS = 5_000

/** Physical modifier layer a character was produced on. */
export type Layer = 'base' | 'shift' | 'altgr' | 'dead' | 'other'

/* -------------------------------------------------------------------------- */
/* Normalized input events (produced by `src/input`, consumed by the engine)  */
/* -------------------------------------------------------------------------- */

/**
 * A dead key was pressed. It commits no text; the accent arrives later, when
 * the following keypress flushes it. Verified on Windows Chromium, see
 * `docs/phase-0-memo.md` §5.
 */
export interface DeadKeyInput {
  kind: 'deadKey'
  t: number
  code: string
  key: string
  layer: Layer
  repeat: boolean
}

export interface InsertInput {
  kind: 'insert'
  t: number
  /** Physical key, e.g. `BracketLeft`. */
  code: string
  /** Layout label, diagnostic only. Never the source of truth for `char`. */
  key: string
  /** One committed text unit. Multi-unit strings are split defensively. */
  char: string
  layer: Layer
  repeat: boolean
  /** True when this unit was flushed from a pending dead key. */
  fromDeadKey: boolean
  composition: boolean
  /**
   * True for units synthesized by the app rather than typed one by one
   * (e.g. code auto-indent on Tab). They never produce timing samples or
   * hesitations, and they break the timing chain for the next key.
   */
  synthetic?: boolean
}

export interface BackspaceInput {
  kind: 'backspace'
  t: number
  repeat: boolean
}

export interface BlurInput {
  kind: 'blur'
  t: number
}

export interface FocusInput {
  kind: 'focus'
  t: number
}

export type InputEvent =
  | DeadKeyInput
  | InsertInput
  | BackspaceInput
  | BlurInput
  | FocusInput

/* -------------------------------------------------------------------------- */
/* Session state                                                              */
/* -------------------------------------------------------------------------- */

export type FirstAttempt = 'unset' | 'correct' | 'wrong'
export type SessionPhase = 'ready' | 'error' | 'finished'

export interface InsertCorrectEvent {
  kind: 'insertCorrect'
  seq: number
  t: number
  position: number
  char: string
  code: string
  layer: Layer
  fromDeadKey: boolean
  /** True when this was the first attempt at the position. */
  firstAttempt: boolean
}

export interface InsertWrongEvent {
  kind: 'insertWrong'
  seq: number
  t: number
  position: number
  expectedChar: string
  actualChar: string
  actualCode: string
  layer: Layer
  attemptIndexAtPosition: number
  fromDeadKey: boolean
  /** True when this was the first attempt at the position. */
  firstAttempt: boolean
  /**
   * Filled when the position is finally correct. Per
   * `docs/TRAINING_ENGINE.md` §4.3 this is measured from the *first* wrong
   * insertion at the position, so only the earliest error carries it.
   */
  repairLatencyMs?: number
}

export interface CorrectBackspaceEvent {
  kind: 'correctBackspace'
  seq: number
  t: number
  position: number
  deletedChar: string
  deletedExpected: string
  /** Seq of the `insertWrong` this repaired, or null if it was already gone. */
  linkedErrorSeq: number | null
  /** Time from the linked wrong insertion to this Backspace. */
  cycleMs: number
}

export interface IdleDeleteEvent {
  kind: 'idleDelete'
  seq: number
  t: number
  position: number
}

export interface BlockedInputEvent {
  kind: 'blockedInput'
  seq: number
  t: number
  position: number
  attemptedChar: string
  attemptedCode: string
}

export interface PauseEvent {
  kind: 'pause'
  seq: number
  t: number
  position: number
  durationMs: number
}

export interface DeadKeyRecord {
  kind: 'deadKeyPress'
  seq: number
  t: number
  code: string
  layer: Layer
}

export type RecordedEvent =
  | InsertCorrectEvent
  | InsertWrongEvent
  | CorrectBackspaceEvent
  | IdleDeleteEvent
  | BlockedInputEvent
  | PauseEvent
  | DeadKeyRecord

/** A valid interval from position `from` to position `to`. */
export interface TimingSample {
  from: number
  to: number
  ms: number
}

/** An interval excluded from timing because it is outside [30, 1000] ms. */
export interface Hesitation {
  position: number
  ms: number
  reason: 'tooFast' | 'tooSlow'
}

export interface SessionConfig {
  target: string
  /** Gaps longer than this are pauses, not typing. Default 5000 ms. */
  pauseThresholdMs?: number
}

export interface TimingState {
  /** Position and time the next valid interval starts from. */
  anchor: { position: number; t: number } | null
  /** An error, Backspace, or blocked input invalidates the next interval. */
  interrupted: boolean
  /** A dead key waiting to be flushed by the next committed unit. */
  pendingDeadKey: { t: number; code: string; layer: Layer } | null
  /** Start of a window-blur pause, closed when focus returns. */
  pauseStartedAt: number | null
}

export interface SessionState {
  target: string[]
  /** Committed text. Equals the target except for at most one wrong unit. */
  buffer: string[]
  position: number
  phase: SessionPhase
  firstAttempts: FirstAttempt[]
  events: RecordedEvent[]
  seq: number
  startedAt: number | null
  endedAt: number | null
  lastEventAt: number | null
  activeMs: number
  /** Seq of the pending `insertWrong`, if the session is in `error`. */
  pendingErrorSeq: number | null
  errorCountAtPosition: number[]
  firstErrorAtPosition: Array<number | null>
  repairCompletedAt: Array<number | null>
  pauseThresholdMs: number
  timing: TimingState
  samples: TimingSample[]
  hesitations: Hesitation[]
}

/* -------------------------------------------------------------------------- */
/* Session results                                                            */
/* -------------------------------------------------------------------------- */

export type SessionKind = 'natural' | 'code'

export interface SessionMeta {
  id: string
  profileId: string
  kind: SessionKind
  contentId: string
  contentVersion: string
  exerciseHash: string
  seed: number
  /** Wall-clock epoch ms at the first keystroke. */
  startedAtEpoch: number
}

export interface SessionMetrics {
  completed: boolean
  targetUnits: number
  reachedUnits: number
  firstAttemptCorrect: number
  errors: number
  corrections: number
  blocked: number
  idleDeletes: number
  hesitations: number
  pauses: number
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

export interface SessionSummary {
  id: string
  profileId: string
  kind: SessionKind
  contentId: string
  contentVersion: string
  exerciseHash: string
  seed: number
  startedAtEpoch: number
  durationMs: number
  activeMs: number
  target: string
  /** Number of committed units when the session stopped. */
  reachedUnits: number
  completed: boolean
  metrics: SessionMetrics
  errors: InsertWrongEvent[]
  samples: TimingSample[]
  hesitations: Hesitation[]
}

/* -------------------------------------------------------------------------- */
/* Content                                                                    */
/* -------------------------------------------------------------------------- */

export type Band = 1 | 2 | 3
export type ContentLanguage = 'de' | 'en' | 'code'

export interface ContentUnit {
  text: string
  band: Band
  tags?: readonly string[]
  /** Related lines are selected and emitted together as a curated snippet. */
  snippetId?: string
  /** Zero-based source order within `snippetId`. */
  lineOrder?: number
}

/**
 * Versioned content. The engine only sees this interface; packs live in
 * `src/content/`. `hash` makes generation reproducible across content edits.
 */
export interface ContentPack {
  id: string
  profileId: string
  language: ContentLanguage
  version: string
  hash: string
  separator: string
  units: readonly ContentUnit[]
}

export interface ExerciseBlockRange {
  kind: 'warmup' | 'focusA' | 'focusB' | 'integration' | 'flow'
  /** Inclusive unit index in `units` / `text`. */
  start: number
  /** Exclusive unit index in `units` / `text`. */
  end: number
  focusKeys: string[]
}

export interface Exercise {
  text: string
  units: string[]
  words: string[]
  /** Source snippet ids included in this exercise, used for profile rotation. */
  snippetIds: string[]
  /** Ordered snippet blocks for multi-line code editor presentation. */
  snippetBlocks?: readonly { id: string; lineCount: number }[]
  /** Proportional pedagogical block boundaries across `units`. */
  blockRanges?: readonly ExerciseBlockRange[]
  hash: string
  seed: number
  contentId: string
  contentVersion: string
  focusKeys: string[]
  generatedAt: number
  notes: string[]
}

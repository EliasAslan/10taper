import { computeSessionMetrics } from './metrics'
import { DEFAULT_PAUSE_THRESHOLD_MS } from './types'
import type {
  BackspaceInput,
  InsertInput,
  InputEvent,
  RecordedEvent,
  SessionConfig,
  SessionMeta,
  SessionState,
  SessionSummary,
  TimingState,
} from './types'

/**
 * Insert-and-correct state machine.
 *
 * Pure: every call returns a new state. Events are immutable; the only field
 * filled in later is `repairLatencyMs` on the earliest error at a position,
 * which is replaced structurally rather than mutated in place.
 *
 * Semantics are owned by `docs/TRAINING_ENGINE.md` §3.
 */
export function createSession(config: SessionConfig): SessionState {
  const units = Array.from(config.target)
  const pauseThresholdMs = config.pauseThresholdMs ?? DEFAULT_PAUSE_THRESHOLD_MS

  return {
    target: units,
    buffer: [],
    position: 0,
    phase: units.length === 0 ? 'finished' : 'ready',
    firstAttempts: units.map(() => 'unset'),
    events: [],
    seq: 0,
    startedAt: null,
    endedAt: units.length === 0 ? 0 : null,
    lastEventAt: null,
    activeMs: 0,
    pendingErrorSeq: null,
    errorCountAtPosition: units.map(() => 0),
    firstErrorAtPosition: units.map(() => null),
    repairCompletedAt: units.map(() => null),
    pauseThresholdMs,
    timing: emptyTiming(),
    samples: [],
    hesitations: [],
  }
}

export function applyInput(state: SessionState, event: InputEvent): SessionState {
  if (state.phase === 'finished') return state

  const floor = lastKnownTime(state)
  const t = monotonicTime(floor, event.t)

  if (event.kind === 'focus') return applyFocus(state, t)
  if (event.kind === 'blur') return applyBlur(state, t)

  // Ignore OS key repeats before starting the clock or advancing activeMs.
  if (event.repeat) return state

  const next = cloneState(state)

  if (next.startedAt === null && (event.kind === 'insert' || event.kind === 'deadKey')) {
    next.startedAt = t
  }

  advanceClock(next, t)

  if (event.kind === 'deadKey') {
    // In `error`, character input is blocked until Backspace. A dead key is
    // input too: record it and drop any pending accent rather than letting a
    // later commit leak into the locked position.
    if (next.phase === 'error') {
      next.seq += 1
      next.events.push({
        kind: 'blockedInput',
        seq: next.seq,
        t,
        position: next.position,
        attemptedChar: '',
        attemptedCode: event.code,
      })
      next.timing.pendingDeadKey = null
      return next
    }
    next.seq += 1
    next.events.push({
      kind: 'deadKeyPress',
      seq: next.seq,
      t,
      code: event.code,
      layer: event.layer,
    })
    next.timing.pendingDeadKey = { t, code: event.code, layer: event.layer }
    return next
  }

  if (event.kind === 'backspace') {
    applyBackspace(next, event, t)
    return next
  }

  applyInsert(next, event, t)
  return next
}

/**
 * Finishes a session and returns its summary. Throws when the target is not
 * complete; a session can never finish with uncorrected text.
 */
export function finishSession(state: SessionState, meta: SessionMeta): SessionSummary {
  if (state.phase !== 'finished') {
    throw new Error(
      `Session cannot finish: phase=${state.phase}, position=${state.position}/${state.target.length}`,
    )
  }
  if (state.position !== state.target.length) {
    throw new Error(
      `Session cannot finish: position=${state.position}/${state.target.length}`,
    )
  }
  return summariseSession(state, meta)
}

/**
 * Builds a summary for a finished or abandoned session. Stats aggregation
 * ignores incomplete summaries unless explicitly asked to include them.
 */
export function summariseSession(
  state: SessionState,
  meta: SessionMeta,
): SessionSummary {
  const completed =
    state.phase === 'finished' && state.position === state.target.length
  const errors = state.events.filter(
    (event): event is Extract<RecordedEvent, { kind: 'insertWrong' }> =>
      event.kind === 'insertWrong',
  )
  const metrics = computeSessionMetrics(state)

  return {
    id: meta.id,
    profileId: meta.profileId,
    kind: meta.kind,
    contentId: meta.contentId,
    contentVersion: meta.contentVersion,
    exerciseHash: meta.exerciseHash,
    seed: meta.seed,
    startedAtEpoch: meta.startedAtEpoch,
    durationMs: metrics.wallMs,
    activeMs: metrics.activeMs,
    target: state.target.join(''),
    reachedUnits: state.position,
    completed,
    metrics,
    errors: errors.map((error) => ({ ...error })),
    samples: state.samples.map((sample) => ({ ...sample })),
    hesitations: state.hesitations.map((hesitation) => ({ ...hesitation })),
  }
}

export function committedText(state: SessionState): string {
  return state.buffer.join('')
}

/* -------------------------------------------------------------------------- */
/* Internals                                                                  */
/* -------------------------------------------------------------------------- */

function emptyTiming(): TimingState {
  return {
    anchor: null,
    interrupted: false,
    pendingDeadKey: null,
    pauseStartedAt: null,
  }
}

function cloneState(state: SessionState): SessionState {
  return {
    ...state,
    buffer: [...state.buffer],
    firstAttempts: [...state.firstAttempts],
    events: [...state.events],
    errorCountAtPosition: [...state.errorCountAtPosition],
    firstErrorAtPosition: [...state.firstErrorAtPosition],
    repairCompletedAt: [...state.repairCompletedAt],
    timing: {
      ...state.timing,
      anchor: state.timing.anchor === null ? null : { ...state.timing.anchor },
      pendingDeadKey:
        state.timing.pendingDeadKey === null
          ? null
          : { ...state.timing.pendingDeadKey },
    },
    samples: [...state.samples],
    hesitations: [...state.hesitations],
  }
}

function lastKnownTime(state: SessionState): number | null {
  let max: number | null = state.startedAt
  if (state.lastEventAt !== null && (max === null || state.lastEventAt > max)) {
    max = state.lastEventAt
  }
  if (
    state.timing.pauseStartedAt !== null &&
    (max === null || state.timing.pauseStartedAt > max)
  ) {
    max = state.timing.pauseStartedAt
  }
  const lastRecorded = state.events.at(-1)?.t
  if (lastRecorded !== undefined && (max === null || lastRecorded > max)) {
    max = lastRecorded
  }
  return max
}

function monotonicTime(last: number | null, candidate: number): number {
  if (last !== null && candidate < last) return last
  return candidate
}

function advanceClock(state: SessionState, t: number): void {
  if (state.lastEventAt !== null) {
    const delta = t - state.lastEventAt
    if (delta > 0) {
      if (delta <= 1000) {
        state.activeMs += delta
      } else if (delta > state.pauseThresholdMs) {
        state.seq += 1
        state.events.push({
          kind: 'pause',
          seq: state.seq,
          t,
          position: state.position,
          durationMs: delta - state.pauseThresholdMs,
        })
      }
    }
  }
  state.lastEventAt = t
}

function applyFocus(state: SessionState, t: number): SessionState {
  const next = cloneState(state)
  const pauseStartedAt = next.timing.pauseStartedAt
  if (pauseStartedAt !== null) {
    const durationMs = Math.max(0, t - pauseStartedAt)
    if (next.startedAt !== null) {
      next.seq += 1
      next.events.push({
        kind: 'pause',
        seq: next.seq,
        t,
        position: next.position,
        durationMs,
      })
      if (durationMs > next.pauseThresholdMs) {
        next.hesitations.push({
          position: next.position,
          ms: durationMs,
          reason: 'tooSlow',
        })
      }
    }
    next.timing.pauseStartedAt = null
  }
  if (next.startedAt !== null) {
    next.lastEventAt = t
  }
  return next
}

function applyBlur(state: SessionState, t: number): SessionState {
  const next = cloneState(state)
  if (next.lastEventAt !== null) {
    const delta = t - next.lastEventAt
    if (delta > 0 && delta <= 1000) next.activeMs += delta
  }
  next.lastEventAt = null
  next.timing.pendingDeadKey = null
  next.timing.anchor = null
  next.timing.interrupted = true
  if (next.startedAt !== null && next.timing.pauseStartedAt === null) {
    next.timing.pauseStartedAt = t
  }
  return next
}

function applyInsert(state: SessionState, event: InsertInput, t: number): void {
  const units = Array.from(event.char)
  if (units.length === 0) return

  for (let index = 0; index < units.length; index += 1) {
    const unit = units[index]
    if (unit === undefined) continue
    applyInsertUnit(state, unit, event, t, index === 0 && event.fromDeadKey)
    if (state.phase === 'finished') break
  }
}

function applyInsertUnit(
  state: SessionState,
  char: string,
  event: InsertInput,
  t: number,
  fromDeadKey: boolean,
): void {
  if (state.phase === 'error') {
    state.seq += 1
    state.events.push({
      kind: 'blockedInput',
      seq: state.seq,
      t,
      position: state.position,
      attemptedChar: char,
      attemptedCode: event.code,
    })
    state.timing.anchor = null
    state.timing.interrupted = true
    state.timing.pendingDeadKey = null
    return
  }

  if (state.phase !== 'ready') return

  const position = state.position
  const expected = state.target[position]
  if (expected === undefined) return

  if (char === expected) {
    commitCorrect(state, position, char, event, t, fromDeadKey)
    return
  }

  commitWrong(state, position, expected, char, event, t, fromDeadKey)
}

function commitCorrect(
  state: SessionState,
  position: number,
  char: string,
  event: InsertInput,
  t: number,
  fromDeadKey: boolean,
): void {
  const wasFirstAttempt = state.firstAttempts[position] === 'unset'

  state.buffer.push(char)
  state.position = position + 1
  if (wasFirstAttempt) state.firstAttempts[position] = 'correct'

  if (state.firstAttempts[position] === 'wrong') {
    state.repairCompletedAt[position] = t
    fillRepairLatency(state, position, t)
  }

  state.seq += 1
  state.events.push({
    kind: 'insertCorrect',
    seq: state.seq,
    t,
    position,
    char,
    code: event.code,
    layer: event.layer,
    fromDeadKey,
    firstAttempt: wasFirstAttempt,
  })

  if (event.synthetic === true) {
    // Synthesized units (auto-indent) are never timed and break the chain.
    state.timing.anchor = null
    state.timing.interrupted = true
    state.timing.pendingDeadKey = null
  } else if (fromDeadKey) {
    // Record the transition into the dead-key strike when preceded by a clean
    // anchor, and start the following character's interval from `deadT` so the
    // extra flush keypress is accounted for.
    const deadT = state.timing.pendingDeadKey?.t ?? t
    recordTimingSample(state, position, deadT)
    state.timing.anchor = { position, t: deadT }
    state.timing.interrupted = false
    state.timing.pendingDeadKey = null
  } else {
    recordTimingSample(state, position, t)
    state.timing.anchor = { position, t }
    state.timing.interrupted = false
    state.timing.pendingDeadKey = null
  }

  if (state.position === state.target.length) {
    state.phase = 'finished'
    state.endedAt = t
  }
}

function commitWrong(
  state: SessionState,
  position: number,
  expected: string,
  char: string,
  event: InsertInput,
  t: number,
  fromDeadKey: boolean,
): void {
  const wasFirstAttempt = state.firstAttempts[position] === 'unset'
  const attemptIndex = state.errorCountAtPosition[position] + 1

  state.seq += 1
  state.events.push({
    kind: 'insertWrong',
    seq: state.seq,
    t,
    position,
    expectedChar: expected,
    actualChar: char,
    actualCode: event.code,
    layer: event.layer,
    attemptIndexAtPosition: attemptIndex,
    fromDeadKey,
    firstAttempt: wasFirstAttempt,
  })

  state.buffer.push(char)
  state.position = position + 1
  if (wasFirstAttempt) state.firstAttempts[position] = 'wrong'
  state.errorCountAtPosition[position] = attemptIndex
  state.firstErrorAtPosition[position] ??= t
  state.pendingErrorSeq = state.seq
  state.phase = 'error'
  state.timing.anchor = null
  state.timing.interrupted = true
  state.timing.pendingDeadKey = null
}

function recordTimingSample(state: SessionState, position: number, t: number): void {
  const anchor = state.timing.anchor
  if (anchor === null || state.timing.interrupted) return
  if (anchor.position !== position - 1) return

  // Both endpoints must be first-attempt correct. Intervals that start at a
  // repaired position never contribute timing samples (TRAINING_ENGINE §5).
  if (state.firstAttempts[anchor.position] !== 'correct') return
  if (state.firstAttempts[position] !== 'correct') return

  const ms = t - anchor.t
  if (ms >= 30 && ms <= 1000) {
    state.samples.push({ from: position - 1, to: position, ms })
  } else {
    state.hesitations.push({
      position,
      ms,
      reason: ms < 30 ? 'tooFast' : 'tooSlow',
    })
  }
}

function elapsedExcludingPauses(
  start: number,
  end: number,
  events: readonly RecordedEvent[],
): number {
  const elapsed = Math.max(0, end - start)
  let paused = 0
  for (const event of events) {
    if (event.kind !== 'pause') continue
    const pauseStart = event.t - event.durationMs
    const overlap = Math.max(
      0,
      Math.min(end, event.t) - Math.max(start, pauseStart),
    )
    paused += overlap
  }
  return Math.max(0, elapsed - paused)
}

function fillRepairLatency(
  state: SessionState,
  position: number,
  t: number,
): void {
  for (let index = 0; index < state.events.length; index += 1) {
    const event = state.events[index]
    if (
      event !== undefined &&
      event.kind === 'insertWrong' &&
      event.position === position
    ) {
      if (event.repairLatencyMs === undefined) {
        state.events[index] = {
          ...event,
          repairLatencyMs: elapsedExcludingPauses(event.t, t, state.events),
        }
      }
      return
    }
  }
}

function applyBackspace(
  state: SessionState,
  event: BackspaceInput,
  t: number,
): void {
  // Holding Backspace deletes once; repeats are ignored.
  if (event.repeat) return
  state.timing.pendingDeadKey = null

  if (state.phase === 'error') {
    const position = state.position - 1
    const errorSeq = state.pendingErrorSeq
    const deletedChar = state.buffer.pop() ?? ''
    const linked = errorSeq === null ? undefined : findEvent(state, errorSeq)

    state.position = position
    state.phase = 'ready'
    state.pendingErrorSeq = null
    state.timing.anchor = null
    state.timing.interrupted = true

    state.seq += 1
    state.events.push({
      kind: 'correctBackspace',
      seq: state.seq,
      t,
      position,
      deletedChar,
      deletedExpected: state.target[position] ?? '',
      linkedErrorSeq: errorSeq,
      cycleMs: linked === undefined ? 0 : elapsedExcludingPauses(linked.t, t, state.events),
    })
    return
  }

  if (state.phase === 'ready') {
    state.timing.anchor = null
    state.timing.interrupted = true
    state.seq += 1
    state.events.push({
      kind: 'idleDelete',
      seq: state.seq,
      t,
      position: state.position,
    })
  }
}

function findEvent(state: SessionState, seq: number): RecordedEvent | undefined {
  return state.events.find((event) => event.seq === seq)
}

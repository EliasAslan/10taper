import type {
  BackspaceInput,
  ErrorRecord,
  InputEvent,
  InsertInput,
  SessionState,
} from './types'

/**
 * Phase 0 prototype of the insert-and-correct state machine.
 * Pure: every call returns a new state, except that an already-finished
 * session is returned unchanged.
 */
export function createSession(target: string): SessionState {
  const units = Array.from(target)

  return {
    target: units,
    buffer: [],
    position: 0,
    phase: units.length === 0 ? 'finished' : 'ready',
    firstAttempts: units.map(() => 'unset'),
    errors: [],
    corrections: [],
    blocked: [],
    idleDeletes: [],
    eventSeq: 0,
    startedAt: null,
    endedAt: units.length === 0 ? 0 : null,
    lastEventAt: null,
    activeMs: 0,
    pendingErrorId: null,
    firstErrorAtPosition: units.map(() => null),
    errorCountAtPosition: units.map(() => 0),
    repairCompletedAt: units.map(() => null),
  }
}

export function applyInput(state: SessionState, event: InputEvent): SessionState {
  if (state.phase === 'finished') {
    return state
  }

  if (event.kind === 'blur') {
    const next = cloneState(state)
    if (state.lastEventAt !== null) {
      const delta = event.t - state.lastEventAt
      if (delta > 0 && delta <= 1000) {
        next.activeMs += delta
      }
    }
    next.lastEventAt = null
    return next
  }

  if (event.kind === 'focus') {
    const next = cloneState(state)
    next.lastEventAt = event.t
    return next
  }

  const next = cloneState(state)
  const t =
    state.lastEventAt !== null && event.t < state.lastEventAt
      ? state.lastEventAt
      : event.t

  if (next.startedAt === null) {
    next.startedAt = t
  }

  if (state.lastEventAt !== null) {
    const delta = t - state.lastEventAt
    if (delta > 0 && delta <= 1000) {
      next.activeMs += delta
    }
  }

  next.lastEventAt = t
  next.eventSeq += 1

  return event.kind === 'insert'
    ? applyInsert(next, event, t)
    : applyBackspace(next, event, t)
}

export function finishSession(state: SessionState): SessionState {
  if (state.phase !== 'finished') {
    throw new Error(
      `Session cannot finish: phase=${state.phase}, position=${state.position}/${state.target.length}`,
    )
  }
  return state
}

export function committedText(state: SessionState): string {
  return state.buffer.join('')
}

function applyInsert(
  state: SessionState,
  event: InsertInput,
  t: number,
): SessionState {
  // Key repeat must never create phantom characters or errors.
  if (event.repeat || event.char.length === 0) {
    return state
  }

  if (state.phase === 'error') {
    state.blocked.push({
      id: state.eventSeq,
      seq: state.eventSeq,
      t,
      position: state.position,
      attemptedCode: event.code,
      attemptedChar: event.char,
    })
    return state
  }

  if (state.phase !== 'ready') {
    return state
  }

  const position = state.position
  const expected = state.target[position]

  if (expected === undefined) {
    return state
  }

  if (event.char === expected) {
    state.buffer.push(event.char)
    state.position = position + 1

    if (state.firstAttempts[position] === 'unset') {
      state.firstAttempts[position] = 'correct'
    }

    if (state.firstAttempts[position] === 'wrong') {
      state.repairCompletedAt[position] = t
      state.errors = state.errors.map((error) =>
        error.position === position && error.repairLatencyMs === undefined
          ? { ...error, repairLatencyMs: t - error.t }
          : error,
      )
    }

    if (state.position === state.target.length) {
      state.phase = 'finished'
      state.endedAt = t
    }

    return state
  }

  const error: ErrorRecord = {
    id: state.eventSeq,
    seq: state.eventSeq,
    t,
    position,
    expectedChar: expected,
    actualChar: event.char,
    // Phase 0 target units do not carry physical codes yet.
    expectedCode: '',
    actualCode: event.code,
    layer: event.layer,
    attemptIndexAtPosition: state.errorCountAtPosition[position] + 1,
  }

  state.buffer.push(event.char)
  state.firstAttempts[position] = 'wrong'
  state.errorCountAtPosition[position] += 1
  state.firstErrorAtPosition[position] ??= t
  state.errors.push(error)
  state.pendingErrorId = error.id
  state.position = position + 1
  state.phase = 'error'

  return state
}

function applyBackspace(
  state: SessionState,
  event: BackspaceInput,
  t: number,
): SessionState {
  // Holding Backspace deletes once; repeats are flagged and ignored.
  if (event.repeat) {
    return state
  }

  if (state.phase === 'error') {
    const position = state.position - 1
    const errorId = state.pendingErrorId
    const linkedError = state.errors.find((error) => error.id === errorId)
    const deletedChar = state.buffer.pop() ?? ''

    state.position = position
    state.phase = 'ready'
    state.pendingErrorId = null
    state.corrections.push({
      id: state.eventSeq,
      seq: state.eventSeq,
      t,
      position,
      deletedChar,
      deletedExpected: state.target[position] ?? '',
      linkedErrorId: errorId,
      cycleMs: linkedError ? t - linkedError.t : 0,
    })

    return state
  }

  if (state.phase === 'ready') {
    state.idleDeletes.push({
      id: state.eventSeq,
      seq: state.eventSeq,
      t,
      position: state.position,
    })
  }

  return state
}

function cloneState(state: SessionState): SessionState {
  return {
    ...state,
    target: [...state.target],
    buffer: [...state.buffer],
    firstAttempts: [...state.firstAttempts],
    errors: state.errors.map((error) => ({ ...error })),
    corrections: [...state.corrections],
    blocked: [...state.blocked],
    idleDeletes: [...state.idleDeletes],
    firstErrorAtPosition: [...state.firstErrorAtPosition],
    errorCountAtPosition: [...state.errorCountAtPosition],
    repairCompletedAt: [...state.repairCompletedAt],
  }
}

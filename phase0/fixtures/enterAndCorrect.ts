import type { BackspaceInput, InputEvent, InsertInput } from '../engine/types'

export const FIXTURE_TARGET = 'abcdefghijklmnopqrstuvwxyz0123456789abcd'

type FixtureEvent = Omit<InsertInput, 't'> | Omit<BackspaceInput, 't'>

const MISTAKES = new Map<number, number>([
  [3, 1],
  [10, 2],
  [22, 1],
  [35, 1],
])

const IDLE_BACKSPACE_POSITIONS = new Set([20, 30])
const REPEAT_POSITION = 15
const START_T = 1000
const STEP_MS = 100

/**
 * A deterministic 58-event fixture for insert-and-correct.
 *
 * Contents:
 * - 40 successful insertions
 * - 5 wrong insertions (position 10 is wrong twice)
 * - 5 blocked insertions (the correct key pressed before Backspace)
 * - 5 correction backspaces
 * - 2 idle backspaces in `ready`
 * - 1 repeat insertion that must be ignored
 */
export function buildEnterAndCorrectFixture(): {
  target: string
  events: InputEvent[]
  expected: {
    targetUnits: number
    firstAttemptCorrect: number
    errors: number
    corrections: number
    idleDeletes: number
    blocked: number
    wallMs: number
    activeMs: number
    firstAttemptWrongPositions: number[]
    repairLatenciesMs: number[]
  }
} {
  const events: InputEvent[] = []
  let t = START_T

  const push = (event: FixtureEvent) => {
    events.push({ ...event, t } as InputEvent)
    t += STEP_MS
  }

  const insertCorrect = (position: number) => {
    const char = FIXTURE_TARGET[position]
    if (char === undefined) {
      throw new Error(`No target character at position ${position}`)
    }
    push({
      kind: 'insert',
      code: codeFor(char),
      key: char,
      char,
      layer: 'base',
      repeat: false,
      composition: false,
    })
  }

  for (let position = 0; position < FIXTURE_TARGET.length; position += 1) {
    if (position === REPEAT_POSITION) {
      const char = FIXTURE_TARGET[position]
      if (char === undefined) {
        throw new Error(`No target character at position ${position}`)
      }
      push({
        kind: 'insert',
        code: codeFor(char),
        key: char,
        char,
        layer: 'base',
        repeat: true,
        composition: false,
      })
    }

    if (IDLE_BACKSPACE_POSITIONS.has(position)) {
      push({ kind: 'backspace', repeat: false })
    }

    const wrongAttempts = MISTAKES.get(position) ?? 0
    for (let attempt = 0; attempt < wrongAttempts; attempt += 1) {
      push({
        kind: 'insert',
        code: 'KeyX',
        key: 'x',
        char: 'X',
        layer: 'base',
        repeat: false,
        composition: false,
      })
      // The user presses the correct key while still in `error`; this is blocked.
      insertCorrect(position)
      push({ kind: 'backspace', repeat: false })
    }

    insertCorrect(position)
  }

  return {
    target: FIXTURE_TARGET,
    events,
    expected: {
      targetUnits: FIXTURE_TARGET.length,
      firstAttemptCorrect: FIXTURE_TARGET.length - MISTAKES.size,
      errors: 5,
      corrections: 5,
      idleDeletes: 2,
      blocked: 5,
      wallMs: (events.length - 1) * STEP_MS,
      activeMs: (events.length - 1) * STEP_MS,
      firstAttemptWrongPositions: [...MISTAKES.keys()],
      repairLatenciesMs: [300, 600, 300, 300, 300],
    },
  }
}

function codeFor(char: string): string {
  if (/^[a-z]$/.test(char)) {
    return `Key${char.toUpperCase()}`
  }
  if (/^[0-9]$/.test(char)) {
    return `Digit${char}`
  }
  return 'Unknown'
}

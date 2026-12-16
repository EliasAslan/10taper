import { charToKey } from './layout'
import { createRng } from './prng'
import type { InputEvent, Layer } from './types'

/**
 * Deterministic simulated typist. Used by tests to prove that ranking
 * converges to injected weaknesses and does not oscillate. It is not shipped
 * in the UI.
 */

export interface TypistSkill {
  /** Base milliseconds per unit before key modifiers. */
  baseMs: number
  /** Fractional jitter, e.g. 0.15 for ±15 %. */
  jitter?: number
  /** Per-expected-character timing multiplier. */
  keySpeed?: Readonly<Record<string, number>>
  /** Per-expected-character error probability. */
  keyErrorRate?: Readonly<Record<string, number>>
  defaultErrorRate?: number
  /** Milliseconds between a wrong insertion and its Backspace. */
  repairMs?: number
  /** Explicit wrong character per expected character. */
  confusion?: Readonly<Record<string, string>>
}

export interface SimulateOptions {
  seed: number
  startT?: number
  /** Add an extra pause before one position. */
  pauseAt?: { position: number; ms: number }
}

export function simulateSession(
  target: string,
  skill: TypistSkill,
  options: SimulateOptions,
): InputEvent[] {
  const rng = createRng(options.seed)
  const units = Array.from(target)
  const events: InputEvent[] = []
  let t = options.startT ?? 1000
  const jitter = skill.jitter ?? 0
  const defaultErrorRate = skill.defaultErrorRate ?? 0
  const repairMs = skill.repairMs ?? 350

  for (let position = 0; position < units.length; position += 1) {
    const char = units[position]
    if (char === undefined) continue
    const typing = charToKey(char)
    if (typing === null) {
      throw new Error(`Simulated target contains untypeable character ${JSON.stringify(char)}`)
    }

    const multiplier = skill.keySpeed?.[char] ?? 1
    const jitterFactor = 1 + jitter * (rng.next() * 2 - 1)
    let delay = Math.max(10, skill.baseMs * multiplier * jitterFactor)
    if (options.pauseAt?.position === position) delay += options.pauseAt.ms
    t += delay

    const errorRate = skill.keyErrorRate?.[char] ?? defaultErrorRate
    if (rng.chance(errorRate)) {
      const wrong = wrongCharacter(char, skill, rng)
      events.push(insertAt(wrong, t))
      t += repairMs
      events.push({ kind: 'backspace', t, repeat: false })
      t += 40
    }

    if (typing.dead) {
      events.push({
        kind: 'deadKey',
        t,
        code: typing.code,
        key: 'Dead',
        layer: 'dead',
        repeat: false,
      })
      t += 30
      events.push({
        kind: 'insert',
        t,
        code: typing.code,
        key: char,
        char,
        layer: 'dead',
        repeat: false,
        fromDeadKey: true,
        composition: false,
      })
    } else {
      events.push(insertAt(char, t))
    }
  }

  return events
}

function insertAt(char: string, t: number): InputEvent {
  const typing = charToKey(char)
  if (typing === null) {
    throw new Error(`Cannot type simulated character ${JSON.stringify(char)}`)
  }
  const layer: Layer = typing.layer
  return {
    kind: 'insert',
    t,
    code: typing.code,
    key: char,
    char,
    layer,
    repeat: false,
    fromDeadKey: false,
    composition: false,
  }
}

function wrongCharacter(
  expected: string,
  skill: TypistSkill,
  rng: ReturnType<typeof createRng>,
): string {
  const explicit = skill.confusion?.[expected]
  if (explicit !== undefined && explicit !== expected && charToKey(explicit) !== null) {
    return explicit
  }

  if (/[a-z]/.test(expected)) {
    const code = expected.charCodeAt(0)
    const next = String.fromCharCode(((code - 97 + 1) % 26) + 97)
    return next
  }
  if (/[A-Z]/.test(expected)) {
    const code = expected.charCodeAt(0)
    return String.fromCharCode(((code - 65 + 1) % 26) + 65)
  }
  if (/[0-9]/.test(expected)) {
    const digit = Number(expected)
    return String((digit + 1) % 10)
  }

  const fallback = 'x'
  if (charToKey(fallback) !== null && fallback !== expected) return fallback
  const candidates = Array.from('abcdefghijklmnopqrstuvwxyz').filter(
    (char) => char !== expected,
  )
  return rng.pick(candidates) ?? 'x'
}

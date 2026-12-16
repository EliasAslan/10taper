import type { Layer } from './types'

/**
 * Static Swiss German (KBDSG, 00000807) ISO layout.
 *
 * The table is transcribed from the read-only scan-code probe in
 * `phase0/results/os-layout-probe.json` and cross-checked against real
 * hardware in Edge (`docs/phase-0-memo.md` §3). `code` follows Chromium's
 * US-physical naming; the legend is the Swiss one, so `KeyY` prints `z` and
 * `KeyZ` prints `y`.
 *
 * Finger assignment is *intended* finger guidance only. It is never a claim
 * about which finger the typist actually used.
 */

export type PhysicalLayer = 'base' | 'shift' | 'altgr'
export type AllowedLayer = PhysicalLayer | 'dead'
export type Hand = 'left' | 'right'
export type Finger = 'pinky' | 'ring' | 'middle' | 'index' | 'thumb'

export interface LayoutKey {
  code: string
  base: string | null
  shift: string | null
  altgr: string | null
  /** Layers that are dead keys; they commit nothing until flushed. */
  dead: readonly PhysicalLayer[]
  hand: Hand
  finger: Finger
}

const LEFT_PINKY = { hand: 'left', finger: 'pinky' } as const
const LEFT_RING = { hand: 'left', finger: 'ring' } as const
const LEFT_MIDDLE = { hand: 'left', finger: 'middle' } as const
const LEFT_INDEX = { hand: 'left', finger: 'index' } as const
const RIGHT_INDEX = { hand: 'right', finger: 'index' } as const
const RIGHT_MIDDLE = { hand: 'right', finger: 'middle' } as const
const RIGHT_RING = { hand: 'right', finger: 'ring' } as const
const RIGHT_PINKY = { hand: 'right', finger: 'pinky' } as const
const THUMB = { hand: 'left', finger: 'thumb' } as const

export const SWISS_GERMAN: readonly LayoutKey[] = [
  { code: 'Backquote', base: '§', shift: '°', altgr: null, dead: [], ...LEFT_PINKY },
  { code: 'Backslash', base: '$', shift: '£', altgr: '}', dead: [], ...RIGHT_PINKY },
  { code: 'BracketLeft', base: 'ü', shift: 'è', altgr: '[', dead: [], ...RIGHT_PINKY },
  {
    code: 'BracketRight',
    base: '¨',
    shift: '!',
    altgr: ']',
    dead: ['base'],
    ...RIGHT_PINKY,
  },
  { code: 'Comma', base: ',', shift: ';', altgr: null, dead: [], ...RIGHT_MIDDLE },
  { code: 'Digit0', base: '0', shift: '=', altgr: null, dead: [], ...RIGHT_PINKY },
  { code: 'Digit1', base: '1', shift: '+', altgr: '¦', dead: [], ...LEFT_PINKY },
  { code: 'Digit2', base: '2', shift: '"', altgr: '@', dead: [], ...LEFT_RING },
  { code: 'Digit3', base: '3', shift: '*', altgr: '#', dead: [], ...LEFT_MIDDLE },
  { code: 'Digit4', base: '4', shift: 'ç', altgr: '°', dead: [], ...LEFT_INDEX },
  { code: 'Digit5', base: '5', shift: '%', altgr: '§', dead: [], ...LEFT_INDEX },
  { code: 'Digit6', base: '6', shift: '&', altgr: '¬', dead: [], ...RIGHT_INDEX },
  { code: 'Digit7', base: '7', shift: '/', altgr: '|', dead: [], ...RIGHT_INDEX },
  { code: 'Digit8', base: '8', shift: '(', altgr: '¢', dead: [], ...RIGHT_MIDDLE },
  { code: 'Digit9', base: '9', shift: ')', altgr: null, dead: [], ...RIGHT_RING },
  {
    code: 'Equal',
    base: '^',
    shift: '`',
    altgr: '~',
    dead: ['base', 'shift', 'altgr'],
    ...RIGHT_PINKY,
  },
  { code: 'IntlBackslash', base: '<', shift: '>', altgr: '\\', dead: [], ...LEFT_PINKY },
  { code: 'KeyA', base: 'a', shift: 'A', altgr: null, dead: [], ...LEFT_PINKY },
  { code: 'KeyB', base: 'b', shift: 'B', altgr: null, dead: [], ...LEFT_INDEX },
  { code: 'KeyC', base: 'c', shift: 'C', altgr: null, dead: [], ...LEFT_MIDDLE },
  { code: 'KeyD', base: 'd', shift: 'D', altgr: null, dead: [], ...LEFT_MIDDLE },
  { code: 'KeyE', base: 'e', shift: 'E', altgr: null, dead: [], ...LEFT_MIDDLE },
  { code: 'KeyF', base: 'f', shift: 'F', altgr: null, dead: [], ...LEFT_INDEX },
  { code: 'KeyG', base: 'g', shift: 'G', altgr: null, dead: [], ...LEFT_INDEX },
  { code: 'KeyH', base: 'h', shift: 'H', altgr: null, dead: [], ...RIGHT_INDEX },
  { code: 'KeyI', base: 'i', shift: 'I', altgr: null, dead: [], ...RIGHT_MIDDLE },
  { code: 'KeyJ', base: 'j', shift: 'J', altgr: null, dead: [], ...RIGHT_INDEX },
  { code: 'KeyK', base: 'k', shift: 'K', altgr: null, dead: [], ...RIGHT_MIDDLE },
  { code: 'KeyL', base: 'l', shift: 'L', altgr: null, dead: [], ...RIGHT_RING },
  { code: 'KeyM', base: 'm', shift: 'M', altgr: null, dead: [], ...RIGHT_INDEX },
  { code: 'KeyN', base: 'n', shift: 'N', altgr: null, dead: [], ...RIGHT_INDEX },
  { code: 'KeyO', base: 'o', shift: 'O', altgr: null, dead: [], ...RIGHT_RING },
  { code: 'KeyP', base: 'p', shift: 'P', altgr: null, dead: [], ...RIGHT_PINKY },
  { code: 'KeyQ', base: 'q', shift: 'Q', altgr: null, dead: [], ...LEFT_PINKY },
  { code: 'KeyR', base: 'r', shift: 'R', altgr: null, dead: [], ...LEFT_INDEX },
  { code: 'KeyS', base: 's', shift: 'S', altgr: null, dead: [], ...LEFT_RING },
  { code: 'KeyT', base: 't', shift: 'T', altgr: null, dead: [], ...LEFT_INDEX },
  { code: 'KeyU', base: 'u', shift: 'U', altgr: null, dead: [], ...RIGHT_INDEX },
  { code: 'KeyV', base: 'v', shift: 'V', altgr: null, dead: [], ...LEFT_INDEX },
  { code: 'KeyW', base: 'w', shift: 'W', altgr: null, dead: [], ...LEFT_RING },
  { code: 'KeyX', base: 'x', shift: 'X', altgr: null, dead: [], ...LEFT_RING },
  { code: 'KeyY', base: 'z', shift: 'Z', altgr: null, dead: [], ...RIGHT_INDEX },
  { code: 'KeyZ', base: 'y', shift: 'Y', altgr: null, dead: [], ...LEFT_PINKY },
  {
    code: 'Minus',
    base: "'",
    shift: '?',
    altgr: '´',
    dead: ['altgr'],
    ...RIGHT_PINKY,
  },
  { code: 'Period', base: '.', shift: ':', altgr: null, dead: [], ...RIGHT_RING },
  { code: 'Quote', base: 'ä', shift: 'à', altgr: '{', dead: [], ...RIGHT_PINKY },
  { code: 'Semicolon', base: 'ö', shift: 'é', altgr: null, dead: [], ...RIGHT_PINKY },
  { code: 'Slash', base: '-', shift: '_', altgr: null, dead: [], ...RIGHT_PINKY },
  { code: 'Space', base: ' ', shift: ' ', altgr: null, dead: [], ...THUMB },
]

export interface CharTyping {
  code: string
  layer: PhysicalLayer
  /** True when the character is produced by a dead key plus a flush. */
  dead: boolean
  hand: Hand
  finger: Finger
}

const SPECIAL_TYPING: Readonly<Record<string, CharTyping>> = {
  '\n': { code: 'Enter', layer: 'base', dead: false, ...RIGHT_PINKY },
  '\t': { code: 'Tab', layer: 'base', dead: false, ...LEFT_PINKY },
}

const LAYER_ORDER: readonly PhysicalLayer[] = ['base', 'shift', 'altgr']

function layerValue(key: LayoutKey, layer: PhysicalLayer): string | null {
  return key[layer]
}

const CHAR_INDEX: ReadonlyMap<string, CharTyping> = buildCharIndex()

function buildCharIndex(): Map<string, CharTyping> {
  const index = new Map<string, CharTyping>()
  for (const layer of LAYER_ORDER) {
    for (const key of SWISS_GERMAN) {
      const value = layerValue(key, layer)
      if (value === null || value === '' || index.has(value)) continue
      index.set(value, {
        code: key.code,
        layer,
        dead: key.dead.includes(layer),
        hand: key.hand,
        finger: key.finger,
      })
    }
  }
  return index
}

/** Layout data for a character, or null when the layout cannot type it. */
export function charToKey(char: string): CharTyping | null {
  return SPECIAL_TYPING[char] ?? CHAR_INDEX.get(char) ?? null
}

/** Intended-finger guidance for a character. Null when untraceable. */
export function fingerFor(char: string): { hand: Hand; finger: Finger } | null {
  const typing = charToKey(char)
  return typing === null ? null : { hand: typing.hand, finger: typing.finger }
}

/** True when every character can be produced with one of the allowed layers. */
export function isTypeable(
  text: string,
  allowed: readonly AllowedLayer[],
): boolean {
  const allowedSet = new Set<AllowedLayer>(allowed)
  for (const char of text) {
    const typing = charToKey(char)
    if (typing === null) return false
    const layer: AllowedLayer = typing.dead ? 'dead' : typing.layer
    if (!allowedSet.has(layer)) return false
  }
  return true
}

export const DEAD_KEY_CHARS: ReadonlySet<string> = new Set([
  '^',
  '`',
  '~',
  '´',
  '¨',
])

/**
 * A dead key immediately before a composable letter is untypable in
 * insert-and-correct: the layout composes the pair into one character.
 * `[^a]` is impossible; `[^\s]` is fine. See `docs/phase-0-memo.md` §8.3.
 */
export function hasForbiddenDeadKeySequence(text: string): boolean {
  const chars = Array.from(text)
  for (let index = 0; index < chars.length - 1; index += 1) {
    const current = chars[index] ?? ''
    const next = chars[index + 1] ?? ''
    // \p{L} covers umlauts and other letters, not just A–Z. Digits are allowed
    // before a dead key: the memo explicitly permits `[^0-9]`, and only
    // letters compose into a single precomposed character.
    if (DEAD_KEY_CHARS.has(current) && /\p{L}/u.test(next)) return true
  }
  return false
}

/**
 * A target ending in a dead key cannot be completed: the user would need a
 * following key to flush it, which would insert an extra unit.
 */
export function endsWithDeadKey(text: string): boolean {
  const chars = Array.from(text)
  const last = chars[chars.length - 1]
  return last !== undefined && DEAD_KEY_CHARS.has(last)
}

const KEY_BY_CODE: ReadonlyMap<string, LayoutKey> = new Map(
  SWISS_GERMAN.map((k) => [k.code, k]),
)

export interface KeystrokeRecipe {
  char: string
  code: string
  baseLegend: string
  layer: PhysicalLayer
  dead: boolean
  hand: Hand
  finger: Finger
  /** Human-readable physical chord recipe, e.g. `AltGr + ü` or `Shift + ^ then Space`. */
  chord: string
}

/**
 * Returns the physical Swiss German keystroke recipe (modifiers, base key
 * legend, intended hand/finger, and dead-key flush hint) for any character.
 */
export function describeKeystroke(char: string): KeystrokeRecipe | null {
  if (char === '\n') {
    return {
      char,
      code: 'Enter',
      baseLegend: 'Enter',
      layer: 'base',
      dead: false,
      ...RIGHT_PINKY,
      chord: 'Enter',
    }
  }
  if (char === '\t') {
    return {
      char,
      code: 'Tab',
      baseLegend: 'Tab',
      layer: 'base',
      dead: false,
      ...LEFT_PINKY,
      chord: 'Tab',
    }
  }
  if (char === ' ') {
    return {
      char,
      code: 'Space',
      baseLegend: 'Space',
      layer: 'base',
      dead: false,
      ...THUMB,
      chord: 'Space',
    }
  }
  const typing = charToKey(char)
  if (typing === null) return null
  const layoutKey = KEY_BY_CODE.get(typing.code)
  const baseLegend = layoutKey?.base ?? char
  let chord = baseLegend
  if (typing.layer === 'shift') {
    chord = `Shift + ${baseLegend}`
  } else if (typing.layer === 'altgr') {
    chord = `AltGr + ${baseLegend}`
  }
  if (typing.dead) {
    chord = `${chord}, then Space`
  }
  return {
    char,
    code: typing.code,
    baseLegend,
    layer: typing.layer,
    dead: typing.dead,
    hand: typing.hand,
    finger: typing.finger,
    chord,
  }
}

/** Resolves a dead-key physical code (`Equal`, `BracketRight`, `Minus`) to its symbol(s). */
export function deadKeyLegendForCode(code: string): string {
  const key = KEY_BY_CODE.get(code)
  if (key === undefined) return '^'
  const symbols = (['base', 'shift', 'altgr'] as const)
    .filter((l) => key.dead.includes(l))
    .map((l) => key[l])
    .filter((v): v is string => v !== null)
  return symbols.length > 0 ? symbols.join(' / ') : (key.base ?? '^')
}

/** Human-readable layer name for diagnostics and reasons. */
export function layerLabel(layer: Layer): string {
  switch (layer) {
    case 'base':
      return 'base'
    case 'shift':
      return 'Shift'
    case 'altgr':
      return 'AltGr'
    case 'dead':
      return 'accent key'
    default:
      return 'other'
  }
}

export interface SwissLayoutMismatch {
  code: string
  layer: PhysicalLayer
  expected: string
  actual: string
  likelyQwerty: boolean
  message: string
}

/**
 * Checks whether a committed character from a physical `KeyboardEvent.code`
 * contradicts the canonical Windows Swiss German (KBDSG / 00000807) mapping.
 * Returns null when the key matches, is a dead-key flush, or is outside the
 * static table.
 */
export function detectSwissLayoutMismatch(input: {
  code: string
  char: string
  layer: Layer
  fromDeadKey?: boolean
}): SwissLayoutMismatch | null {
  if (input.fromDeadKey) return null
  if (input.layer !== 'base' && input.layer !== 'shift' && input.layer !== 'altgr') {
    return null
  }
  if (input.char.length !== 1 || input.char === ' ' || input.char === '\n' || input.char === '\t') {
    return null
  }
  const key = KEY_BY_CODE.get(input.code)
  if (key === undefined) return null
  if (key.dead.includes(input.layer)) return null
  const expected = key[input.layer]
  if (expected === null || expected === input.char) return null

  const likelyQwerty =
    (input.code === 'KeyY' && (input.char === 'y' || input.char === 'Y')) ||
    (input.code === 'KeyZ' && (input.char === 'z' || input.char === 'Z')) ||
    (input.code === 'BracketLeft' && (input.char === '[' || input.char === '{')) ||
    (input.code === 'Semicolon' && (input.char === ';' || input.char === ':')) ||
    (input.code === 'Quote' && (input.char === "'" || input.char === '"')) ||
    (input.code === 'Minus' && (input.char === '-' || input.char === '_')) ||
    (input.code === 'Slash' && (input.char === '/' || input.char === '?'))

  const hint = likelyQwerty
    ? 'Looks like a QWERTY layout instead of Swiss German (QWERTZ, 00000807).'
    : 'Your OS keyboard layout does not match Swiss German (KBDSG, 00000807).'

  return {
    code: input.code,
    layer: input.layer,
    expected,
    actual: input.char,
    likelyQwerty,
    message: `Pressed ${input.code} (${layerLabel(input.layer)}): got "${input.char}", expected "${expected}". ${hint}`,
  }
}

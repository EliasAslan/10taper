/**
 * Browser input adapter — the only module that sees `KeyboardEvent`.
 *
 * Normalizes raw DOM keyboard/input/focus events into engine `InputEvent`
 * values and emits them through a callback. The engine never sees a
 * `KeyboardEvent`, `window`, `document`, or any browser global. Composition
 * events are not currently normalized; the verified Swiss Chromium path
 * commits text without them.
 *
 * Dead-key handling follows the Phase 0 hardware capture
 * (`docs/phase-0-memo.md` §5):
 *
 * - `keydown key="Dead"` → record a pending dead key; emit a `deadKey` event,
 *   nothing else.
 * - `input` with committed text → for each committed unit, if a dead key is
 *   pending, emit the accent unit as `fromDeadKey: true` and clear the
 *   pending state; otherwise emit a normal insert attributed to the current
 *   keydown.
 * - Tolerate 0, 1, or 2 committed units per keydown. Never synthesise an
 *   `insert` for a dead-key keydown. Ignore `repeat` on modifiers and dead
 *   keys. Clear pending state on `blur`.
 *
 * Timing uses `event.timeStamp` (authoritative), never handler wall clock.
 */

import type {
  DeadKeyInput,
  InsertInput,
  InputEvent,
  Layer,
} from '../engine/types'

/** Characters that act as dead keys on the Swiss German layout. */
export const DEAD_KEY_CHARS: ReadonlySet<string> = new Set([
  '^',
  '`',
  '~',
  '´',
  '¨',
])

/** Internal state of the input normalizer. */
export interface AdapterState {
  /** Dead keys awaiting their flush unit, oldest first. */
  pendingDeadKeys: ReadonlyArray<{ code: string; layer: Layer; t: number }>
  /** Most recent non-dead, non-backspace keydown used for attribution. */
  currentKeydown: { code: string; layer: Layer; t: number } | null
}

/** Data extracted from a `keydown` event for normalization. */
export interface KeydownData {
  code: string
  key: string
  layer: Layer
  repeat: boolean
  t: number
}

/** Data extracted from an `input` event for normalization. */
export interface InputData {
  /** Committed text, may be null or multiple units (paste, composed pairs). */
  data: string | null
  t: number
}

/** Data extracted from a `keydown` with `code === 'Backspace'`. */
export interface BackspaceData {
  repeat: boolean
  t: number
}

/** Result of running a normalization step. */
export interface NormalizationResult {
  events: InputEvent[]
  state: AdapterState
}

export function emptyAdapterState(): AdapterState {
  return {
    pendingDeadKeys: [],
    currentKeydown: null,
  }
}

/**
 * Extract the physical modifier layer from a keyboard event.
 *
 * Dead keys report `key === "Dead"` on every layer and take priority.
 * `getModifierState("AltGraph")` is authoritative for AltGr on the symbol
 * keydown; Ctrl+Alt is the defensive fallback.
 */
export function detectLayer(event: {
  altKey: boolean
  ctrlKey: boolean
  shiftKey: boolean
  metaKey: boolean
  key: string
  getModifierState?: (key: string) => boolean
}): Layer {
  // Dead keys report key === "Dead" on every layer; take priority.
  if (event.key === 'Dead') return 'dead'
  if (safeAltGraph(event)) return 'altgr'
  if (event.ctrlKey && event.altKey) return 'altgr'
  if (event.shiftKey) return 'shift'
  return 'base'
}

export function safeAltGraph(event: {
  getModifierState?: (key: string) => boolean
}): boolean {
  try {
    return event.getModifierState?.('AltGraph') ?? false
  } catch {
    return false
  }
}

function deadKeyEvent(
  t: number,
  code: string,
  layer: Layer,
  repeat: boolean,
): DeadKeyInput {
  return {
    kind: 'deadKey',
    t,
    code,
    key: 'Dead',
    layer,
    repeat,
  }
}

function insertEvent(
  t: number,
  code: string,
  char: string,
  layer: Layer,
  fromDeadKey: boolean,
): InsertInput {
  return {
    kind: 'insert',
    t,
    code,
    key: char,
    char,
    layer,
    repeat: false,
    fromDeadKey,
    composition: false,
  }
}

/**
 * Process a `keydown` event. Dead keys and backspace are handled here;
 * character keys update `currentKeydown` for attribution by `processInput`.
 */
export function processKeydown(
  state: AdapterState,
  data: KeydownData,
): NormalizationResult {
  const events: InputEvent[] = []

  // Dead key: record pending, emit a deadKey event, no text yet.
  if (data.key === 'Dead') {
    if (!data.repeat) {
      const pending = [...state.pendingDeadKeys, {
        code: data.code,
        layer: data.layer,
        t: data.t,
      }]
      events.push(deadKeyEvent(data.t, data.code, data.layer, false))
      return {
        events,
        state: { ...state, pendingDeadKeys: pending, currentKeydown: null },
      }
    }
    // Ignore repeats on dead keys.
    return { events, state }
  }

  // Backspace: emit a backspace event; clear pending dead keys and currentKeydown.
  if (data.code === 'Backspace') {
    if (!data.repeat) {
      events.push({ kind: 'backspace', t: data.t, repeat: false })
    }
    return {
      events,
      state: { ...state, pendingDeadKeys: [], currentKeydown: null },
    }
  }

  if (data.code === 'Enter' || data.key === 'Enter') {
    if (!data.repeat) {
      events.push(insertEvent(data.t, data.code, '\n', data.layer, false))
    }
    return {
      events,
      state: { ...state, pendingDeadKeys: [], currentKeydown: null },
    }
  }

  // Ignore repeats on modifier and character keys.
  if (data.repeat) {
    return { events, state: { ...state, currentKeydown: null } }
  }

  return {
    events,
    state: {
      ...state,
      currentKeydown: { code: data.code, layer: data.layer, t: data.t },
    },
  }
}

/**
 * Process an `input` event. Each committed unit becomes one `insert` event.
 * Units flushed from a pending dead key are attributed to the pending code
 * with `fromDeadKey: true`; all other units are attributed to the current
 * keydown.
 */
export function processInput(
  state: AdapterState,
  data: InputData,
): NormalizationResult {
  const events: InputEvent[] = []
  if (data.data === null || data.data.length === 0) {
    return { events, state }
  }

  const units = Array.from(data.data)
  const t = data.t

  let pendingDeadKeys = [...state.pendingDeadKeys]
  let currentKeydown = state.currentKeydown
  let usedCurrentKeydown = false

  for (const unit of units) {
    const pending = pendingDeadKeys[0]
    if (pending !== undefined) {
      events.push(
        insertEvent(t, pending.code, unit, 'dead', true),
      )
      pendingDeadKeys = pendingDeadKeys.slice(1)
    } else if (currentKeydown !== null) {
      events.push(
        insertEvent(t, currentKeydown.code, unit, currentKeydown.layer, false),
      )
      usedCurrentKeydown = true
    }
    // No attribution available (IME, programmatic input without keydown):
    // skip the unit rather than fabricate a code/layer.
  }

  return {
    events,
    state: {
      ...state,
      pendingDeadKeys,
      currentKeydown: usedCurrentKeydown ? null : currentKeydown,
    },
  }
}

/** Process a backspace keydown. Repeats after the first are ignored. */
export function processBackspace(
  state: AdapterState,
  data: BackspaceData,
): NormalizationResult {
  const events: InputEvent[] = []
  if (!data.repeat) {
    events.push({ kind: 'backspace', t: data.t, repeat: false })
  }
  return {
    events,
    state: { ...state, pendingDeadKeys: [], currentKeydown: null },
  }
}

/** Process a focus event. */
export function processFocus(
  state: AdapterState,
  t: number,
): NormalizationResult {
  return {
    events: [{ kind: 'focus', t }],
    state,
  }
}

/** Process a blur event. Clears any pending dead keys. */
export function processBlur(
  state: AdapterState,
  t: number,
): NormalizationResult {
  return {
    events: [{ kind: 'blur', t }],
    state: { ...state, pendingDeadKeys: [], currentKeydown: null },
  }
}

export interface RolloverSample {
  code: string
  prevCode: string | null
  /** Negative values indicate key overlap (2-key rollover). */
  flightMs: number | null
  dwellMs: number
  t: number
}

/**
 * Public adapter options.
 */
export interface InputAdapterOptions {
  /** Called with every normalized `InputEvent`. */
  onEvent: (event: InputEvent) => void
  /** Called when Escape is pressed, with its monotonic event timestamp. */
  onEscape?: (t: number) => void
  /**
   * Called when Tab is pressed without modifiers. Return `true` to consume the
   * Tab key (preventing focus change), e.g. for code indentation.
   */
  onTab?: (t: number) => boolean
  /** Called when CapsLock state changes while typing. */
  onCapsLockChange?: (active: boolean) => void
  /** Passive key-overlap / rollover telemetry sample on keyup. */
  onRolloverSample?: (sample: RolloverSample) => void
  /** Accessible label override for the hidden capture textarea. */
  ariaLabel?: string
  /** Called when the adapter encounters an unexpected error. */
  onError?: (error: unknown) => void
}

/** The live input adapter. Wires DOM events to the normalizer. */
export interface InputAdapter {
  /** The hidden textarea owned by the adapter. */
  readonly element: HTMLTextAreaElement
  /** Attach listeners, append the textarea, and focus it. */
  start(): void
  /** Detach listeners, blur, and remove the textarea. */
  stop(): void
  /** Programmatically set the textarea value without emitting input events. */
  setValue(value: string): void
  /** Clear any queued pending dead keys (e.g. when engine rejects input in error state). */
  clearPendingDeadKeys(): void
  /** Handle a `keydown` (exposed for testing). */
  handleKeydown(data: KeydownData): void
  /** Handle an `input` (exposed for testing). */
  handleInput(data: InputData): void
  /** Handle a `backspace` keydown (exposed for testing). */
  handleBackspace(data: BackspaceData): void
  /** Handle a `focus` event (exposed for testing). */
  handleFocus(t: number): void
  /** Handle a `blur` event (exposed for testing). */
  handleBlur(t: number): void
}

/**
 * Create a DOM-backed input adapter.
 *
 * Throws outside a browser environment (no `document`). In Node tests, use
 * the exported `process*` functions directly instead.
 */
export function createAdapter(options: InputAdapterOptions): InputAdapter {
  let state = emptyAdapterState()
  let syncing = false
  let composing = false
  let lastCapsLock: boolean | null = null
  const activeDownAt = new Map<string, { downAt: number; prevUpAt: number | null; prevCode: string | null }>()
  let lastReleased: { code: string; upAt: number } | null = null

  const emit = (event: InputEvent): void => {
    try {
      options.onEvent(event)
    } catch (error) {
      options.onError?.(error)
    }
  }

  const handleKeydown = (data: KeydownData): void => {
    const result = processKeydown(state, data)
    state = result.state
    for (const event of result.events) emit(event)
  }

  const handleInput = (data: InputData): void => {
    if (syncing) return
    const result = processInput(state, data)
    state = result.state
    for (const event of result.events) emit(event)
  }

  const handleBackspace = (data: BackspaceData): void => {
    const result = processBackspace(state, data)
    state = result.state
    for (const event of result.events) emit(event)
  }

  const handleFocus = (t: number): void => {
    const result = processFocus(state, t)
    state = result.state
    for (const event of result.events) emit(event)
  }

  const handleBlur = (t: number): void => {
    const result = processBlur(state, t)
    state = result.state
    for (const event of result.events) emit(event)
  }

  // ---- DOM ----

  const textarea = document.createElement('textarea')
  textarea.setAttribute('spellcheck', 'false')
  textarea.setAttribute('autocapitalize', 'off')
  textarea.setAttribute('autocomplete', 'off')
  textarea.setAttribute('autocorrect', 'off')
  textarea.setAttribute('aria-label', options.ariaLabel ?? 'Type the practice text')
  textarea.style.position = 'fixed'
  textarea.style.left = '-9999px'
  textarea.style.opacity = '0'
  textarea.style.pointerEvents = 'none'

  const checkCapsLock = (event: KeyboardEvent): void => {
    try {
      const caps = event.getModifierState?.('CapsLock') ?? false
      if (caps !== lastCapsLock) {
        lastCapsLock = caps
        options.onCapsLockChange?.(caps)
      }
    } catch {
      // Ignore synthetic events without modifier state.
    }
  }

  const clearTextareaBuffer = (): void => {
    if (composing || textarea.value === '') return
    syncing = true
    textarea.value = ''
    syncing = false
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    checkCapsLock(event)

    if (event.code === 'Escape') {
      event.preventDefault()
      if (!event.repeat) options.onEscape?.(event.timeStamp)
      return
    }

    if (
      (event.code === 'Tab' || event.key === 'Tab') &&
      !event.shiftKey &&
      !event.ctrlKey &&
      !event.altKey &&
      !event.metaKey
    ) {
      if (event.repeat) {
        event.preventDefault()
        return
      }
      if (options.onTab?.(event.timeStamp) === true) {
        event.preventDefault()
        return
      }
    }

    const isAltGr = safeAltGraph(event) || (event.ctrlKey && event.altKey)

    // Handle Ctrl/Cmd shortcuts cleanly so Ctrl+V/Z/A never leak into typing
    // and Ctrl+Backspace repairs an active typo naturally.
    if ((event.ctrlKey || event.metaKey) && !isAltGr) {
      if (event.code === 'Backspace') {
        event.preventDefault()
        handleKeydown({
          code: 'Backspace',
          key: 'Backspace',
          layer: 'base',
          repeat: event.repeat,
          t: event.timeStamp,
        })
        clearTextareaBuffer()
        return
      }
      if (
        event.code === 'KeyV' ||
        event.code === 'KeyZ' ||
        event.code === 'KeyY' ||
        event.code === 'KeyX' ||
        event.code === 'Enter' ||
        event.key === 'Enter'
      ) {
        event.preventDefault()
      }
      state = { ...state, currentKeydown: null }
      return
    }

    // Ignore Alt+shortcut combos (when not AltGr) so Alt+R / Alt+M / Alt+Enter don't insert text.
    if (event.altKey && !isAltGr) {
      if (event.code === 'Enter' || event.key === 'Enter') {
        event.preventDefault()
      }
      state = { ...state, currentKeydown: null }
      return
    }

    if (!event.repeat && !event.code.startsWith('Shift') && !event.code.startsWith('Alt') && !event.code.startsWith('Control') && !event.code.startsWith('Meta')) {
      // Find any currently held character key (rollover overlap!) or last released key.
      let prevCode: string | null = lastReleased?.code ?? null
      let flightMs: number | null =
        lastReleased !== null ? event.timeStamp - lastReleased.upAt : null
      for (const [heldCode, info] of activeDownAt.entries()) {
        if (heldCode !== event.code) {
          prevCode = heldCode
          // Still held down: negative flight time representing overlap duration so far.
          flightMs = info.downAt - event.timeStamp
        }
      }
      activeDownAt.set(event.code, {
        downAt: event.timeStamp,
        prevUpAt: flightMs,
        prevCode,
      })
    }

    if (event.code === 'Enter' || event.key === 'Enter') {
      event.preventDefault()
    }

    handleKeydown({
      code: event.code,
      key: event.key,
      layer: detectLayer(event),
      repeat: event.repeat,
      t: event.timeStamp,
    })
  }

  const onKeyUp = (event: KeyboardEvent): void => {
    checkCapsLock(event)
    const downInfo = activeDownAt.get(event.code)
    if (downInfo !== undefined) {
      activeDownAt.delete(event.code)
      const dwellMs = Math.max(0, event.timeStamp - downInfo.downAt)
      lastReleased = { code: event.code, upAt: event.timeStamp }
      options.onRolloverSample?.({
        code: event.code,
        prevCode: downInfo.prevCode,
        flightMs: downInfo.prevUpAt,
        dwellMs,
        t: event.timeStamp,
      })
    }
  }

  const onCompositionStart = (): void => {
    composing = true
  }

  const onCompositionEnd = (event: CompositionEvent): void => {
    composing = false
    const data = event.data ?? ''
    if (data.length > 0) {
      handleInput({ data, t: event.timeStamp })
    }
    clearTextareaBuffer()
  }

  const onInput = (event: Event): void => {
    const rich = event as Event & {
      data?: string | null
      isComposing?: boolean
      inputType?: string
    }
    if (composing || rich.isComposing === true) return
    if (
      rich.inputType === 'insertFromPaste' ||
      rich.inputType === 'insertFromDrop' ||
      rich.inputType === 'historyUndo' ||
      rich.inputType === 'historyRedo'
    ) {
      clearTextareaBuffer()
      return
    }
    const data = rich.data ?? ''
    handleInput({ data, t: event.timeStamp })
    clearTextareaBuffer()
  }

  const onFocus = (event: FocusEvent): void => {
    handleFocus(event.timeStamp)
  }

  const onBlur = (event: FocusEvent): void => {
    composing = false
    activeDownAt.clear()
    handleBlur(event.timeStamp)
    clearTextareaBuffer()
  }

  const adapter: InputAdapter = {
    get element(): HTMLTextAreaElement {
      return textarea
    },
    start(): void {
      textarea.addEventListener('keydown', onKeyDown)
      textarea.addEventListener('keyup', onKeyUp)
      textarea.addEventListener('compositionstart', onCompositionStart)
      textarea.addEventListener('compositionend', onCompositionEnd)
      textarea.addEventListener('input', onInput)
      textarea.addEventListener('focus', onFocus)
      textarea.addEventListener('blur', onBlur)
      if (!textarea.isConnected) {
        document.body.appendChild(textarea)
      }
      textarea.focus()
    },
    stop(): void {
      textarea.removeEventListener('keydown', onKeyDown)
      textarea.removeEventListener('keyup', onKeyUp)
      textarea.removeEventListener('compositionstart', onCompositionStart)
      textarea.removeEventListener('compositionend', onCompositionEnd)
      textarea.removeEventListener('input', onInput)
      textarea.removeEventListener('focus', onFocus)
      textarea.removeEventListener('blur', onBlur)
      composing = false
      activeDownAt.clear()
      textarea.blur()
      if (textarea.parentNode !== null) {
        textarea.parentNode.removeChild(textarea)
      }
    },
    setValue(value: string): void {
      syncing = true
      textarea.value = value
      syncing = false
    },
    clearPendingDeadKeys(): void {
      state = { ...state, pendingDeadKeys: [] }
    },
    handleKeydown,
    handleInput,
    handleBackspace,
    handleFocus,
    handleBlur,
  }

  return adapter
}

import { describe, expect, it } from 'vitest'
import {
  DEAD_KEY_CHARS,
  detectLayer,
  emptyAdapterState,
  processBackspace,
  processBlur,
  processFocus,
  processInput,
  processKeydown,
  type BackspaceData,
  type InputData,
  type KeydownData,
} from './adapter'
import type { InputEvent, Layer } from '../engine/types'

function keydown(
  overrides: Partial<KeydownData> & { key?: string; code?: string },
): KeydownData {
  return {
    code: 'KeyA',
    key: 'a',
    layer: 'base',
    repeat: false,
    t: 1000,
    ...overrides,
  }
}

function input(data: string | null, t = 2000): InputData {
  return { data, t }
}

function backspace(overrides: Partial<BackspaceData> = {}): BackspaceData {
  return { repeat: false, t: 3000, ...overrides }
}

function eventsOf(kind: InputEvent['kind']): (event: InputEvent) => boolean {
  return (event) => event.kind === kind
}

describe('detectLayer', () => {
  it('maps base layer', () => {
    expect(detectLayer({ key: 'a', metaKey: false, shiftKey: false, altKey: false, ctrlKey: false })).toBe('base')
  })

  it('maps shift layer', () => {
    expect(
      detectLayer({ key: 'A', metaKey: false, shiftKey: true, altKey: false, ctrlKey: false }),
    ).toBe('shift')
  })

  it('maps altgr via AltGraph', () => {
    expect(
      detectLayer({
        key: '@',
        metaKey: false,
        shiftKey: false,
        altKey: false,
        ctrlKey: false,
        getModifierState: () => true,
      }),
    ).toBe('altgr')
  })

  it('maps altgr via Ctrl+Alt fallback', () => {
    expect(
      detectLayer({
        key: '@',
        metaKey: false,
        shiftKey: false,
        altKey: true,
        ctrlKey: true,
      }),
    ).toBe('altgr')
  })

  it('maps dead key on every layer', () => {
    expect(
      detectLayer({
        key: 'Dead',
        metaKey: false,
        shiftKey: false,
        altKey: true,
        ctrlKey: true,
        getModifierState: () => true,
      }),
    ).toBe('dead')
  })
})

describe('DEAD_KEY_CHARS', () => {
  it('contains the five accents', () => {
    expect(DEAD_KEY_CHARS.has('^')).toBe(true)
    expect(DEAD_KEY_CHARS.has('`')).toBe(true)
    expect(DEAD_KEY_CHARS.has('~')).toBe(true)
    expect(DEAD_KEY_CHARS.has('´')).toBe(true)
    expect(DEAD_KEY_CHARS.has('¨')).toBe(true)
    expect(DEAD_KEY_CHARS.size).toBe(5)
  })
})

describe('processKeydown', () => {
  it('emits deadKey and stores pending for key === Dead', () => {
    const state = emptyAdapterState()
    const data = keydown({ key: 'Dead', code: 'Equal', layer: 'dead', t: 1000 })

    const result = processKeydown(state, data)

    const deadEvents = result.events.filter(eventsOf('deadKey'))
    expect(deadEvents).toHaveLength(1)
    expect(deadEvents[0]).toMatchObject({
      kind: 'deadKey',
      t: 1000,
      code: 'Equal',
      key: 'Dead',
      layer: 'dead',
    })
    expect(result.state.pendingDeadKeys).toHaveLength(1)
    expect(result.state.pendingDeadKeys[0]).toMatchObject({
      code: 'Equal',
      layer: 'dead',
      t: 1000,
    })
  })

  it('ignores repeat on dead keys', () => {
    const state = emptyAdapterState()
    const data = keydown({ key: 'Dead', code: 'Equal', layer: 'dead', repeat: true, t: 1000 })

    const result = processKeydown(state, data)

    expect(result.events).toHaveLength(0)
    expect(result.state.pendingDeadKeys).toHaveLength(0)
  })

  it('emits backspace for Backspace keydown and clears pending dead keys', () => {
    const state = {
      ...emptyAdapterState(),
      pendingDeadKeys: [{ code: 'Equal', layer: 'dead' as Layer, t: 900 }],
    }
    const data = keydown({ code: 'Backspace', key: 'Backspace', t: 1500 })

    const result = processKeydown(state, data)

    expect(result.events).toEqual([{ kind: 'backspace', t: 1500, repeat: false }])
    expect(result.state.pendingDeadKeys).toHaveLength(0)
  })

  it('commits Enter as a newline and clears pending key attribution', () => {
    const state = {
      ...emptyAdapterState(),
      pendingDeadKeys: [{ code: 'Equal', layer: 'dead' as Layer, t: 900 }],
      currentKeydown: { code: 'KeyA', layer: 'base' as Layer, t: 1000 },
    }

    const result = processKeydown(
      state,
      keydown({ code: 'Enter', key: 'Enter', t: 1500 }),
    )

    expect(result.events).toEqual([
      {
        kind: 'insert',
        t: 1500,
        code: 'Enter',
        key: '\n',
        char: '\n',
        layer: 'base',
        repeat: false,
        fromDeadKey: false,
        composition: false,
      },
    ])
    expect(result.state.pendingDeadKeys).toHaveLength(0)
    expect(result.state.currentKeydown).toBeNull()
  })

  it('ignores repeated Enter keydowns', () => {
    const result = processKeydown(
      emptyAdapterState(),
      keydown({ code: 'Enter', key: 'Enter', repeat: true }),
    )

    expect(result.events).toHaveLength(0)
  })

  it('ignores repeated backspace', () => {
    const state = emptyAdapterState()
    const data = keydown({ code: 'Backspace', key: 'Backspace', repeat: true, t: 1500 })

    const result = processKeydown(state, data)

    expect(result.events).toHaveLength(0)
  })

  it('stores currentKeydown for a normal character key', () => {
    const state = emptyAdapterState()
    const data = keydown({ code: 'KeyQ', key: 'q', layer: 'base', t: 1000 })

    const result = processKeydown(state, data)

    expect(result.events).toHaveLength(0)
    expect(result.state.currentKeydown).toMatchObject({
      code: 'KeyQ',
      layer: 'base',
      t: 1000,
    })
  })

  it('drops repeat input instead of reusing the previous keydown attribution', () => {
    const state = { ...emptyAdapterState(), currentKeydown: { code: 'KeyQ', layer: 'base' as Layer, t: 1000 } }
    const data = keydown({ code: 'KeyQ', key: 'q', layer: 'base', repeat: true, t: 1100 })

    const result = processKeydown(state, data)

    expect(result.events).toHaveLength(0)
    expect(result.state.currentKeydown).toBeNull()
    expect(processInput(result.state, input('q')).events).toEqual([])
  })

  it('does not clear pending dead keys when a non-dead keydown arrives', () => {
    const state = {
      ...emptyAdapterState(),
      pendingDeadKeys: [{ code: 'Equal', layer: 'dead' as Layer, t: 900 }],
    }
    const data = keydown({ code: 'KeyE', key: 'e', layer: 'base', t: 1000 })

    const result = processKeydown(state, data)

    // Pending dead key persists until flushed by an input event or blur.
    expect(result.state.pendingDeadKeys).toHaveLength(1)
    expect(result.state.currentKeydown).toMatchObject({ code: 'KeyE' })
  })
})

describe('processInput', () => {
  it('emits a normal insert attributed to currentKeydown', () => {
    const state = {
      ...emptyAdapterState(),
      currentKeydown: { code: 'KeyA', layer: 'base' as Layer, t: 1000 },
    }
    const data = input('a', 2000)

    const result = processInput(state, data)

    expect(result.events).toEqual([
      {
        kind: 'insert',
        t: 2000,
        code: 'KeyA',
        key: 'a',
        char: 'a',
        layer: 'base',
        repeat: false,
        fromDeadKey: false,
        composition: false,
      },
    ])
    expect(result.state.pendingDeadKeys).toHaveLength(0)
    expect(result.state.currentKeydown).toBeNull()
  })

  it('consumes key attribution after one committed input event', () => {
    const state = {
      ...emptyAdapterState(),
      currentKeydown: { code: 'KeyA', layer: 'base' as Layer, t: 1000 },
    }

    const first = processInput(state, input('a', 2000))
    const duplicate = processInput(first.state, input('a', 2100))

    expect(first.events).toHaveLength(1)
    expect(duplicate.events).toEqual([])
  })

  it('attributes the first unit to a pending dead key and clears it', () => {
    const state = {
      ...emptyAdapterState(),
      pendingDeadKeys: [{ code: 'Equal', layer: 'dead' as Layer, t: 1000 }],
    }
    const data = input('^', 2000)

    const result = processInput(state, data)

    expect(result.events).toEqual([
      {
        kind: 'insert',
        t: 2000,
        code: 'Equal',
        key: '^',
        char: '^',
        layer: 'dead',
        repeat: false,
        fromDeadKey: true,
        composition: false,
      },
    ])
    expect(result.state.pendingDeadKeys).toHaveLength(0)
  })

  it('handles two units from one input event with one pending dead key', () => {
    const state = {
      ...emptyAdapterState(),
      pendingDeadKeys: [{ code: 'Equal', layer: 'dead' as Layer, t: 1000 }],
      currentKeydown: { code: 'KeyE', layer: 'base' as Layer, t: 1000 },
    }
    const data = input('^e', 2000)

    const result = processInput(state, data)

    expect(result.events).toEqual([
      {
        kind: 'insert',
        t: 2000,
        code: 'Equal',
        key: '^',
        char: '^',
        layer: 'dead',
        repeat: false,
        fromDeadKey: true,
        composition: false,
      },
      {
        kind: 'insert',
        t: 2000,
        code: 'KeyE',
        key: 'e',
        char: 'e',
        layer: 'base',
        repeat: false,
        fromDeadKey: false,
        composition: false,
      },
    ])
    expect(result.state.pendingDeadKeys).toHaveLength(0)
  })

  it('queues multiple dead keys and flushes in order', () => {
    const state = {
      ...emptyAdapterState(),
      pendingDeadKeys: [
        { code: 'BracketRight', layer: 'dead' as Layer, t: 900 },
        { code: 'Equal', layer: 'dead' as Layer, t: 950 },
      ],
      currentKeydown: { code: 'KeyA', layer: 'base' as Layer, t: 1000 },
    }
    const data = input('¨^', 2000)

    const result = processInput(state, data)

    expect(result.events).toEqual([
      {
        kind: 'insert',
        t: 2000,
        code: 'BracketRight',
        key: '¨',
        char: '¨',
        layer: 'dead',
        repeat: false,
        fromDeadKey: true,
        composition: false,
      },
      {
        kind: 'insert',
        t: 2000,
        code: 'Equal',
        key: '^',
        char: '^',
        layer: 'dead',
        repeat: false,
        fromDeadKey: true,
        composition: false,
      },
    ])
    expect(result.state.pendingDeadKeys).toHaveLength(0)
  })

  it('skips units when no attribution is available', () => {
    const state = emptyAdapterState()
    const data = input('a', 2000)

    const result = processInput(state, data)

    expect(result.events).toHaveLength(0)
  })

  it('ignores null data', () => {
    const state = emptyAdapterState()
    const result = processInput(state, input(null))

    expect(result.events).toHaveLength(0)
  })

  it('ignores empty string data', () => {
    const state = emptyAdapterState()
    const result = processInput(state, input(''))

    expect(result.events).toHaveLength(0)
  })
})

describe('processBackspace', () => {
  it('emits backspace for non-repeat', () => {
    const state = emptyAdapterState()
    const result = processBackspace(state, backspace({ t: 3000 }))

    expect(result.events).toEqual([{ kind: 'backspace', t: 3000, repeat: false }])
  })

  it('ignores repeat backspace', () => {
    const state = emptyAdapterState()
    const result = processBackspace(state, backspace({ repeat: true, t: 3000 }))

    expect(result.events).toHaveLength(0)
  })
})

describe('processFocus and processBlur', () => {
  it('emits focus event', () => {
    const result = processFocus(emptyAdapterState(), 1000)
    expect(result.events).toEqual([{ kind: 'focus', t: 1000 }])
  })

  it('emits blur event and clears pending pending dead keys', () => {
    const state = {
      ...emptyAdapterState(),
      pendingDeadKeys: [{ code: 'Equal', layer: 'dead' as Layer, t: 900 }],
      currentKeydown: { code: 'KeyA', layer: 'base' as Layer, t: 1000 },
    }
    const result = processBlur(state, 4000)

    expect(result.events).toEqual([{ kind: 'blur', t: 4000 }])
    expect(result.state.pendingDeadKeys).toHaveLength(0)
    expect(result.state.currentKeydown).toBeNull()
  })
})

describe('end-to-end dead-key sequence', () => {
  it('reproduces the Phase 0 ¨! capture', () => {
    let state = emptyAdapterState()

    // keydown BracketRight key="Dead" → pending, emit deadKey
    state = processKeydown(state, keydown({ key: 'Dead', code: 'BracketRight', layer: 'dead', t: 171708 })).state
    // keydown BracketRight key="!" → currentKeydown
    state = processKeydown(state, keydown({ code: 'BracketRight', key: '!', layer: 'shift', t: 173021 })).state
    // input data="¨" → flush pending as fromDeadKey
    const r1 = processInput(state, input('¨', 173037))
    state = r1.state
    // input data="!" → normal insert
    const r2 = processInput(state, input('!', 173059))

    const accent = r1.events.find((e) => e.kind === 'insert' && e.fromDeadKey)
    expect(accent).toMatchObject({
      kind: 'insert',
      code: 'BracketRight',
      char: '¨',
      layer: 'dead',
      fromDeadKey: true,
    })
    const normal = r2.events.find((e) => e.kind === 'insert' && !e.fromDeadKey)
    expect(normal).toMatchObject({
      kind: 'insert',
      code: 'BracketRight',
      char: '!',
      layer: 'shift',
      fromDeadKey: false,
    })
    expect(state.pendingDeadKeys).toHaveLength(0)
  })
})

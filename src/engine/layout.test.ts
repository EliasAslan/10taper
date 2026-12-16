/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  DEAD_KEY_CHARS,
  SWISS_GERMAN,
  charToKey,
  endsWithDeadKey,
  fingerFor,
  hasForbiddenDeadKeySequence,
  isTypeable,
  type LayoutKey,
  type PhysicalLayer,
} from './layout'

interface ProbeMapping {
  scanHex: string
  code: string
  layer: PhysicalLayer
  dead: boolean
  pending: string
  committed: string
}

const probe = JSON.parse(
  readFileSync(
    new URL('../../phase0/results/os-layout-probe.json', import.meta.url),
    'utf8',
  ),
) as { mappings: ProbeMapping[] }

const byCode = new Map<string, Map<PhysicalLayer, ProbeMapping>>()
for (const mapping of probe.mappings) {
  let layers = byCode.get(mapping.code)
  if (layers === undefined) {
    layers = new Map()
    byCode.set(mapping.code, layers)
  }
  layers.set(mapping.layer, mapping)
}

const byChar = new Map<string, LayoutKey>()
for (const key of SWISS_GERMAN) {
  for (const layer of ['base', 'shift', 'altgr'] as const) {
    const value = key[layer]
    if (value !== null && !byChar.has(value)) byChar.set(value, key)
  }
}

describe('Swiss German layout table', () => {
  it('matches the scan-code probe for every single-unit mapping', () => {
    const checked: string[] = []

    for (const key of SWISS_GERMAN) {
      const layers = byCode.get(key.code)
      if (layers === undefined) continue

      for (const layer of ['base', 'shift', 'altgr'] as const) {
        const mapping = layers.get(layer)
        if (mapping === undefined) continue
        // KeyE AltGr is excluded: the OS produces the two-unit `¬ ` string.
        if (mapping.committed.length !== 1) {
          expect(key[layer]).toBeNull()
          continue
        }

        const expected = mapping.dead ? mapping.pending : mapping.committed
        expect(key[layer], `${key.code} ${layer}`).toBe(expected)
        expect(key.dead.includes(layer)).toBe(mapping.dead)
        checked.push(`${key.code}:${layer}`)
      }
    }

    expect(checked.length).toBeGreaterThan(100)
  })

  it('uses Chromium physical names for the swapped Y/Z keys', () => {
    expect(byChar.get('z')?.code).toBe('KeyY')
    expect(byChar.get('y')?.code).toBe('KeyZ')
    expect(charToKey('z')).toMatchObject({ code: 'KeyY', layer: 'base' })
    expect(charToKey('y')).toMatchObject({ code: 'KeyZ', layer: 'base' })
  })

  it('can produce every required symbol on some layer', () => {
    for (const char of ['[', ']', '{', '}', '@', '|', '\\', '^', '`', '~', '´', '¨']) {
      expect(charToKey(char), char).not.toBeNull()
    }
    expect(DEAD_KEY_CHARS.size).toBe(5)
  })

  it('maps newline and tab as typeable units', () => {
    expect(charToKey('\n')).toMatchObject({ code: 'Enter' })
    expect(charToKey('\t')).toMatchObject({ code: 'Tab' })
    expect(isTypeable('a b\nc', ['base'])).toBe(true)
  })

  it('respects allowed layers', () => {
    expect(isTypeable('Hallo Welt', ['base', 'shift'])).toBe(true)
    expect(isTypeable('const x', ['base', 'shift'])).toBe(true)
    expect(isTypeable('[x]', ['base', 'shift'])).toBe(false)
    expect(isTypeable('[x]', ['base', 'shift', 'altgr'])).toBe(true)
    expect(isTypeable('^', ['base', 'shift', 'altgr'])).toBe(false)
    expect(isTypeable('^', ['base', 'shift', 'altgr', 'dead'])).toBe(true)
  })

  it('rejects characters the Swiss layout cannot produce', () => {
    expect(charToKey('ß')).toBeNull()
    expect(charToKey('€')).toBeNull()
  })

  it('provides intended finger guidance only', () => {
    expect(fingerFor('a')).toEqual({ hand: 'left', finger: 'pinky' })
    expect(fingerFor('j')).toEqual({ hand: 'right', finger: 'index' })
    expect(fingerFor(' ')).toEqual({ hand: 'left', finger: 'thumb' })
    expect(fingerFor('z')).toEqual({ hand: 'right', finger: 'index' })
    expect(fingerFor('y')).toEqual({ hand: 'left', finger: 'pinky' })
    expect(fingerFor('€')).toBeNull()
  })
})

describe('dead-key content rules', () => {
  it('forbids a dead key immediately before a letter', () => {
    expect(hasForbiddenDeadKeySequence('[^a]')).toBe(true)
    expect(hasForbiddenDeadKeySequence('`a')).toBe(true)
    expect(hasForbiddenDeadKeySequence('~é')).toBe(true)
    expect(hasForbiddenDeadKeySequence('¨A')).toBe(true)
  })

  it('allows dead keys before non-letters', () => {
    expect(hasForbiddenDeadKeySequence('[^0-9]')).toBe(false)
    expect(hasForbiddenDeadKeySequence('[^\\s]')).toBe(false)
    expect(hasForbiddenDeadKeySequence('a ^ b')).toBe(false)
    expect(hasForbiddenDeadKeySequence('`${x}`')).toBe(false)
    expect(hasForbiddenDeadKeySequence('~= ')).toBe(false)
  })

  it('detects a target that ends with a dead key', () => {
    expect(endsWithDeadKey('abc^')).toBe(true)
    expect(endsWithDeadKey('abc`')).toBe(true)
    expect(endsWithDeadKey('abc')).toBe(false)
    expect(endsWithDeadKey('')).toBe(false)
  })
})

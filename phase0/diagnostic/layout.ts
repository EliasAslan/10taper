import type { Layer } from '../engine/types'

export const REQUIRED_CHARS = [
  '[',
  ']',
  '{',
  '}',
  '@',
  '|',
  '\\',
  '^',
  '`',
  '~',
  '´',
  '¨',
] as const

export const DEAD_KEY_CHARS = new Set(['^', '`', '~', '´', '¨'])

export function detectLayer(event: KeyboardEvent): Layer {
  const altGraph = safeAltGraph(event)
  if (altGraph || (event.ctrlKey && event.altKey)) {
    return 'altgr'
  }
  if (event.key === 'Dead' || DEAD_KEY_CHARS.has(event.key)) {
    return 'dead'
  }
  if (event.shiftKey) {
    return 'shift'
  }
  return 'base'
}

export function safeAltGraph(event: KeyboardEvent): boolean {
  try {
    return event.getModifierState('AltGraph')
  } catch {
    return false
  }
}

export function visible(value: string | null | undefined): string {
  if (value === null || value === undefined || value === '') {
    return '·'
  }
  return value
    .replaceAll(' ', '␠')
    .replaceAll('\n', '⏎')
    .replaceAll('\t', '⇥')
}

export function modifierLabel(event: KeyboardEvent): string {
  const parts: string[] = []
  if (event.ctrlKey) parts.push('Ctrl')
  if (event.altKey) parts.push('Alt')
  if (event.shiftKey) parts.push('Shift')
  if (event.metaKey) parts.push('Meta')
  if (safeAltGraph(event)) parts.push('AltGraph')
  return parts.length > 0 ? parts.join(' + ') : 'none'
}

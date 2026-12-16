import type { Exercise, InputEvent } from '../engine'

export const ACTIVE_SESSION_STORAGE_KEY = '10finger.activeSessionDraft'

export interface ActiveSessionDraft {
  version: 1
  profileId: string
  mode: 'time' | 'words'
  length: '5' | '10' | '14' | '100' | '250' | '500'
  exercise: Exercise
  events: InputEvent[]
  startedAtEpoch: number | null
  savedAt: number
}

export function serializeDraft(draft: ActiveSessionDraft): string {
  return JSON.stringify(draft)
}

const DRAFT_LENGTHS = new Set(['5', '10', '14', '100', '250', '500'])
const EVENT_KINDS = new Set(['insert', 'deadKey', 'backspace', 'blur', 'focus'])
/** Drafts older than this are stale and not offered for resume. */
export const DRAFT_MAX_AGE_MS = 7 * 86_400_000

function isValidEvent(value: unknown): value is InputEvent {
  if (typeof value !== 'object' || value === null) return false
  const event = value as Record<string, unknown>
  if (typeof event.kind !== 'string' || !EVENT_KINDS.has(event.kind)) return false
  if (typeof event.t !== 'number' || !Number.isFinite(event.t)) return false
  if (event.kind === 'insert') {
    return typeof event.char === 'string' && typeof event.code === 'string'
  }
  if (event.kind === 'deadKey') return typeof event.code === 'string'
  return true
}

export function parseDraft(raw: string, now?: number): ActiveSessionDraft | null {
  try {
    const parsed = JSON.parse(raw) as Partial<ActiveSessionDraft> | null
    if (
      parsed === null ||
      typeof parsed !== 'object' ||
      parsed.version !== 1 ||
      typeof parsed.profileId !== 'string' ||
      (parsed.mode !== 'time' && parsed.mode !== 'words') ||
      typeof parsed.length !== 'string' ||
      !DRAFT_LENGTHS.has(parsed.length) ||
      parsed.exercise === undefined ||
      parsed.exercise === null ||
      typeof parsed.exercise.text !== 'string' ||
      parsed.exercise.text.length === 0 ||
      !Array.isArray(parsed.exercise.words) ||
      !parsed.exercise.words.every((word) => typeof word === 'string') ||
      !Array.isArray(parsed.exercise.units) ||
      typeof parsed.exercise.seed !== 'number' ||
      !Array.isArray(parsed.exercise.snippetIds) ||
      !Array.isArray(parsed.events) ||
      parsed.events.length === 0 ||
      !parsed.events.every(isValidEvent) ||
      typeof parsed.savedAt !== 'number' ||
      (now !== undefined && now - parsed.savedAt > DRAFT_MAX_AGE_MS)
    ) {
      return null
    }
    return parsed as ActiveSessionDraft
  } catch {
    return null
  }
}

export function loadActiveSessionDraft(): ActiveSessionDraft | null {
  if (typeof localStorage === 'undefined') return null
  try {
    const raw = localStorage.getItem(ACTIVE_SESSION_STORAGE_KEY)
    if (raw === null) return null
    return parseDraft(raw, Date.now())
  } catch {
    return null
  }
}

export function saveActiveSessionDraft(draft: ActiveSessionDraft): void {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(ACTIVE_SESSION_STORAGE_KEY, serializeDraft(draft))
  } catch {
    // Best-effort draft persistence; never block typing.
  }
}

export function clearActiveSessionDraft(): void {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.removeItem(ACTIVE_SESSION_STORAGE_KEY)
  } catch {
    // Ignore storage errors on cleanup.
  }
}

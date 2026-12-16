import type { SessionStructure } from '../engine/blocks'
import type { BaselineRecord } from '../engine/evaluation'
import type { SessionPlan } from '../engine/planner'
import type {
  RecordedEvent,
  SessionKind,
  SessionMeta,
  SessionSummary,
} from '../engine/types'

/**
 * Storage schema, version 2.
 *
 * The schema is plain data so it can be created, migrated, exported, and
 * tested without IndexedDB. The IndexedDB adapter (Phase 2) only moves these
 * records between object stores. Ownership of the store list and retention is
 * `docs/ARCHITECTURE.md` §6.
 */

export const SCHEMA_VERSION = 2

export const STORE_NAMES = [
  'sessions',
  'summaries',
  'events',
  'settings',
  'meta',
] as const

export type StoreName = (typeof STORE_NAMES)[number]

/** Metadata plus the plan that produced the exercise. Kept forever. */
export interface StoredSession {
  meta: SessionMeta
  plan: SessionPlan | null
  /** Hash of the exercise text as it was served. */
  exerciseTextHash: string
  /** Code snippets served, to avoid repeating them across recent sessions. */
  contentSnippetIds: string[]
  savedAt: number
}

/** Raw normalized events, retained for replay and debugging. */
export interface StoredEventLog {
  sessionId: string
  /** Epoch ms of the session start; retention is judged from here. */
  startedAtEpoch: number
  savedAt: number
  events: RecordedEvent[]
}

export interface ProfileSettings {
  id: string
  label: string
  kind: SessionKind
  targetWpm: number
  /** Preferred default timed session length in minutes (5, 10, or 14). */
  sessionLengthMinutes?: number
  contentId: string
}

export type ThemePreset = 'graphite' | 'nord' | 'serika' | 'midnight'
export type FlowMode = 'tape' | 'paragraph'
export type SoundProfile = 'tactile' | 'thocky' | 'typewriter' | 'quiet'

export interface AppSettings {
  activeProfileId: string
  profiles: ProfileSettings[]
  theme: 'system' | 'light' | 'dark'
  themePreset?: ThemePreset
  flowMode?: FlowMode
  /** Preferred timed-session structure: 5-block stages or continuous passage. */
  sessionStructure?: SessionStructure
  reducedMotion: boolean
  /** Font scale percentage (100–200). */
  fontScale?: number
  /** Audio feedback is off by default (SPECIFICATION §4.4). */
  soundEnabled?: boolean
  /** Switch acoustic character when sound is enabled. */
  soundProfile?: SoundProfile
  /** Master volume percentage (10–100). */
  soundVolume?: number
  /** Adaptive resting-hand finger silhouette (fades out on mastered keys). */
  showHandGuide?: boolean
  /** Show upcoming AltGr / accent-key chord hints in code profiles. */
  showChordAhead?: boolean
  /** Whether the user has completed or dismissed onboarding/calibration. */
  onboardingCompleted?: boolean
  /** Recorded baseline snapshots keyed by profileId (`docs/VISION.md` §6). */
  baselines?: Record<string, BaselineRecord>
  /** Clean-state Backspace is a provisional no-op (SPECIFICATION §11). */
  cleanBackspace: 'noop'
}

export interface MetaRecord {
  schemaVersion: number
  createdAt: number
  updatedAt: number
  /** Profile/content id → version string, for reproducibility. */
  contentVersions: Record<string, string>
}

/**
 * A whole database as plain data. Migrations transform a snapshot, so a
 * migration can be tested without opening a browser database.
 */
export interface DatabaseSnapshot {
  schemaVersion: number
  sessions: StoredSession[]
  summaries: SessionSummary[]
  events: StoredEventLog[]
  settings: AppSettings | null
  meta: MetaRecord | null
}

/** Version 0 means “nothing has been written yet”. */
export function emptySnapshot(): DatabaseSnapshot {
  return {
    schemaVersion: 0,
    sessions: [],
    summaries: [],
    events: [],
    settings: null,
    meta: null,
  }
}

export function defaultSettings(): AppSettings {
  return {
    activeProfileId: 'natural-en',
    profiles: [
      {
        id: 'natural-en',
        label: 'English',
        kind: 'natural',
        targetWpm: 60,
        contentId: 'natural-en',
      },
      {
        id: 'natural-de',
        label: 'Deutsch (Schweiz)',
        kind: 'natural',
        targetWpm: 60,
        contentId: 'natural-de',
      },
      {
        id: 'code-java',
        label: 'Java',
        kind: 'code',
        targetWpm: 40,
        contentId: 'code-java',
      },
      {
        id: 'code-js',
        label: 'JavaScript',
        kind: 'code',
        targetWpm: 40,
        contentId: 'code-js',
      },
      {
        id: 'code-ts',
        label: 'TypeScript',
        kind: 'code',
        targetWpm: 40,
        contentId: 'code-ts',
      },
      {
        id: 'code-html-css',
        label: 'HTML/CSS',
        kind: 'code',
        targetWpm: 40,
        contentId: 'code-html-css',
      },
    ],
    theme: 'system',
    themePreset: 'graphite',
    flowMode: 'paragraph',
    sessionStructure: 'structured',
    reducedMotion: false,
    fontScale: 100,
    soundEnabled: false,
    soundProfile: 'tactile',
    soundVolume: 70,
    showHandGuide: false,
    showChordAhead: true,
    onboardingCompleted: false,
    cleanBackspace: 'noop',
  }
}

export interface SnapshotValidation {
  ok: boolean
  problems: string[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== ''
}

/**
 * Validates untrusted snapshots (imports, IndexedDB clones). Never throws:
 * every structural problem is reported instead.
 */
export function validateSnapshot(input: DatabaseSnapshot | unknown): SnapshotValidation {
  const problems: string[] = []

  if (!isRecord(input)) {
    return { ok: false, problems: ['snapshot must be an object'] }
  }
  const snapshot = input as Record<string, unknown>

  const schemaVersion = snapshot.schemaVersion
  if (typeof schemaVersion !== 'number' || !Number.isInteger(schemaVersion) || schemaVersion < 0) {
    problems.push('schemaVersion must be a non-negative integer')
  }
  if (typeof schemaVersion === 'number' && schemaVersion > SCHEMA_VERSION) {
    problems.push(`schemaVersion ${schemaVersion} is newer than this app supports`)
  }
  const sessions = snapshot.sessions
  const summaries = snapshot.summaries
  const events = snapshot.events
  if (!Array.isArray(sessions)) problems.push('sessions must be an array')
  if (!Array.isArray(summaries)) problems.push('summaries must be an array')
  if (!Array.isArray(events)) problems.push('events must be an array')
  if (snapshot.settings !== null && snapshot.settings !== undefined) {
    const settings = snapshot.settings
    if (!isRecord(settings) || !Array.isArray(settings.profiles) || !isNonEmptyString(settings.activeProfileId)) {
      problems.push('settings must include profiles and an active profile')
    }
  }
  if (snapshot.meta !== null && snapshot.meta !== undefined) {
    const meta = snapshot.meta
    if (!isRecord(meta) || typeof meta.schemaVersion !== 'number') {
      problems.push('meta must include a schemaVersion')
    } else if (typeof schemaVersion === 'number' && meta.schemaVersion !== schemaVersion) {
      problems.push('meta.schemaVersion does not match schemaVersion')
    }
  }
  // Without arrays nothing below can be checked safely.
  if (!Array.isArray(sessions) || !Array.isArray(summaries) || !Array.isArray(events)) {
    return { ok: false, problems }
  }

  const sessionIds = new Set<string>()
  for (const raw of sessions) {
    if (!isRecord(raw) || !isRecord(raw.meta) || !isNonEmptyString(raw.meta.id)) {
      problems.push('session is missing meta.id')
      continue
    }
    const id = raw.meta.id
    if (!isNonEmptyString(raw.exerciseTextHash)) {
      problems.push(`session ${id}: exercise hash is empty`)
    }
    if (
      typeof schemaVersion === 'number' &&
      schemaVersion >= 2 &&
      !Array.isArray(raw.contentSnippetIds)
    ) {
      problems.push(`session ${id}: snippet ids must be an array`)
    }
    if (sessionIds.has(id)) problems.push(`duplicate session id ${id}`)
    sessionIds.add(id)
  }

  for (const raw of summaries) {
    if (!isRecord(raw) || !isNonEmptyString(raw.id)) {
      problems.push('summary is missing id')
      continue
    }
    const id = raw.id
    if (!sessionIds.has(id)) problems.push(`summary ${id} has no session record`)
    if (typeof raw.startedAtEpoch !== 'number' || !Number.isFinite(raw.startedAtEpoch)) {
      problems.push(`summary ${id}: startedAtEpoch must be a finite number`)
    }
    if (!isRecord(raw.metrics)) {
      problems.push(`summary ${id}: metrics are missing`)
    } else {
      for (const field of ['netWPM', 'firstPassAccuracy'] as const) {
        const value = raw.metrics[field]
        if (typeof value !== 'number' || !Number.isFinite(value)) {
          problems.push(`summary ${id}: metrics.${field} must be a finite number`)
        }
      }
    }
    if (typeof raw.target !== 'string') problems.push(`summary ${id}: target must be text`)
    for (const list of ['errors', 'samples', 'hesitations'] as const) {
      if (!Array.isArray(raw[list])) problems.push(`summary ${id}: ${list} must be an array`)
    }
  }

  for (const raw of events) {
    if (!isRecord(raw) || !isNonEmptyString(raw.sessionId)) {
      problems.push('event log is missing sessionId')
      continue
    }
    if (!sessionIds.has(raw.sessionId)) {
      problems.push(`event log ${raw.sessionId} has no session record`)
    }
    if (!Array.isArray(raw.events)) {
      problems.push(`event log ${raw.sessionId}: events must be an array`)
    }
  }

  return { ok: problems.length === 0, problems }
}

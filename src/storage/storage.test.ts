import { describe, expect, it } from 'vitest'
import { migrateSnapshot, MigrationError } from './migrations'
import {
  DAY_MS,
  RAW_EVENT_RETENTION_DAYS,
  pruneEventLogs,
  retentionCutoff,
} from './retention'
import {
  SCHEMA_VERSION,
  STORE_NAMES,
  defaultSettings,
  emptySnapshot,
  validateSnapshot,
  type DatabaseSnapshot,
  type StoredEventLog,
  type StoredSession,
} from './schema'
import type { SessionMeta } from '../engine/types'

const NOW = 1_700_000_000_000

describe('storage schema', () => {
  it('declares the documented stores and version', () => {
    expect(SCHEMA_VERSION).toBe(2)
    expect([...STORE_NAMES]).toEqual([
      'sessions',
      'summaries',
      'events',
      'settings',
      'meta',
    ])
  })

  it('starts empty at version 0', () => {
    const snapshot = emptySnapshot()
    expect(snapshot.schemaVersion).toBe(0)
    expect(snapshot.sessions).toEqual([])
    expect(snapshot.settings).toBeNull()
    expect(validateSnapshot(snapshot).ok).toBe(true)
  })

  it('provides the documented default profiles', () => {
    const settings = defaultSettings()
    expect(settings.activeProfileId).toBe('natural-en')
    expect(settings.profiles.map((profile) => profile.id)).toEqual([
      'natural-en',
      'natural-de',
      'code-java',
      'code-js',
      'code-ts',
      'code-html-css',
    ])
    expect(settings.profiles.find((profile) => profile.id === 'code-js')?.targetWpm).toBe(40)
    expect(settings.cleanBackspace).toBe('noop')
  })

  it('detects duplicate and orphaned records', () => {
    const meta: SessionMeta = {
      id: 's1',
      profileId: 'natural-en',
      kind: 'natural',
      contentId: 'natural-en',
      contentVersion: '0.1.0',
      exerciseHash: 'hash',
      seed: 1,
      startedAtEpoch: NOW,
    }
    const session: StoredSession = {
      meta,
      plan: null,
      exerciseTextHash: 'hash',
      contentSnippetIds: [],
      savedAt: NOW,
    }
    const snapshot: DatabaseSnapshot = {
      schemaVersion: 1,
      sessions: [session, session],
      summaries: [],
      events: [],
      settings: null,
      meta: null,
    }
    const result = validateSnapshot(snapshot)
    expect(result.ok).toBe(false)
    expect(result.problems.join(' ')).toContain('duplicate session id')
  })
})

describe('migrations', () => {
  it('migrates a fresh snapshot from 0 to the current schema', () => {
    const { snapshot, applied } = migrateSnapshot(emptySnapshot(), { now: NOW })
    expect(applied).toEqual([1, 2])
    expect(snapshot.schemaVersion).toBe(SCHEMA_VERSION)
    expect(snapshot.meta?.schemaVersion).toBe(SCHEMA_VERSION)
    expect(snapshot.meta?.createdAt).toBe(NOW)
    expect(snapshot.meta?.updatedAt).toBe(NOW)
    expect(snapshot.settings?.profiles.length).toBe(6)
    expect(validateSnapshot(snapshot).ok).toBe(true)
  })

  it('adds an empty snippet history to existing sessions', () => {
    const { snapshot: versionOne } = migrateSnapshot(emptySnapshot(), {
      now: NOW,
      targetVersion: 1,
    })
    const { snapshot, applied } = migrateSnapshot(versionOne, { now: NOW + 1 })
    expect(applied).toEqual([2])
    expect(snapshot.sessions).toEqual([])
    expect(snapshot.schemaVersion).toBe(2)
    expect(validateSnapshot(snapshot).ok).toBe(true)
  })

  it('is idempotent at the current version', () => {
    const first = migrateSnapshot(emptySnapshot(), { now: NOW })
    const second = migrateSnapshot(first.snapshot, { now: NOW + 1000 })
    expect(second.applied).toEqual([])
    expect(second.snapshot).toEqual(first.snapshot)
  })

  it('refuses downgrades', () => {
    const migrated = migrateSnapshot(emptySnapshot(), { now: NOW }).snapshot
    expect(() => migrateSnapshot(migrated, { now: NOW, targetVersion: 0 })).toThrow(
      MigrationError,
    )
  })

  it('preserves an existing meta createdAt', () => {
    const snapshot: DatabaseSnapshot = {
      ...emptySnapshot(),
      meta: {
        schemaVersion: 0,
        createdAt: 123,
        updatedAt: 123,
        contentVersions: { 'natural-en': '0.1.0' },
      },
    }
    const migrated = migrateSnapshot(snapshot, { now: NOW }).snapshot
    expect(migrated.meta?.createdAt).toBe(123)
    expect(migrated.meta?.contentVersions).toEqual({ 'natural-en': '0.1.0' })
  })

  it('reports a gap in the migration chain', () => {
    const snapshot: DatabaseSnapshot = { ...emptySnapshot(), schemaVersion: 5 }
    expect(() =>
      migrateSnapshot(snapshot, { now: NOW, targetVersion: 6 }),
    ).toThrow(/No migration/)
  })
})

describe('raw event retention', () => {
  function log(sessionId: string, startedAtEpoch: number): StoredEventLog {
    return { sessionId, startedAtEpoch, savedAt: startedAtEpoch, events: [] }
  }

  it('uses the documented 30-day retention', () => {
    expect(RAW_EVENT_RETENTION_DAYS).toBe(30)
    expect(retentionCutoff(NOW)).toBe(NOW - 30 * DAY_MS)
  })

  it('prunes only logs older than the cutoff', () => {
    const logs = [
      log('old', NOW - 31 * DAY_MS),
      log('edge', NOW - 30 * DAY_MS),
      log('recent', NOW - 1 * DAY_MS),
    ]
    const { kept, pruned } = pruneEventLogs(logs, NOW)
    expect(pruned.map((entry) => entry.sessionId)).toEqual(['old'])
    expect(kept.map((entry) => entry.sessionId)).toEqual(['edge', 'recent'])
  })

  it('supports an explicit shorter retention for tests', () => {
    const logs = [log('a', NOW - 2 * DAY_MS), log('b', NOW - 0.5 * DAY_MS)]
    const { kept } = pruneEventLogs(logs, NOW, 1)
    expect(kept.map((entry) => entry.sessionId)).toEqual(['b'])
  })
})

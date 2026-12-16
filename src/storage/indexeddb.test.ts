import { IDBFactory } from 'fake-indexeddb'
import { describe, expect, it } from 'vitest'
import type { SessionMetrics, SessionSummary } from '../engine/types'
import { MigrationError } from './migrations'
import {
  DEFAULT_DB_NAME,
  StorageError,
  StorageUnavailableError,
  deleteStorage,
  openStorage,
} from './indexeddb'
import {
  emptySnapshot,
  type AppSettings,
  type DatabaseSnapshot,
  type MetaRecord,
  type StoredEventLog,
  type StoredSession,
} from './schema'

const NOW = 1_700_000_000_000
const DAY_MS = 86_400_000

function zeroMetrics(): SessionMetrics {
  return {
    completed: true,
    targetUnits: 3,
    reachedUnits: 3,
    firstAttemptCorrect: 3,
    errors: 0,
    corrections: 0,
    blocked: 0,
    idleDeletes: 0,
    hesitations: 0,
    pauses: 0,
    wallMs: 1000,
    activeMs: 1000,
    netWPM: 60,
    rawWPM: 60,
    firstPassWPM: 60,
    fluencyWPM: 60,
    motorWPM: 60,
    firstPassAccuracy: 1,
    keystrokeAccuracy: 1,
    errorRate: 0,
    backspacesPer100: 0,
    blockedPer100: 0,
    idleDeletesPer100: 0,
    repairLatencyMedianMs: null,
    repairLatencyP90Ms: null,
    errorTimeShare: 0,
  }
}

function makeSession(id: string, startedAtEpoch = NOW): StoredSession {
  return {
    meta: {
      id,
      profileId: 'natural-en',
      kind: 'natural',
      contentId: 'natural-en',
      contentVersion: '0.1.0',
      exerciseHash: `hash-${id}`,
      seed: 1,
      startedAtEpoch,
    },
    plan: null,
    exerciseTextHash: `hash-${id}`,
    contentSnippetIds: [],
    savedAt: startedAtEpoch,
  }
}

function makeSummary(id: string, startedAtEpoch = NOW): SessionSummary {
  return {
    id,
    profileId: 'natural-en',
    kind: 'natural',
    contentId: 'natural-en',
    contentVersion: '0.1.0',
    exerciseHash: `hash-${id}`,
    seed: 1,
    startedAtEpoch,
    durationMs: 1000,
    activeMs: 1000,
    target: 'abc',
    reachedUnits: 3,
    completed: true,
    metrics: zeroMetrics(),
    errors: [],
    samples: [],
    hesitations: [],
  }
}

function makeLog(
  sessionId: string,
  startedAtEpoch = NOW,
): StoredEventLog {
  return {
    sessionId,
    startedAtEpoch,
    savedAt: startedAtEpoch,
    events: [
      {
        kind: 'deadKeyPress',
        seq: 1,
        t: 0,
        code: 'BracketLeft',
        layer: 'dead',
      },
    ],
  }
}

function makeSnapshot(id: string, startedAtEpoch = NOW): DatabaseSnapshot {
  const settings: AppSettings = {
    activeProfileId: 'natural-en',
    profiles: [],
    theme: 'dark',
    reducedMotion: true,
    cleanBackspace: 'noop',
  }
  const meta: MetaRecord = {
    schemaVersion: 1,
    createdAt: startedAtEpoch,
    updatedAt: startedAtEpoch,
    contentVersions: { 'natural-en': '0.1.0' },
  }
  return {
    schemaVersion: 1,
    sessions: [makeSession(id, startedAtEpoch)],
    summaries: [makeSummary(id, startedAtEpoch)],
    events: [makeLog(id, startedAtEpoch)],
    settings,
    meta,
  }
}

describe('indexeddb adapter', () => {
  it('creates the documented stores and migrates a fresh database', async () => {
    const store = await openStorage({
      factory: new IDBFactory(),
      name: 'fresh',
      now: NOW,
    })

    const snapshot = await store.loadSnapshot()
    expect(snapshot.schemaVersion).toBe(2)
    expect(snapshot.meta?.schemaVersion).toBe(2)
    expect(snapshot.meta?.createdAt).toBe(NOW)
    expect(snapshot.settings?.profiles.map((profile) => profile.id)).toEqual([
      'natural-en',
      'natural-de',
      'code-java',
      'code-js',
      'code-ts',
      'code-html-css',
    ])
    expect(snapshot.settings?.cleanBackspace).toBe('noop')
    expect(snapshot.sessions).toEqual([])

    store.close()
  })

  it('round-trips sessions, summaries and event logs', async () => {
    const store = await openStorage({
      factory: new IDBFactory(),
      name: 'roundtrip',
      now: NOW,
    })
    const session = makeSession('s1')
    const summary = makeSummary('s1')
    const log = makeLog('s1')

    await store.putSession(session)
    await store.putSummary(summary)
    await store.putEventLog(log)

    expect(await store.getSession('s1')).toEqual(session)
    expect(await store.getSummary('s1')).toEqual(summary)
    expect(await store.getEventLog('s1')).toEqual(log)
    expect(await store.listSessions()).toEqual([session])
    expect(await store.listSummaries()).toEqual([summary])
    expect(await store.listEventLogs()).toEqual([log])
    expect(await store.getSession('missing')).toBeNull()

    store.close()
  })

  it('persists across close and reopen', async () => {
    const factory = new IDBFactory()
    const first = await openStorage({ factory, name: 'persist', now: NOW })
    await first.putSession(makeSession('s1'))
    await first.putSummary(makeSummary('s1'))
    first.close()

    const second = await openStorage({ factory, name: 'persist', now: NOW })
    expect(await second.getSession('s1')).not.toBeNull()
    expect(await second.getSummary('s1')).not.toBeNull()
    second.close()
  })

  it('overwrites records that share a key', async () => {
    const store = await openStorage({
      factory: new IDBFactory(),
      name: 'overwrite',
      now: NOW,
    })
    const original = makeSession('s1', NOW)
    const updated = makeSession('s1', NOW + 1000)

    await store.putSession(original)
    await store.putSession(updated)

    const sessions = await store.listSessions()
    expect(sessions).toHaveLength(1)
    expect(sessions[0]?.savedAt).toBe(NOW + 1000)

    store.close()
  })

  it('replaces the whole database from a snapshot', async () => {
    const store = await openStorage({
      factory: new IDBFactory(),
      name: 'save-snapshot',
      now: NOW,
    })

    await store.putSession(makeSession('old'))
    const snapshot = makeSnapshot('new')
    await store.saveSnapshot(snapshot)

    const loaded = await store.loadSnapshot()
    expect(loaded.sessions.map((session) => session.meta.id)).toEqual(['new'])
    expect(loaded.summaries.map((summary) => summary.id)).toEqual(['new'])
    expect(loaded.events.map((log) => log.sessionId)).toEqual(['new'])
    expect(loaded.settings).toEqual(snapshot.settings)
    expect(loaded.meta).toEqual(snapshot.meta)

    store.close()
  })

  it('keeps settings and meta as single records', async () => {
    const store = await openStorage({
      factory: new IDBFactory(),
      name: 'singletons',
      now: NOW,
    })

    const settings = (await store.getSettings()) as AppSettings
    const updated: AppSettings = { ...settings, theme: 'light' }
    await store.saveSettings(updated)

    const meta = (await store.getMeta()) as MetaRecord
    const updatedMeta: MetaRecord = { ...meta, updatedAt: NOW + 1 }
    await store.saveMeta(updatedMeta)

    const loaded = await store.loadSnapshot()
    expect(loaded.settings).toEqual(updated)
    expect(loaded.meta).toEqual(updatedMeta)

    store.close()
  })

  it('imports a migrated snapshot and rejects invalid data without changing the database', async () => {
    const store = await openStorage({
      factory: new IDBFactory(),
      name: 'import',
      now: NOW,
    })

    const fresh = await store.importSnapshot(emptySnapshot(), { now: NOW })
    expect(fresh.applied).toEqual([1, 2])
    expect(fresh.snapshot.schemaVersion).toBe(2)
    expect(await store.getSettings()).not.toBeNull()

    await store.putSession(makeSession('kept'))

    const orphaned = makeSnapshot('orphan')
    orphaned.summaries = [makeSummary('missing-session')]
    await expect(store.importSnapshot(orphaned, { now: NOW })).rejects.toThrow(
      StorageError,
    )

    const sessions = await store.listSessions()
    expect(sessions.map((session) => session.meta.id)).toEqual(['kept'])

    store.close()
  })

  it('replaces existing data when importing a snapshot', async () => {
    const store = await openStorage({
      factory: new IDBFactory(),
      name: 'import-replace',
      now: NOW,
    })

    await store.putSession(makeSession('old'))
    const result = await store.importSnapshot(makeSnapshot('new'), { now: NOW })

    expect(result.applied).toEqual([2])
    const sessions = await store.listSessions()
    expect(sessions.map((session) => session.meta.id)).toEqual(['new'])

    store.close()
  })

  it('applies retention while importing', async () => {
    const store = await openStorage({
      factory: new IDBFactory(),
      name: 'import-retention',
      now: NOW,
    })

    const snapshot = makeSnapshot('s1', NOW - 31 * DAY_MS)
    const result = await store.importSnapshot(snapshot, { now: NOW })

    expect(result.snapshot.events).toEqual([])
    expect(await store.listEventLogs()).toEqual([])
    // Summaries are history and must survive raw-event expiry.
    expect(await store.getSummary('s1')).not.toBeNull()
    expect(await store.getSession('s1')).not.toBeNull()

    store.close()
  })

  it('refuses downgrades during import', async () => {
    const store = await openStorage({
      factory: new IDBFactory(),
      name: 'import-downgrade',
      now: NOW,
    })

    const future = { ...makeSnapshot('future'), schemaVersion: 3 }
    await expect(store.importSnapshot(future, { now: NOW })).rejects.toThrow(
      MigrationError,
    )

    store.close()
  })

  it('prunes expired raw events on open', async () => {
    const factory = new IDBFactory()
    const first = await openStorage({ factory, name: 'retention-open', now: NOW })
    await first.putSession(makeSession('old', NOW - 31 * DAY_MS))
    await first.putSession(makeSession('recent', NOW - 1 * DAY_MS))
    await first.putEventLog(makeLog('old', NOW - 31 * DAY_MS))
    await first.putEventLog(makeLog('recent', NOW - 1 * DAY_MS))
    first.close()

    const second = await openStorage({
      factory,
      name: 'retention-open',
      now: NOW,
    })
    const logs = await second.listEventLogs()
    expect(logs.map((log) => log.sessionId)).toEqual(['recent'])
    // Sessions are kept forever even when their raw events expire.
    expect((await second.listSessions()).map((session) => session.meta.id)).toEqual([
      'old',
      'recent',
    ])
    second.close()
  })

  it('applies retention explicitly', async () => {
    const store = await openStorage({
      factory: new IDBFactory(),
      name: 'retention-explicit',
      now: NOW,
    })
    await store.putEventLog(makeLog('old', NOW - 31 * DAY_MS))
    await store.putEventLog(makeLog('edge', NOW - 30 * DAY_MS))

    const result = await store.applyRetention(NOW)
    expect(result.pruned.map((log) => log.sessionId)).toEqual(['old'])
    expect(result.kept.map((log) => log.sessionId)).toEqual(['edge'])
    expect(await store.listEventLogs()).toHaveLength(1)

    store.close()
  })

  it('deletes the database', async () => {
    const factory = new IDBFactory()
    const store = await openStorage({ factory, name: 'delete-me', now: NOW })
    await store.putSession(makeSession('s1'))
    store.close()

    await deleteStorage({ factory, name: 'delete-me' })

    const reopened = await openStorage({ factory, name: 'delete-me', now: NOW })
    expect(await reopened.listSessions()).toEqual([])
    reopened.close()
  })

  it('reports a missing IndexedDB implementation instead of crashing', async () => {
    await expect(openStorage()).rejects.toBeInstanceOf(StorageUnavailableError)
    await expect(deleteStorage()).rejects.toBeInstanceOf(
      StorageUnavailableError,
    )
    expect(typeof DEFAULT_DB_NAME).toBe('string')
  })
})

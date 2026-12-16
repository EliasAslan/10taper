import type { SessionSummary } from '../engine/types'
import { MigrationError, migrateSnapshot, type MigrateResult } from './migrations'
import {
  RAW_EVENT_RETENTION_DAYS,
  pruneEventLogs,
  type RetentionResult,
} from './retention'
import {
  type AppSettings,
  type DatabaseSnapshot,
  type MetaRecord,
  type StoredEventLog,
  type StoredSession,
  type StoreName,
  SCHEMA_VERSION,
  STORE_NAMES,
  validateSnapshot,
} from './schema'

/**
 * IndexedDB persistence adapter (`docs/ARCHITECTURE.md` §6).
 *
 * The adapter is deliberately thin: it only moves the plain records from
 * `schema.ts` between object stores. Migration, validation and retention stay
 * in their own modules so they remain testable without a browser.
 *
 * The IndexedDB factory is injectable so the full adapter can be exercised in
 * Node with `fake-indexeddb`, and in a real browser with the Playwright check.
 */

export const DEFAULT_DB_NAME = '10finger'

/** Structural database version; separate from the schema version. */
export const IDB_VERSION = 1

/** Out-of-line keys for the two single-record stores. */
export const SINGLETON_KEYS = {
  settings: 'app',
  meta: 'meta',
} as const

export class StorageError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'StorageError'
  }
}

export class StorageUnavailableError extends StorageError {
  constructor(message: string) {
    super(message)
    this.name = 'StorageUnavailableError'
  }
}

export interface OpenStorageOptions {
  /** Injected for tests; defaults to the environment's `indexedDB`. */
  factory?: IDBFactory
  name?: string
  /** Wall clock used for migration and retention, epoch ms. */
  now?: number
  retentionDays?: number
}

export interface ImportSnapshotOptions {
  now?: number
}

export interface AppendSessionRunInput {
  session: StoredSession
  summary: SessionSummary
  eventLog: StoredEventLog
}

export interface StorageAdapter {
  readonly name: string

  loadSnapshot(): Promise<DatabaseSnapshot>
  saveSnapshot(snapshot: DatabaseSnapshot): Promise<void>

  /**
   * Writes one completed run (session + summary + raw events) in a single
   * transaction without touching any other record, then returns a fresh
   * consistent snapshot.
   */
  appendSessionRun(run: AppendSessionRunInput): Promise<DatabaseSnapshot>

  getSession(id: string): Promise<StoredSession | null>
  putSession(session: StoredSession): Promise<void>

  getSummary(id: string): Promise<SessionSummary | null>
  putSummary(summary: SessionSummary): Promise<void>

  getEventLog(sessionId: string): Promise<StoredEventLog | null>
  putEventLog(log: StoredEventLog): Promise<void>

  listSessions(): Promise<StoredSession[]>
  listSummaries(): Promise<SessionSummary[]>
  listEventLogs(): Promise<StoredEventLog[]>

  getSettings(): Promise<AppSettings | null>
  saveSettings(settings: AppSettings): Promise<void>

  getMeta(): Promise<MetaRecord | null>
  saveMeta(meta: MetaRecord): Promise<void>

  /** Deletes raw event logs older than the retention window. */
  applyRetention(
    now: number,
    retentionDays?: number,
  ): Promise<RetentionResult>

  exportSnapshot(): Promise<DatabaseSnapshot>
  /**
   * Validates and migrates before replacing every store. A failing import
   * leaves the existing database untouched.
   */
  importSnapshot(
    snapshot: DatabaseSnapshot,
    options?: ImportSnapshotOptions,
  ): Promise<MigrateResult>

  close(): void
}

/* -------------------------------------------------------------------------- */
/* Low-level promise wrappers                                                  */
/* -------------------------------------------------------------------------- */

function resolveFactory(factory: IDBFactory | undefined): IDBFactory {
  if (factory !== undefined) return factory
  if (typeof indexedDB === 'undefined') {
    throw new StorageUnavailableError(
      'IndexedDB is not available in this environment',
    )
  }
  return indexedDB
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () =>
      reject(
        new StorageError('IndexedDB request failed', {
          cause: request.error,
        }),
      )
  })
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () =>
      reject(
        new StorageError('IndexedDB transaction failed', { cause: tx.error }),
      )
    tx.onabort = () =>
      reject(
        new StorageError('IndexedDB transaction aborted', { cause: tx.error }),
      )
  })
}

function openDatabase(
  factory: IDBFactory,
  name: string,
  onClosed?: (db: IDBDatabase) => void,
): Promise<IDBDatabase> {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = factory.open(name, IDB_VERSION)

    request.onupgradeneeded = () => {
      const db = request.result
      for (const storeName of STORE_NAMES) {
        if (!db.objectStoreNames.contains(storeName)) {
          db.createObjectStore(storeName)
        }
      }
    }

    request.onsuccess = () => {
      const db = request.result
      // Another tab is deleting or upgrading: release our handle so it can
      // proceed, and let the adapter reconnect lazily on the next call.
      db.onversionchange = () => {
        db.close()
        onClosed?.(db)
      }
      db.onclose = () => onClosed?.(db)
      resolve(db)
    }

    request.onerror = () =>
      reject(
        new StorageError(`Failed to open IndexedDB "${name}"`, {
          cause: request.error,
        }),
      )

    // `blocked` is not fatal: other tabs receive `versionchange` and close.
    request.onblocked = () => undefined
  })
}

/*
 * IndexedDB returns structured clones, not typed values. These two helpers are
 * the single, documented trust boundary: callers either construct the records
 * themselves or hand the result to `validateSnapshot` / `migrateSnapshot`.
 */
async function readAll<T>(
  db: IDBDatabase,
  storeName: StoreName,
): Promise<T[]> {
  const tx = db.transaction(storeName, 'readonly')
  const done = transactionDone(tx)
  const request = tx.objectStore(storeName).getAll()
  const [rows] = await Promise.all([
    requestToPromise(request as IDBRequest<unknown[]>),
    done,
  ])
  return rows as T[]
}

async function readValue<T>(
  db: IDBDatabase,
  storeName: StoreName,
  key: string,
): Promise<T | null> {
  const tx = db.transaction(storeName, 'readonly')
  const done = transactionDone(tx)
  const request = tx.objectStore(storeName).get(key)
  const [value] = await Promise.all([
    requestToPromise(request as IDBRequest<unknown>),
    done,
  ])
  return value === undefined ? null : (value as T)
}

async function putValue(
  db: IDBDatabase,
  storeName: StoreName,
  value: unknown,
  key: string,
): Promise<void> {
  const tx = db.transaction(storeName, 'readwrite')
  const done = transactionDone(tx)
  tx.objectStore(storeName).put(value, key)
  await done
}

async function deleteValues(
  db: IDBDatabase,
  storeName: StoreName,
  keys: readonly string[],
): Promise<void> {
  if (keys.length === 0) return
  const tx = db.transaction(storeName, 'readwrite')
  const done = transactionDone(tx)
  const store = tx.objectStore(storeName)
  for (const key of keys) store.delete(key)
  await done
}

/* -------------------------------------------------------------------------- */
/* Snapshot transport                                                          */
/* -------------------------------------------------------------------------- */

async function readSnapshot(db: IDBDatabase): Promise<DatabaseSnapshot> {
  // One read transaction across all stores gives a consistent view.
  const tx = db.transaction([...STORE_NAMES], 'readonly')
  const done = transactionDone(tx)
  const asList = <T>(store: StoreName): Promise<T[]> =>
    requestToPromise(tx.objectStore(store).getAll() as IDBRequest<unknown[]>).then(
      (rows) => rows as T[],
    )
  const asValue = <T>(store: StoreName, key: string): Promise<T | null> =>
    requestToPromise(tx.objectStore(store).get(key) as IDBRequest<unknown>).then(
      (value) => (value === undefined ? null : (value as T)),
    )
  const [sessions, summaries, events, settings, meta] = await Promise.all([
    asList<StoredSession>('sessions'),
    asList<SessionSummary>('summaries'),
    asList<StoredEventLog>('events'),
    asValue<AppSettings>('settings', SINGLETON_KEYS.settings),
    asValue<MetaRecord>('meta', SINGLETON_KEYS.meta),
  ])
  await done

  return {
    schemaVersion: meta?.schemaVersion ?? 0,
    sessions,
    summaries,
    events,
    settings,
    meta,
  }
}

async function writeRun(
  db: IDBDatabase,
  run: AppendSessionRunInput,
  now: number,
): Promise<void> {
  const tx = db.transaction(['sessions', 'summaries', 'events', 'meta'], 'readwrite')
  const done = transactionDone(tx)
  tx.objectStore('sessions').put(run.session, run.session.meta.id)
  tx.objectStore('summaries').put(run.summary, run.summary.id)
  tx.objectStore('events').put(run.eventLog, run.eventLog.sessionId)
  const metaStore = tx.objectStore('meta')
  const metaRequest = metaStore.get(SINGLETON_KEYS.meta)
  metaRequest.onsuccess = () => {
    const meta = metaRequest.result as MetaRecord | undefined
    if (meta !== undefined) {
      metaStore.put({ ...meta, updatedAt: now }, SINGLETON_KEYS.meta)
    }
  }
  await done
}

async function writeSnapshot(
  db: IDBDatabase,
  snapshot: DatabaseSnapshot,
): Promise<void> {
  const tx = db.transaction([...STORE_NAMES], 'readwrite')
  const done = transactionDone(tx)

  for (const storeName of STORE_NAMES) tx.objectStore(storeName).clear()

  const sessions = tx.objectStore('sessions')
  for (const session of snapshot.sessions) {
    sessions.put(session, session.meta.id)
  }

  const summaries = tx.objectStore('summaries')
  for (const summary of snapshot.summaries) {
    summaries.put(summary, summary.id)
  }

  const events = tx.objectStore('events')
  for (const log of snapshot.events) {
    events.put(log, log.sessionId)
  }

  if (snapshot.settings !== null) {
    tx.objectStore('settings').put(
      snapshot.settings,
      SINGLETON_KEYS.settings,
    )
  }
  if (snapshot.meta !== null) {
    tx.objectStore('meta').put(snapshot.meta, SINGLETON_KEYS.meta)
  }

  await done
}

/* -------------------------------------------------------------------------- */
/* Adapter                                                                     */
/* -------------------------------------------------------------------------- */

interface Connection {
  db: IDBDatabase | null
  factory: IDBFactory
  name: string
  closedByUser: boolean
}

async function ensureDb(conn: Connection): Promise<IDBDatabase> {
  if (conn.closedByUser) {
    throw new StorageError('Storage connection was closed')
  }
  if (conn.db !== null) return conn.db
  const db = await openDatabase(conn.factory, conn.name, (closed) => {
    if (conn.db === closed) conn.db = null
  })
  conn.db = db
  return db
}

function createAdapter(conn: Connection): StorageAdapter {
  const withDb = async <T>(fn: (db: IDBDatabase) => Promise<T>): Promise<T> =>
    fn(await ensureDb(conn))

  return {
    name: conn.name,

    loadSnapshot: () => withDb(readSnapshot),
    saveSnapshot: (snapshot) => withDb((db) => writeSnapshot(db, snapshot)),

    appendSessionRun: (run) =>
      withDb(async (db) => {
        await writeRun(db, run, Date.now())
        return readSnapshot(db)
      }),

    getSession: (id) => withDb((db) => readValue<StoredSession>(db, 'sessions', id)),
    putSession: (session) =>
      withDb((db) => putValue(db, 'sessions', session, session.meta.id)),

    getSummary: (id) => withDb((db) => readValue<SessionSummary>(db, 'summaries', id)),
    putSummary: (summary) =>
      withDb((db) => putValue(db, 'summaries', summary, summary.id)),

    getEventLog: (sessionId) =>
      withDb((db) => readValue<StoredEventLog>(db, 'events', sessionId)),
    putEventLog: (log) => withDb((db) => putValue(db, 'events', log, log.sessionId)),

    listSessions: () => withDb((db) => readAll<StoredSession>(db, 'sessions')),
    listSummaries: () => withDb((db) => readAll<SessionSummary>(db, 'summaries')),
    listEventLogs: () => withDb((db) => readAll<StoredEventLog>(db, 'events')),

    getSettings: () =>
      withDb((db) => readValue<AppSettings>(db, 'settings', SINGLETON_KEYS.settings)),
    saveSettings: (settings) =>
      withDb((db) => putValue(db, 'settings', settings, SINGLETON_KEYS.settings)),

    getMeta: () => withDb((db) => readValue<MetaRecord>(db, 'meta', SINGLETON_KEYS.meta)),
    saveMeta: (meta) =>
      withDb((db) => putValue(db, 'meta', meta, SINGLETON_KEYS.meta)),

    applyRetention: (now, retentionDays = RAW_EVENT_RETENTION_DAYS) =>
      withDb(async (db) => {
        const logs = await readAll<StoredEventLog>(db, 'events')
        const result = pruneEventLogs(logs, now, retentionDays)
        await deleteValues(
          db,
          'events',
          result.pruned.map((log) => log.sessionId),
        )
        return result
      }),

    exportSnapshot: () => withDb(readSnapshot),

    importSnapshot: (snapshot, options = {}) =>
      withDb(async (db) => {
        const now = options.now ?? Date.now()
        if (
          typeof snapshot.schemaVersion === 'number' &&
          snapshot.schemaVersion > SCHEMA_VERSION
        ) {
          throw new MigrationError(
            `Cannot downgrade schema from ${snapshot.schemaVersion} to ${SCHEMA_VERSION}`,
          )
        }
        const validation = validateSnapshot(snapshot)
        if (!validation.ok) {
          throw new StorageError(
            `Refusing invalid snapshot: ${validation.problems.join('; ')}`,
          )
        }
        const migrated = migrateSnapshot(snapshot, { now })
        const retention = pruneEventLogs(migrated.snapshot.events, now)
        const next: DatabaseSnapshot = {
          ...migrated.snapshot,
          events: retention.kept,
          // The meta record is what tells a later open which schema is stored.
          meta: {
            createdAt: migrated.snapshot.meta?.createdAt ?? now,
            contentVersions: migrated.snapshot.meta?.contentVersions ?? {},
            schemaVersion: migrated.snapshot.schemaVersion,
            updatedAt: now,
          },
        }
        await writeSnapshot(db, next)
        return { snapshot: next, applied: migrated.applied }
      }),

    close: () => {
      conn.closedByUser = true
      conn.db?.close()
      conn.db = null
    },
  }
}

/**
 * Opens (or creates) the database, migrates it to `SCHEMA_VERSION`, and prunes
 * expired raw event logs. Fresh databases therefore come back with default
 * settings and a meta record instead of an empty shell.
 */
export async function openStorage(
  options: OpenStorageOptions = {},
): Promise<StorageAdapter> {
  const factory = resolveFactory(options.factory)
  const name = options.name ?? DEFAULT_DB_NAME
  const now = options.now ?? Date.now()

  const conn: Connection = { db: null, factory, name, closedByUser: false }
  const db = await ensureDb(conn)

  try {
    const existing = await readSnapshot(db)
    const migrated = migrateSnapshot(existing, { now })
    // Guard against a device clock that jumped far ahead: never prune raw
    // logs relative to a "now" earlier than the newest stored session.
    const newestStart = migrated.snapshot.events.reduce(
      (max, log) => Math.max(max, log.startedAtEpoch),
      0,
    )
    const safeNow =
      newestStart > 0 ? Math.min(now, newestStart + 365 * 86_400_000) : now
    const retention = pruneEventLogs(
      migrated.snapshot.events,
      safeNow,
      options.retentionDays,
    )

    if (migrated.applied.length > 0) {
      // Rewrite once so the migration and the retention prune land together.
      await writeSnapshot(db, {
        ...migrated.snapshot,
        events: retention.kept,
      })
    } else if (retention.pruned.length > 0) {
      await deleteValues(
        db,
        'events',
        retention.pruned.map((log) => log.sessionId),
      )
    }

    return createAdapter(conn)
  } catch (error) {
    conn.closedByUser = true
    db.close()
    throw error
  }
}

/** Deletes the whole database. Used by "delete all data" and by tests. */
export async function deleteStorage(
  options: { factory?: IDBFactory; name?: string; blockedTimeoutMs?: number } = {},
): Promise<void> {
  const factory = resolveFactory(options.factory)
  const name = options.name ?? DEFAULT_DB_NAME
  const blockedTimeoutMs = options.blockedTimeoutMs ?? 4000

  return new Promise<void>((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | null = null
    const request = factory.deleteDatabase(name)
    request.onsuccess = () => {
      if (timer !== null) clearTimeout(timer)
      resolve()
    }
    request.onerror = () => {
      if (timer !== null) clearTimeout(timer)
      reject(
        new StorageError(`Failed to delete IndexedDB "${name}"`, {
          cause: request.error,
        }),
      )
    }
    // Other tabs get `versionchange` and close; only give up if they don't.
    request.onblocked = () => {
      if (timer !== null) return
      timer = setTimeout(() => {
        reject(
          new StorageError(
            'Close other 10finger tabs, then try deleting again.',
          ),
        )
      }, blockedTimeoutMs)
    }
  })
}

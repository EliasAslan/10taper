import {
  SCHEMA_VERSION,
  defaultSettings,
  validateSnapshot,
  type DatabaseSnapshot,
} from './schema'

/**
 * Forward-only migrations. A migration must never delete user data; if it
 * cannot run, the app opens read-only and asks for an export instead
 * (`docs/ARCHITECTURE.md` §6).
 *
 * A migration is plain data-in/data-out so it is testable in Node.
 */

export interface Migration {
  from: number
  to: number
  migrate(snapshot: DatabaseSnapshot, now: number): DatabaseSnapshot
}

export class MigrationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'MigrationError'
  }
}

export const MIGRATIONS: readonly Migration[] = [
  {
    from: 0,
    to: 1,
    migrate(snapshot: DatabaseSnapshot, now: number): DatabaseSnapshot {
      return {
        ...snapshot,
        schemaVersion: 1,
        settings: snapshot.settings ?? defaultSettings(),
        meta: {
          schemaVersion: 1,
          createdAt: snapshot.meta?.createdAt ?? now,
          updatedAt: now,
          contentVersions: snapshot.meta?.contentVersions ?? {},
        },
      }
    },
  },
  {
    from: 1,
    to: 2,
    migrate(snapshot, now): DatabaseSnapshot {
      return {
        ...snapshot,
        schemaVersion: 2,
        sessions: snapshot.sessions.map((session) => ({
          ...session,
          contentSnippetIds: session.contentSnippetIds ?? [],
        })),
        meta: {
          schemaVersion: 2,
          createdAt: snapshot.meta?.createdAt ?? now,
          updatedAt: now,
          contentVersions: snapshot.meta?.contentVersions ?? {},
        },
      }
    },
  },
]

export interface MigrateResult {
  snapshot: DatabaseSnapshot
  /** Versions applied, e.g. `[1]` when upgrading from 0. */
  applied: number[]
}

/**
 * Applies every migration needed to reach `targetVersion`.
 *
 * - Idempotent at the target version.
 * - Refuses downgrades.
 * - Refuses gaps in the migration chain.
 * - Validates the result before returning it.
 */
export function migrateSnapshot(
  snapshot: DatabaseSnapshot,
  options: { now: number; targetVersion?: number },
): MigrateResult {
  const targetVersion = options.targetVersion ?? SCHEMA_VERSION
  let current = snapshot

  if (current.schemaVersion > targetVersion) {
    throw new MigrationError(
      `Cannot downgrade schema from ${current.schemaVersion} to ${targetVersion}`,
    )
  }

  const applied: number[] = []

  while (current.schemaVersion < targetVersion) {
    const migration = MIGRATIONS.find(
      (candidate) => candidate.from === current.schemaVersion,
    )
    if (migration === undefined) {
      throw new MigrationError(
        `No migration from schema ${current.schemaVersion} to ${targetVersion}`,
      )
    }
    if (migration.to <= migration.from || migration.to > targetVersion) {
      throw new MigrationError(
        `Invalid migration ${migration.from} → ${migration.to}`,
      )
    }
    current = migration.migrate(current, options.now)
    if (current.schemaVersion !== migration.to) {
      throw new MigrationError(
        `Migration ${migration.from} → ${migration.to} produced schema ${current.schemaVersion}`,
      )
    }
    applied.push(migration.to)
  }

  const validation = validateSnapshot(current)
  if (!validation.ok) {
    throw new MigrationError(
      `Migrated snapshot is invalid: ${validation.problems.join('; ')}`,
    )
  }

  return { snapshot: current, applied }
}

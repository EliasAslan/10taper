import type { StoredEventLog } from './schema'

/**
 * Raw normalized events are kept for debugging and replay for 30 days.
 * Summaries are kept forever and are the source of all history
 * (`docs/ARCHITECTURE.md` §6).
 */

export const DAY_MS = 86_400_000
export const RAW_EVENT_RETENTION_DAYS = 30

export interface RetentionResult {
  kept: StoredEventLog[]
  pruned: StoredEventLog[]
}

export function retentionCutoff(
  now: number,
  retentionDays: number = RAW_EVENT_RETENTION_DAYS,
): number {
  return now - retentionDays * DAY_MS
}

/**
 * Splits event logs into kept and pruned. Retention is judged from the session
 * start, not from when the record happened to be written, so an export/import
 * does not extend retention.
 */
export function pruneEventLogs(
  logs: readonly StoredEventLog[],
  now: number,
  retentionDays: number = RAW_EVENT_RETENTION_DAYS,
): RetentionResult {
  const cutoff = retentionCutoff(now, retentionDays)
  const kept: StoredEventLog[] = []
  const pruned: StoredEventLog[] = []

  for (const log of logs) {
    if (log.startedAtEpoch < cutoff) pruned.push(log)
    else kept.push(log)
  }

  return { kept, pruned }
}

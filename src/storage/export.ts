import type { SessionSummary } from '../engine/types'
import { validateSnapshot, type DatabaseSnapshot } from './schema'

/**
 * Pure export/import helpers for versioned JSON backups and CSV aggregates.
 * `docs/SPECIFICATION.md` §8.
 */

export function serializeSnapshotJson(snapshot: DatabaseSnapshot): string {
  return JSON.stringify(snapshot, null, 2)
}

export function parseSnapshotJson(raw: string): DatabaseSnapshot {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch (error) {
    throw new Error(
      `Invalid JSON backup file: ${error instanceof Error ? error.message : 'parse error'}`,
    )
  }

  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Backup file must contain a JSON object.')
  }

  const candidate = parsed as DatabaseSnapshot
  const validation = validateSnapshot(candidate)
  if (!validation.ok) {
    throw new Error(`Invalid backup snapshot: ${validation.problems.join('; ')}`)
  }

  return candidate
}

function escapeCsvCell(value: string | number | boolean | null): string {
  if (value === null) return ''
  let text = String(value)
  // Neutralize spreadsheet formula injection in text cells.
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`
  }
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`
  }
  return text
}

function isoOrEmpty(epoch: number): string | null {
  if (!Number.isFinite(epoch)) return null
  const date = new Date(epoch)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

function fixed(value: number, digits: number): string | null {
  return Number.isFinite(value) ? value.toFixed(digits) : null
}

const CSV_HEADERS = [
  'id',
  'profileId',
  'kind',
  'startedAtIso',
  'durationMs',
  'activeMs',
  'completed',
  'netWPM',
  'firstPassWPM',
  'rawWPM',
  'motorWPM',
  'firstPassAccuracy',
  'errors',
  'corrections',
  'repairLatencyMedianMs',
] as const

export function summariesToCsv(summaries: readonly SessionSummary[]): string {
  const sorted = [...summaries].sort(
    (a, b) => a.startedAtEpoch - b.startedAtEpoch,
  )
  const lines: string[] = [CSV_HEADERS.join(',')]

  for (const summary of sorted) {
    const row = [
      summary.id,
      summary.profileId,
      summary.kind,
      isoOrEmpty(summary.startedAtEpoch),
      Math.round(summary.durationMs),
      Math.round(summary.activeMs),
      summary.completed,
      fixed(summary.metrics.netWPM, 2),
      fixed(summary.metrics.firstPassWPM, 2),
      fixed(summary.metrics.rawWPM, 2),
      fixed(summary.metrics.motorWPM, 2),
      fixed(summary.metrics.firstPassAccuracy * 100, 2),
      summary.metrics.errors,
      summary.metrics.corrections,
      summary.metrics.repairLatencyMedianMs === null
        ? null
        : Math.round(summary.metrics.repairLatencyMedianMs),
    ]
    lines.push(row.map(escapeCsvCell).join(','))
  }

  return lines.join('\r\n')
}

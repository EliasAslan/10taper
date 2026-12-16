import { describe, expect, it } from 'vitest'
import {
  parseSnapshotJson,
  serializeSnapshotJson,
  summariesToCsv,
} from './export'
import { SCHEMA_VERSION, emptySnapshot, type DatabaseSnapshot } from './schema'
import type { SessionSummary } from '../engine/types'

function makeSummary(overrides: Partial<SessionSummary> = {}): SessionSummary {
  return {
    id: 's-1',
    profileId: 'natural-en',
    kind: 'natural',
    contentId: 'natural-en',
    contentVersion: '0.1.0',
    exerciseHash: 'hash-1',
    seed: 42,
    startedAtEpoch: 1_700_000_000_000,
    durationMs: 60_000,
    activeMs: 58_000,
    target: 'hello world',
    reachedUnits: 11,
    completed: true,
    metrics: {
      completed: true,
      targetUnits: 11,
      reachedUnits: 11,
      firstAttemptCorrect: 10,
      errors: 1,
      corrections: 1,
      blocked: 0,
      idleDeletes: 0,
      hesitations: 0,
      pauses: 0,
      wallMs: 60_000,
      activeMs: 58_000,
      netWPM: 55.25,
      rawWPM: 58.1,
      firstPassWPM: 50.0,
      fluencyWPM: 56.0,
      motorWPM: 62.0,
      firstPassAccuracy: 0.9091,
      keystrokeAccuracy: 0.92,
      errorRate: 0.09,
      backspacesPer100: 9,
      blockedPer100: 0,
      idleDeletesPer100: 0,
      repairLatencyMedianMs: 420,
      repairLatencyP90Ms: 420,
      errorTimeShare: 0.05,
    },
    errors: [],
    samples: [],
    hesitations: [],
    ...overrides,
  }
}

describe('storage export/import', () => {
  it('round-trips a valid snapshot through JSON', () => {
    const summary = makeSummary()
    const snapshot: DatabaseSnapshot = {
      ...emptySnapshot(),
      schemaVersion: SCHEMA_VERSION,
      sessions: [
        {
          meta: {
            id: summary.id,
            profileId: summary.profileId,
            kind: summary.kind,
            contentId: summary.contentId,
            contentVersion: summary.contentVersion,
            exerciseHash: summary.exerciseHash,
            seed: summary.seed,
            startedAtEpoch: summary.startedAtEpoch,
          },
          plan: null,
          exerciseTextHash: summary.exerciseHash,
          contentSnippetIds: [],
          savedAt: summary.startedAtEpoch,
        },
      ],
      summaries: [summary],
    }

    const json = serializeSnapshotJson(snapshot)
    const parsed = parseSnapshotJson(json)
    expect(parsed).toEqual(snapshot)
  })

  it('rejects malformed or invalid JSON snapshots', () => {
    expect(() => parseSnapshotJson('not-json')).toThrow(/Invalid JSON/)
    expect(() => parseSnapshotJson('[]')).toThrow(/JSON object/)
    expect(() =>
      parseSnapshotJson(
        JSON.stringify({
          schemaVersion: -1,
          sessions: [],
          summaries: [],
          events: [],
        }),
      ),
    ).toThrow(/Invalid backup snapshot/)
  })

  it('exports summaries to CSV with headers and chronological order', () => {
    const later = makeSummary({
      id: 's-2',
      profileId: 'code-ts',
      kind: 'code',
      startedAtEpoch: 1_700_000_100_000,
    })
    const earlier = makeSummary({
      id: 's-1',
      startedAtEpoch: 1_700_000_000_000,
    })

    const csv = summariesToCsv([later, earlier])
    const lines = csv.split('\r\n')
    expect(lines).toHaveLength(3)
    expect(lines[0]).toContain('id,profileId,kind,startedAtIso')
    expect(lines[1]).toContain('s-1,natural-en,natural')
    expect(lines[2]).toContain('s-2,code-ts,code')
  })
})

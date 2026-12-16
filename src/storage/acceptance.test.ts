import { IDBFactory } from 'fake-indexeddb'
import { describe, expect, it } from 'vitest'
import {
  applyInput,
  baselineSampleForProfile,
  buildBaselineRecord,
  createSession,
  finishSession,
  generateExercise,
  hashString,
  planNextSession,
  reduceStats,
  type InputEvent,
} from '../engine'
import { NATURAL_DE, NATURAL_EN } from '../content/builtin'
import { parseSnapshotJson, serializeSnapshotJson } from './export'
import { deleteStorage, openStorage } from './indexeddb'
import { parseDraft, serializeDraft, type ActiveSessionDraft } from './recovery'
import {
  defaultSettings,
  type StoredEventLog,
  type StoredSession,
} from './schema'

const START = 1_700_000_000_000
const DAY_MS = 86_400_000

function runCleanSession(target: string, startMs = 0) {
  let state = createSession({ target })
  const inputs: InputEvent[] = []
  let t = startMs
  for (const ch of Array.from(target)) {
    t += 160
    const ev: InputEvent = {
      kind: 'insert',
      t,
      char: ch,
      key: ch,
      code: 'KeyA',
      layer: 'base',
      repeat: false,
      composition: false,
      fromDeadKey: false,
    }
    inputs.push(ev)
    state = applyInput(state, ev)
  }
  return { state, inputs }
}

describe('Phase 2/4 storage acceptance checks', () => {
  it('persists 20 consecutive sessions with zero data loss and survives export -> delete -> import round-trip', async () => {
    const idb = new IDBFactory()
    const dbName = '10finger-acceptance-20-sessions'
    const storage = await openStorage({
      factory: idb,
      name: dbName,
      now: START,
    })

    // Save custom settings + baseline record
    const baseSample = baselineSampleForProfile('natural-en')!
    const { state: baseState } = runCleanSession(baseSample.target)
    const baseSummary = finishSession(baseState, {
      id: 'baseline-1',
      profileId: 'natural-en',
      kind: 'natural',
      contentId: 'natural-en',
      contentVersion: 'baseline-v1',
      exerciseHash: hashString(baseSample.target),
      seed: 1,
      startedAtEpoch: START,
    })
    const baseline = buildBaselineRecord({
      profileId: 'natural-en',
      sampleId: baseSample.id,
      summary: baseSummary,
      recordedAt: START,
    })

    const initialSettings = {
      ...defaultSettings(),
      sessionStructure: 'structured' as const,
      baselines: { 'natural-en': baseline },
      profiles: defaultSettings().profiles.map((p) =>
        p.id === 'natural-en' ? { ...p, sessionLengthMinutes: 10 } : p,
      ),
    }
    await storage.saveSettings(initialSettings)

    // Persist 20 consecutive completed sessions across natural-en and natural-de
    for (let i = 0; i < 20; i += 1) {
      const profileId = i % 2 === 0 ? 'natural-en' : 'natural-de'
      const pack = profileId === 'natural-en' ? NATURAL_EN : NATURAL_DE
      const epoch = START + (i + 1) * DAY_MS
      const plan = planNextSession({
        profile: reduceStats([], { profileId, now: epoch }),
        kind: 'natural',
        now: epoch,
        seed: i + 101,
        targetWpm: 60,
      })
      const exercise = generateExercise(plan, pack, {
        seed: i + 101,
        unitBudget: 120,
      })
      const { state: finished } = runCleanSession(exercise.text)
      const meta = {
        id: `session-${i + 1}`,
        profileId,
        kind: 'natural' as const,
        contentId: pack.id,
        contentVersion: pack.version,
        exerciseHash: exercise.hash,
        seed: i + 101,
        startedAtEpoch: epoch,
      }
      const summary = finishSession(finished, meta)
      expect(summary.metrics.completed).toBe(true)
      expect(summary.metrics.errors).toBe(summary.metrics.corrections)

      const storedSession: StoredSession = {
        meta,
        plan,
        exerciseTextHash: exercise.hash,
        contentSnippetIds: exercise.snippetIds,
        savedAt: epoch + 60_000,
      }
      const eventLog: StoredEventLog = {
        sessionId: meta.id,
        startedAtEpoch: epoch,
        savedAt: epoch + 60_000,
        events: finished.events,
      }

      await storage.appendSessionRun({
        session: storedSession,
        summary,
        eventLog,
      })
    }

    const beforeExport = await storage.exportSnapshot()
    expect(beforeExport.sessions).toHaveLength(20)
    expect(beforeExport.summaries).toHaveLength(20)
    expect(beforeExport.events).toHaveLength(20)
    expect(beforeExport.settings?.baselines?.['natural-en']?.sampleId).toBe(
      baseSample.id,
    )

    // Serialize JSON backup -> delete all -> reopen -> import backup
    const json = serializeSnapshotJson(beforeExport)
    storage.close()
    await deleteStorage({ factory: idb, name: dbName })

    const reopened = await openStorage({
      factory: idb,
      name: dbName,
      now: START + 25 * DAY_MS,
    })
    const emptyCheck = await reopened.loadSnapshot()
    expect(emptyCheck.sessions).toHaveLength(0)
    expect(emptyCheck.summaries).toHaveLength(0)

    const parsed = parseSnapshotJson(json)
    await reopened.importSnapshot(parsed, {
      now: START + 25 * DAY_MS,
    })
    const afterImport = await reopened.loadSnapshot()

    expect(afterImport.sessions).toHaveLength(20)
    expect(afterImport.summaries).toHaveLength(20)
    expect(afterImport.events).toHaveLength(20)
    expect(afterImport.settings?.sessionStructure).toBe('structured')
    expect(afterImport.settings?.baselines?.['natural-en']?.netWPM).toBeCloseTo(
      baseline.netWPM,
      4,
    )
    expect(
      afterImport.settings?.profiles.find((p) => p.id === 'natural-en')
        ?.sessionLengthMinutes,
    ).toBe(10)

    reopened.close()
  })

  it('recovers an interrupted active session draft without polluting completed history', () => {
    const plan = planNextSession({
      profile: reduceStats([], { profileId: 'natural-en', now: START }),
      kind: 'natural',
      now: START,
      seed: 7,
    })
    const exercise = generateExercise(plan, NATURAL_EN, {
      seed: 7,
      unitBudget: 120,
    })
    const { inputs } = runCleanSession(exercise.text.slice(0, 12))
    const draft: ActiveSessionDraft = {
      version: 1,
      profileId: 'natural-en',
      mode: 'time',
      length: '14',
      exercise,
      events: inputs,
      startedAtEpoch: START,
      savedAt: START + 5_000,
    }

    const raw = serializeDraft(draft)
    const recovered = parseDraft(raw, START + 60_000)
    expect(recovered).not.toBeNull()
    expect(recovered!.profileId).toBe('natural-en')
    expect(recovered!.events).toHaveLength(12)
    // Stale drafts (>7 days) are rejected cleanly
    expect(parseDraft(raw, START + 9 * DAY_MS)).toBeNull()
  })
})

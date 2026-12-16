// Real-browser persistence check for the IndexedDB adapter.
//
// Serves the project with Vite, imports `src/storage/indexeddb.ts` into a real
// Chromium page, and exercises the adapter against the browser's own
// IndexedDB implementation. Run with `npm run test:browser`.
//
// This covers the parts a fake implementation cannot: actual transaction
// lifetimes, structured cloning, and close/reopen behaviour.

import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const DB_ONE = '10finger-browser-test'
const DB_TWO = '10finger-browser-import-test'

const server = await createServer({
  server: { port: 0, host: '127.0.0.1' },
  logLevel: 'silent',
})

await server.listen()

const baseUrl = server.resolvedUrls?.local?.[0]
if (baseUrl === undefined || baseUrl === '') {
  await server.close()
  throw new Error('Vite did not report a local URL')
}

const browser = await chromium.launch()

try {
  const page = await browser.newPage()
  const pageErrors = []
  page.on('pageerror', (error) => pageErrors.push(error.message))

  await page.goto(baseUrl)

  const result = await page.evaluate(
    async ({ one, two }) => {
      const {deleteStorage, openStorage} = await import(
        '/src/storage/indexeddb.ts'
      )

      const now = Date.now()
      const day = 86_400_000

      const makeSession = (id, startedAtEpoch) => ({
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
      })

      const makeSummary = (id, startedAtEpoch) => ({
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
        metrics: {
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
        },
        errors: [],
        samples: [],
        hesitations: [],
      })

      const makeLog = (sessionId, startedAtEpoch) => ({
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
      })

      await deleteStorage({ name: one })
      await deleteStorage({ name: two })

      const first = await openStorage({ name: one, now })
      const fresh = await first.loadSnapshot()

      const session = makeSession('s1', now)
      await first.putSession(session)
      await first.putSummary(makeSummary('s1', now))
      await first.putEventLog(makeLog('s1', now))
      first.close()

      const reopened = await openStorage({ name: one, now })
      const persisted = await reopened.loadSnapshot()

      // Retention runs on the live database.
      await reopened.putSession(makeSession('old', now - 31 * day))
      await reopened.putEventLog(makeLog('old', now - 31 * day))
      const retention = await reopened.applyRetention(now)
      const afterRetention = await reopened.listEventLogs()
      const exported = await reopened.exportSnapshot()
      reopened.close()

      // Import the exported snapshot into a second real database.
      const target = await openStorage({ name: two, now })
      await target.importSnapshot(
        {...exported, events: [{...makeLog('s1', now)}]},
        {now},
      )
      const imported = await target.exportSnapshot()
      target.close()

      await deleteStorage({ name: one })
      await deleteStorage({ name: two })

      return {
        freshSchemaVersion: fresh.schemaVersion,
        freshHasSettings: fresh.settings !== null,
        persistedSessions: persisted.sessions.map((entry) => entry.meta.id),
        persistedSummaries: persisted.summaries.map((entry) => entry.id),
        persistedEvents: persisted.events.map((entry) => entry.sessionId),
        pruned: retention.pruned.map((entry) => entry.sessionId),
        kept: retention.kept.map((entry) => entry.sessionId),
        afterRetention: afterRetention.map((entry) => entry.sessionId),
        importedSessions: imported.sessions.map((entry) => entry.meta.id),
        importedEvents: imported.events.map((entry) => entry.sessionId),
        importedSchemaVersion: imported.schemaVersion,
      }
    },
    { one: DB_ONE, two: DB_TWO },
  )

  assert.deepEqual(pageErrors, [], 'page errors')
  assert.equal(result.freshSchemaVersion, 2, 'fresh database is migrated')
  assert.equal(result.freshHasSettings, true, 'fresh database has settings')
  assert.deepEqual(result.persistedSessions, ['s1'], 'sessions persisted')
  assert.deepEqual(result.persistedSummaries, ['s1'], 'summaries persisted')
  assert.deepEqual(result.persistedEvents, ['s1'], 'events persisted')
  assert.deepEqual(result.pruned, ['old'], 'expired events pruned')
  assert.deepEqual(result.kept, ['s1'], 'recent events kept')
  assert.deepEqual(result.afterRetention, ['s1'], 'prune is durable')
  assert.deepEqual(
    result.importedSessions,
    ['old', 's1'],
    'import wrote every session, including retained event-less sessions',
  )
  assert.deepEqual(result.importedEvents, ['s1'], 'import wrote events')
  assert.equal(result.importedSchemaVersion, 2, 'import wrote meta')

  console.log('browser persistence: ok')
} finally {
  await browser.close()
  await server.close()
}

import { describe, expect, it } from 'vitest'
import { applyInput, createSession, summariseSession } from './session'
import { simulateSession, type TypistSkill } from './simulate'
import { planNextSession } from './planner'
import { rankWeakKeys, reduceStats } from './stats'
import type { SessionMeta, SessionSummary } from './types'

const DAY = 86_400_000
const NOW = 1_700_000_000_000
const TARGET = 'aq'.repeat(20)

const WEAK_Q: TypistSkill = {
  baseMs: 120,
  jitter: 0,
  keySpeed: { q: 3 },
  keyErrorRate: { q: 0.15 },
  defaultErrorRate: 0,
  repairMs: 350,
}

const STRONG_Q: TypistSkill = {
  baseMs: 120,
  jitter: 0,
  keySpeed: {},
  keyErrorRate: {},
  defaultErrorRate: 0,
  repairMs: 350,
}

function runSession(
  skill: TypistSkill,
  id: string,
  startedAtEpoch: number,
): SessionSummary {
  const events = simulateSession(TARGET, skill, { seed: 1234 })
  const state = events.reduce(
    (current, event) => applyInput(current, event),
    createSession({ target: TARGET }),
  )
  const meta: SessionMeta = {
    id,
    profileId: 'natural-en',
    kind: 'natural',
    contentId: 'natural-en',
    contentVersion: '0.1.0',
    exerciseHash: 'sim',
    seed: 1234,
    startedAtEpoch,
  }
  return summariseSession(state, meta)
}

function runSessions(
  skill: TypistSkill,
  count: number,
  startDaysAgo = 0,
): SessionSummary[] {
  const summaries: SessionSummary[] = []
  for (let index = 0; index < count; index += 1) {
    summaries.push(
      runSession(
        skill,
        `s${index}`,
        NOW - startDaysAgo * DAY + index * 60_000,
      ),
    )
  }
  return summaries
}

describe('simulated typist', () => {
  it('types a clean session and keeps D === E', () => {
    const summary = runSession(STRONG_Q, 'clean', NOW)
    expect(summary.completed).toBe(true)
    expect(summary.metrics.errors).toBe(0)
    expect(summary.metrics.corrections).toBe(summary.metrics.errors)
    expect(summary.metrics.firstPassAccuracy).toBe(1)
  })

  it('converges on an injected weak key', () => {
    const summaries = runSessions(WEAK_Q, 8)
    const completed = summaries.filter((summary) => summary.completed)
    expect(completed).toHaveLength(8)

    // Every simulated error was corrected; single-unit invariant.
    for (const summary of completed) {
      expect(summary.metrics.corrections).toBe(summary.metrics.errors)
      expect(summary.metrics.errors).toBeGreaterThan(0)
    }

    const profile = reduceStats(summaries, {
      now: NOW,
      profileId: 'natural-en',
    })
    const ranks = rankWeakKeys(profile, { targetWpm: 60, now: NOW })

    expect(ranks[0]?.key).toBe('q')
    expect(ranks[0]?.stats.attempts).toBeGreaterThanOrEqual(20)
    expect(ranks[0]?.stats.timingSamples).toBeGreaterThanOrEqual(15)
    expect(ranks[0]?.errorGap).toBe(2)
  })

  it('keeps focus stable instead of oscillating every session', () => {
    const summaries = runSessions(WEAK_Q, 8)
    const focuses: string[][] = []

    for (let count = 2; count <= summaries.length; count += 1) {
      const profile = reduceStats(summaries.slice(0, count), {
        now: NOW,
        profileId: 'natural-en',
      })
      const plan = planNextSession({
        profile,
        kind: 'natural',
        now: NOW,
        seed: count,
      })
      focuses.push(plan.focus.map((entry) => entry.key))
    }

    const lastThree = focuses.slice(-3)
    expect(lastThree[0]).toEqual(lastThree[1])
    expect(lastThree[1]).toEqual(lastThree[2])
    expect(lastThree[0]?.[0]).toBe('q')
  })

  it('drops the weakness when simulated skill improves', () => {
    const improved = runSessions(STRONG_Q, 6, 0)
    const profile = reduceStats(improved, {
      now: NOW,
      profileId: 'natural-en',
    })
    const ranks = rankWeakKeys(profile, { targetWpm: 60, now: NOW })
    const q = ranks.find((entry) => entry.key === 'q')

    expect(q).toBeDefined()
    expect(q?.score).toBe(0)
  })
})

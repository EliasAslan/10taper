import { describe, expect, it } from 'vitest'
import { buildEnterAndCorrectFixture } from '../fixtures/enterAndCorrect'
import { computeSessionMetrics, median, percentile } from './metrics'
import { applyInput, createSession } from './sessionMachine'

function replayFixture() {
  const fixture = buildEnterAndCorrectFixture()
  const state = fixture.events.reduce(
    (current, event) => applyInput(current, event),
    createSession(fixture.target),
  )
  return { fixture, state }
}

describe('session metrics for insert-and-correct', () => {
  const { fixture, state } = replayFixture()
  const metrics = computeSessionMetrics(state)
  const wallMinutes = fixture.expected.wallMs / 60_000
  const perMinute = (units: number) => units / 5 / wallMinutes

  it('reports the fixture counts', () => {
    expect(metrics.targetUnits).toBe(40)
    expect(metrics.firstAttemptCorrect).toBe(36)
    expect(metrics.errors).toBe(5)
    expect(metrics.corrections).toBe(5)
    expect(metrics.idleDeletes).toBe(2)
    expect(metrics.blocked).toBe(5)
    expect(metrics.wallMs).toBe(5700)
    expect(metrics.activeMs).toBe(5700)
  })

  it('computes speed metrics from completed text and first attempts', () => {
    expect(metrics.netWPM).toBeCloseTo(perMinute(40), 10)
    expect(metrics.rawWPM).toBeCloseTo(perMinute(45), 10)
    expect(metrics.firstPassWPM).toBeCloseTo(perMinute(36), 10)
    expect(metrics.fluencyWPM).toBeCloseTo(perMinute(36), 10)
    expect(metrics.motorWPM).toBeCloseTo(perMinute(50), 10)

    expect(metrics.firstPassWPM).toBeLessThan(metrics.netWPM)
    expect(metrics.motorWPM).toBeGreaterThan(metrics.rawWPM)
  })

  it('computes accuracy and per-100-character rates', () => {
    expect(metrics.firstPassAccuracy).toBeCloseTo(0.9, 10)
    expect(metrics.keystrokeAccuracy).toBeCloseTo(40 / 45, 10)
    expect(metrics.errorRate).toBeCloseTo(0.125, 10)
    expect(metrics.backspacesPer100).toBeCloseTo(12.5, 10)
    expect(metrics.blockedPer100).toBeCloseTo(12.5, 10)
    expect(metrics.idleDeletesPer100).toBeCloseTo(5, 10)
  })

  it('computes repair latency and the non-overlapping error-time share', () => {
    expect(metrics.repairLatencyMedianMs).toBe(300)
    expect(metrics.repairLatencyP90Ms).toBe(600)
    expect(metrics.errorTimeShare).toBeCloseTo(1500 / 5700, 10)
  })

  it('returns zeroed metrics for an empty session', () => {
    const empty = computeSessionMetrics(createSession(''))
    expect(empty.targetUnits).toBe(0)
    expect(empty.netWPM).toBe(0)
    expect(empty.firstPassAccuracy).toBe(0)
    expect(empty.repairLatencyMedianMs).toBeNull()
    expect(empty.repairLatencyP90Ms).toBeNull()
    expect(empty.errorTimeShare).toBe(0)
  })
})

describe('median and percentile helpers', () => {
  it('handles empty input', () => {
    expect(median([])).toBeNull()
    expect(percentile([], 0.9)).toBeNull()
  })

  it('computes odd and even medians', () => {
    expect(median([3, 1, 2])).toBe(2)
    expect(median([4, 1, 2, 3])).toBe(2.5)
  })

  it('computes a nearest-rank p90', () => {
    expect(percentile([300, 300, 300, 300, 600], 0.9)).toBe(600)
    expect(percentile([100, 200, 300], 0.5)).toBe(200)
  })
})

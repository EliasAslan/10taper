import { useMemo, useState } from 'react'
import {
  DEFAULTS,
  fingerFor,
  targetTimeMs,
  type KeyRank,
  type KeyStats,
  type SessionSummary,
} from '../../engine'

export interface TrendChartProps {
  sessions: readonly SessionSummary[]
  targetWpm: number
}

function finiteOr(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback
}

export function SpeedAccuracyTrendChart({
  sessions,
  targetWpm,
}: TrendChartProps) {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null)
  const recent = sessions.slice(-30)

  const width = 760
  const height = 220
  const padLeft = 42
  const padRight = 44
  const padTop = 18
  const padBottom = 30
  const plotW = width - padLeft - padRight
  const plotH = height - padTop - padBottom

  const safeWpms = recent.map((s) => Math.max(0, finiteOr(s.metrics.netWPM, 0)))
  const safeAccs = recent.map((s) =>
    Math.min(100, Math.max(0, finiteOr(s.metrics.firstPassAccuracy * 100, 100))),
  )

  const maxWpm = Math.max(
    targetWpm + 15,
    ...safeWpms.map((w) => Math.ceil(w / 10) * 10 + 10),
    80,
  )

  const minObservedAcc = safeAccs.length > 0 ? Math.min(...safeAccs) : 100
  const accFloor =
    minObservedAcc < 70
      ? Math.max(0, Math.floor(minObservedAcc / 10) * 10)
      : 70
  const accSpan = Math.max(10, 100 - accFloor)

  const xFor = (index: number): number =>
    recent.length <= 1
      ? padLeft + plotW / 2
      : padLeft + (index / (recent.length - 1)) * plotW

  const yWpm = (wpm: number): number =>
    padTop + plotH - Math.min(1, Math.max(0, wpm / maxWpm)) * plotH

  const yAcc = (accPct: number): number => {
    const clamped = Math.min(100, Math.max(accFloor, accPct))
    return padTop + plotH - ((clamped - accFloor) / accSpan) * plotH
  }

  const wpmPoints = safeWpms.map(
    (w, i) => `${xFor(i).toFixed(1)},${yWpm(w).toFixed(1)}`,
  )
  const accPoints = safeAccs.map(
    (a, i) => `${xFor(i).toFixed(1)},${yAcc(a).toFixed(1)}`,
  )

  const areaPath =
    recent.length >= 2
      ? `M ${xFor(0).toFixed(1)},${(padTop + plotH).toFixed(1)} L ${wpmPoints.join(' L ')} L ${xFor(recent.length - 1).toFixed(1)},${(padTop + plotH).toFixed(1)} Z`
      : ''

  const targetY = yWpm(targetWpm)
  const validHover =
    hoveredIndex !== null && hoveredIndex < recent.length ? hoveredIndex : null
  const hovered = validHover !== null ? recent[validHover] : undefined

  return (
    <div className="analytics-chart-card">
      <div className="chart-header">
        <div>
          <h3>Speed and accuracy</h3>
          <p className="chart-subtitle">
            Last {recent.length} completed{' '}
            {recent.length === 1 ? 'session' : 'sessions'}
          </p>
        </div>
        <div className="chart-legend">
          <span className="chart-legend-item is-wpm">Net WPM</span>
          <span className="chart-legend-item is-acc">Accuracy %</span>
          <span className="chart-legend-item is-target">
            Target ({targetWpm} WPM)
          </span>
        </div>
      </div>

      {recent.length < 2 ? (
        <div className="chart-empty-state">
          <p>
            {recent.length === 0
              ? 'Finish 2 sessions to plot your speed and accuracy trend.'
              : `1 session recorded (${finiteOr(recent[0]?.metrics.netWPM ?? 0, 0).toFixed(1)} WPM, ${(
                  finiteOr(recent[0]?.metrics.firstPassAccuracy ?? 0, 0) * 100
                ).toFixed(1)}%). Finish 1 more to see your trend.`}
          </p>
        </div>
      ) : (
        <>
          <svg
            className="trend-svg"
            viewBox={`0 0 ${width} ${height}`}
            role="img"
            aria-label="Speed and accuracy trend chart"
          >
            {[0, 0.25, 0.5, 0.75, 1].map((fraction) => {
              const y = padTop + plotH * (1 - fraction)
              const wpmTick = Math.round(maxWpm * fraction)
              const accTick = Math.round(accFloor + accSpan * fraction)
              return (
                <g key={fraction}>
                  <line
                    x1={padLeft}
                    y1={y}
                    x2={width - padRight}
                    y2={y}
                    className="chart-grid-line"
                  />
                  <text
                    x={padLeft - 8}
                    y={y + 4}
                    className="chart-axis-text is-left"
                  >
                    {wpmTick}
                  </text>
                  <text
                    x={width - padRight + 8}
                    y={y + 4}
                    className="chart-axis-text is-right"
                  >
                    {accTick}%
                  </text>
                </g>
              )
            })}

            <line
              x1={padLeft}
              y1={targetY}
              x2={width - padRight}
              y2={targetY}
              className="chart-target-line"
            />

            <path d={areaPath} className="chart-wpm-area" />
            <polyline points={wpmPoints.join(' ')} className="chart-wpm-line" />
            <polyline points={accPoints.join(' ')} className="chart-acc-line" />

            {recent.map((session, i) => {
              const cx = xFor(i)
              const cyWpm = yWpm(safeWpms[i] ?? 0)
              const cyAcc = yAcc(safeAccs[i] ?? 100)
              const active = validHover === i
              const dateLabel = new Date(
                session.startedAtEpoch,
              ).toLocaleDateString(undefined, {
                month: 'short',
                day: 'numeric',
              })
              return (
                <g
                  key={session.id}
                  tabIndex={0}
                  role="button"
                  aria-label={`${dateLabel}: ${(safeWpms[i] ?? 0).toFixed(1)} WPM, ${(safeAccs[i] ?? 0).toFixed(1)}% accuracy`}
                  onMouseEnter={() => setHoveredIndex(i)}
                  onMouseLeave={() => setHoveredIndex(null)}
                  onFocus={() => setHoveredIndex(i)}
                  onBlur={() => setHoveredIndex(null)}
                  onClick={() => setHoveredIndex(i)}
                >
                  <rect
                    x={cx - 12}
                    y={padTop}
                    width={24}
                    height={plotH}
                    fill="transparent"
                    style={{ cursor: 'pointer' }}
                  />
                  <circle
                    cx={cx}
                    cy={cyAcc}
                    r={active ? 4.5 : 2.8}
                    className="chart-acc-dot"
                  />
                  <circle
                    cx={cx}
                    cy={cyWpm}
                    r={active ? 5.5 : 3.5}
                    className="chart-wpm-dot"
                  />
                </g>
              )
            })}

            {/* Fixed X-axis anchors: start aligns rightwards (`is-right`), end aligns leftwards (`is-left`) */}
            <text
              x={padLeft}
              y={height - 8}
              className="chart-axis-text is-right"
            >
              {new Date(recent[0]!.startedAtEpoch).toLocaleDateString(
                undefined,
                { month: 'short', day: 'numeric' },
              )}
            </text>
            <text
              x={width - padRight}
              y={height - 8}
              className="chart-axis-text is-left"
            >
              {new Date(
                recent[recent.length - 1]!.startedAtEpoch,
              ).toLocaleDateString(undefined, {
                month: 'short',
                day: 'numeric',
              })}
            </text>
          </svg>

          <div className="chart-hover-readout" aria-live="polite">
            {hovered !== undefined ? (
              <span>
                {new Date(hovered.startedAtEpoch).toLocaleDateString(
                  undefined,
                  { month: 'short', day: 'numeric' },
                )}{' '}
                —{' '}
                <strong>
                  {finiteOr(hovered.metrics.netWPM, 0).toFixed(1)} WPM
                </strong>{' '}
                ({finiteOr(hovered.metrics.firstPassWPM, 0).toFixed(1)}{' '}
                first-pass),{' '}
                <strong>
                  {(
                    finiteOr(hovered.metrics.firstPassAccuracy, 0) * 100
                  ).toFixed(1)}
                  %
                </strong>{' '}
                accuracy, {hovered.metrics.errors}{' '}
                {hovered.metrics.errors === 1 ? 'error' : 'errors'}
              </span>
            ) : (
              <span>Select or hover a point for session details.</span>
            )}
          </div>
        </>
      )}
    </div>
  )
}

const FINGER_SLOTS = [
  { id: 'left:pinky', label: 'L Pinky' },
  { id: 'left:ring', label: 'L Ring' },
  { id: 'left:middle', label: 'L Middle' },
  { id: 'left:index', label: 'L Index' },
  { id: 'left:thumb', label: 'Thumb' },
  { id: 'right:index', label: 'R Index' },
  { id: 'right:middle', label: 'R Middle' },
  { id: 'right:ring', label: 'R Ring' },
  { id: 'right:pinky', label: 'R Pinky' },
] as const

export function FingerBreakdownChart({ keys }: { keys: readonly KeyStats[] }) {
  const rows = useMemo(() => {
    const buckets = new Map<
      string,
      { attempts: number; errors: number; weightedMsSum: number; timingWeight: number }
    >()

    for (const slot of FINGER_SLOTS) {
      buckets.set(slot.id, {
        attempts: 0,
        errors: 0,
        weightedMsSum: 0,
        timingWeight: 0,
      })
    }

    for (const stat of keys) {
      const info = fingerFor(stat.key)
      if (info === null) continue
      const id =
        info.finger === 'thumb'
          ? 'left:thumb'
          : `${info.hand}:${info.finger}`
      const bucket = buckets.get(id)
      if (bucket === undefined) continue
      bucket.attempts += stat.attempts
      bucket.errors += stat.errors
      if (stat.medianTimeMs !== null && stat.timingSamples > 0) {
        bucket.weightedMsSum += stat.medianTimeMs * stat.timingSamples
        bucket.timingWeight += stat.timingSamples
      }
    }

    return FINGER_SLOTS.map((slot) => {
      const b = buckets.get(slot.id)!
      const gated = b.attempts >= 5
      const accuracy =
        gated && b.attempts > 0
          ? ((b.attempts - b.errors) / b.attempts) * 100
          : null
      const weightedMs =
        b.timingWeight >= 5
          ? Math.round(b.weightedMsSum / b.timingWeight)
          : null
      return {
        ...slot,
        attempts: b.attempts,
        accuracy,
        weightedMs,
      }
    })
  }, [keys])

  const hasData = rows.some((r) => r.attempts > 0)

  return (
    <div className="analytics-chart-card">
      <div className="chart-header">
        <div>
          <h3>Accuracy by finger</h3>
          <p className="chart-subtitle">
            Last 30 days, grouped by standard touch-typing zones (85–100% scale)
          </p>
        </div>
      </div>

      {!hasData ? (
        <div className="chart-empty-state">
          <p>Complete a session to see accuracy by finger.</p>
        </div>
      ) : (
        <div className="finger-bars">
          {rows.map((row) => {
            const tone =
              row.accuracy === null
                ? 'empty'
                : row.accuracy >= 98
                  ? 'good'
                  : row.accuracy >= 95
                    ? 'watch'
                    : 'weak'
            // Zoomed 85%..100% range so 93% vs 99% is visually distinct.
            const zoomedWidth =
              row.accuracy === null
                ? 0
                : Math.max(
                    6,
                    ((Math.min(100, Math.max(85, row.accuracy)) - 85) / 15) *
                      100,
                  )

            return (
              <div className="finger-bar-row" key={row.id}>
                <span className="finger-bar-label">{row.label}</span>
                <div className="finger-bar-track">
                  <div
                    className={`finger-bar-fill is-${tone}`}
                    style={{ width: `${zoomedWidth}%` }}
                  />
                </div>
                <span className="finger-bar-value">
                  {row.accuracy === null ? `${row.attempts}/5` : `${row.accuracy.toFixed(1)}%`}
                </span>
                <span className="finger-bar-meta">
                  {row.weightedMs !== null
                    ? `${row.weightedMs} ms`
                    : `${row.attempts} keys`}
                </span>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

export function WeakestKeysChart({
  rankedKeys,
  targetWpm,
  onDrillKey,
}: {
  rankedKeys: readonly KeyRank[]
  targetWpm: number
  onDrillKey?: (key: string) => void
}) {
  const top = rankedKeys.filter((k) => k.score > 0.01).slice(0, 8)
  const targetMs = targetTimeMs(targetWpm)
  const maxMs = Math.max(
    targetMs * 1.5,
    ...top.map((item) => item.stats.medianTimeMs ?? 0),
    250,
  )

  return (
    <div className="analytics-chart-card">
      <div className="chart-header">
        <div>
          <h3>Weakest keys</h3>
          <p className="chart-subtitle">
            Slowest or most error-prone keys vs your {Math.round(targetMs)} ms
            target
          </p>
        </div>
      </div>

      {top.length === 0 ? (
        <div className="chart-empty-state">
          <p>
            Type any key {DEFAULTS.keyAttemptsGate} times to rank your weakest
            keys.
          </p>
        </div>
      ) : (
        <div className="weak-key-bars">
          {top.map((item) => {
            const ms = item.stats.medianTimeMs
            const pct =
              ms === null ? 0 : Math.max(4, Math.min(100, (ms / maxMs) * 100))
            const targetPct = Math.min(100, (targetMs / maxMs) * 100)
            return (
              <div className="weak-key-row" key={item.key}>
                <code className="weak-key-char">
                  {item.key === ' ' ? '␣' : item.key === '\n' ? '↵' : item.key}
                </code>
                <div className="weak-key-track">
                  <div
                    className="weak-key-target-tick"
                    style={{ left: `${targetPct}%` }}
                    title={`Target: ${Math.round(targetMs)} ms`}
                  />
                  <div
                    className="weak-key-fill"
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <span className="weak-key-stat">
                  {ms === null ? '—' : `${Math.round(ms)} ms`}
                </span>
                <span className="weak-key-err">
                  {(item.stats.errorRate * 100).toFixed(1)}% errors
                </span>
                {onDrillKey !== undefined && (
                  <button
                    type="button"
                    className="inline-drill-btn"
                    onClick={() => onDrillKey(item.key)}
                  >
                    Drill
                  </button>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

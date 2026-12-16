import { useState } from 'react'
import {
  DEFAULTS,
  type CoachNarrative,
  type CoachNarrativeEntry,
  type ErrorBreakdown,
  type ErrorCategory,
  type SessionTimeline,
  type SparseConfusionMatrix,
} from '../../engine'

function formatKey(ch: string): string {
  if (ch === ' ') return '␣'
  if (ch === '\n') return '↵'
  if (ch === '\t') return '⇥'
  return ch
}

const CATEGORY_LABELS: Record<ErrorCategory, string> = {
  layerSlip: 'Layer slip',
  adjacentKey: 'Adjacent key',
  sameFingerSequence: 'Same-finger jump',
  oppositeHand: 'Opposite hand',
  other: 'Other',
}

const COACH_BADGE_LABELS: Record<CoachNarrativeEntry['kind'], string> = {
  focus: 'Focus',
  bigram: 'Letter pairs',
  review: 'Review',
  mastered: 'Graduated',
  guardrail: 'Pace ease',
  baseline: 'Baseline',
}

export function SessionTimelineChart({
  timeline,
  targetWpm,
}: {
  timeline: SessionTimeline
  targetWpm: number
}) {
  const [hovered, setHovered] = useState<number | null>(null)
  const validChunks = timeline.chunks.filter((c) => c.wpm !== null)
  const width = 720
  const height = 185
  const padL = 38
  const padR = 24
  const padT = 18
  const padB = 26
  const plotW = width - padL - padR
  const plotH = height - padT - padB

  const maxWpm = Math.max(
    targetWpm + 15,
    ...validChunks.map((c) => Math.ceil((c.wpm ?? 0) / 10) * 10 + 10),
    80,
  )

  const count = timeline.chunks.length
  const xFor = (i: number): number =>
    count <= 1 ? padL + plotW / 2 : padL + (i / (count - 1)) * plotW
  const yFor = (wpm: number): number =>
    padT + plotH - Math.min(1, Math.max(0, wpm / maxWpm)) * plotH

  const linePoints = timeline.chunks
    .filter((c) => c.wpm !== null)
    .map((c) => `${xFor(c.index).toFixed(1)},${yFor(c.wpm!).toFixed(1)}`)

  const hoveredChunk = hovered !== null ? timeline.chunks[hovered] : undefined

  return (
    <div className="analytics-chart-card">
      <div className="chart-header">
        <div>
          <h3>Session pace</h3>
          <p className="chart-subtitle">
            Speed across the passage. Red markers show errors.
          </p>
        </div>
        <div
          className="timeline-consistency"
          title="Rhythm compares your median keystroke speed against your slowest 10%"
        >
          <span className="metric-label">Rhythm</span>
          <strong>
            {timeline.consistencyPct === null
              ? `${timeline.sampleCount}/${DEFAULTS.timingSamplesGate} needed`
              : `${timeline.consistencyPct}%`}
          </strong>
        </div>
      </div>

      {validChunks.length < 2 ? (
        <div className="chart-empty-state">
          <p>Too short to plot a timeline.</p>
        </div>
      ) : (
        <>
          <svg
            className="trend-svg"
            viewBox={`0 0 ${width} ${height}`}
            role="img"
            aria-label="Session pace and error timeline"
          >
            {[0, 0.5, 1].map((f) => {
              const y = padT + plotH * (1 - f)
              return (
                <g key={f}>
                  <line
                    x1={padL}
                    y1={y}
                    x2={width - padR}
                    y2={y}
                    className="chart-grid-line"
                  />
                  <text
                    x={padL - 8}
                    y={y + 4}
                    className="chart-axis-text is-left"
                  >
                    {Math.round(maxWpm * f)}
                  </text>
                </g>
              )
            })}

            <line
              x1={padL}
              y1={yFor(targetWpm)}
              x2={width - padR}
              y2={yFor(targetWpm)}
              className="chart-target-line"
            />

            <polyline points={linePoints.join(' ')} className="chart-wpm-line" />

            {timeline.chunks.map((chunk) => {
              const cx = xFor(chunk.index)
              // When wpm is null on an error-heavy chunk, place the error pin
              // visibly above the baseline so it is never hidden.
              const cy =
                chunk.wpm !== null
                  ? yFor(chunk.wpm)
                  : chunk.errors > 0
                    ? padT + plotH - 18
                    : padT + plotH
              const isActive = hovered === chunk.index
              return (
                <g
                  key={chunk.index}
                  tabIndex={0}
                  role="button"
                  aria-label={`Segment ${chunk.index + 1} (${chunk.progressPct}%): ${chunk.wpm === null ? 'unmeasured' : `${chunk.wpm.toFixed(1)} WPM`}, ${chunk.errors} errors`}
                  onMouseEnter={() => setHovered(chunk.index)}
                  onMouseLeave={() => setHovered(null)}
                  onFocus={() => setHovered(chunk.index)}
                  onBlur={() => setHovered(null)}
                  onClick={() => setHovered(chunk.index)}
                >
                  <rect
                    x={cx - 14}
                    y={padT}
                    width={28}
                    height={plotH}
                    fill="transparent"
                    style={{ cursor: 'pointer' }}
                  />
                  {chunk.errors > 0 && (
                    <line
                      x1={cx}
                      y1={cy}
                      x2={cx}
                      y2={padT + plotH}
                      className="chart-error-stem"
                    />
                  )}
                  {(chunk.wpm !== null || chunk.errors > 0) && (
                    <circle
                      cx={cx}
                      cy={cy}
                      r={isActive ? 5 : 3.2}
                      className={
                        chunk.errors > 0 ? 'chart-error-dot' : 'chart-wpm-dot'
                      }
                    />
                  )}
                </g>
              )
            })}

            <text x={padL} y={height - 6} className="chart-axis-text is-right">
              Start
            </text>
            <text
              x={width - padR}
              y={height - 6}
              className="chart-axis-text is-left"
            >
              100%
            </text>
          </svg>

          <div className="chart-hover-readout" aria-live="polite">
            {hoveredChunk !== undefined ? (
              <span>
                Segment {hoveredChunk.index + 1} ({hoveredChunk.progressPct}%):{' '}
                <strong>
                  {hoveredChunk.wpm === null
                    ? '—'
                    : `${hoveredChunk.wpm.toFixed(1)} WPM`}
                </strong>
                {hoveredChunk.errors > 0
                  ? `, ${hoveredChunk.errors} ${hoveredChunk.errors === 1 ? 'error' : 'errors'} (${hoveredChunk.errorKeys.map(formatKey).join(', ')})`
                  : ', clean'}
              </span>
            ) : (
              <span>
                Median{' '}
                {timeline.p50Ms !== null ? `${Math.round(timeline.p50Ms)} ms` : '—'}
                {' · '}Slowest 10%:{' '}
                {timeline.p90Ms !== null ? `${Math.round(timeline.p90Ms)} ms` : '—'}.
                Select or hover a point for details.
              </span>
            )}
          </div>
        </>
      )}
    </div>
  )
}

export function ErrorBreakdownCard({ breakdown }: { breakdown: ErrorBreakdown }) {
  const categories: ErrorCategory[] = [
    'adjacentKey',
    'layerSlip',
    'sameFingerSequence',
    'oppositeHand',
    'other',
  ]

  return (
    <div className="analytics-chart-card">
      <div className="chart-header">
        <div>
          <h3>Error patterns</h3>
          <p className="chart-subtitle">
            How mistakes happened on the keyboard
          </p>
        </div>
      </div>

      {breakdown.total === 0 ? (
        <div className="chart-empty-state">
          <p>No errors recorded.</p>
        </div>
      ) : (
        <div className="finger-bars">
          {categories.map((cat) => {
            const count = breakdown.counts[cat]
            const pct = (count / breakdown.total) * 100
            return (
              <div className="error-cat-row" key={cat}>
                <span className="finger-bar-label">{CATEGORY_LABELS[cat]}</span>
                <div className="finger-bar-track">
                  <div
                    className={`finger-bar-fill ${count > 0 ? 'is-weak' : 'is-empty'}`}
                    style={{ width: `${count > 0 ? Math.max(4, pct) : 0}%` }}
                  />
                </div>
                <span className="finger-bar-value">{count}</span>
                <span className="finger-bar-meta">{pct.toFixed(0)}%</span>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

export function SparseConfusionMatrixCard({
  matrix,
  onDrillKeys,
}: {
  matrix: SparseConfusionMatrix
  onDrillKeys?: (keys: string[]) => void
}) {
  const [viewMode, setViewMode] = useState<'matrix' | 'list'>('matrix')

  return (
    <div className="analytics-chart-card">
      <div className="chart-header">
        <div>
          <h3>Common mix-ups</h3>
          <p className="chart-subtitle">
            Target key vs what you typed instead
          </p>
        </div>
        {matrix.totalErrors >= 5 && (
          <div className="segmented-pills" role="group" aria-label="Mix-ups view">
            <button
              type="button"
              aria-pressed={viewMode === 'matrix'}
              className={`pill-button${viewMode === 'matrix' ? ' is-selected' : ''}`}
              onClick={() => setViewMode('matrix')}
            >
              Matrix
            </button>
            <button
              type="button"
              aria-pressed={viewMode === 'list'}
              className={`pill-button${viewMode === 'list' ? ' is-selected' : ''}`}
              onClick={() => setViewMode('list')}
            >
              Ranked list
            </button>
          </div>
        )}
      </div>

      {matrix.totalErrors < 5 ? (
        <div className="chart-empty-state">
          <p>
            Needs 5 errors to map mix-ups ({matrix.totalErrors}/5).
          </p>
        </div>
      ) : viewMode === 'matrix' ? (
        <div className="matrix-wrap">
          <table className="confusion-matrix">
            <thead>
              <tr>
                <th scope="col">Target \ Typed</th>
                {matrix.actualKeys.map((act) => (
                  <th scope="col" key={act}>
                    <code>{formatKey(act)}</code>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {matrix.expectedKeys.map((exp) => (
                <tr key={exp}>
                  <th scope="row">
                    <code>{formatKey(exp)}</code>
                  </th>
                  {matrix.actualKeys.map((act) => {
                    const count = matrix.counts[exp]?.[act] ?? 0
                    const intensity =
                      matrix.maxCell > 0 ? count / matrix.maxCell : 0
                    return (
                      <td
                        key={act}
                        className={count > 0 ? 'has-confusion' : ''}
                        style={
                          count > 0
                            ? {
                                backgroundColor: `color-mix(in srgb, var(--error) ${Math.round(
                                  14 + intensity * 42,
                                )}%, transparent)`,
                              }
                            : undefined
                        }
                        title={
                          count > 0
                            ? `Target "${formatKey(exp)}", typed "${formatKey(act)}" (${count}×)`
                            : undefined
                        }
                      >
                        {count > 0 ? count : '·'}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <ul className="confusion-ranked-list">
          {matrix.topPairs.map((pair) => (
            <li key={`${pair.expected}-${pair.actual}`}>
              <span>
                Typed <code>{formatKey(pair.actual)}</code> for{' '}
                <code>{formatKey(pair.expected)}</code>
              </span>
              <span className="confusion-cat-tag">
                {CATEGORY_LABELS[pair.category]}
              </span>
              <strong>{pair.count}×</strong>
              {onDrillKeys !== undefined && (
                <button
                  type="button"
                  className="inline-drill-btn"
                  onClick={() => onDrillKeys([pair.expected, pair.actual])}
                >
                  Drill
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function CoachDecisionLogCard({
  narrative,
}: {
  narrative: CoachNarrative
}) {
  return (
    <div className="analytics-chart-card">
      <div className="chart-header">
        <div>
          <h3>How your next session is planned</h3>
          <p className="chart-subtitle">{narrative.headline}</p>
        </div>
      </div>

      <ul className="coach-log-list">
        {narrative.entries.map((entry, idx) => (
          <li
            key={`${entry.kind}-${entry.title}-${idx}`}
            className={`coach-log-item is-${entry.kind}`}
          >
            <span className="coach-badge">{COACH_BADGE_LABELS[entry.kind]}</span>
            <div>
              <strong>{entry.title}</strong>
              <p>{entry.detail}</p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}

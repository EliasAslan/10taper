import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import gsap from 'gsap'
import {
  buildErrorReport,
  buildSessionTimeline,
  classifyErrors,
  computeRhythmTelemetry,
  describeTransition,
  median,
  type BlockPerformance,
  type Hesitation,
  type InsertWrongEvent,
  type RecordedEvent,
  type SessionMetrics,
  type SessionPlan,
  type SessionSummary,
  type TimingSample,
} from '../../engine'
import {
  ErrorBreakdownCard,
  ErrorContextsCard,
  ErrorOverviewBanner,
  SessionTimelineChart,
  TopMissedKeysCard,
  TopMissedWordsCard,
} from '../stats/ErrorAnalysisCharts'
import { MOTION_EASE, prefersReducedMotion } from '../../ui/motion'

export interface TargetedDrillRequest {
  focusKeys: string[]
  bigrams?: string[]
  targetWords?: string[]
  label: string
}

export interface CompletionSummaryProps {
  target: string
  samples: readonly TimingSample[]
  hesitations?: readonly Hesitation[]
  metrics: SessionMetrics
  events: readonly RecordedEvent[]
  currentPlan: SessionPlan
  nextPlan: SessionPlan | null
  recentProfileSummaries?: readonly SessionSummary[]
  blockPerformances?: readonly BlockPerformance[]
  saveStatus: 'pending' | 'saving' | 'saved' | 'failed'
  saveError: string | null
  onRetrySave: () => void
  onReturnToSetup: () => void
  onPracticeAgain: () => void
  onStartDrill?: (request: TargetedDrillRequest) => void
}

function formatMetric(value: number, digits = 0): string {
  return Number.isFinite(value) ? value.toFixed(digits) : '0'
}

function formatTime(milliseconds: number): string {
  const totalSeconds = Math.floor(milliseconds / 1000)
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${minutes}:${String(seconds).padStart(2, '0')}`
}

function formatRepairTime(milliseconds: number): string {
  if (milliseconds < 60_000) return `${(milliseconds / 1000).toFixed(1)} s`
  return formatTime(milliseconds)
}

function formatKeyLabel(char: string): string {
  if (char === ' ') return 'Space'
  if (char === '\n') return 'Enter'
  if (char === '\t') return 'Tab'
  return char
}

function formatPairGlyph(pair: string): string {
  return Array.from(pair)
    .map((c) => (c === ' ' ? '␣' : c === '\n' ? '↵' : c))
    .join('')
}

export function CompletionSummary({
  target,
  samples,
  hesitations = [],
  metrics,
  events,
  currentPlan,
  nextPlan,
  recentProfileSummaries = [],
  blockPerformances = [],
  saveStatus,
  saveError,
  onRetrySave,
  onReturnToSetup,
  onPracticeAgain,
  onStartDrill,
}: CompletionSummaryProps) {
  const rootRef = useRef<HTMLElement | null>(null)
  const wpmValueRef = useRef<HTMLElement | null>(null)
  const accValueRef = useRef<HTMLElement | null>(null)
  const [enterReadyIn, setEnterReadyIn] = useState(4)
  const enterReadyRef = useRef(false)

  useEffect(() => {
    const startedAt = Date.now()
    const interval = window.setInterval(() => {
      const elapsed = Date.now() - startedAt
      setEnterReadyIn(Math.max(0, 4 - Math.floor(elapsed / 1000)))
      if (elapsed >= 4000) {
        enterReadyRef.current = true
        window.clearInterval(interval)
      }
    }, 100)
    return () => window.clearInterval(interval)
  }, [])

  useEffect(() => {
    const handleCompletionEnter = (event: KeyboardEvent): void => {
      if (event.key !== 'Enter') return
      event.preventDefault()
      event.stopPropagation()
      event.stopImmediatePropagation()
      if (!enterReadyRef.current || event.repeat) return
      onPracticeAgain()
    }
    window.addEventListener('keydown', handleCompletionEnter, true)
    return () => window.removeEventListener('keydown', handleCompletionEnter, true)
  }, [onPracticeAgain])

  useLayoutEffect(() => {
    const root = rootRef.current
    if (root === null || prefersReducedMotion()) return
    const ctx = gsap.context(() => {
      gsap.from(
        '.result-strip, .secondary-result-strip, .block-breakdown-strip, .potential-callout, .completion-analytics-stack, .summary-details-grid',
        {
          y: 10,
          opacity: 0,
          duration: 0.34,
          stagger: 0.05,
          ease: MOTION_EASE,
          clearProps: 'transform,opacity',
        },
      )

      const wpmEl = wpmValueRef.current
      if (wpmEl !== null && Number.isFinite(metrics.netWPM)) {
        const counter = { value: 0 }
        gsap.to(counter, {
          value: metrics.netWPM,
          duration: 0.58,
          ease: MOTION_EASE,
          onUpdate: () => {
            wpmEl.textContent = formatMetric(counter.value, 1)
          },
        })
      }

      const accEl = accValueRef.current
      const accPct = metrics.firstPassAccuracy * 100
      if (accEl !== null && Number.isFinite(accPct)) {
        const counter = { value: 0 }
        gsap.to(counter, {
          value: accPct,
          duration: 0.58,
          ease: MOTION_EASE,
          onUpdate: () => {
            accEl.textContent = formatMetric(counter.value, 1)
          },
        })
      }

      const paceLine = root.querySelector<SVGGeometryElement>('.chart-wpm-line')
      if (paceLine !== null && typeof paceLine.getTotalLength === 'function') {
        const len = paceLine.getTotalLength()
        if (len > 0) {
          gsap.fromTo(
            paceLine,
            { strokeDasharray: len, strokeDashoffset: len },
            {
              strokeDashoffset: 0,
              duration: 0.65,
              delay: 0.12,
              ease: MOTION_EASE,
              clearProps: 'strokeDasharray,strokeDashoffset',
            },
          )
        }
      }

      const bars = root.querySelectorAll('.rhythm-bar')
      if (bars.length > 0) {
        gsap.from(bars, {
          scaleY: 0,
          transformOrigin: 'bottom center',
          duration: 0.32,
          stagger: 0.012,
          delay: 0.14,
          ease: MOTION_EASE,
          clearProps: 'transform',
        })
      }
    }, rootRef)
    return () => ctx.revert()
  }, [metrics.firstPassAccuracy, metrics.netWPM])

  const wrongEvents = useMemo(
    () =>
      events.filter(
        (event): event is InsertWrongEvent => event.kind === 'insertWrong',
      ),
    [events],
  )

  const timeline = useMemo(
    () =>
      buildSessionTimeline({
        target,
        samples: [...samples],
        errors: wrongEvents,
      }),
    [samples, target, wrongEvents],
  )

  const errorBreakdown = useMemo(
    () => classifyErrors(wrongEvents, target),
    [target, wrongEvents],
  )

  const sessionErrorReport = useMemo(
    () => buildErrorReport([{ target, errors: wrongEvents }], { limit: 6 }),
    [target, wrongEvents],
  )

  const rhythm = useMemo(
    () => computeRhythmTelemetry(samples, hesitations),
    [hesitations, samples],
  )

  // Session-over-session comparison against prior 7 completed runs
  const deltas = useMemo(() => {
    const prior = recentProfileSummaries.slice(0, 7)
    if (prior.length === 0) {
      return { wpmDelta: null, accDelta: null, isPersonalBest: false }
    }
    const medWpm = median(prior.map((s) => s.metrics.netWPM))
    const medAcc = median(prior.map((s) => s.metrics.firstPassAccuracy * 100))
    const bestPrior = Math.max(...recentProfileSummaries.map((s) => s.metrics.netWPM))
    return {
      wpmDelta: medWpm !== null ? metrics.netWPM - medWpm : null,
      accDelta:
        medAcc !== null ? metrics.firstPassAccuracy * 100 - medAcc : null,
      isPersonalBest:
        recentProfileSummaries.length >= 2 && metrics.netWPM > bestPrior + 0.05,
    }
  }, [metrics.firstPassAccuracy, metrics.netWPM, recentProfileSummaries])

  // 3 slowest letter-pair transitions in this session
  const slowestPairs = useMemo(() => {
    const units = Array.from(target)
    const byPair = new Map<string, number[]>()
    for (const s of samples) {
      const a = units[s.from]
      const b = units[s.to]
      if (a === undefined || b === undefined || a === '\n' || b === '\n') continue
      const pair = `${a}${b}`
      const arr = byPair.get(pair) ?? []
      arr.push(s.ms)
      byPair.set(pair, arr)
    }
    return [...byPair.entries()]
      .map(([pair, list]) => {
        const med = median(list) ?? 0
        const chars = Array.from(pair)
        const bio = describeTransition(chars[0] ?? '', chars[1] ?? '')
        return { pair, medianMs: med, count: list.length, bioLabel: bio.label }
      })
      .sort((a, b) => b.medianMs - a.medianMs)
      .slice(0, 3)
  }, [samples, target])

  const topErrorKeys = useMemo(() => {
    const errorsByKey = new Map<string, number>()
    for (const event of wrongEvents) {
      errorsByKey.set(
        event.expectedChar,
        (errorsByKey.get(event.expectedChar) ?? 0) + 1,
      )
    }
    return [...errorsByKey.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 6)
  }, [wrongEvents])

  const pauseMs = Math.max(0, metrics.wallMs - metrics.activeMs)
  const pauseShare = metrics.wallMs > 0 ? pauseMs / metrics.wallMs : 0
  const hasHighPauseShare = metrics.pauses > 0 && pauseShare > 0.25

  const previousFocusSet = new Set(currentPlan.focus.map((item) => item.key))
  const nextFocusSet = new Set(
    (nextPlan?.focus ?? []).map((item) => item.key),
  )
  const nextWordTargets = [...new Set(
    nextPlan?.blocks.flatMap((block) => block.targetWords ?? []) ?? [],
  )]
  const nextCodeTargets = [...new Set(
    nextPlan?.blocks.flatMap((block) => block.targetTerms ?? []) ?? [],
  )]
  const retiredKeys = [...previousFocusSet].filter(
    (key) => !nextFocusSet.has(key),
  )
  const addedKeys = [...nextFocusSet].filter(
    (key) => !previousFocusSet.has(key),
  )

  const stripIntervals = rhythm.intervals.slice(-28)
  const maxIntervalMs = Math.max(
    300,
    ...stripIntervals.map((item) => item.ms),
  )

  return (
    <section
      ref={rootRef}
      className="completion"
      aria-labelledby="completion-title"
      tabIndex={-1}
    >
      <div className="completion-top-row">
        <div className="completion-heading">
          <h1 id="completion-title">Session complete</h1>
          <p>
            Every character matched. Review your speed, errors, and next focus
            below.
          </p>
        </div>
        <div className="completion-status-actions">
          {saveStatus === 'saved' && (
            <span className="save-badge is-saved" role="status">
              Saved locally
            </span>
          )}
          {saveStatus === 'saving' && (
            <span className="save-badge" role="status">
              Saving…
            </span>
          )}
          <span className="completion-enter-hint" role="status" aria-live="off">
            {enterReadyIn > 0
              ? `Enter available in ${enterReadyIn}s`
              : 'Press Enter to continue'}
          </span>
          <button
            className="quiet-button"
            type="button"
            onClick={onReturnToSetup}
          >
            Back to setup
          </button>
          <button
            className="primary-button"
            type="button"
            onClick={onPracticeAgain}
          >
            Practice again
          </button>
        </div>
      </div>

      <div className="result-strip">
        <div>
          <span className="metric-label">Net speed</span>
          <strong ref={wpmValueRef}>{formatMetric(metrics.netWPM, 1)}</strong>
          <span className="metric-unit">WPM</span>
          {deltas.isPersonalBest ? (
            <span className="metric-delta is-positive">Personal best</span>
          ) : (
            deltas.wpmDelta !== null && (
              <span
                className={`metric-delta${deltas.wpmDelta >= 0 ? ' is-positive' : ''}`}
              >
                {deltas.wpmDelta >= 0 ? '+' : ''}
                {deltas.wpmDelta.toFixed(1)} vs 7-session median
              </span>
            )
          )}
        </div>
        <div>
          <span className="metric-label">First-pass accuracy</span>
          <strong ref={accValueRef}>
            {formatMetric(metrics.firstPassAccuracy * 100, 1)}
          </strong>
          <span className="metric-unit">%</span>
          {deltas.accDelta !== null && (
            <span
              className={`metric-delta${deltas.accDelta >= 0 ? ' is-positive' : ''}`}
            >
              {deltas.accDelta >= 0 ? '+' : ''}
              {deltas.accDelta.toFixed(1)}% vs 7-session median
            </span>
          )}
        </div>
        <div>
          <span className="metric-label">Median fix time</span>
          <strong>
            {metrics.repairLatencyMedianMs === null
              ? '—'
              : formatRepairTime(metrics.repairLatencyMedianMs)}
          </strong>
          <span className="metric-unit">
            {metrics.errors === 0
              ? 'zero errors'
              : `${metrics.errors} ${metrics.errors === 1 ? 'error' : 'errors'}`}
          </span>
        </div>
      </div>

      <div className="secondary-result-strip" aria-label="Secondary metrics">
        <div>
          <span className="metric-label">First-pass speed</span>
          <strong>{formatMetric(metrics.firstPassWPM, 1)} WPM</strong>
        </div>
        <div>
          <span className="metric-label">Raw speed</span>
          <strong>{formatMetric(metrics.rawWPM, 1)} WPM</strong>
        </div>
        <div>
          <span
            className="metric-label"
            title="Includes wrong insertions and correction backspaces"
          >
            Motor speed
          </span>
          <strong>{formatMetric(metrics.motorWPM, 1)} WPM</strong>
        </div>
        <div>
          <span
            className="metric-label"
            title="Fluent typing speed excluding pauses"
          >
            Fluent speed
          </span>
          <strong>{formatMetric(metrics.fluencyWPM, 1)} WPM</strong>
        </div>
        <div>
          <span className="metric-label">Active time</span>
          <strong>{formatTime(metrics.activeMs)}</strong>
          {metrics.pauses > 0 && (
            <span className="metric-unit">
              {metrics.pauses} {metrics.pauses === 1 ? 'pause' : 'pauses'}
            </span>
          )}
        </div>
      </div>

      {blockPerformances.length > 1 && (
        <section
          className="block-breakdown-strip"
          aria-label="Session stage breakdown"
        >
          <div className="block-breakdown-header">
            <h2>Session blocks</h2>
            <span className="block-breakdown-sub">
              {blockPerformances.length} stages completed
            </span>
          </div>
          <div className="block-breakdown-grid">
            {blockPerformances.map((stage) => (
              <div
                key={`${stage.index}-${stage.kind}`}
                className={`block-breakdown-cell${stage.guardrailTriggered ? ' is-guardrail' : ''}`}
              >
                <span className="block-breakdown-name">
                  {stage.index + 1}. {stage.label}
                </span>
                <strong>{formatMetric(stage.netWPM, 1)} active WPM</strong>
                <span className="block-breakdown-meta">
                  {formatMetric(stage.firstPassAccuracy * 100, 1)}% ·{' '}
                  {stage.errors === 0
                    ? '0 err'
                    : `${stage.errors} err`}
                  {stage.completedByTimeCap ? ' · time cap' : ''}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {rhythm.potentialWPM !== null &&
        rhythm.potentialWPM > metrics.netWPM + 2 && (
          <div className="potential-callout" aria-label="Burst rhythm insight">
            <div>
              <strong>
                Burst speed: {rhythm.potentialWPM.toFixed(1)} WPM
              </strong>{' '}
              <span>
                — your fingers moved at {Math.round(rhythm.potentialWPM)} WPM in
                fluent runs
                {rhythm.meanBurstLength !== null
                  ? ` (${rhythm.meanBurstLength.toFixed(1)} chars/burst)`
                  : ''}
                {rhythm.hesitationCount > 0
                  ? `; ${rhythm.hesitationCount} ${rhythm.hesitationCount === 1 ? 'hesitation' : 'hesitations'} cost ${(rhythm.potentialWPM - metrics.netWPM).toFixed(1)} WPM.`
                  : '.'}
              </span>
            </div>
            {stripIntervals.length >= 6 && (
              <div
                className="rhythm-strip-bars"
                aria-hidden="true"
                title="Recent keystroke intervals (red = hesitation)"
              >
                {stripIntervals.map((item, idx) => (
                  <span
                    key={idx}
                    className={`rhythm-bar${item.isHesitation ? ' is-hesitation' : ''}`}
                    style={{
                      height: `${Math.max(20, Math.round((item.ms / maxIntervalMs) * 100))}%`,
                    }}
                  />
                ))}
              </div>
            )}
          </div>
        )}

      {hasHighPauseShare && (
        <p className="summary-note" role="status">
          Unusual pause share: paused for {Math.round(pauseShare * 100)}% of
          elapsed time ({metrics.pauses}{' '}
          {metrics.pauses === 1 ? 'pause' : 'pauses'}). Flagged honestly without
          normalizing active typing speed.
        </p>
      )}

      <div className="completion-analytics-stack">
        <SessionTimelineChart
          timeline={timeline}
          targetWpm={currentPlan.targetWpm}
        />
        {wrongEvents.length > 0 && (
          <>
            <ErrorOverviewBanner
              report={sessionErrorReport}
              onStartRecommendedDrill={
                onStartDrill !== undefined && sessionErrorReport.recommendedDrill !== null
                  ? (prescription) => onStartDrill({
                      focusKeys: prescription.focusKeys,
                      bigrams: prescription.bigrams,
                      targetWords: prescription.targetWords,
                      label: prescription.label,
                    })
                  : undefined
              }
            />
            <ErrorBreakdownCard breakdown={errorBreakdown} />
            <div className="analytics-two-col">
              <TopMissedKeysCard
                items={sessionErrorReport.topMissedKeys}
                onDrillKey={
                  onStartDrill !== undefined
                    ? (key) => onStartDrill({ focusKeys: [key], label: `Drill "${formatKeyLabel(key)}"` })
                    : undefined
                }
              />
              <TopMissedWordsCard
                items={sessionErrorReport.topMissedWords}
                onDrillWord={
                  onStartDrill !== undefined
                    ? (entry) => onStartDrill({
                        focusKeys: entry.missedChars,
                        targetWords: [entry.word],
                        label: `Word drill: ${entry.word}`,
                      })
                    : undefined
                }
              />
              <ErrorContextsCard
                items={sessionErrorReport.topErrorContexts}
                onDrillContext={
                  onStartDrill !== undefined
                    ? (entry) => onStartDrill({
                        focusKeys: [entry.expectedChar],
                        bigrams: [entry.bigram],
                        label: `Transition drill: ${entry.bigram}`,
                      })
                    : undefined
                }
              />
            </div>
          </>
        )}
      </div>

      <div className="summary-details-grid">
        <section className="summary-panel" aria-label="Errors and slow transitions">
          <h2>Mistakes and slow transitions</h2>
          <p className="summary-note">
            The analysis above ranks mistakes by their frequency relative to how often each key or transition appeared.
          </p>

          {slowestPairs.length > 0 && (
            <>
              <h3>Slowest letter pairs</h3>
              <ul className="summary-focus-list">
                {slowestPairs.map((item) => (
                  <li key={item.pair}>
                    <span className="mono-token">
                      {formatPairGlyph(item.pair)}
                    </span>
                    <span>
                      {Math.round(item.medianMs)} ms · {item.bioLabel}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}

          {onStartDrill !== undefined &&
            (topErrorKeys.length > 0 || slowestPairs.length > 0) && (
              <div className="data-actions is-spaced-top">
                {topErrorKeys.length > 0 && (
                  <button
                    type="button"
                    className="quiet-button"
                    onClick={() =>
                      onStartDrill({
                        focusKeys: topErrorKeys.slice(0, 3).map(([k]) => k),
                        bigrams: sessionErrorReport.topErrorContexts
                          .map((c) => c.bigram)
                          .filter((b) => !b.includes(' '))
                          .slice(0, 4),
                        targetWords: sessionErrorReport.topMissedWords
                          .map((w) => w.word)
                          .slice(0, 6),
                        label: 'Missed keys & words drill',
                      })
                    }
                  >
                    Drill mistakes (2 min)
                  </button>
                )}
                {slowestPairs.length > 0 && (
                  <button
                    type="button"
                    className="quiet-button"
                    onClick={() => {
                      const bigrams = slowestPairs.map((p) => p.pair)
                      const focusKeys = [
                        ...new Set(
                          bigrams.flatMap((b) =>
                            Array.from(b).filter((c) => c !== ' '),
                          ),
                        ),
                      ].slice(0, 3)
                      onStartDrill({
                        focusKeys,
                        bigrams,
                        label: 'Slowest pairs drill',
                      })
                    }}
                  >
                    Drill slowest pairs (2 min)
                  </button>
                )}
              </div>
            )}
        </section>

        <section className="summary-panel" aria-label="Next session focus">
          <h2>Next session focus</h2>
          {nextPlan === null ? (
            <p className="summary-empty">
              Saving session to update your next plan…
            </p>
          ) : nextPlan.focus.length > 0 ? (
            <ul className="summary-focus-list">
              {nextPlan.focus.map((item) => (
                <li key={item.key}>
                  <span className="mono-token">{formatKeyLabel(item.key)}</span>
                  <span>{item.reason}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="summary-empty">
              {nextPlan.notes.join(' ') ||
                'Balanced practice while building your baseline.'}
            </p>
          )}
          {nextWordTargets.length > 0 && (
            <p className="summary-note">
              <strong>Words to revisit:</strong> {nextWordTargets.join(' · ')}
            </p>
          )}
          {nextCodeTargets.length > 0 && (
            <p className="summary-note">
              <strong>Code tokens to revisit:</strong> {nextCodeTargets.join(' · ')}
            </p>
          )}
          {nextPlan !== null && nextPlan.bigrams.length > 0 && (
            <p className="summary-note">
              <strong>Transitions:</strong> {nextPlan.bigrams.slice(0, 4).map(formatPairGlyph).join(' · ')}
            </p>
          )}
          {nextPlan !== null && nextPlan.reviewKeys.length > 0 && (
            <p className="summary-note">
              <strong>Spaced review:</strong> {nextPlan.reviewKeys.map(formatKeyLabel).join(', ')}
            </p>
          )}
          {nextPlan?.paceReason && (
            <p className="summary-note">{nextPlan.paceReason}</p>
          )}
          {(addedKeys.length > 0 || retiredKeys.length > 0) && (
            <p className="summary-note">
              {addedKeys.length > 0 &&
                `Added to focus: ${addedKeys.map(formatKeyLabel).join(', ')}. `}
              {retiredKeys.length > 0 &&
                `Graduated: ${retiredKeys.map(formatKeyLabel).join(', ')}.`}
            </p>
          )}
        </section>
      </div>

      <div className="completion-footer">
        {saveStatus === 'saving' && <p role="status">Saving…</p>}
        {saveStatus === 'saved' && (
          <p role="status">Session saved on this device</p>
        )}
        {saveStatus === 'failed' && (
          <div className="save-failure" role="alert">
            <p>Couldn&apos;t save session: {saveError}</p>
            <button className="text-button" type="button" onClick={onRetrySave}>
              Retry save
            </button>
          </div>
        )}
        <div className="completion-footer-actions">
          <button
            className="quiet-button"
            type="button"
            onClick={onReturnToSetup}
          >
            Back to setup
          </button>
          <button
            className="primary-button"
            type="button"
            onClick={onPracticeAgain}
          >
            Practice again
          </button>
        </div>
      </div>
    </section>
  )
}

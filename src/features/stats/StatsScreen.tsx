import { useMemo, useState } from 'react'
import {
  DEFAULTS,
  SWISS_GERMAN,
  buildCoachNarrative,
  buildConfusionMatrix,
  classifySummaryErrors,
  deriveLearningState,
  describeKeystroke,
  describeTransition,
  evaluatePilotProgress,
  median,
  planNextSession,
  rankWeakBigrams,
  rankWeakKeys,
  reduceStats,
  type BaselineRecord,
  type KeyStats,
  type LearningHistoryEntry,
  type PhysicalLayer,
  type SessionSummary,
} from '../../engine'
import type { ProfileSettings, StoredSession } from '../../storage'
import type { TargetedDrillRequest } from '../practice/CompletionSummary'
import {
  FingerBreakdownChart,
  SpeedAccuracyTrendChart,
  WeakestKeysChart,
} from './StatsCharts'
import {
  CoachDecisionLogCard,
  ErrorBreakdownCard,
  SparseConfusionMatrixCard,
} from './ErrorAnalysisCharts'
import { SelectField } from '../../ui/SelectField'

export interface StatsScreenProps {
  profiles: readonly ProfileSettings[]
  selectedProfileId: string
  onSelectProfile: (profileId: string) => void
  summaries: readonly SessionSummary[]
  sessions: readonly StoredSession[]
  baselines?: Readonly<Record<string, BaselineRecord>>
  onStartPractice?: () => void
  onStartDrill?: (profileId: string, request: TargetedDrillRequest) => void
  onOpenBaseline?: () => void
}

type StatsTab = 'overview' | 'keyboard' | 'errors' | 'history'
type TimeRange = '7s' | '30d' | 'all'
type TableFilter = 'all' | 'weak' | 'collecting'

const SWISS_ROWS: readonly (readonly string[])[] = [
  [
    'Backquote',
    'Digit1',
    'Digit2',
    'Digit3',
    'Digit4',
    'Digit5',
    'Digit6',
    'Digit7',
    'Digit8',
    'Digit9',
    'Digit0',
    'Minus',
    'Equal',
  ],
  [
    'KeyQ',
    'KeyW',
    'KeyE',
    'KeyR',
    'KeyT',
    'KeyY',
    'KeyU',
    'KeyI',
    'KeyO',
    'KeyP',
    'BracketLeft',
    'BracketRight',
  ],
  [
    'KeyA',
    'KeyS',
    'KeyD',
    'KeyF',
    'KeyG',
    'KeyH',
    'KeyJ',
    'KeyK',
    'KeyL',
    'Semicolon',
    'Quote',
    'Backslash',
    'Enter',
  ],
  [
    'IntlBackslash',
    'KeyZ',
    'KeyX',
    'KeyC',
    'KeyV',
    'KeyB',
    'KeyN',
    'KeyM',
    'Comma',
    'Period',
    'Slash',
  ],
  ['Space'],
]

const LAYOUT_BY_CODE = new Map(SWISS_GERMAN.map((key) => [key.code, key]))

function formatKeyChar(char: string): string {
  if (char === ' ') return 'Space'
  if (char === '\n') return 'Enter'
  if (char === '\t') return 'Tab'
  return char
}

function formatDurationCompact(ms: number): string {
  const totalMinutes = Math.floor(ms / 60_000)
  if (totalMinutes < 1) return `${Math.round(ms / 1000)}s`
  if (totalMinutes < 60) return `${totalMinutes}m`
  const h = Math.floor(totalMinutes / 60)
  const m = totalMinutes % 60
  return m > 0 ? `${h}h ${m}m` : `${h}h`
}

function formatDateShort(epoch: number): string {
  return new Date(epoch).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  })
}

export function StatsScreen({
  profiles,
  selectedProfileId,
  onSelectProfile,
  summaries,
  sessions,
  baselines = {},
  onStartPractice,
  onStartDrill,
  onOpenBaseline,
}: StatsScreenProps) {
  const [showAllProfiles, setShowAllProfiles] = useState(false)
  const [tab, setTab] = useState<StatsTab>('overview')
  const [timeRange, setTimeRange] = useState<TimeRange>('30d')
  const [heatmapLayer, setHeatmapLayer] = useState<PhysicalLayer>('base')
  const [inspectedChar, setInspectedChar] = useState<string | null>(null)
  const [tableFilter, setTableFilter] = useState<TableFilter>('all')
  const [tableSearch, setTableSearch] = useState('')
  const [now] = useState(() => Date.now())

  const scope = showAllProfiles ? 'all' : selectedProfileId

  const profileMap = useMemo(
    () => new Map(profiles.map((p) => [p.id, p])),
    [profiles],
  )

  const isAll = scope === 'all'
  const activeProfile = profileMap.get(scope) ?? profiles[0]

  const allCompletedForScope = useMemo(
    () =>
      [...summaries]
        .filter((s) => s.completed && (isAll || s.profileId === scope))
        .sort((a, b) => a.startedAtEpoch - b.startedAtEpoch),
    [isAll, scope, summaries],
  )

  const filteredSummaries = useMemo(() => {
    if (timeRange === '7s') return allCompletedForScope.slice(-7)
    if (timeRange === '30d') {
      const cutoff = now - DEFAULTS.windowDays * 86_400_000
      return allCompletedForScope.filter((s) => s.startedAtEpoch >= cutoff)
    }
    return allCompletedForScope
  }, [allCompletedForScope, now, timeRange])

  // Dynamic target WPM: in "All profiles", use the median target of practiced profiles.
  const targetWpm = useMemo(() => {
    if (!isAll && activeProfile !== undefined) return activeProfile.targetWpm
    if (filteredSummaries.length === 0) return DEFAULTS.naturalTargetWpm
    const targets = filteredSummaries.map(
      (s) => profileMap.get(s.profileId)?.targetWpm ?? DEFAULTS.naturalTargetWpm,
    )
    return Math.round(median(targets) ?? DEFAULTS.naturalTargetWpm)
  }, [activeProfile, filteredSummaries, isAll, profileMap])

  const recentSeven = allCompletedForScope.slice(-7)

  const profileStats = useMemo(
    () =>
      reduceStats(filteredSummaries, {
        profileId: isAll ? undefined : scope,
        now,
        windowDays: timeRange === 'all' ? 3650 : DEFAULTS.windowDays,
      }),
    [filteredSummaries, isAll, now, scope, timeRange],
  )

  const rankedKeys = useMemo(
    () => rankWeakKeys(profileStats, { targetWpm, now }),
    [now, profileStats, targetWpm],
  )

  const rankedBigrams = useMemo(
    () =>
      rankWeakBigrams(
        profileStats,
        rankedKeys.filter((k) => k.score > 0.01).map((k) => k.key),
        { targetWpm, now },
        40,
      ),
    [now, profileStats, rankedKeys, targetWpm],
  )

  const planBundle = useMemo(() => {
    if (isAll || activeProfile === undefined) return null
    const sessionById = new Map(sessions.map((s) => [s.meta.id, s]))
    const history: LearningHistoryEntry[] = allCompletedForScope.map((s) => ({
      summary: s,
      plan: sessionById.get(s.id)?.plan ?? null,
    }))
    const learningState = deriveLearningState(history, activeProfile.id, now)
    const recent3 = allCompletedForScope.slice(-3)
    const guardrailActive =
      recent3.length === 3 &&
      recent3.every((s) => s.metrics.firstPassAccuracy < 0.96)
    const effectiveTargetWpm = guardrailActive
      ? Math.max(20, Math.round(activeProfile.targetWpm * 0.9))
      : activeProfile.targetWpm
    const plan = planNextSession({
      profile: profileStats,
      kind: activeProfile.kind,
      now,
      seed: 1,
      targetWpm: effectiveTargetWpm,
      learningState,
    })
    const narrative = buildCoachNarrative({
      profileLabel: activeProfile.label,
      stats: profileStats,
      plan,
      learningState,
      guardrailActive,
      now,
    })
    return { plan, narrative }
  }, [activeProfile, allCompletedForScope, isAll, now, profileStats, sessions])

  const pilotEvaluation = useMemo(() => {
    if (isAll || activeProfile === undefined) return null
    return evaluatePilotProgress({
      profileId: activeProfile.id,
      kind: activeProfile.kind,
      targetWpm: activeProfile.targetWpm,
      baseline: baselines[activeProfile.id] ?? null,
      summaries,
      now,
    })
  }, [activeProfile, baselines, isAll, now, summaries])

  const errorBreakdown = useMemo(
    () => classifySummaryErrors(filteredSummaries),
    [filteredSummaries],
  )

  const confusionMatrix = useMemo(
    () =>
      buildConfusionMatrix(
        filteredSummaries.flatMap((s) => s.errors),
        8,
      ),
    [filteredSummaries],
  )

  const keyStatsByChar = useMemo(() => {
    const map = new Map<string, KeyStats>()
    for (const stat of profileStats.keys) {
      map.set(stat.key, stat)
    }
    return map
  }, [profileStats.keys])

  const kpis = useMemo(() => {
    let units = 0
    let activeMs = 0
    for (const summary of filteredSummaries) {
      units += summary.reachedUnits
      activeMs += summary.activeMs
    }
    const sampleSource =
      timeRange === '7s' ? recentSeven : filteredSummaries
    const medianWpm = median(sampleSource.map((s) => s.metrics.netWPM))
    const medianAcc = median(
      sampleSource.map((s) => s.metrics.firstPassAccuracy * 100),
    )
    const bestWpm =
      filteredSummaries.length > 0
        ? Math.max(...filteredSummaries.map((s) => s.metrics.netWPM))
        : null
    return {
      sessions: filteredSummaries.length,
      units,
      activeMs,
      medianWpm,
      medianAcc,
      bestWpm,
    }
  }, [filteredSummaries, recentSeven, timeRange])

  const highestKeyAttempts = useMemo(
    () =>
      profileStats.keys.reduce((max, item) => Math.max(max, item.attempts), 0),
    [profileStats.keys],
  )

  const weakPositiveKeys = useMemo(
    () => rankedKeys.filter((k) => k.score > 0.01),
    [rankedKeys],
  )

  const drillProfileId = isAll
    ? (profiles[0]?.id ?? 'natural-en')
    : scope

  const triggerDrill = (request: TargetedDrillRequest): void => {
    onStartDrill?.(drillProfileId, request)
  }

  // Searchable & filtered full key and letter-pair lists (no silent 20-row cutoff!)
  const visibleKeys = useMemo(() => {
    const rankMap = new Map(rankedKeys.map((r) => [r.key, r]))
    const query = tableSearch.trim().toLowerCase()
    return [...profileStats.keys]
      .filter((k) => {
        if (
          query !== '' &&
          !formatKeyChar(k.key).toLowerCase().includes(query)
        ) {
          return false
        }
        if (tableFilter === 'weak') {
          return (rankMap.get(k.key)?.score ?? 0) > 0.01
        }
        if (tableFilter === 'collecting') {
          return k.attempts < DEFAULTS.keyAttemptsGate
        }
        return true
      })
      .sort((a, b) => {
        const sa = rankMap.get(a.key)?.score ?? -1
        const sb = rankMap.get(b.key)?.score ?? -1
        if (sb !== sa) return sb - sa
        return b.attempts - a.attempts
      })
  }, [profileStats.keys, rankedKeys, tableFilter, tableSearch])

  const visibleBigrams = useMemo(() => {
    const rankMap = new Map(rankedBigrams.map((r) => [r.bigram, r]))
    const query = tableSearch.trim().toLowerCase()
    return [...profileStats.bigrams]
      .filter((b) => {
        if (query !== '' && !b.bigram.toLowerCase().includes(query)) {
          return false
        }
        if (tableFilter === 'weak') {
          return (rankMap.get(b.bigram)?.score ?? 0) > 0.01
        }
        if (tableFilter === 'collecting') {
          return b.attempts < DEFAULTS.bigramAttemptsGate
        }
        return true
      })
      .sort((a, b) => {
        const sa = rankMap.get(a.bigram)?.score ?? -1
        const sb = rankMap.get(b.bigram)?.score ?? -1
        if (sb !== sa) return sb - sa
        return b.attempts - a.attempts
      })
      .slice(0, 80)
  }, [profileStats.bigrams, rankedBigrams, tableFilter, tableSearch])

  const inspectedStat =
    inspectedChar !== null ? keyStatsByChar.get(inspectedChar) : undefined
  const inspectedRecipe =
    inspectedChar !== null ? describeKeystroke(inspectedChar) : null

  return (
    <section className="stats-screen" aria-labelledby="stats-title">
      <div className="screen-header">
        <div>
          <h1 id="stats-title">Statistics</h1>
          <p className="screen-subtitle">
            Typing telemetry stored on this device. Keys rank after{' '}
            {DEFAULTS.keyAttemptsGate} attempts.
          </p>
        </div>
        <div className="screen-header-controls">
          <label className="control-field">
            <span>Profile</span>
            <SelectField
              variant="compact"
              aria-label="Statistics profile"
              value={scope}
              options={[
                { value: 'all', label: 'All profiles' },
                ...profiles.map((profile) => ({
                  value: profile.id,
                  label: profile.label,
                })),
              ]}
              onChange={(event) => {
                const next = event.currentTarget.value
                if (next === 'all') {
                  setShowAllProfiles(true)
                } else {
                  setShowAllProfiles(false)
                  onSelectProfile(next)
                }
              }}
            />
          </label>
          <div className="segmented-pills" role="group" aria-label="Time range">
            {(
              [
                { id: '7s', label: '7 sessions' },
                { id: '30d', label: '30 days' },
                { id: 'all', label: 'All time' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={timeRange === item.id}
                className={`pill-button${timeRange === item.id ? ' is-selected' : ''}`}
                onClick={() => setTimeRange(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
          {onStartDrill !== undefined && weakPositiveKeys.length > 0 && (
            <button
              type="button"
              className="primary-button"
              onClick={() =>
                triggerDrill({
                  focusKeys: weakPositiveKeys.slice(0, 3).map((k) => k.key),
                  label: 'Weak keys drill',
                })
              }
            >
              Practice weak keys
            </button>
          )}
        </div>
      </div>

      {allCompletedForScope.length === 0 ? (
        <div className="chart-empty-state is-spaced">
          <p>
            No completed sessions yet. Finish one session or record your 3-sample
            baseline to unlock speed trends, keyboard heatmaps, and pilot
            progress tracking.
          </p>
          <div className="data-actions is-centered">
            {onStartPractice !== undefined && (
              <button
                type="button"
                className="primary-button"
                onClick={onStartPractice}
              >
                Start practice
              </button>
            )}
            {onOpenBaseline !== undefined && (
              <button
                type="button"
                className="quiet-button"
                onClick={onOpenBaseline}
              >
                Record baseline
              </button>
            )}
          </div>
        </div>
      ) : (
        <>
          <div className="ledger-strip" aria-label="Key benchmarks">
            <div>
              <span className="metric-label">Median speed</span>
              <strong>
                {kpis.medianWpm === null
                  ? '—'
                  : `${kpis.medianWpm.toFixed(1)} WPM`}
              </strong>
              <span className="metric-unit">Target {targetWpm} WPM</span>
            </div>
            <div>
              <span className="metric-label">Median accuracy</span>
              <strong>
                {kpis.medianAcc === null
                  ? '—'
                  : `${kpis.medianAcc.toFixed(1)}%`}
              </strong>
              <span className="metric-unit">Goal ≥96%</span>
            </div>
            <div>
              <span className="metric-label">Best speed</span>
              <strong>
                {kpis.bestWpm === null
                  ? '—'
                  : `${kpis.bestWpm.toFixed(1)} WPM`}
              </strong>
              <span className="metric-unit">In selected range</span>
            </div>
            <div>
              <span className="metric-label">Practice volume</span>
              <strong>
                {kpis.sessions}{' '}
                {kpis.sessions === 1 ? 'session' : 'sessions'}
              </strong>
              <span className="metric-unit">
                {formatDurationCompact(kpis.activeMs)} ·{' '}
                {kpis.units.toLocaleString()} chars
              </span>
            </div>
          </div>

          {rankedKeys.length === 0 && highestKeyAttempts > 0 && (
            <div className="pace-notice" role="status">
              <span>
                Building baseline: top key is at {highestKeyAttempts}/
                {DEFAULTS.keyAttemptsGate} attempts. Keep typing to unlock weak-key
                ranking.
              </span>
            </div>
          )}

          <nav className="stats-tabs" aria-label="Statistics sections">
            {(
              [
                { id: 'overview', label: 'Overview' },
                { id: 'keyboard', label: 'Keyboard & keys' },
                { id: 'errors', label: 'Errors' },
                { id: 'history', label: `History (${filteredSummaries.length})` },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                className={`stats-tab-button${tab === item.id ? ' is-active' : ''}`}
                aria-current={tab === item.id ? 'true' : undefined}
                onClick={() => setTab(item.id)}
              >
                {item.label}
              </button>
            ))}
          </nav>

          {tab === 'overview' && (
            <section className="stats-section" aria-label="Overview analytics">
              <SpeedAccuracyTrendChart
                sessions={filteredSummaries}
                targetWpm={targetWpm}
              />
              <div className="analytics-two-col">
                <WeakestKeysChart
                  rankedKeys={rankedKeys}
                  targetWpm={targetWpm}
                  onDrillKey={
                    onStartDrill !== undefined
                      ? (key) =>
                          triggerDrill({
                            focusKeys: [key],
                            label: `Drill "${formatKeyChar(key)}"`,
                          })
                      : undefined
                  }
                />
                {planBundle !== null ? (
                  <CoachDecisionLogCard narrative={planBundle.narrative} />
                ) : (
                  <FingerBreakdownChart keys={profileStats.keys} />
                )}
              </div>

              {pilotEvaluation !== null && activeProfile !== undefined && (
                <section
                  className="pilot-eval-card"
                  aria-label="Baseline and pilot evaluation"
                >
                  <div className="pilot-eval-header">
                    <div>
                      <h2>Baseline &amp; pilot evaluation</h2>
                      <p className="summary-note">
                        Compares rolling 7-session median against your{' '}
                        {activeProfile.label} baseline (target +
                        {pilotEvaluation.targetWpmGainRange[0]}–
                        {pilotEvaluation.targetWpmGainRange[1]} WPM at ≥
                        {Math.round(pilotEvaluation.targetAccuracy * 100)}%
                        first-pass accuracy).
                      </p>
                    </div>
                    <div className="pilot-eval-actions">
                      <span
                        className={`pilot-status-text is-${pilotEvaluation.status}`}
                      >
                        {pilotEvaluation.statusLabel}
                      </span>
                      {onOpenBaseline !== undefined && (
                        <button
                          type="button"
                          className="quiet-button"
                          onClick={onOpenBaseline}
                        >
                          {pilotEvaluation.baseline === null
                            ? 'Record baseline'
                            : 'Retake baseline'}
                        </button>
                      )}
                    </div>
                  </div>

                  {pilotEvaluation.baseline === null ? (
                    <p className="summary-note">
                      No baseline recorded for {activeProfile.label} yet.
                      Completed {pilotEvaluation.completedSessions}/
                      {pilotEvaluation.minSessionsRequired} sessions.
                    </p>
                  ) : (
                    <>
                      <div className="pilot-eval-grid">
                        <div className="pilot-eval-cell">
                          <span className="metric-label">
                            Rolling vs baseline WPM
                          </span>
                          <strong>
                            {pilotEvaluation.rollingWpm !== null
                              ? `${pilotEvaluation.rollingWpm.toFixed(1)} WPM`
                              : '—'}
                          </strong>
                          <span className="pilot-eval-sub">
                            Baseline {pilotEvaluation.baseline.netWPM.toFixed(1)}{' '}
                            WPM
                            {pilotEvaluation.wpmDelta !== null
                              ? ` · ${pilotEvaluation.wpmDelta >= 0 ? '+' : ''}${pilotEvaluation.wpmDelta.toFixed(1)} WPM`
                              : ''}
                          </span>
                        </div>
                        <div className="pilot-eval-cell">
                          <span className="metric-label">
                            Rolling first-pass accuracy
                          </span>
                          <strong>
                            {pilotEvaluation.rollingAccuracy !== null
                              ? `${(pilotEvaluation.rollingAccuracy * 100).toFixed(1)}%`
                              : '—'}
                          </strong>
                          <span className="pilot-eval-sub">
                            Baseline{' '}
                            {(
                              pilotEvaluation.baseline.firstPassAccuracy * 100
                            ).toFixed(1)}
                            % · Goal ≥
                            {Math.round(pilotEvaluation.targetAccuracy * 100)}%
                          </span>
                        </div>
                        <div className="pilot-eval-cell">
                          <span className="metric-label">
                            Secondary rhythm &amp; repairs
                          </span>
                          <strong>
                            {pilotEvaluation.p90IkiMs !== null
                              ? `p90 ${Math.round(pilotEvaluation.p90IkiMs)} ms`
                              : '—'}
                          </strong>
                          <span className="pilot-eval-sub">
                            {pilotEvaluation.medianRepairLatencyMs !== null
                              ? `Fix ${Math.round(pilotEvaluation.medianRepairLatencyMs)} ms`
                              : 'Fix —'}
                            {' · '}
                            {pilotEvaluation.weakKeyCount} weak{' '}
                            {pilotEvaluation.weakKeyCount === 1 ? 'key' : 'keys'}
                            {pilotEvaluation.errorRate !== null
                              ? ` · ${(pilotEvaluation.errorRate * 100).toFixed(2)}% err`
                              : ''}
                          </span>
                        </div>
                        <div className="pilot-eval-cell">
                          <span className="metric-label">
                            Evidence &amp; adherence
                          </span>
                          <strong>
                            {pilotEvaluation.completedSessions}/
                            {pilotEvaluation.minSessionsRequired} sessions
                          </strong>
                          <span className="pilot-eval-sub">
                            {pilotEvaluation.adherence !== null
                              ? `${Math.round(pilotEvaluation.adherence * 100)}% adherence (${pilotEvaluation.activeDays}/${pilotEvaluation.expectedDays} days)`
                              : 'Adherence pending'}
                          </span>
                        </div>
                      </div>

                      {pilotEvaluation.inconclusiveReasons.length > 0 && (
                        <p className="pilot-inconclusive-note" role="status">
                          <strong>Inconclusive evidence:</strong>{' '}
                          {pilotEvaluation.inconclusiveReasons.join(' ')}
                        </p>
                      )}
                      {pilotEvaluation.accuracyGuardrailActive && (
                        <p className="pilot-inconclusive-note" role="status">
                          Accuracy guardrail active — pace eased 10% after 3
                          consecutive sessions under 96% first-pass accuracy.
                        </p>
                      )}
                    </>
                  )}
                </section>
              )}
            </section>
          )}

          {tab === 'keyboard' && (
            <>
              <section
                className="stats-section"
                aria-label="Swiss keyboard heatmap"
              >
                <h2>Swiss keyboard heatmap</h2>
                <p className="summary-note">
                  Error rate per key across Base, Shift, and AltGr layers using
                  standard touch-typing finger zones. Keys score after{' '}
                  {DEFAULTS.keyAttemptsGate} attempts.
                </p>

                <div className="heatmap-toolbar">
                  <div className="heatmap-legend-bar" aria-label="Heatmap legend">
                    <span className="legend-item is-low">
                      On target (&lt;2%)
                    </span>
                    <span className="legend-item is-medium">Watch (2–5%)</span>
                    <span className="legend-item is-high">
                      Needs work (&ge;5%)
                    </span>
                    <span className="legend-item is-collecting">
                      Not enough data (&lt;{DEFAULTS.keyAttemptsGate})
                    </span>
                  </div>

                  <div
                    className="segmented-pills"
                    role="group"
                    aria-label="Keyboard layer"
                  >
                    {(
                      [
                        { id: 'base', label: 'Base' },
                        { id: 'shift', label: 'Shift' },
                        { id: 'altgr', label: 'AltGr' },
                      ] as const
                    ).map((layer) => (
                      <button
                        key={layer.id}
                        type="button"
                        aria-pressed={heatmapLayer === layer.id}
                        className={`pill-button${heatmapLayer === layer.id ? ' is-selected' : ''}`}
                        onClick={() => setHeatmapLayer(layer.id)}
                      >
                        {layer.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div
                  className="keyboard-heatmap"
                  role="group"
                  aria-label="Swiss German keyboard heatmap"
                >
                  {SWISS_ROWS.map((row, rowIndex) => (
                    <div
                      className="keyboard-row"
                      data-row-index={rowIndex}
                      key={rowIndex}
                    >
                      {row.map((code) => {
                        if (code === 'Enter') {
                          const enterStat = keyStatsByChar.get('\n')
                          const attempts = enterStat?.attempts ?? 0
                          const metGate = attempts >= DEFAULTS.keyAttemptsGate
                          const err = enterStat?.errorRate ?? 0
                          const tone = !metGate
                            ? 'collecting'
                            : err >= 0.05
                              ? 'high'
                              : err >= 0.02
                                ? 'medium'
                                : 'low'
                          return (
                            <button
                              type="button"
                              key="Enter"
                              className={`heatmap-key is-${tone}`}
                              onMouseEnter={() => setInspectedChar('\n')}
                              onFocus={() => setInspectedChar('\n')}
                              onClick={() => setInspectedChar('\n')}
                            >
                              <span className="heatmap-legend">↵</span>
                              <span className="heatmap-stat">
                                {metGate
                                  ? `${(err * 100).toFixed(1)}%`
                                  : `${attempts}/${DEFAULTS.keyAttemptsGate}`}
                              </span>
                            </button>
                          )
                        }

                        const layoutKey = LAYOUT_BY_CODE.get(code)
                        if (layoutKey === undefined) return null
                        const layerChar = layoutKey[heatmapLayer]
                        const char = layerChar ?? ''
                        const stat = char !== '' ? keyStatsByChar.get(char) : undefined
                        const attempts = stat?.attempts ?? 0
                        const metGate = attempts >= DEFAULTS.keyAttemptsGate
                        const errorRate = stat?.errorRate ?? 0
                        const tone =
                          char === '' || !metGate
                            ? 'collecting'
                            : errorRate >= 0.05
                              ? 'high'
                              : errorRate >= 0.02
                                ? 'medium'
                                : 'low'
                        const isHoming = code === 'KeyF' || code === 'KeyJ'
                        return (
                          <button
                            type="button"
                            key={code}
                            className={`heatmap-key is-${tone}${code === 'Space' ? ' is-space' : ''}${isHoming ? ' is-homing' : ''}`}
                            disabled={char === ''}
                            onMouseEnter={() => char !== '' && setInspectedChar(char)}
                            onFocus={() => char !== '' && setInspectedChar(char)}
                            onClick={() => char !== '' && setInspectedChar(char)}
                          >
                            <span className="heatmap-legend">
                              {char === ' '
                                ? 'Space'
                                : char === ''
                                  ? '·'
                                  : char}
                            </span>
                            <span className="heatmap-stat">
                              {char === ''
                                ? ''
                                : metGate
                                  ? `${(errorRate * 100).toFixed(1)}%`
                                  : `${attempts}/${DEFAULTS.keyAttemptsGate}`}
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  ))}
                </div>

                <div className="heatmap-readout-bar" aria-live="polite">
                  {inspectedChar !== null && inspectedRecipe !== null ? (
                    <>
                      <span>
                        <strong>{formatKeyChar(inspectedChar)}</strong> (
                        {inspectedRecipe.chord} · {inspectedRecipe.hand}{' '}
                        {inspectedRecipe.finger}) —{' '}
                        {inspectedStat === undefined
                          ? '0 attempts recorded'
                          : `${inspectedStat.attempts} attempts, ${
                              inspectedStat.attempts >= DEFAULTS.keyAttemptsGate
                                ? `${(inspectedStat.errorRate * 100).toFixed(1)}% errors`
                                : `${inspectedStat.attempts}/${DEFAULTS.keyAttemptsGate} needed to score`
                            }${
                              inspectedStat.medianTimeMs !== null &&
                              inspectedStat.timingSamples >=
                                DEFAULTS.timingSamplesGate
                                ? `, ${Math.round(inspectedStat.medianTimeMs)} ms median`
                                : ''
                            }`}
                      </span>
                      {onStartDrill !== undefined &&
                        inspectedChar !== '\n' &&
                        inspectedChar !== ' ' && (
                          <button
                            type="button"
                            className="inline-drill-btn"
                            onClick={() =>
                              triggerDrill({
                                focusKeys: [inspectedChar],
                                label: `Drill "${formatKeyChar(inspectedChar)}"`,
                              })
                            }
                          >
                            Drill &ldquo;{formatKeyChar(inspectedChar)}&rdquo;
                          </button>
                        )}
                    </>
                  ) : (
                    <span>
                      Select or hover any keycap to inspect its chord, finger
                      zone, speed, and error rate.
                    </span>
                  )}
                </div>
              </section>

              <section className="stats-section" aria-label="Finger accuracy">
                <FingerBreakdownChart keys={profileStats.keys} />
              </section>

              <section
                className="stats-section"
                aria-label="Keys and letter pairs"
              >
                <div className="table-controls">
                  <div
                    className="segmented-pills"
                    role="group"
                    aria-label="Table filter"
                  >
                    {(
                      [
                        { id: 'all', label: `All (${profileStats.keys.length} keys)` },
                        { id: 'weak', label: 'Needs work' },
                        { id: 'collecting', label: 'Building data' },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        aria-pressed={tableFilter === f.id}
                        className={`pill-button${tableFilter === f.id ? ' is-selected' : ''}`}
                        onClick={() => setTableFilter(f.id)}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                  <input
                    type="search"
                    className="table-search-input"
                    placeholder="Filter key or pair…"
                    aria-label="Filter keys and letter pairs"
                    value={tableSearch}
                    onChange={(e) => setTableSearch(e.currentTarget.value)}
                  />
                </div>

                <div className="stats-tables-grid">
                  <div>
                    <h2>Keys ({visibleKeys.length})</h2>
                    {visibleKeys.length === 0 ? (
                      <p className="summary-empty">No matching keys.</p>
                    ) : (
                      <div className="stats-table-wrap">
                        <table className="stats-table">
                          <thead>
                            <tr>
                              <th>Key</th>
                              <th>Attempts</th>
                              <th>Median</th>
                              <th>Errors</th>
                              <th />
                            </tr>
                          </thead>
                          <tbody>
                            {visibleKeys.map((keyStat) => {
                              const belowAttempts =
                                keyStat.attempts < DEFAULTS.keyAttemptsGate
                              const belowTiming =
                                keyStat.timingSamples <
                                DEFAULTS.timingSamplesGate
                              return (
                                <tr key={keyStat.key}>
                                  <td>
                                    <code>{formatKeyChar(keyStat.key)}</code>
                                  </td>
                                  <td>{keyStat.attempts}</td>
                                  <td>
                                    {keyStat.medianTimeMs === null || belowTiming
                                      ? `${keyStat.timingSamples}/${DEFAULTS.timingSamplesGate}`
                                      : `${Math.round(keyStat.medianTimeMs)} ms`}
                                  </td>
                                  <td>
                                    {belowAttempts
                                      ? `${keyStat.attempts}/${DEFAULTS.keyAttemptsGate} needed`
                                      : `${(keyStat.errorRate * 100).toFixed(1)}%`}
                                  </td>
                                  <td>
                                    {onStartDrill !== undefined &&
                                      keyStat.key !== ' ' &&
                                      keyStat.key !== '\n' && (
                                        <button
                                          type="button"
                                          className="inline-drill-btn"
                                          onClick={() =>
                                            triggerDrill({
                                              focusKeys: [keyStat.key],
                                              label: `Drill "${formatKeyChar(keyStat.key)}"`,
                                            })
                                          }
                                        >
                                          Drill
                                        </button>
                                      )}
                                  </td>
                                </tr>
                              )
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  <div>
                    <h2>Letter pairs ({visibleBigrams.length})</h2>
                    {visibleBigrams.length === 0 ? (
                      <p className="summary-empty">No matching letter pairs.</p>
                    ) : (
                      <div className="stats-table-wrap">
                        <table className="stats-table">
                          <thead>
                            <tr>
                              <th>Pair</th>
                              <th>Motion</th>
                              <th>Attempts</th>
                              <th>Median</th>
                              <th>Errors</th>
                            </tr>
                          </thead>
                          <tbody>
                            {visibleBigrams.map((bigramStat) => {
                              const belowAttempts =
                                bigramStat.attempts <
                                DEFAULTS.bigramAttemptsGate
                              const chars = Array.from(bigramStat.bigram)
                              const bio = describeTransition(
                                chars[0] ?? '',
                                chars[1] ?? '',
                              )
                              return (
                                <tr key={bigramStat.bigram}>
                                  <td>
                                    <code>
                                      {bigramStat.bigram
                                        .replace(/ /g, '␣')
                                        .replace(/\n/g, '↵')}
                                    </code>
                                  </td>
                                  <td>{bio.label}</td>
                                  <td>{bigramStat.attempts}</td>
                                  <td>
                                    {bigramStat.medianTimeMs === null
                                      ? '—'
                                      : `${Math.round(bigramStat.medianTimeMs)} ms`}
                                  </td>
                                  <td>
                                    {belowAttempts
                                      ? `${bigramStat.attempts}/${DEFAULTS.bigramAttemptsGate} needed`
                                      : `${(bigramStat.errorRate * 100).toFixed(1)}%`}
                                  </td>
                                </tr>
                              )
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              </section>
            </>
          )}

          {tab === 'errors' && (
            <section className="stats-section" aria-label="Error analytics">
              <div className="analytics-two-col">
                <ErrorBreakdownCard breakdown={errorBreakdown} />
                <SparseConfusionMatrixCard
                  matrix={confusionMatrix}
                  onDrillKeys={
                    onStartDrill !== undefined
                      ? (keys) =>
                          triggerDrill({
                            focusKeys: keys,
                            label: 'Mix-up drill',
                          })
                      : undefined
                  }
                />
              </div>
            </section>
          )}

          {tab === 'history' && (
            <section className="stats-section" aria-label="Session history">
              <h2>Recent sessions</h2>
              {filteredSummaries.length === 0 ? (
                <p className="summary-empty">
                  No sessions in this time range.
                </p>
              ) : (
                <div className="stats-table-wrap">
                  <table className="stats-table">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Profile</th>
                        <th>Net speed</th>
                        <th>Accuracy</th>
                        <th>Errors</th>
                        <th>Active time</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[...filteredSummaries]
                        .reverse()
                        .slice(0, 60)
                        .map((summary) => (
                          <tr key={summary.id}>
                            <td>{formatDateShort(summary.startedAtEpoch)}</td>
                            <td>
                              {profileMap.get(summary.profileId)?.label ??
                                summary.profileId}
                            </td>
                            <td>{summary.metrics.netWPM.toFixed(1)} WPM</td>
                            <td>
                              {(
                                summary.metrics.firstPassAccuracy * 100
                              ).toFixed(1)}
                              %
                            </td>
                            <td>{summary.metrics.errors}</td>
                            <td>{formatDurationCompact(summary.activeMs)}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}
        </>
      )}
    </section>
  )
}

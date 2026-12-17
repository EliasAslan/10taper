import { useEffect, useRef, useState } from 'react'
import {
  applyInput,
  baselineSampleForProfile,
  buildBaselineRecord,
  computeSessionMetrics,
  createSession,
  deadKeyLegendForCode,
  describeKeystroke,
  detectSwissLayoutMismatch,
  finishSession,
  hashString,
  layerLabel,
  type BaselineRecord,
  type InputEvent,
  type Layer,
  type SessionState,
  type SessionSummary,
  type SwissLayoutMismatch,
} from '../../engine'
import { createAdapter, type InputAdapter } from '../../input/adapter'
import { SelectField } from '../../ui/SelectField'
import {
  playBackspaceClick,
  playDeadKeyLatch,
  playKeyClick,
  playReturnBell,
  playSpaceClick,
  playTabClick,
} from '../practice/sound'

export type OnboardingStep = 'demo' | 'symbols' | 'baseline'

export interface OnboardingScreenProps {
  initialStep?: OnboardingStep
  initialProfileId?: string
  baselines?: Readonly<Record<string, BaselineRecord>>
  soundEnabled?: boolean
  onSaveBaseline?: (record: BaselineRecord) => Promise<void>
  onComplete: () => void
  onBackToPractice: () => void
}

const REQUIRED_SWISS_SYMBOLS = [
  '[',
  ']',
  '{',
  '}',
  '@',
  '\\',
  '|',
  '^',
  '`',
  '~',
  '´',
  '¨',
] as const

const REQUIRED_SET = new Set<string>(REQUIRED_SWISS_SYMBOLS)
const DEMO_TARGET = 'steady flow'

const CODE_BASELINE_PROFILES = [
  { id: 'code-java', label: 'Java' },
  { id: 'code-js', label: 'JavaScript' },
  { id: 'code-ts', label: 'TypeScript' },
  { id: 'code-html-css', label: 'HTML/CSS' },
] as const

type BaselineSlot = 'natural-de' | 'natural-en' | 'code'

interface CapturedLogItem {
  char: string
  code: string
  layer: Layer
  fromDeadKey: boolean
}

function summarizeBaselineState(
  profileId: string,
  state: SessionState,
  now: number,
): SessionSummary {
  const target = state.target.join('')
  return finishSession(state, {
    id: `baseline-${profileId}-${now}`,
    profileId,
    kind: profileId.startsWith('code') ? 'code' : 'natural',
    contentId: profileId,
    contentVersion: 'baseline-v1',
    exerciseHash: hashString(target),
    seed: 1,
    startedAtEpoch: now,
  })
}

export function OnboardingScreen({
  initialStep = 'demo',
  initialProfileId,
  baselines = {},
  soundEnabled = false,
  onSaveBaseline,
  onComplete,
  onBackToPractice,
}: OnboardingScreenProps) {
  const [step, setStep] = useState<OnboardingStep>(initialStep)
  const [captured, setCaptured] = useState<string[]>([])
  const [lastEvent, setLastEvent] = useState<CapturedLogItem | null>(null)
  const [layoutWarning, setLayoutWarning] =
    useState<SwissLayoutMismatch | null>(null)
  const [pendingAccent, setPendingAccent] = useState<string | null>(null)
  const [active, setActive] = useState(false)

  // Step 1: insert-and-correct mini demo
  const [demoState, setDemoState] = useState<SessionState>(() =>
    createSession({ target: DEMO_TARGET }),
  )

  // Step 3: 3-sample baseline assessment (defaults to the user's active profile)
  const initialSlot: BaselineSlot =
    initialProfileId === 'natural-en'
      ? 'natural-en'
      : initialProfileId !== undefined && initialProfileId.startsWith('code-')
        ? 'code'
        : 'natural-de'
  const initialCodeId =
    initialProfileId !== undefined &&
    CODE_BASELINE_PROFILES.some((p) => p.id === initialProfileId)
      ? initialProfileId
      : 'code-ts'
  const initialTargetProfileId =
    initialSlot === 'code' ? initialCodeId : initialSlot

  const [baselineSlot, setBaselineSlot] = useState<BaselineSlot>(initialSlot)
  const [codeBaselineId, setCodeBaselineId] = useState<string>(initialCodeId)
  const activeBaselineProfileId =
    baselineSlot === 'code' ? codeBaselineId : baselineSlot
  const activeBaselineSample = baselineSampleForProfile(activeBaselineProfileId)

  const [baselineState, setBaselineState] = useState<SessionState>(() =>
    createSession({
      target:
        baselineSampleForProfile(initialTargetProfileId)?.target ?? DEMO_TARGET,
    }),
  )
  const [baselineSaveNote, setBaselineSaveNote] = useState<string | null>(null)
  const [localBaselines, setLocalBaselines] = useState<
    Record<string, BaselineRecord>
  >(() => ({ ...baselines }))

  const stepRef = useRef<OnboardingStep>(step)
  const soundEnabledRef = useRef(soundEnabled)
  const baselineMetaRef = useRef<{ profileId: string; sampleId: string }>({
    profileId: activeBaselineProfileId,
    sampleId:
      activeBaselineSample?.id ?? `baseline-${initialTargetProfileId}-v1`,
  })
  const onSaveBaselineRef = useRef(onSaveBaseline)
  const onBackToPracticeRef = useRef(onBackToPractice)
  const savedCompletionKeyRef = useRef<string | null>(null)
  const adapterRef = useRef<InputAdapter | null>(null)

  useEffect(() => {
    stepRef.current = step
  }, [step])

  useEffect(() => {
    soundEnabledRef.current = soundEnabled
  }, [soundEnabled])

  useEffect(() => {
    onSaveBaselineRef.current = onSaveBaseline
  }, [onSaveBaseline])

  useEffect(() => {
    onBackToPracticeRef.current = onBackToPractice
  }, [onBackToPractice])

  useEffect(() => {
    if (baselineState.phase !== 'finished') return
    const { profileId, sampleId } = baselineMetaRef.current
    const completionKey = `${profileId}:${baselineState.events.length}:${baselineState.lastEventAt ?? 0}`
    if (savedCompletionKeyRef.current === completionKey) return
    savedCompletionKeyRef.current = completionKey
    const now = Date.now()
    const summary = summarizeBaselineState(profileId, baselineState, now)
    const record = buildBaselineRecord({
      profileId,
      sampleId,
      summary,
      recordedAt: now,
    })
    setLocalBaselines((current) => ({
      ...current,
      [profileId]: record,
    }))
    setBaselineSaveNote('Saved locally as baseline')
    void onSaveBaselineRef.current?.(record)
  }, [baselineState])

  const resetBaselineFor = (profileId: string): void => {
    const sample = baselineSampleForProfile(profileId)
    baselineMetaRef.current = {
      profileId,
      sampleId: sample?.id ?? `baseline-${profileId}-v1`,
    }
    savedCompletionKeyRef.current = null
    setBaselineSaveNote(null)
    setBaselineState(
      createSession({ target: sample?.target ?? DEMO_TARGET }),
    )
  }

  useEffect(() => {
    const adapter = createAdapter({
      ariaLabel: 'Keyboard check and baseline assessment input',
      onEscape: () => onBackToPracticeRef.current(),
      onTab: (t: number) => {
        if (stepRef.current !== 'baseline') return false
        if (!baselineMetaRef.current.profileId.startsWith('code-')) return false
        let handled = false
        setBaselineState((prev) => {
          if (prev.phase !== 'ready') return prev
          const target = prev.target
          const pos = prev.position
          if (target[pos] !== ' ') return prev
          let lineStart = pos
          while (lineStart > 0 && target[lineStart - 1] !== '\n') {
            lineStart -= 1
          }
          for (let i = lineStart; i < pos; i += 1) {
            if (target[i] !== ' ') return prev
          }
          let spaces = 0
          while (pos + spaces < target.length && target[pos + spaces] === ' ') {
            spaces += 1
          }
          if (spaces === 0) return prev
          handled = true
          let next = prev
          for (let i = 0; i < spaces; i += 1) {
            next = applyInput(next, {
              kind: 'insert',
              t,
              code: 'Tab',
              key: ' ',
              char: ' ',
              layer: 'base',
              repeat: false,
              composition: false,
              fromDeadKey: false,
              synthetic: true,
            })
          }
          return next
        })
        if (handled && soundEnabledRef.current) playTabClick()
        return handled
      },
      onEvent: (event: InputEvent) => {
        if (event.kind === 'focus') {
          setActive(true)
          return
        }
        if (event.kind === 'blur') {
          setActive(false)
          setPendingAccent(null)
          return
        }

        if (stepRef.current === 'demo') {
          setDemoState((prev) => {
            if (prev.phase === 'finished') return prev
            return applyInput(prev, event)
          })
        } else if (stepRef.current === 'baseline') {
          setBaselineState((prev) => {
            if (prev.phase === 'finished') return prev
            return applyInput(prev, event)
          })
        }

        if (event.kind === 'deadKey') {
          if (soundEnabledRef.current) playDeadKeyLatch()
          setPendingAccent(deadKeyLegendForCode(event.code))
          return
        }
        if (event.kind === 'backspace') {
          if (soundEnabledRef.current) playBackspaceClick()
          setPendingAccent(null)
          return
        }
        if (event.kind === 'insert') {
          if (soundEnabledRef.current) {
            if (event.char === '\n') {
              playReturnBell()
            } else if (event.char === ' ') {
              playSpaceClick()
            } else {
              playKeyClick({ layer: event.layer })
            }
          }
          setPendingAccent(null)
          setLastEvent({
            char: event.char,
            code: event.code,
            layer: event.layer,
            fromDeadKey: event.fromDeadKey,
          })
          const mismatch = detectSwissLayoutMismatch({
            code: event.code,
            char: event.char,
            layer: event.layer,
            fromDeadKey: event.fromDeadKey,
          })
          if (mismatch !== null) {
            setLayoutWarning(mismatch)
          } else if (
            (event.code === 'KeyY' && (event.char === 'z' || event.char === 'Z')) ||
            (event.code === 'KeyZ' && (event.char === 'y' || event.char === 'Y')) ||
            event.code === 'BracketLeft' ||
            event.code === 'Semicolon' ||
            event.code === 'Quote'
          ) {
            setLayoutWarning(null)
          }

          if (REQUIRED_SET.has(event.char)) {
            setCaptured((previous) =>
              previous.includes(event.char)
                ? previous
                : [...previous, event.char],
            )
          }
        }
      },
    })

    adapter.start()
    adapterRef.current = adapter
    if (stepRef.current === 'baseline') {
      adapter.element.focus()
    }
    return () => {
      adapter.stop()
      adapterRef.current = null
    }
  }, [])

  const matchedCount = captured.length
  const demoComplete = demoState.phase === 'finished'
  const mergedBaselines = { ...baselines, ...localBaselines }
  const activeRecordedBaseline = mergedBaselines[activeBaselineProfileId] ?? null
  const baselineComplete = baselineState.phase === 'finished'
  const baselineMetrics = computeSessionMetrics(baselineState)
  const baselineProgress =
    baselineState.target.length > 0
      ? Math.min(1, baselineState.position / baselineState.target.length)
      : 0
  const baselineAttempted = baselineState.firstAttempts.filter(
    (a) => a !== 'unset',
  ).length
  const baselineLiveAcc =
    baselineAttempted > 0
      ? (baselineMetrics.firstAttemptCorrect / baselineAttempted) * 100
      : null
  const baselineWrongChar =
    baselineState.phase === 'error'
      ? baselineState.buffer[baselineState.position - 1]
      : undefined
  const baselineExpectedChar =
    baselineState.phase === 'error'
      ? baselineState.target[baselineState.position - 1]
      : undefined
  const recordedBaselineCount = [
    mergedBaselines['natural-de'],
    mergedBaselines['natural-en'],
    mergedBaselines[codeBaselineId] ??
      CODE_BASELINE_PROFILES.map((p) => mergedBaselines[p.id]).find(Boolean),
  ].filter(Boolean).length

  return (
    <section className="onboarding-screen" aria-labelledby="onboarding-title">
      <div className="screen-header">
        <div>
          <h1 id="onboarding-title">Keyboard check &amp; baseline</h1>
          <p className="screen-subtitle">
            Confirm insert-and-correct, verify Swiss German symbols, and record
            short baseline samples for honest progress tracking.
          </p>
        </div>
        <div className="segmented-pills" role="group" aria-label="Check step">
          <button
            type="button"
            className={`pill-button${step === 'demo' ? ' is-selected' : ''}`}
            onClick={() => {
              setStep('demo')
              adapterRef.current?.element.focus()
            }}
          >
            1. Backspace rule
          </button>
          <button
            type="button"
            className={`pill-button${step === 'symbols' ? ' is-selected' : ''}`}
            onClick={() => {
              setStep('symbols')
              adapterRef.current?.element.focus()
            }}
          >
            2. Swiss symbols ({matchedCount}/{REQUIRED_SWISS_SYMBOLS.length})
          </button>
          <button
            type="button"
            className={`pill-button${step === 'baseline' ? ' is-selected' : ''}`}
            onClick={() => {
              setStep('baseline')
              adapterRef.current?.element.focus()
            }}
          >
            3. Baseline ({recordedBaselineCount}/3)
          </button>
        </div>
      </div>

      {layoutWarning !== null && (
        <div className="notice error-notice layout-mismatch-notice" role="alert">
          <div>
            <strong>OS keyboard layout mismatch detected</strong>{' '}
            <span>{layoutWarning.message}</span>
          </div>
          <button
            type="button"
            className="quiet-button"
            onClick={() => setLayoutWarning(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      {step === 'demo' && (
        <div className="calibration-card">
          <h2>Try insert and correct</h2>
          <p className="summary-note">
            Type the two words below. Try pressing one wrong letter on purpose,
            then press <kbd className="keycap keycap-inline">⌫</kbd> Backspace
            to fix it.
          </p>

          <button
            type="button"
            className={`calibration-textarea${active ? ' is-listening' : ''}`}
            onClick={() => adapterRef.current?.element.focus()}
          >
            <span className="calibration-demo-phrase">
              {demoState.target.map((ch, idx) => {
                const isWrong =
                  demoState.phase === 'error' && idx === demoState.position - 1
                const isTyped = idx < demoState.position && !isWrong
                const actual = demoState.buffer[idx]
                return (
                  <span
                    key={idx}
                    className={`practice-character${isTyped ? ' is-typed' : ''}${isWrong ? ' is-wrong' : ''}`}
                  >
                    {isWrong && actual !== undefined
                      ? actual === ' '
                        ? '·'
                        : actual
                      : ch}
                  </span>
                )
              })}
            </span>
          </button>

          <p className="summary-note" role="status" aria-live="polite">
            {demoComplete
              ? 'Matched cleanly. Next, verify your Swiss symbols or record a baseline.'
              : demoState.phase === 'error'
                ? 'Locked on typo — press Backspace to clear it and continue.'
                : active
                  ? 'Listening — type "steady flow" above…'
                  : 'Select the box above to focus keyboard input.'}
          </p>

          <div className="data-actions">
            <button
              type="button"
              className="primary-button"
              onClick={() => {
                setStep('symbols')
                adapterRef.current?.element.focus()
              }}
            >
              Next: Swiss symbols
            </button>
            <button
              type="button"
              className="quiet-button"
              onClick={() => {
                setDemoState(createSession({ target: DEMO_TARGET }))
                adapterRef.current?.element.focus()
              }}
            >
              Reset phrase
            </button>
            <button
              type="button"
              className="quiet-button"
              onClick={onComplete}
            >
              Skip to practice
            </button>
          </div>
        </div>
      )}

      {step === 'symbols' && (
        <div className="calibration-card">
          <h2>
            Swiss German symbols ({matchedCount} of{' '}
            {REQUIRED_SWISS_SYMBOLS.length})
          </h2>
          <p className="summary-note">
            Type each symbol to verify AltGr chords, accent keys, and Swiss
            German (<code>00000807</code>) mapping in this browser.
          </p>

          <ul className="calibration-keycap-grid">
            {REQUIRED_SWISS_SYMBOLS.map((symbol) => {
              const ok = captured.includes(symbol)
              const recipe = describeKeystroke(symbol)
              return (
                <li
                  key={symbol}
                  className={`calibration-keycap-item${ok ? ' is-verified' : ''}`}
                >
                  <div className="calibration-keycap-top">
                    <code>{symbol}</code>
                    <span className="calibration-keycap-status">
                      {ok ? 'Verified' : 'Pending'}
                    </span>
                  </div>
                  {recipe !== null && (
                    <span className="calibration-chord-recipe">
                      {recipe.chord}
                    </span>
                  )}
                </li>
              )
            })}
          </ul>

          <button
            type="button"
            className={`calibration-textarea${active ? ' is-listening' : ''}`}
            onClick={() => adapterRef.current?.element.focus()}
            aria-describedby="calibration-telemetry"
          >
            {active
              ? 'Listening — type the symbols above…'
              : 'Select here to test your keyboard'}
          </button>

          <div
            className="calibration-telemetry-strip"
            id="calibration-telemetry"
            role="status"
            aria-live="polite"
          >
            <div className="calibration-telemetry-cell">
              <span>Status / Glyph</span>
              <strong>
                {pendingAccent !== null
                  ? `Accent pending (${pendingAccent}) — press Space`
                  : lastEvent !== null
                    ? lastEvent.char === '\n'
                      ? '↵'
                      : lastEvent.char === ' '
                        ? 'Space'
                        : `"${lastEvent.char}"`
                    : 'Type any key…'}
              </strong>
            </div>
            <div className="calibration-telemetry-cell">
              <span>Physical key</span>
              <strong>{lastEvent?.code ?? '—'}</strong>
            </div>
            <div className="calibration-telemetry-cell">
              <span>Layer</span>
              <strong>
                {lastEvent !== null
                  ? `${layerLabel(lastEvent.layer)}${lastEvent.fromDeadKey ? ' (flushed)' : ''}`
                  : '—'}
              </strong>
            </div>
          </div>

          <div className="data-actions">
            <button
              className="primary-button"
              type="button"
              onClick={() => {
                setStep('baseline')
                adapterRef.current?.element.focus()
              }}
            >
              Next: Baseline samples
            </button>
            <button
              className="quiet-button"
              type="button"
              onClick={() => {
                setCaptured([])
                setLastEvent(null)
                setPendingAccent(null)
                setLayoutWarning(null)
                adapterRef.current?.element.focus()
              }}
            >
              Reset check
            </button>
            <button
              className="quiet-button"
              type="button"
              onClick={onComplete}
            >
              Start practicing
            </button>
          </div>
        </div>
      )}

      {step === 'baseline' && activeBaselineSample !== null && (
        <div className="calibration-card">
          <div className="baseline-header-row">
            <div>
              <h2>Baseline assessment (3 short samples)</h2>
              <p className="summary-note">
                Record a calm, unhurried baseline in German, English, and
                optionally code. Statistics compares your rolling 7-session
                median against these snapshots.
              </p>
            </div>
            <div className="baseline-slot-controls">
              <div
                className="segmented-pills"
                role="group"
                aria-label="Baseline sample language"
              >
                {(
                  [
                    { id: 'natural-de', label: '1. Deutsch' },
                    { id: 'natural-en', label: '2. English' },
                    { id: 'code', label: '3. Code (optional)' },
                  ] as const
                ).map((item) => {
                  const slotRecorded =
                    item.id === 'code'
                      ? mergedBaselines[codeBaselineId] !== undefined
                      : mergedBaselines[item.id] !== undefined
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className={`pill-button${baselineSlot === item.id ? ' is-selected' : ''}`}
                      onClick={() => {
                        setBaselineSlot(item.id)
                        const nextProfile =
                          item.id === 'code' ? codeBaselineId : item.id
                        resetBaselineFor(nextProfile)
                        adapterRef.current?.element.focus()
                      }}
                    >
                      {item.label}
                      {slotRecorded ? ' · saved' : ''}
                    </button>
                  )
                })}
              </div>
              {baselineSlot === 'code' && (
                <SelectField
                  variant="compact"
                  aria-label="Code baseline language"
                  value={codeBaselineId}
                  options={CODE_BASELINE_PROFILES.map((item) => ({
                    value: item.id,
                    label: item.label,
                  }))}
                  onChange={(event) => {
                    const nextId = event.currentTarget.value
                    setCodeBaselineId(nextId)
                    resetBaselineFor(nextId)
                    adapterRef.current?.element.focus()
                  }}
                />
              )}
            </div>
          </div>

          <div className="baseline-live-bar" aria-label="Baseline progress">
            <div className="baseline-live-metrics">
              <span>
                <strong>
                  {baselineState.startedAt === null
                    ? '—'
                    : `${baselineMetrics.netWPM.toFixed(1)} WPM`}
                </strong>{' '}
                pace
              </span>
              <span>
                <strong>
                  {baselineLiveAcc === null
                    ? '—'
                    : `${baselineLiveAcc.toFixed(1)}%`}
                </strong>{' '}
                accuracy
              </span>
              <span>
                <strong>{baselineMetrics.errors}</strong>{' '}
                {baselineMetrics.errors === 1 ? 'error' : 'errors'}
              </span>
              <span className="baseline-char-count">
                {baselineState.position} / {baselineState.target.length}
              </span>
            </div>
            <div
              className={`progress-track${baselineState.phase === 'error' ? ' has-error' : ''}`}
              role="progressbar"
              aria-label="Baseline sample progress"
              aria-valuemin={0}
              aria-valuemax={baselineState.target.length}
              aria-valuenow={baselineState.position}
            >
              <span style={{ transform: `scaleX(${baselineProgress})` }} />
            </div>
          </div>

          <button
            type="button"
            className={`baseline-typing-surface${active ? ' is-listening' : ''}${activeBaselineSample.kind === 'code' ? ' is-code' : ''}`}
            onClick={() => adapterRef.current?.element.focus()}
          >
            {baselineState.target.map((ch, idx) => {
              const isWrong =
                baselineState.phase === 'error' &&
                idx === baselineState.position - 1
              const isCurrent =
                baselineState.phase !== 'finished' &&
                idx === baselineState.position
              const isTyped = idx < baselineState.position && !isWrong
              const actual = baselineState.buffer[idx]
              const display =
                isWrong && actual !== undefined
                  ? actual === ' '
                    ? '·'
                    : actual === '\n'
                      ? '↵\n'
                      : actual
                  : ch === '\n'
                    ? '↵\n'
                    : ch
              return (
                <span
                  key={idx}
                  className={`practice-character${isTyped ? ' is-typed' : ''}${isWrong ? ' is-wrong' : ''}${isCurrent ? ' is-current' : ''}`}
                >
                  {display}
                </span>
              )
            })}
          </button>

          <div className="baseline-status-row" role="status" aria-live="polite">
            <span className="error-live-detail">
              {baselineComplete ? (
                baselineSaveNote ?? 'Baseline sample complete'
              ) : baselineState.phase === 'error' &&
                baselineWrongChar !== undefined &&
                baselineExpectedChar !== undefined ? (
                <>
                  Typed{' '}
                  <kbd className="keycap keycap-inline">
                    {baselineWrongChar === ' '
                      ? 'Space'
                      : baselineWrongChar === '\n'
                        ? '↵'
                        : baselineWrongChar}
                  </kbd>{' '}
                  · Expected{' '}
                  <kbd className="keycap keycap-inline">
                    {baselineExpectedChar === ' '
                      ? 'Space'
                      : baselineExpectedChar === '\n'
                        ? '↵'
                        : baselineExpectedChar}
                  </kbd>{' '}
                  · <kbd className="keycap keycap-inline">⌫</kbd> Backspace
                </>
              ) : active ? (
                activeBaselineSample.kind === 'code' ? (
                  <>
                    Listening — type the code block (
                    <kbd className="keycap keycap-inline">Tab</kbd> indents)
                  </>
                ) : (
                  `Listening — type the ${activeBaselineSample.label} passage at a calm pace`
                )
              ) : (
                'Click the passage above to start typing'
              )}
            </span>
            {activeRecordedBaseline !== null && (
              <span className="baseline-recorded-meta">
                Saved: {activeRecordedBaseline.netWPM.toFixed(1)} WPM ·{' '}
                {(activeRecordedBaseline.firstPassAccuracy * 100).toFixed(1)}%
                accuracy
                {activeRecordedBaseline.p90IkiMs !== null
                  ? ` · p90 ${Math.round(activeRecordedBaseline.p90IkiMs)} ms`
                  : ''}
              </span>
            )}
          </div>

          <div className="data-actions">
            {baselineComplete && baselineSlot === 'natural-de' ? (
              <button
                type="button"
                className="primary-button"
                onClick={() => {
                  setBaselineSlot('natural-en')
                  resetBaselineFor('natural-en')
                  adapterRef.current?.element.focus()
                }}
              >
                Next: English baseline
              </button>
            ) : baselineComplete && baselineSlot === 'natural-en' ? (
              <button
                type="button"
                className="primary-button"
                onClick={() => {
                  setBaselineSlot('code')
                  resetBaselineFor(codeBaselineId)
                  adapterRef.current?.element.focus()
                }}
              >
                Next: Code baseline (optional)
              </button>
            ) : (
              <button
                type="button"
                className="primary-button"
                onClick={onComplete}
              >
                Done — start practicing
              </button>
            )}
            <button
              type="button"
              className="quiet-button"
              onClick={() => {
                resetBaselineFor(activeBaselineProfileId)
                adapterRef.current?.element.focus()
              }}
            >
              Restart sample
            </button>
            <button
              type="button"
              className="quiet-button"
              onClick={onBackToPractice}
            >
              Back
            </button>
          </div>
        </div>
      )}
    </section>
  )
}

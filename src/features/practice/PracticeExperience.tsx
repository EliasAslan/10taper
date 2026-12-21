import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import gsap from 'gsap'
import {
  activeBlockIndexForPosition,
  applyInput,
  assessSessionFatigue,
  blockGoalSummary,
  buildBlockSchedule,
  buildBlockTransition,
  buildCoachNarrative,
  buildErrorReport,
  computeBlockActiveMs,
  computeBlockPerformance,
  computeLiveNetWpm,
  computeSessionMetrics,
  DEFAULT_PAUSE_THRESHOLD_MS,
  createSession,
  deriveLearningState,
  evaluatePaceProgression,
  describeKeystroke,
  finishSession,
  fingerFor,
  generateExercise,
  hashString,
  isAtSoftBlockTimeCap,
  planNextSession,
  planTargetedDrill,
  reduceStats,
  seedFromString,
  trimCappedBlockTail,
  type BaselineRecord,
  type BlockPerformance,
  type BlockScheduleEntry,
  type BlockTransitionSummary,
  type CoachNarrative,
  type Exercise,
  type InputEvent,
  type LearningHistoryEntry,
  type SessionPlan,
  type SessionState,
  type SessionStructure,
} from '../../engine'
import { createAdapter, type InputAdapter } from '../../input/adapter'
import { getPack } from '../../content/builtin'
import {
  clearActiveSessionDraft,
  defaultSettings,
  deleteStorage,
  loadActiveSessionDraft,
  openStorage,
  saveActiveSessionDraft,
  type ActiveSessionDraft,
  type AppSettings,
  type DatabaseSnapshot,
  type StorageAdapter,
} from '../../storage'
import {
  CompletionSummary,
  type TargetedDrillRequest,
} from './CompletionSummary'
import { CodeEditorSurface } from './CodeEditorSurface'
import { CoachDrawer } from './CoachDrawer'
import { ParagraphFlowSurface } from './ParagraphFlowSurface'
import { WordTapeSurface } from './WordTapeSurface'
import { MOTION_EASE, prefersReducedMotion } from '../../ui/motion'
import {
  playBackspaceClick,
  playCompletionChime,
  playDeadKeyLatch,
  playErrorTone,
  playKeyClick,
  playReturnBell,
  playSoundPreview,
  playSpaceClick,
  playTabClick,
  setSoundSettings,
  unlockAudio,
} from './sound'
import { StatsScreen } from '../stats/StatsScreen'
import { SettingsScreen } from '../settings/SettingsScreen'
import {
  OnboardingScreen,
  type OnboardingStep,
} from '../onboarding/OnboardingScreen'
import { SelectField } from '../../ui/SelectField'

type AppView = 'practice' | 'stats' | 'settings' | 'onboarding'

type SaveStatus = 'pending' | 'saving' | 'saved' | 'failed'
type SessionMode = 'time' | 'words'
type SessionLength = '5' | '10' | '14' | '100' | '250' | '500'

interface PracticeRun {
  id: string
  exercise: Exercise
  plan: SessionPlan
  coachNarrative: CoachNarrative
  state: SessionState
  structure: SessionStructure
  schedule: BlockScheduleEntry[]
  completedBlocks: BlockPerformance[]
  blockTransition: BlockTransitionSummary | null
  separator: string
  drillLabel?: string
  startedAtEpoch: number | null
  saveStatus: SaveStatus
  saveError: string | null
}

const FLOW_RADIUS = 2
const FLOW_WORD_GAP = 1
const INACTIVITY_PAUSE_MS = DEFAULT_PAUSE_THRESHOLD_MS

function messageFrom(error: unknown): string {
  return error instanceof Error ? error.message : 'An unexpected error occurred.'
}

function formatTime(milliseconds: number): string {
  const totalSeconds = Math.floor(milliseconds / 1000)
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${minutes}:${String(seconds).padStart(2, '0')}`
}

function formatMetric(value: number, digits = 0): string {
  return Number.isFinite(value) ? value.toFixed(digits) : '0'
}

function currentAdaptiveTargetWpm(
  sessions: DatabaseSnapshot['sessions'],
  profileId: string,
  configuredTargetWpm: number,
): number {
  const latest = sessions
    .filter((session) => session.meta.profileId === profileId)
    .slice()
    .sort((a, b) => b.meta.startedAtEpoch - a.meta.startedAtEpoch)[0]
  const previousPlan = latest?.plan
  return previousPlan?.configuredTargetWpm === configuredTargetWpm
    ? previousPlan.targetWpm
    : configuredTargetWpm
}

function needsAccuracyGuardrail(
  summaries: readonly { profileId: string; completed: boolean; startedAtEpoch: number; metrics: { firstPassAccuracy: number } }[],
  profileId: string,
): boolean {
  const recent = summaries
    .filter((summary) => summary.profileId === profileId && summary.completed)
    .sort((a, b) => b.startedAtEpoch - a.startedAtEpoch)
    .slice(0, 3)
  return (
    recent.length === 3 &&
    recent.every((summary) => summary.metrics.firstPassAccuracy < 0.96)
  )
}

function includeBuiltinProfiles(settings: AppSettings): AppSettings {
  const builtins = defaultSettings().profiles
  const existing = new Set(settings.profiles.map((profile) => profile.id))
  const additions = builtins.filter((profile) => !existing.has(profile.id))
  return additions.length === 0
    ? settings
    : { ...settings, profiles: [...settings.profiles, ...additions] }
}

function createPracticeExercise(
  plan: SessionPlan,
  pack: NonNullable<ReturnType<typeof getPack>>,
  mode: SessionMode,
  length: SessionLength,
  excludeSnippetIds: readonly string[] = [],
): Exercise {
  const numericLength = Number(length)
  const unitBudget =
    mode === 'time'
      ? numericLength * plan.targetWpm * 5
      : numericLength * 8
  const generated = generateExercise(plan, pack, {
    unitBudget,
    recentWindow: pack.language === 'code' ? Number.MAX_SAFE_INTEGER : 8,
    excludeSnippetIds,
  })

  if (mode === 'time') return generated

  const words = generated.words.slice(0, numericLength)
  if (words.length !== numericLength) {
    throw new Error(
      `The content pack could not produce ${numericLength} words.`,
    )
  }
  const text = words.join(pack.separator)
  return {
    ...generated,
    text,
    units: Array.from(text),
    words,
    hash: hashString(`${pack.hash}|${generated.seed}|${text}`),
  }
}

function getWordRanges(
  text: string,
  words: string[],
): Array<{ text: string; start: number; end: number }> {
  const units = Array.from(text)
  let searchOffset = 0
  return words.map((word) => {
    const wordUnits = Array.from(word)
    let start = searchOffset
    while (
      start + wordUnits.length <= units.length &&
      units.slice(start, start + wordUnits.length).join('') !== word
    ) {
      start += 1
    }
    if (start + wordUnits.length > units.length) {
      throw new Error('Generated words do not match the exercise text.')
    }
    const range = { text: word, start, end: start + wordUnits.length }
    searchOffset = range.end
    return range
  })
}

function PracticeExperience() {
  const [storageReady, setStorageReady] = useState(false)
  const [storageError, setStorageError] = useState<string | null>(null)
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [practice, setPractice] = useState<PracticeRun | null>(null)
  const [paused, setPaused] = useState(false)
  const [autoPaused, setAutoPaused] = useState(false)
  const [clock, setClock] = useState(0)
  const [appError, setAppError] = useState<string | null>(null)
  const [sessionMode, setSessionMode] = useState<SessionMode>('time')
  const [sessionLength, setSessionLength] = useState<SessionLength>('14')
  const [structureOverride, setStructureOverride] =
    useState<SessionStructure | null>(null)
  const [minimal, setMinimal] = useState(false)
  const [coachOpen, setCoachOpen] = useState(false)
  const [flowRadius, setFlowRadius] = useState(FLOW_RADIUS)
  const [view, setView] = useState<AppView>('practice')
  const [onboardingStep, setOnboardingStep] = useState<OnboardingStep>('demo')
  const [srWordAnnouncement, setSrWordAnnouncement] = useState('')
  const [pendingConfirm, setPendingConfirm] = useState<{
    message: string
    confirmLabel: string
    onConfirm: () => void
  } | null>(null)
  const [snapshotData, setSnapshotData] = useState<DatabaseSnapshot | null>(null)
  const [recoveryDraft, setRecoveryDraft] = useState<ActiveSessionDraft | null>(
    () => loadActiveSessionDraft(),
  )
  const [nextPlan, setNextPlan] = useState<SessionPlan | null>(null)
  const [blockedPulse, setBlockedPulse] = useState(0)
  const exercise = practice?.exercise
  const wordRanges = useMemo(
    () =>
      exercise === undefined
        ? []
        : getWordRanges(exercise.text, exercise.words),
    [exercise],
  )
  const wordOffsets = useMemo(() => {
    const offsets: number[] = []
    let cursor = 0
    for (const word of wordRanges) {
      offsets.push(cursor)
      cursor += word.text.length + FLOW_WORD_GAP
    }
    return offsets
  }, [wordRanges])

  const storageRef = useRef<StorageAdapter | null>(null)
  const practiceRef = useRef<PracticeRun | null>(null)
  const adapterRef = useRef<InputAdapter | null>(null)
  const inactivityTimerRef = useRef<number | null>(null)
  const inactivityPausedRef = useRef(false)
  const saveInFlight = useRef(false)
  const practiceRequest = useRef(0)
  const draftEventsRef = useRef<InputEvent[]>([])
  const soundEnabledRef = useRef(false)
  const settingsRef = useRef<AppSettings | null>(null)
  const sessionModeRef = useRef<SessionMode>(sessionMode)
  const sessionLengthRef = useRef<SessionLength>(sessionLength)
  const welcomeRef = useRef<HTMLElement | null>(null)
  const pausePanelRef = useRef<HTMLDivElement | null>(null)
  const blockPanelRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    settingsRef.current = settings
  }, [settings])

  useEffect(() => {
    sessionModeRef.current = sessionMode
    sessionLengthRef.current = sessionLength
  }, [sessionLength, sessionMode])

  const updatePractice = (next: PracticeRun | null): void => {
    practiceRef.current = next
    setPractice(next)
  }

  const stopInput = (): void => {
    if (inactivityTimerRef.current !== null) {
      window.clearTimeout(inactivityTimerRef.current)
      inactivityTimerRef.current = null
    }
    inactivityPausedRef.current = false
    setAutoPaused(false)
    const adapter = adapterRef.current
    adapterRef.current = null
    if (adapter !== null) adapter.stop()
  }

  const focusTypingInput = (): void => {
    if (paused) {
      resumePractice()
      return
    }
    if (adapterRef.current === null) {
      startInput(true)
      return
    }
    adapterRef.current.element.focus()
  }

  const refreshSnapshot = async (storage: StorageAdapter): Promise<void> => {
    const loaded = await storage.loadSnapshot()
    setSnapshotData(loaded)
  }

  useEffect(() => {
    let disposed = false
    void openStorage()
      .then(async (storage) => {
        const savedSettings = await storage.getSettings()
        const loadedSettings = includeBuiltinProfiles(
          savedSettings ?? defaultSettings(),
        )
        if (
          savedSettings !== null &&
          loadedSettings.profiles.length !== savedSettings.profiles.length
        ) {
          await storage.saveSettings(loadedSettings)
        }
        const loadedSnapshot = await storage.loadSnapshot()
        if (disposed) {
          storage.close()
          return
        }
        storageRef.current = storage
        setSettings(loadedSettings)
        setSnapshotData(loadedSnapshot)
        setStorageReady(true)
      })
      .catch((error: unknown) => {
        if (!disposed) {
          setStorageError(
            `Local practice settings could not be loaded: ${messageFrom(error)}`,
          )
          setStorageReady(true)
        }
      })

    return () => {
      disposed = true
      stopInput()
      storageRef.current?.close()
      storageRef.current = null
    }
  }, [])

  useEffect(() => {
    if (settings === null) return
    soundEnabledRef.current = settings.soundEnabled ?? false
    setSoundSettings({
      profile: settings.soundProfile ?? 'tactile',
      volume: settings.soundVolume ?? 70,
    })
    const root = document.documentElement
    root.dataset.theme = settings.theme
    root.dataset.themePreset = settings.themePreset ?? 'graphite'
    root.dataset.reducedMotion = settings.reducedMotion ? 'true' : 'false'
    root.style.setProperty(
      '--ui-font-scale',
      `${(settings.fontScale ?? 100) / 100}`,
    )
  }, [settings])

  useEffect(() => {
    const persistDraftNow = (): void => {
      const current = practiceRef.current
      if (
        current !== null &&
        current.state.startedAt !== null &&
        current.state.phase !== 'finished' &&
        draftEventsRef.current.length > 0
      ) {
        saveActiveSessionDraft({
          version: 1,
          profileId: current.plan.profileId,
          mode: sessionModeRef.current,
          length: sessionLengthRef.current,
          exercise: current.exercise,
          events: draftEventsRef.current,
          startedAtEpoch: current.startedAtEpoch,
          savedAt: Date.now(),
        })
      }
    }
    const onVisibility = (): void => {
      if (document.visibilityState === 'hidden') persistDraftNow()
    }
    window.addEventListener('beforeunload', persistDraftNow)
    window.addEventListener('pagehide', persistDraftNow)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('beforeunload', persistDraftNow)
      window.removeEventListener('pagehide', persistDraftNow)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  useEffect(() => {
    const updateRadius = (): void => {
      setFlowRadius(
        window.innerWidth < 560 ? 1 : FLOW_RADIUS,
      )
    }
    updateRadius()
    window.addEventListener('resize', updateRadius)
    return () => window.removeEventListener('resize', updateRadius)
  }, [])

  const saveCompletedRun = async (run: PracticeRun): Promise<void> => {
    const storage = storageRef.current
    if (storage === null) throw new Error('Local storage is not available.')
    if (run.startedAtEpoch === null) {
      throw new Error('The session has no recorded start time.')
    }

    const profile = settingsRef.current?.profiles.find(
      (candidate) => candidate.id === run.plan.profileId,
    )
    if (profile === undefined) throw new Error('The session profile is missing.')

    const savedAt = Date.now()
    const meta = {
      id: run.id,
      profileId: profile.id,
      kind: profile.kind,
      contentId: run.exercise.contentId,
      contentVersion: run.exercise.contentVersion,
      exerciseHash: run.exercise.hash,
      seed: run.exercise.seed,
      startedAtEpoch: run.startedAtEpoch,
    } as const
    const summary = finishSession(run.state, meta)
    const session = {
      meta,
      plan: run.plan,
      exerciseTextHash: hashString(run.exercise.text),
      contentSnippetIds: run.exercise.snippetIds,
      savedAt,
    }
    const eventLog = {
      sessionId: run.id,
      startedAtEpoch: run.startedAtEpoch,
      savedAt,
      events: run.state.events.map((event) => ({ ...event })),
    }
    const snapshot = await storage.appendSessionRun({ session, summary, eventLog })
    const nextSnapshot = snapshot
    setSnapshotData(nextSnapshot)

    const now = Date.now()
    const plans = new Map(
      nextSnapshot.sessions.map((entry) => [entry.meta.id, entry.plan]),
    )
    const history: LearningHistoryEntry[] = nextSnapshot.summaries.map(
      (entry) => ({
        summary: entry,
        plan: plans.get(entry.id) ?? null,
      }),
    )
    const stats = reduceStats(nextSnapshot.summaries, {
      profileId: profile.id,
      now,
    })
    const learningState = deriveLearningState(history, profile.id, now)
    const nextPace = evaluatePaceProgression(
      nextSnapshot.summaries,
      profile.id,
      currentAdaptiveTargetWpm(
        nextSnapshot.sessions,
        profile.id,
        profile.targetWpm,
      ),
    )
    setNextPlan(
      planNextSession({
        profile: stats,
        kind: profile.kind,
        now,
        seed: seedFromString(`${profile.id}|${now}|next`),
        targetWpm: nextPace.recommendedWpm,
        configuredTargetWpm: profile.targetWpm,
        paceReason: nextPace.reason,
        learningState,
        summaries: nextSnapshot.summaries,
      }),
    )
  }

  const persistCompletion = async (run: PracticeRun): Promise<void> => {
    if (saveInFlight.current) return
    saveInFlight.current = true
    const saving = { ...run, saveStatus: 'saving' as const, saveError: null }
    updatePractice(saving)
    try {
      await saveCompletedRun(run)
      clearActiveSessionDraft()
      setRecoveryDraft(null)
      if (practiceRef.current?.id === run.id) {
        updatePractice({ ...run, saveStatus: 'saved', saveError: null })
      }
    } catch (error) {
      if (practiceRef.current?.id === run.id) {
        updatePractice({
          ...run,
          saveStatus: 'failed',
          saveError: messageFrom(error),
        })
      }
    } finally {
      saveInFlight.current = false
    }
  }

  const handleNormalizedEvent = (
    event: InputEvent,
    options: { silent?: boolean; explicitPause?: boolean } = {},
  ): void => {
    const current = practiceRef.current
    if (current === null) return

    draftEventsRef.current.push(event)
    let nextState = applyInput(current.state, event)
    if (nextState.phase === 'error') {
      // Engine rejects accents while locked; keep the adapter queue in sync.
      adapterRef.current?.clearPendingDeadKeys()
    }
    if (
      event.kind === 'insert' &&
      options.silent !== true &&
      (nextState.phase === 'error' || current.state.phase === 'error')
    ) {
      setBlockedPulse((pulse) => pulse + 1)
    }
    if (soundEnabledRef.current && options.silent !== true) {
      if (event.kind === 'insert') {
        if (nextState.phase === 'error' || current.state.phase === 'error') {
          playErrorTone(current.state.phase === 'error')
        } else if (event.char === '\n') {
          playReturnBell()
        } else if (event.char === ' ') {
          playSpaceClick()
        } else {
          playKeyClick({ layer: event.layer })
        }
      } else if (event.kind === 'deadKey') {
        playDeadKeyLatch()
      } else if (event.kind === 'backspace') {
        if (current.state.phase === 'error') playBackspaceClick()
      }
    }

    const startsClock =
      event.kind === 'insert' || event.kind === 'deadKey'
    let nextExercise = current.exercise
    let nextSchedule = current.schedule
    let nextCompletedBlocks = current.completedBlocks
    let nextBlockTransition = current.blockTransition

    // Structured 5-block progression: detect natural block completion or soft
    // time-cap overrun cleanly at a word/line boundary in `ready` state.
    if (
      current.structure === 'structured' &&
      current.schedule.length > 1 &&
      current.blockTransition === null &&
      event.kind === 'insert'
    ) {
      const prevBlockIdx = activeBlockIndexForPosition(
        current.schedule,
        current.state.position,
      )
      const prevBlock = current.schedule[prevBlockIdx]

      if (
        prevBlock !== undefined &&
        nextState.phase === 'ready' &&
        prevBlockIdx < current.schedule.length - 1 &&
        nextState.position >= prevBlock.end
      ) {
        // Natural completion of a non-final block: pause cleanly for a calm breather.
        const pausedState = applyInput(nextState, { kind: 'blur', t: event.t })
        const transition = buildBlockTransition(
          pausedState,
          current.schedule,
          prevBlockIdx,
          {
            planTargetWpm: current.plan.targetWpm,
            completedByTimeCap: false,
          },
        )
        if (transition !== null) {
          nextState = pausedState
          nextBlockTransition = transition
          nextCompletedBlocks = [
            ...current.completedBlocks.filter(
              (b) => b.index !== transition.completedBlock.index,
            ),
            transition.completedBlock,
          ]
        }
      } else if (
        prevBlock !== undefined &&
        nextState.phase === 'ready'
      ) {
        const isFinalBlock = prevBlockIdx === current.schedule.length - 1
        const blockActiveMs = computeBlockActiveMs(
          nextState,
          prevBlock.start,
          prevBlock.end,
        )
        if (
          isAtSoftBlockTimeCap(
            nextState,
            prevBlock,
            blockActiveMs,
            current.separator,
            isFinalBlock,
          )
        ) {
          const trimmed = trimCappedBlockTail(
            current.exercise,
            nextState,
            current.schedule,
            prevBlockIdx,
            current.separator,
          )
          nextExercise = trimmed.exercise
          nextSchedule = trimmed.schedule
          nextState = trimmed.state

          if (trimmed.state.phase === 'finished') {
            const finalBlock = nextSchedule[prevBlockIdx]
            if (finalBlock !== undefined) {
              const finalPerf = computeBlockPerformance(trimmed.state, finalBlock, {
                planTargetWpm: current.plan.targetWpm,
                completedByTimeCap: true,
              })
              nextCompletedBlocks = [
                ...current.completedBlocks.filter(
                  (b) => b.index !== finalPerf.index,
                ),
                finalPerf,
              ]
            }
          } else {
            const pausedState = applyInput(trimmed.state, {
              kind: 'blur',
              t: event.t,
            })
            const transition = buildBlockTransition(
              pausedState,
              nextSchedule,
              prevBlockIdx,
              {
                planTargetWpm: current.plan.targetWpm,
                completedByTimeCap: true,
              },
            )
            if (transition !== null) {
              nextState = pausedState
              nextBlockTransition = transition
              nextCompletedBlocks = [
                ...current.completedBlocks.filter(
                  (b) => b.index !== transition.completedBlock.index,
                ),
                transition.completedBlock,
              ]
            }
          }
        }
      } else if (
        nextState.phase === 'finished' &&
        current.state.phase !== 'finished' &&
        prevBlock !== undefined
      ) {
        const finalPerf = computeBlockPerformance(nextState, prevBlock, {
          planTargetWpm: current.plan.targetWpm,
          completedByTimeCap: false,
        })
        nextCompletedBlocks = [
          ...current.completedBlocks.filter((b) => b.index !== finalPerf.index),
          finalPerf,
        ]
      }
    }

    const next: PracticeRun = {
      ...current,
      exercise: nextExercise,
      schedule: nextSchedule,
      state: nextState,
      completedBlocks: nextCompletedBlocks,
      blockTransition: nextBlockTransition,
      startedAtEpoch:
        current.startedAtEpoch ??
        (startsClock ? Date.now() : null),
    }
    updatePractice(next)

    if (nextBlockTransition !== null && current.blockTransition === null) {
      stopInput()
      setPaused(false)
      if (next.startedAtEpoch !== null) {
        saveActiveSessionDraft({
          version: 1,
          profileId: next.plan.profileId,
          mode: sessionModeRef.current,
          length: sessionLengthRef.current,
          exercise: next.exercise,
          events: draftEventsRef.current,
          startedAtEpoch: next.startedAtEpoch,
          savedAt: Date.now(),
        })
      }
      return
    }

    if (event.kind === 'blur') {
      if (options.explicitPause === true || next.state.startedAt !== null) {
        setPaused(true)
      }
      if (next.startedAtEpoch !== null && nextState.phase !== 'finished') {
        saveActiveSessionDraft({
          version: 1,
          profileId: next.plan.profileId,
          mode: sessionModeRef.current,
          length: sessionLengthRef.current,
          exercise: next.exercise,
          events: draftEventsRef.current,
          startedAtEpoch: next.startedAtEpoch,
          savedAt: Date.now(),
        })
      }
    } else if (
      next.startedAtEpoch !== null &&
      nextState.phase !== 'finished' &&
      draftEventsRef.current.length % 10 === 0
    ) {
      saveActiveSessionDraft({
        version: 1,
        profileId: next.plan.profileId,
        mode: sessionModeRef.current,
        length: sessionLengthRef.current,
        exercise: next.exercise,
        events: draftEventsRef.current,
        startedAtEpoch: next.startedAtEpoch,
        savedAt: Date.now(),
      })
    }
    if (event.kind === 'focus') {
      inactivityPausedRef.current = false
      setAutoPaused(false)
      setPaused(false)
    }
    if (
      nextState.phase === 'finished' &&
      current.state.phase !== 'finished'
    ) {
      if (soundEnabledRef.current && options.silent !== true) {
        playCompletionChime()
      }
      stopInput()
      void persistCompletion(next)
    }
  }

  const handleCodeTabIndent = (t: number): boolean => {
    const current = practiceRef.current
    if (current === null) return false
    if (current.plan.kind !== 'code') return false
    if (current.state.phase !== 'ready') return false

    const target = current.state.target
    const pos = current.state.position
    if (target[pos] !== ' ') return false

    // Verify we are inside leading whitespace on the current line
    let lineStart = pos
    while (lineStart > 0 && target[lineStart - 1] !== '\n') {
      lineStart -= 1
    }
    for (let i = lineStart; i < pos; i += 1) {
      if (target[i] !== ' ') return false
    }

    // Count remaining leading spaces on this line
    let spaces = 0
    while (pos + spaces < target.length && target[pos + spaces] === ' ') {
      spaces += 1
    }
    if (spaces === 0) return false

    for (let i = 0; i < spaces; i += 1) {
      handleNormalizedEvent(
        {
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
        },
        { silent: true },
      )
    }
    // One stroke, one sound.
    if (soundEnabledRef.current) playTabClick()
    return true
  }

  const startInput = (resume = false): void => {
    if (adapterRef.current !== null) return
    const adapter = createAdapter({
      onEvent: (event) => {
        if (inactivityTimerRef.current !== null) {
          window.clearTimeout(inactivityTimerRef.current)
          inactivityTimerRef.current = null
        }
        // The first keystroke after an inactivity pause resumes the same run.
        if (inactivityPausedRef.current && event.kind !== 'focus') {
          inactivityPausedRef.current = false
          setAutoPaused(false)
          handleNormalizedEvent({ kind: 'focus', t: event.t })
        }
        handleNormalizedEvent(event)
        if (
          (event.kind === 'insert' || event.kind === 'deadKey' || event.kind === 'backspace') &&
          practiceRef.current?.state.startedAt !== null &&
          practiceRef.current?.state.phase !== 'finished'
        ) {
          inactivityTimerRef.current = window.setTimeout(() => {
            inactivityTimerRef.current = null
            const current = practiceRef.current
            if (
              current === null ||
              current.state.startedAt === null ||
              current.state.phase === 'finished' ||
              inactivityPausedRef.current ||
              adapterRef.current !== adapter
            ) return
            inactivityPausedRef.current = true
            setAutoPaused(true)
            handleNormalizedEvent({
              kind: 'blur',
              t: performance.now(),
            })
          }, INACTIVITY_PAUSE_MS)
        }
      },
      onEscape: (t) => {
        inactivityPausedRef.current = false
        setAutoPaused(false)
        handleNormalizedEvent({ kind: 'blur', t }, { explicitPause: true })
        stopInput()
      },
      onTab: handleCodeTabIndent,
      onError: (error) => {
        stopInput()
        setAppError(`Keyboard input stopped: ${messageFrom(error)}`)
      },
    })
    adapter.start()
    adapterRef.current = adapter

    if (resume && practiceRef.current?.state.startedAt !== null) {
      adapter.handleFocus(performance.now())
    }
  }

  const resolveStructureFor = (
    mode: SessionMode,
    length: SessionLength,
    explicit?: SessionStructure,
  ): SessionStructure => {
    if (mode === 'words') return 'continuous'
    if (explicit !== undefined) return explicit
    if (structureOverride !== null) return structureOverride
    const saved = settings?.sessionStructure
    if (length === '5') return 'continuous'
    return saved ?? 'structured'
  }

  const startPractice = async (options?: {
    profileId?: string
    mode?: SessionMode
    length?: SessionLength
    structure?: SessionStructure
  }): Promise<void> => {
    const requestId = practiceRequest.current + 1
    practiceRequest.current = requestId
    stopInput()
    setPaused(true)
    setAppError(null)
    try {
      const activeSettings = settings
      if (activeSettings === null) throw new Error('Settings have not loaded.')
      const profile = activeSettings.profiles.find(
        (candidate) =>
          candidate.id === (options?.profileId ?? activeProfile?.id),
      )
      if (profile === undefined) throw new Error('The selected profile is missing.')
      const content = getPack(profile.contentId)
      if (content === undefined) {
        throw new Error(
          `No practice content is available for ${profile.label}.`,
        )
      }

      const now = Date.now()
      const id = crypto.randomUUID()
      const seed = seedFromString(`${profile.id}|${now}|${id}`)
      const storage = storageRef.current
      if (storage === null) throw new Error('Local storage is not available.')
      const snapshot = await storage.loadSnapshot()
      if (requestId !== practiceRequest.current) return
      const plans = new Map(
        snapshot.sessions.map((session) => [session.meta.id, session.plan]),
      )
      const history: LearningHistoryEntry[] = snapshot.summaries.map(
        (summary) => ({
          summary,
          plan: plans.get(summary.id) ?? null,
        }),
      )
      const stats = reduceStats(snapshot.summaries, {
        profileId: profile.id,
        now,
      })
      const learningState = deriveLearningState(history, profile.id, now)
      const guardrailActive = needsAccuracyGuardrail(
        snapshot.summaries,
        profile.id,
      )
      const paceDecision = evaluatePaceProgression(
        snapshot.summaries,
        profile.id,
        currentAdaptiveTargetWpm(snapshot.sessions, profile.id, profile.targetWpm),
      )
      const plan = planNextSession({
        profile: stats,
        kind: profile.kind,
        now,
        seed,
        targetWpm: paceDecision.recommendedWpm,
        configuredTargetWpm: profile.targetWpm,
        paceReason: paceDecision.reason,
        learningState,
        summaries: snapshot.summaries,
      })
      const selectedMode =
        profile.kind === 'code' ? 'time' : (options?.mode ?? sessionMode)
      const selectedLength =
        profile.kind === 'code' && sessionMode === 'words'
          ? '14'
          : (options?.length ?? sessionLength)
      const chosenStructure = resolveStructureFor(
        selectedMode,
        selectedLength,
        options?.structure,
      )
      const recentSnippetIds =
        profile.kind === 'code'
          ? snapshot.sessions
              .filter(
                (session) =>
                  session.meta.profileId === profile.id &&
                  session.meta.contentId === content.id,
              )
              .sort(
                (left, right) =>
                  right.meta.startedAtEpoch - left.meta.startedAtEpoch,
              )
              .slice(0, 40)
              .flatMap((session) => session.contentSnippetIds)
          : []
      const exercise = createPracticeExercise(
        plan,
        content,
        selectedMode,
        selectedLength,
        recentSnippetIds,
      )
      const schedule = buildBlockSchedule(
        plan,
        exercise,
        selectedMode === 'time' ? Number(selectedLength) : undefined,
      )
      const coachNarrative = buildCoachNarrative({
        profileLabel: profile.label,
        stats,
        plan,
        learningState,
        guardrailActive,
        now,
      })
      const next: PracticeRun = {
        id,
        plan,
        coachNarrative,
        exercise,
        state: createSession({ target: exercise.text }),
        structure: chosenStructure,
        schedule,
        completedBlocks: [],
        blockTransition: null,
        separator: content.separator,
        startedAtEpoch: null,
        saveStatus: 'pending',
        saveError: null,
      }
      stopInput()
      setCoachOpen(false)
      setPendingConfirm(null)
      draftEventsRef.current = []
      clearActiveSessionDraft()
      setRecoveryDraft(null)
      setNextPlan(null)
      setView('practice')
      updatePractice(next)
      setClock(performance.now())
      setPaused(false)
      startInput()
    } catch (error) {
      if (requestId === practiceRequest.current) {
        setAppError(`Practice could not start: ${messageFrom(error)}`)
      }
    }
  }

  const startTargetedDrill = async (
    profileId: string,
    request: TargetedDrillRequest,
  ): Promise<void> => {
    const requestId = practiceRequest.current + 1
    practiceRequest.current = requestId
    stopInput()
    setPaused(true)
    setAppError(null)
    try {
      const activeSettings = settingsRef.current
      if (activeSettings === null) throw new Error('Settings have not loaded.')
      const profile = activeSettings.profiles.find(
        (candidate) => candidate.id === profileId,
      )
      if (profile === undefined) throw new Error('The selected profile is missing.')
      const content = getPack(profile.contentId)
      if (content === undefined) {
        throw new Error(
          `No practice content is available for ${profile.label}.`,
        )
      }
      const storage = storageRef.current
      if (storage === null) throw new Error('Local storage is not available.')
      const snapshot = await storage.loadSnapshot()
      if (requestId !== practiceRequest.current) return

      const now = Date.now()
      const id = crypto.randomUUID()
      const seed = seedFromString(`${profile.id}|drill|${now}|${id}`)
      const stats = reduceStats(snapshot.summaries, {
        profileId: profile.id,
        now,
      })
      const plan = planTargetedDrill({
        profileId: profile.id,
        kind: profile.kind,
        focusKeys: request.focusKeys,
        bigrams: request.bigrams,
        targetWords: request.targetWords,
        targetWpm: currentAdaptiveTargetWpm(
          snapshot.sessions,
          profile.id,
          profile.targetWpm,
        ),
        configuredTargetWpm: profile.targetWpm,
        minutes: 2,
        now,
        seed,
      })
      const exercise = generateExercise(plan, content, {
        unitBudget: Math.max(80, Math.round(2 * plan.targetWpm * 5)),
        recentWindow: content.language === 'code' ? Number.MAX_SAFE_INTEGER : 6,
      })
      const schedule = buildBlockSchedule(plan, exercise, 2)
      const coachNarrative = buildCoachNarrative({
        profileLabel: profile.label,
        stats,
        plan,
        learningState: deriveLearningState([], profile.id, now),
        guardrailActive: false,
        now,
      })
      if (activeSettings.activeProfileId !== profile.id) {
        await changeProfile(profile.id)
      }
      const next: PracticeRun = {
        id,
        plan,
        coachNarrative,
        exercise,
        state: createSession({ target: exercise.text }),
        structure: 'continuous',
        schedule,
        completedBlocks: [],
        blockTransition: null,
        separator: content.separator,
        drillLabel: request.label,
        startedAtEpoch: null,
        saveStatus: 'pending',
        saveError: null,
      }
      stopInput()
      setCoachOpen(false)
      draftEventsRef.current = []
      clearActiveSessionDraft()
      setRecoveryDraft(null)
      setNextPlan(null)
      setView('practice')
      updatePractice(next)
      setClock(performance.now())
      setPaused(false)
      startInput()
    } catch (error) {
      if (requestId === practiceRequest.current) {
        setAppError(`Targeted drill could not start: ${messageFrom(error)}`)
      }
    }
  }

  const continueNextBlock = (): void => {
    const current = practiceRef.current
    if (current === null || current.blockTransition === null) return
    const next: PracticeRun = {
      ...current,
      blockTransition: null,
    }
    updatePractice(next)
    setPaused(false)
    setClock(performance.now())
    startInput(true)
  }

  const resumePractice = (): void => {
    inactivityPausedRef.current = false
    setAutoPaused(false)
    try {
      if (practiceRef.current?.blockTransition !== null) {
        continueNextBlock()
        return
      }
      if (adapterRef.current === null) {
        startInput(true)
      } else {
        adapterRef.current.element.focus()
      }
      setPaused(false)
      setAppError(null)
    } catch (error) {
      setAppError(`Practice could not resume: ${messageFrom(error)}`)
    }
  }

  const changeProfile = async (profileId: string): Promise<boolean> => {
    const storage = storageRef.current
    if (settings === null || storage === null) return false
    const next = { ...settings, activeProfileId: profileId }
    const targetProfile = next.profiles.find((p) => p.id === profileId)
    try {
      await storage.saveSettings(next)
      setSettings(next)
      if (
        sessionModeRef.current === 'time' &&
        targetProfile?.sessionLengthMinutes !== undefined &&
        (targetProfile.sessionLengthMinutes === 5 ||
          targetProfile.sessionLengthMinutes === 10 ||
          targetProfile.sessionLengthMinutes === 14)
      ) {
        setSessionLength(String(targetProfile.sessionLengthMinutes) as SessionLength)
      }
      setAppError(null)
      return true
    } catch (error) {
      setAppError(`Profile could not be saved: ${messageFrom(error)}`)
      return false
    }
  }

  const handleSaveBaseline = async (record: BaselineRecord): Promise<void> => {
    const current = settingsRef.current
    if (current === null) return
    const next: AppSettings = {
      ...current,
      baselines: {
        ...(current.baselines ?? {}),
        [record.profileId]: record,
      },
    }
    await updateSettings(next)
  }

  const confirmMidSession = (
    message: string,
    confirmLabel: string,
    action: () => void,
  ): void => {
    const current = practiceRef.current
    if (
      current !== null &&
      current.state.startedAt !== null &&
      current.state.phase !== 'finished'
    ) {
      handleNormalizedEvent({ kind: 'blur', t: performance.now() })
      stopInput()
      setPendingConfirm({
        message,
        confirmLabel,
        onConfirm: () => {
          setPendingConfirm(null)
          action()
        },
      })
      return
    }
    action()
  }

  const requestRestart = (options?: {
    profileId?: string
    mode?: SessionMode
    length?: SessionLength
  }): void => {
    confirmMidSession(
      'Restart this session and clear its current progress?',
      'Restart',
      () => {
        void startPractice(options)
      },
    )
  }

  const selectProfile = async (profileId: string): Promise<void> => {
    confirmMidSession(
      'Switch profile and start a fresh session?',
      'Switch profile',
      () => {
        void (async () => {
          const profile = settingsRef.current?.profiles.find(
            (candidate) => candidate.id === profileId,
          )
          if (await changeProfile(profileId)) {
            if (profile?.kind === 'code' && sessionModeRef.current === 'words') {
              setSessionMode('time')
              setSessionLength('14')
            }
            await startPractice({
              profileId,
              mode: profile?.kind === 'code' ? 'time' : sessionModeRef.current,
              length:
                profile?.kind === 'code' && sessionModeRef.current === 'words'
                  ? '14'
                  : sessionLengthRef.current,
            })
          } else {
            focusTypingInput()
          }
        })()
      },
    )
  }

  const selectSessionMode = (mode: SessionMode): void => {
    const nextLength: SessionLength = mode === 'time' ? '14' : '250'
    confirmMidSession(
      'Change session mode and start a fresh session?',
      'Change mode',
      () => {
        setSessionMode(mode)
        setSessionLength(nextLength)
        void startPractice({ mode, length: nextLength })
      },
    )
  }

  const selectSessionLength = (length: SessionLength): void => {
    confirmMidSession(
      'Change session length and start a fresh session?',
      'Change length',
      () => {
        setSessionLength(length)
        void startPractice({ length })
      },
    )
  }

  const selectSessionStructure = (structure: SessionStructure): void => {
    confirmMidSession(
      'Change session structure and start a fresh session?',
      'Change structure',
      () => {
        setStructureOverride(structure)
        patchSettings({ sessionStructure: structure })
        if (practiceRef.current !== null) {
          void startPractice({ structure })
        }
      },
    )
  }

  const retrySave = (): void => {
    const current = practiceRef.current
    if (current === null || current.state.phase !== 'finished') return
    void persistCompletion(current)
  }

  const updateSettings = async (next: AppSettings): Promise<void> => {
    const storage = storageRef.current
    if (storage === null) return
    // Optimistic, ordered: latest call wins in memory; write errors surface.
    settingsRef.current = next
    setSettings(next)
    try {
      await storage.saveSettings(next)
    } catch (error) {
      setAppError(`Couldn't save settings: ${messageFrom(error)}`)
    }
  }

  const patchSettings = (patch: Partial<AppSettings>): void => {
    const base = settingsRef.current
    if (base === null) return
    void updateSettings({ ...base, ...patch })
  }

  const handleDataChanged = async (): Promise<void> => {
    const storage = storageRef.current
    if (storage === null) return
    clearActiveSessionDraft()
    setRecoveryDraft(null)
    const savedSettings = await storage.getSettings()
    const merged = includeBuiltinProfiles(savedSettings ?? defaultSettings())
    if (savedSettings === null || merged !== savedSettings) {
      await storage.saveSettings(merged)
    }
    settingsRef.current = merged
    setSettings(merged)
    await refreshSnapshot(storage)
  }

  const handleDeleteAllData = async (): Promise<void> => {
    const previous = storageRef.current
    storageRef.current = null
    previous?.close()
    clearActiveSessionDraft()
    setRecoveryDraft(null)
    let deleteError: unknown = null
    try {
      await deleteStorage()
    } catch (error) {
      deleteError = error
    }
    // Always reconnect so the tab never ends up without storage.
    const storage = await openStorage()
    storageRef.current = storage
    if (deleteError !== null) {
      const kept = await storage.getSettings()
      const merged = includeBuiltinProfiles(kept ?? defaultSettings())
      settingsRef.current = merged
      setSettings(merged)
      await refreshSnapshot(storage)
      throw deleteError
    }
    const freshSettings = defaultSettings()
    await storage.saveSettings(freshSettings)
    settingsRef.current = freshSettings
    setSettings(freshSettings)
    await refreshSnapshot(storage)
  }

  const resumeRecoveredDraft = async (): Promise<void> => {
    const draft = recoveryDraft
    if (draft === null || settings === null) return
    const storage = storageRef.current
    if (storage === null) return
    try {
      const profile = settings.profiles.find(
        (candidate) => candidate.id === draft.profileId,
      )
      if (profile === undefined) {
        clearActiveSessionDraft()
        setRecoveryDraft(null)
        return
      }
      const now = Date.now()
      const id = crypto.randomUUID()
      const snapshot = await storage.loadSnapshot()
      const plans = new Map(
        snapshot.sessions.map((entry) => [entry.meta.id, entry.plan]),
      )
      const history: LearningHistoryEntry[] = snapshot.summaries.map(
        (entry) => ({
          summary: entry,
          plan: plans.get(entry.id) ?? null,
        }),
      )
      const stats = reduceStats(snapshot.summaries, {
        profileId: profile.id,
        now,
      })
      const learningState = deriveLearningState(history, profile.id, now)
      const guardrailActive = needsAccuracyGuardrail(snapshot.summaries, profile.id)
      const paceDecision = evaluatePaceProgression(
        snapshot.summaries,
        profile.id,
        currentAdaptiveTargetWpm(snapshot.sessions, profile.id, profile.targetWpm),
      )
      const plan = planNextSession({
        profile: stats,
        kind: profile.kind,
        now,
        seed: draft.exercise.seed,
        targetWpm: paceDecision.recommendedWpm,
        configuredTargetWpm: profile.targetWpm,
        paceReason: paceDecision.reason,
        learningState,
        summaries: snapshot.summaries,
      })
      const coachNarrative = buildCoachNarrative({
        profileLabel: profile.label,
        stats,
        plan,
        learningState,
        guardrailActive,
        now,
      })
      let state = createSession({ target: draft.exercise.text })
      for (const event of draft.events) {
        state = applyInput(state, event)
      }
      const pack = getPack(profile.contentId)
      const separator = pack?.separator ?? (profile.kind === 'code' ? '\n' : ' ')
      const schedule = buildBlockSchedule(
        plan,
        draft.exercise,
        draft.mode === 'time' ? Number(draft.length) : undefined,
      )
      const recoveredStructure: SessionStructure =
        draft.mode === 'words'
          ? 'continuous'
          : (settings.sessionStructure ?? 'structured')
      const activeIdx = activeBlockIndexForPosition(schedule, state.position)
      const priorBlocks: BlockPerformance[] =
        recoveredStructure === 'structured'
          ? schedule.slice(0, activeIdx).map((block) =>
              computeBlockPerformance(state, block, {
                planTargetWpm: plan.targetWpm,
              }),
            )
          : []
      if (settings.activeProfileId !== profile.id) {
        await changeProfile(profile.id)
      }
      draftEventsRef.current = [...draft.events]
      setRecoveryDraft(null)
      setSessionMode(draft.mode)
      setSessionLength(draft.length)
      setView('practice')
      setCoachOpen(false)
      updatePractice({
        id,
        plan,
        coachNarrative,
        exercise: draft.exercise,
        state,
        structure: recoveredStructure,
        schedule,
        completedBlocks: priorBlocks,
        blockTransition: null,
        separator,
        startedAtEpoch: draft.startedAtEpoch,
        saveStatus: 'pending',
        saveError: null,
      })
      setClock(performance.now())
      setPaused(false)
      startInput(true)
    } catch (error) {
      clearActiveSessionDraft()
      setRecoveryDraft(null)
      setAppError(`Couldn't resume session: ${messageFrom(error)}`)
    }
  }

  const discardRecoveredDraft = (): void => {
    clearActiveSessionDraft()
    setRecoveryDraft(null)
  }

  const running =
    practice !== null &&
    !paused &&
    practice.blockTransition === null &&
    practice.state.startedAt !== null &&
    practice.state.phase !== 'finished'

  useEffect(() => {
    if (!running) return
    const interval = window.setInterval(() => setClock(performance.now()), 500)
    return () => window.clearInterval(interval)
  }, [running])

  // Throttled screen-reader current-word announcement (SPECIFICATION.md §7).
  const srVisualPos =
    practice === null
      ? 0
      : practice.state.phase === 'error'
        ? Math.max(0, practice.state.position - 1)
        : practice.state.position
  const srCurrentWord =
    practice === null || wordRanges.length === 0
      ? ''
      : (wordRanges.find(
          (w) => srVisualPos >= w.start && srVisualPos <= w.end,
        )?.text ?? '')
  useEffect(() => {
    if (!running || srCurrentWord === '') return
    const timer = window.setTimeout(() => {
      setSrWordAnnouncement(`Current word: ${srCurrentWord}`)
    }, 750)
    return () => window.clearTimeout(timer)
  }, [running, srCurrentWord])

  // Enter or Space advances cleanly past a structured inter-block breather.
  useEffect(() => {
    if (practice === null || practice.blockTransition === null) return
    const onKey = (event: KeyboardEvent): void => {
      if (event.repeat) return
      if (event.key !== 'Enter' && event.key !== ' ') return
      const target = event.target as HTMLElement | null
      if (
        target !== null &&
        (target.tagName === 'SELECT' ||
          target.tagName === 'INPUT' ||
          target.tagName === 'BUTTON')
      ) {
        return
      }
      event.preventDefault()
      continueNextBlock()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // GSAP entrance for Setup view
  useLayoutEffect(() => {
    if (practice !== null || view !== 'practice') return
    const el = welcomeRef.current
    if (el === null || prefersReducedMotion()) return
    const ctx = gsap.context(() => {
      gsap.from('.welcome-copy, .welcome-telemetry, .welcome-console', {
        y: 10,
        opacity: 0,
        duration: 0.34,
        stagger: 0.055,
        ease: MOTION_EASE,
        clearProps: 'transform,opacity',
      })
    }, welcomeRef)
    return () => ctx.revert()
  }, [practice, view])

  // GSAP entrance for Pause panel
  useLayoutEffect(() => {
    const el = pausePanelRef.current
    if (!paused || el === null || prefersReducedMotion()) return
    const ctx = gsap.context(() => {
      gsap.fromTo(
        el,
        { y: 10, scale: 0.985, opacity: 0 },
        {
          y: 0,
          scale: 1,
          opacity: 1,
          duration: 0.22,
          ease: MOTION_EASE,
          clearProps: 'transform,opacity',
        },
      )
    }, pausePanelRef)
    return () => ctx.revert()
  }, [paused])

  // GSAP entrance for 5-block transition overlay
  const blockTransitionIndex =
    practice?.blockTransition?.completedBlock.index ?? null
  useLayoutEffect(() => {
    const el = blockPanelRef.current
    if (blockTransitionIndex === null || el === null || prefersReducedMotion()) {
      return
    }
    const ctx = gsap.context(() => {
      gsap.fromTo(
        el,
        { y: 12, scale: 0.985, opacity: 0 },
        {
          y: 0,
          scale: 1,
          opacity: 1,
          duration: 0.26,
          ease: MOTION_EASE,
          clearProps: 'transform,opacity',
        },
      )
    }, blockPanelRef)
    return () => ctx.revert()
  }, [blockTransitionIndex])

  // Esc resumes a paused session (the hidden input is detached while paused).
  useEffect(() => {
    if (
      !paused ||
      practice === null ||
      practice.blockTransition !== null ||
      practice.state.phase === 'finished'
    ) {
      return
    }
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.repeat) return
      const target = event.target as HTMLElement | null
      if (target !== null && (target.tagName === 'SELECT' || target.tagName === 'INPUT')) return
      event.preventDefault()
      setCoachOpen(false)
      setPendingConfirm(null)
      resumePractice()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  if (!storageReady) {
    return (
      <main className="app-shell">
        <div className="loading-state" role="status">
          Opening your local practice space…
        </div>
      </main>
    )
  }

  const activeSettings = settings
  const practiceProfiles =
    activeSettings?.profiles.filter((profile) => {
      const pack = getPack(profile.contentId)
      return (
        pack !== undefined &&
        (profile.kind === 'code'
          ? pack.language === 'code'
          : pack.language !== 'code')
      )
    }) ?? []
  const activeProfile =
    practiceProfiles.find(
      (profile) => profile.id === activeSettings?.activeProfileId,
    ) ??
    practiceProfiles.find((profile) => profile.kind === 'natural') ??
    practiceProfiles[0]

  const effectiveSessionMode: SessionMode =
    activeProfile?.kind === 'code' ? 'time' : sessionMode
  const effectiveSessionLength: SessionLength =
    activeProfile?.kind === 'code' && sessionMode === 'words'
      ? '14'
      : sessionLength
  const targetLengthOptions =
    effectiveSessionMode === 'time'
      ? [
          { value: '5', label: '5 min' },
          { value: '10', label: '10 min' },
          { value: '14', label: '14 min' },
        ] satisfies { value: SessionLength; label: string }[]
      : [
          { value: '100', label: '100 words' },
          { value: '250', label: '250 words' },
          { value: '500', label: '500 words' },
        ] satisfies { value: SessionLength; label: string }[]

  const profileCompletedSummaries = (snapshotData?.summaries ?? [])
    .filter(
      (summary) =>
        summary.completed && summary.profileId === activeProfile?.id,
    )
    .sort((a, b) => b.startedAtEpoch - a.startedAtEpoch)
  const latestProfileSummary = profileCompletedSummaries[0] ?? null
  const recentProfileErrorReport = buildErrorReport(
    profileCompletedSummaries.slice(0, 15),
    { limit: 6 },
  )
  const startGuardrailActive =
    activeProfile !== undefined &&
    needsAccuracyGuardrail(snapshotData?.summaries ?? [], activeProfile.id)

  if (storageError !== null) {
    return (
      <main className="app-shell">
        <header className="topbar">
          <span className="wordmark">
            <span className="wordmark-num">10</span>finger
          </span>
          <span className="local-label">Local practice</span>
        </header>
        <section className="storage-block" role="alert">
          <h1>Your practice space is unavailable</h1>
          <p>{storageError}</p>
          <p>
            This app needs browser storage to keep completed sessions on this
            device. No session data has been written.
          </p>
        </section>
      </main>
    )
  }

  if (practice === null || activeSettings === null || activeProfile === undefined) {
    const activeBaseline =
      activeProfile !== undefined
        ? activeSettings?.baselines?.[activeProfile.id] ?? null
        : null
    const selectedStructure = resolveStructureFor(
      effectiveSessionMode,
      effectiveSessionLength,
    )
    return (
      <main id="main-content" className="app-shell" tabIndex={-1}>
        <header className="topbar">
          <button
            type="button"
            className="wordmark wordmark-button"
            onClick={() => setView('practice')}
          >
            <span className="wordmark-num">10</span>finger
          </button>
          <nav className="app-nav" aria-label="Primary">
            <button
              type="button"
              className={`nav-link${view === 'practice' ? ' is-active' : ''}`}
              aria-current={view === 'practice' ? 'page' : undefined}
              onClick={() => setView('practice')}
            >
              Practice
            </button>
            <button
              type="button"
              className={`nav-link${view === 'stats' ? ' is-active' : ''}`}
              aria-current={view === 'stats' ? 'page' : undefined}
              onClick={() => setView('stats')}
            >
              Statistics
            </button>
            <button
              type="button"
              className={`nav-link${view === 'onboarding' ? ' is-active' : ''}`}
              aria-current={view === 'onboarding' ? 'page' : undefined}
              onClick={() => {
                setOnboardingStep('demo')
                setView('onboarding')
              }}
            >
              Keyboard check
            </button>
            <button
              type="button"
              className={`nav-link${view === 'settings' ? ' is-active' : ''}`}
              aria-current={view === 'settings' ? 'page' : undefined}
              onClick={() => setView('settings')}
            >
              Settings
            </button>
          </nav>
          <div className="topbar-action">
            {view === 'practice' ? (
              <button
                type="button"
                className="quiet-button"
                onClick={() => {
                  setOnboardingStep('baseline')
                  setView('onboarding')
                }}
              >
                {activeBaseline === null ? 'Record baseline' : 'Baseline'}
              </button>
            ) : (
              <button
                type="button"
                className="primary-button is-compact"
                onClick={() => {
                  unlockAudio()
                  void startPractice()
                }}
                disabled={
                  !storageReady ||
                  storageError !== null ||
                  activeSettings === null
                }
              >
                Start practice
              </button>
            )}
          </div>
        </header>

        {view === 'stats' && activeSettings !== null && (
          <StatsScreen
            profiles={practiceProfiles}
            selectedProfileId={activeProfile?.id ?? 'natural-en'}
            onSelectProfile={(id) => void changeProfile(id)}
            summaries={snapshotData?.summaries ?? []}
            sessions={snapshotData?.sessions ?? []}
            baselines={activeSettings.baselines}
            onStartPractice={() => {
              setView('practice')
              unlockAudio()
              void startPractice()
            }}
            onStartDrill={(pid, req) => {
              unlockAudio()
              void startTargetedDrill(pid, req)
            }}
            onOpenBaseline={() => {
              setOnboardingStep('baseline')
              setView('onboarding')
            }}
          />
        )}

        {view === 'settings' && activeSettings !== null && (
          <SettingsScreen
            settings={activeSettings}
            summaries={snapshotData?.summaries ?? []}
            sessionCount={snapshotData?.sessions.length ?? 0}
            eventLogCount={snapshotData?.events.length ?? 0}
            onUpdateSettings={updateSettings}
            onExportSnapshot={async () => {
              const storage = storageRef.current
              if (storage === null) {
                throw new Error('Local storage is not available.')
              }
              return storage.exportSnapshot()
            }}
            onImportSnapshot={async (snapshot, now) => {
              const storage = storageRef.current
              if (storage === null) {
                throw new Error('Local storage is not available.')
              }
              return storage.importSnapshot(snapshot, { now })
            }}
            onDataChanged={handleDataChanged}
            onDeleteAllData={handleDeleteAllData}
            onOpenOnboarding={() => {
              setOnboardingStep('demo')
              setView('onboarding')
            }}
            onOpenBaseline={() => {
              setOnboardingStep('baseline')
              setView('onboarding')
            }}
          />
        )}

        {view === 'onboarding' && activeSettings !== null && (
          <OnboardingScreen
            key={`${onboardingStep}-${activeProfile?.id ?? 'default'}`}
            initialStep={onboardingStep}
            initialProfileId={activeProfile?.id}
            baselines={activeSettings.baselines}
            soundEnabled={activeSettings.soundEnabled ?? false}
            onSaveBaseline={handleSaveBaseline}
            onComplete={() => {
              patchSettings({ onboardingCompleted: true })
              setView('practice')
            }}
            onBackToPractice={() => setView('practice')}
          />
        )}

        {view === 'practice' && (
          <section ref={welcomeRef} className="welcome">
            {recoveryDraft !== null && (
              <div className="recovery-banner" role="region" aria-label="Interrupted session">
                <div>
                  <strong>Interrupted session available</strong>
                  <p>
                    Resume your unfinished{' '}
                    {practiceProfiles.find(
                      (candidate) => candidate.id === recoveryDraft.profileId,
                    )?.label ?? recoveryDraft.profileId}{' '}
                    session or discard it.
                  </p>
                </div>
                <div className="data-actions">
                  <button
                    className="primary-button"
                    type="button"
                    onClick={() => void resumeRecoveredDraft()}
                  >
                    Resume session
                  </button>
                  <button
                    className="quiet-button"
                    type="button"
                    onClick={discardRecoveredDraft}
                  >
                    Discard
                  </button>
                </div>
              </div>
            )}

            <div className="welcome-masthead">
              <div className="welcome-copy">
                <p className="welcome-kicker">
                  <span>Swiss German layout</span>
                  <span className="welcome-kicker-sep" aria-hidden="true">·</span>
                  <span>Local-first</span>
                </p>
                <h1>Type what you see</h1>
                <p className="welcome-lead">
                  Mistakes remain in the passage until you clear them with
                  Backspace, training clean motor memory before speed.
                </p>
                <div className="welcome-specimen" aria-hidden="true">
                  <span className="specimen-word">
                    <span className="specimen-typed">steady fl</span>
                    <span className="specimen-wrong">r</span>
                    <span className="specimen-caret" />
                    <span className="specimen-rest">ow</span>
                  </span>
                  <span className="specimen-caption">
                    <kbd className="keycap keycap-inline">⌫</kbd> Backspace to
                    clear
                  </span>
                </div>
              </div>

              <aside
                className="welcome-telemetry"
                aria-label="Active profile overview"
              >
                <p className="telemetry-heading">
                  {activeProfile?.label ?? 'Profile'} overview
                </p>
                <div className="telemetry-row">
                  <span>Target pace</span>
                  <strong>{activeProfile?.targetWpm ?? 60} WPM</strong>
                </div>
                <div className="telemetry-row">
                  <span>Completed</span>
                  <strong>
                    {profileCompletedSummaries.length}{' '}
                    {profileCompletedSummaries.length === 1
                      ? 'session'
                      : 'sessions'}
                  </strong>
                </div>
                <div className="telemetry-row">
                  <span>Last session</span>
                  <strong>
                    {latestProfileSummary === null
                      ? 'No history yet'
                      : `${latestProfileSummary.metrics.netWPM.toFixed(1)} WPM · ${(
                          latestProfileSummary.metrics.firstPassAccuracy * 100
                        ).toFixed(1)}%`}
                  </strong>
                </div>
                <div className="telemetry-row">
                  <span>Baseline</span>
                  <strong>
                    {activeBaseline === null
                      ? 'Not recorded'
                      : `${activeBaseline.netWPM.toFixed(1)} WPM · ${(
                          activeBaseline.firstPassAccuracy * 100
                        ).toFixed(1)}%`}
                  </strong>
                </div>
              </aside>
            </div>

            <div className="welcome-console" aria-label="Session configuration">
              <div className="welcome-console-controls">
                <div className="session-choice">
                  <label htmlFor="practice-profile">Profile</label>
                  <SelectField
                    id="practice-profile"
                    value={activeProfile?.id ?? ''}
                    options={practiceProfiles.map((profile) => ({
                      value: profile.id,
                      label: profile.label,
                    }))}
                    onChange={(event) => {
                      const nextId = event.currentTarget.value
                      const nextProfile = practiceProfiles.find(
                        (candidate) => candidate.id === nextId,
                      )
                      if (
                        nextProfile?.kind === 'code' &&
                        sessionMode === 'words'
                      ) {
                        setSessionMode('time')
                        setSessionLength('14')
                      }
                      void changeProfile(nextId)
                    }}
                    disabled={
                      activeSettings === null || activeProfile === undefined
                    }
                  />
                </div>

                <div className="setup-pill-group">
                  <span className="setup-label">Mode</span>
                  <div
                    className="segmented-pills"
                    role="group"
                    aria-label="Session mode"
                  >
                    <button
                      type="button"
                      className={`pill-button${effectiveSessionMode === 'time' ? ' is-selected' : ''}`}
                      onClick={() => {
                        setSessionMode('time')
                        setSessionLength('14')
                      }}
                    >
                      Time
                    </button>
                    {activeProfile?.kind === 'natural' && (
                      <button
                        type="button"
                        className={`pill-button${effectiveSessionMode === 'words' ? ' is-selected' : ''}`}
                        onClick={() => {
                          setSessionMode('words')
                          setSessionLength('250')
                        }}
                      >
                        Words
                      </button>
                    )}
                  </div>
                </div>

                <div className="setup-pill-group">
                  <span className="setup-label">
                    {effectiveSessionMode === 'time' ? 'Duration' : 'Length'}
                  </span>
                  <div
                    className="segmented-pills"
                    role="group"
                    aria-label="Session length"
                  >
                    {targetLengthOptions.map((option) => (
                      <button
                        key={option.value}
                        type="button"
                        className={`pill-button${effectiveSessionLength === option.value ? ' is-selected' : ''}`}
                        onClick={() => setSessionLength(option.value)}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                </div>

                {effectiveSessionMode === 'time' && (
                  <div className="setup-pill-group">
                    <span className="setup-label">Structure</span>
                    <div
                      className="segmented-pills"
                      role="group"
                      aria-label="Session structure"
                    >
                      {(
                        [
                          { id: 'structured', label: '5 blocks' },
                          { id: 'continuous', label: 'Continuous' },
                        ] as const
                      ).map((item) => {
                        const selected = selectedStructure === item.id
                        return (
                          <button
                            key={item.id}
                            type="button"
                            aria-pressed={selected}
                            className={`pill-button${selected ? ' is-selected' : ''}`}
                            onClick={() => {
                              setStructureOverride(item.id)
                              patchSettings({ sessionStructure: item.id })
                            }}
                          >
                            {item.label}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )}

                {activeProfile?.kind === 'natural' && (
                  <div className="setup-pill-group">
                    <span className="setup-label">Flow</span>
                    <div
                      className="segmented-pills"
                      role="group"
                      aria-label="Typing flow"
                    >
                      <button
                        type="button"
                        className={`pill-button${(activeSettings?.flowMode ?? 'paragraph') === 'paragraph' ? ' is-selected' : ''}`}
                        onClick={() => patchSettings({ flowMode: 'paragraph' })}
                      >
                        3-line flow
                      </button>
                      <button
                        type="button"
                        className={`pill-button${(activeSettings?.flowMode ?? 'paragraph') === 'tape' ? ' is-selected' : ''}`}
                        onClick={() => patchSettings({ flowMode: 'tape' })}
                      >
                        Word tape
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div className="welcome-console-footer">
                <div className="welcome-console-meta">
                  {effectiveSessionMode === 'time' &&
                  selectedStructure === 'structured' ? (
                    <p
                      className="structure-preview"
                      aria-label="Planned session stages"
                    >
                      <span>5-block sequence</span> · Warm-up · Focus A · Focus
                      B · Integration ·{' '}
                      {activeProfile?.kind === 'code' ? 'Snippet flow' : 'Flow'}
                    </p>
                  ) : (
                    <p className="structure-preview">
                      <span>Continuous run</span> · Uninterrupted adaptive
                      passage
                    </p>
                  )}
                  {startGuardrailActive && (
                    <p className="guardrail-inline-note">
                      Accuracy guardrail active: pace eased 10% after 3 sessions
                      below 96% first-pass accuracy.
                    </p>
                  )}
                </div>

                <div className="welcome-console-actions">
                  {recentProfileErrorReport.recommendedDrill !== null &&
                    activeProfile !== undefined && (
                      <button
                        className="quiet-button"
                        type="button"
                        onClick={() => {
                          const drill = recentProfileErrorReport.recommendedDrill
                          if (drill === null) return
                          unlockAudio()
                          void startTargetedDrill(activeProfile.id, {
                            focusKeys: drill.focusKeys,
                            bigrams: drill.bigrams,
                            targetWords: drill.targetWords,
                            label: drill.label,
                          })
                        }}
                      >
                        Train top mistakes
                      </button>
                    )}
                  {!activeSettings?.onboardingCompleted && (
                    <button
                      className="quiet-button"
                      type="button"
                      onClick={() => {
                        setOnboardingStep('demo')
                        setView('onboarding')
                      }}
                    >
                      Swiss layout check
                    </button>
                  )}
                  <button
                    className="primary-button start-button"
                    type="button"
                    onClick={() => {
                      unlockAudio()
                      void startPractice()
                    }}
                    disabled={
                      !storageReady ||
                      storageError !== null ||
                      activeSettings === null
                    }
                  >
                    Start practice
                  </button>
                </div>
              </div>
            </div>

            {appError !== null && (
              <p className="notice error-notice" role="alert">
                {appError}
              </p>
            )}

            <p className="privacy-note">
              <span>Stored locally on this device</span>
              <span>German, English, Java, JavaScript, TypeScript &amp; HTML/CSS</span>
            </p>
          </section>
        )}
      </main>
    )
  }

  const metrics = computeSessionMetrics(practice.state)
  const runKind = practice.plan.kind
  const runProfile =
    practiceProfiles.find((profile) => profile.id === practice.plan.profileId) ??
    activeProfile
  // The elapsed-time display and block pace use active typing time.
  const lastEventAt = practice.state.lastEventAt
  const liveTail =
    running && lastEventAt !== null
      ? Math.min(
          practice.state.pauseThresholdMs,
          Math.max(0, clock - lastEventAt),
        )
      : 0
  const elapsedMs =
    practice.state.startedAt === null ? 0 : practice.state.activeMs + liveTail

  // Keep the live "Net pace" definition identical to the saved net WPM:
  // completed units divided by wall-clock time, including pauses.
  const liveWpm = computeLiveNetWpm(practice.state, clock, running)
  const errorPosition = practice.state.position - 1
  const wrongCharacter =
    practice.state.phase === 'error'
      ? practice.state.buffer[errorPosition]
      : undefined
  const expectedCharacter =
    practice.state.phase === 'error'
      ? practice.state.target[errorPosition]
      : undefined
  const repeatedErrors =
    practice.state.phase === 'error'
      ? practice.state.errorCountAtPosition[errorPosition] ?? 0
      : 0
  const expectedFinger =
    expectedCharacter === undefined ? null : fingerFor(expectedCharacter)
  const visualPosition =
    practice.state.phase === 'error'
      ? Math.max(0, practice.state.position - 1)
      : practice.state.position
  const foundActiveWord = wordRanges.findIndex(
    (word) => visualPosition <= word.end,
  )
  const activeWordIndex =
    foundActiveWord < 0 ? wordRanges.length - 1 : foundActiveWord
  const complete = practice.state.phase === 'finished'
  const progressTotal =
    sessionMode === 'words'
      ? wordRanges.length
      : practice.exercise.units.length
  const progressCount =
    sessionMode === 'words'
      ? complete
        ? progressTotal
        : activeWordIndex
      : practice.state.position
  const progress =
    progressTotal === 0 ? 0 : progressCount / progressTotal
  // Keep 1 off-edge buffer word on desktop so entering words fade/slide in smoothly from opacity 0
  const renderRadius = flowRadius > 1 ? flowRadius + 1 : flowRadius
  const firstVisibleWord = Math.max(0, activeWordIndex - renderRadius)
  const lastVisibleWord = Math.min(
    wordRanges.length,
    activeWordIndex + renderRadius + 1,
  )
  const visibleWords = wordRanges.slice(firstVisibleWord, lastVisibleWord)
  const activeWord = wordRanges[activeWordIndex]
  const prefixOffset = wordOffsets[firstVisibleWord] ?? 0
  const activeWordOffset = wordOffsets[activeWordIndex] ?? 0
  const flowOffset =
    runKind === 'code'
      ? activeWordOffset +
        Math.max(
          0,
          Math.min(
            activeWord?.text.length ?? 0,
            visualPosition - (activeWord?.start ?? 0),
          ),
        )
      : activeWordOffset +
        Math.max(
          0,
          Math.min(
            (activeWord?.text.length ?? 0) + 1,
            practice.state.position - (activeWord?.start ?? 0),
          ),
        )
  const attemptedUnits = practice.state.firstAttempts.filter(
    (attempt) => attempt !== 'unset',
  ).length
  const liveFirstPassAccuracy =
    attemptedUnits > 0 ? (metrics.firstAttemptCorrect / attemptedUnits) * 100 : null
  const isActivelyTyping =
    running && !paused && !coachOpen && !complete
  const guardrailActiveNow = needsAccuracyGuardrail(
    snapshotData?.summaries ?? [],
    runProfile.id,
  )
  const fatigueCheck = assessSessionFatigue({
    activeMs: metrics.activeMs,
    blockPerformances: practice.completedBlocks,
    wallMs: metrics.wallMs,
    pauses: metrics.pauses,
  })
  const keepFocus = (event: { preventDefault: () => void }): void => {
    // Toolbar clicks must not blur the hidden input (which would pause).
    event.preventDefault()
  }
  return (
    <main
      className={`app-shell practice-shell${minimal && !complete ? ' is-minimal' : ''}${paused && !complete ? ' is-paused' : ''}${isActivelyTyping ? ' is-typing' : ''}${practice.drillLabel !== undefined && !complete ? ' is-drill' : ''}`}
      data-session-kind={runKind}
    >
      {practice.drillLabel !== undefined && !complete && (
        <div className="drill-hero" aria-label="Targeted drill">
          <div className="drill-hero-copy">
            <span className="drill-hero-kicker">TARGETED DRILL</span>
            <strong>{practice.drillLabel}</strong>
          </div>
          <span className="drill-hero-elapsed" aria-label="Drill time elapsed">
            {formatTime(metrics.activeMs)}
          </span>
        </div>
      )}
      {!minimal && !complete && (
        <header className="practice-controls">
          <button
            type="button"
            className="wordmark wordmark-button"
            onMouseDown={keepFocus}
            onClick={() => {
              confirmMidSession(
                'Leave this session and return to setup?',
                'Leave session',
                () => {
                  stopInput()
                  clearActiveSessionDraft()
                  setRecoveryDraft(null)
                  draftEventsRef.current = []
                  updatePractice(null)
                  setPaused(false)
                },
              )
            }}
          >
            <span className="wordmark-num">10</span>finger
          </button>
          <div className="control-group">
            <label className="control-field">
              <span>Profile</span>
              <SelectField
                variant="compact"
                aria-label="Practice profile"
                value={runProfile.id}
                options={practiceProfiles.map((profile) => ({
                  value: profile.id,
                  label: profile.label,
                }))}
                onChange={(event) => void selectProfile(event.currentTarget.value)}
              />
            </label>
            <label className="control-field">
              <span>Session</span>
              <SelectField
                variant="compact"
                aria-label="Session mode"
                value={sessionMode}
                options={
                  runKind === 'natural'
                    ? [
                        { value: 'time', label: 'Time' },
                        { value: 'words', label: 'Words' },
                      ]
                    : [{ value: 'time', label: 'Time' }]
                }
                onChange={(event) =>
                  selectSessionMode(
                    event.currentTarget.value === 'words' ? 'words' : 'time',
                  )
                }
              />
            </label>
            <label className="control-field control-length">
              <span>{sessionMode === 'time' ? 'Target time' : 'Word count'}</span>
              <SelectField
                variant="compact"
                aria-label={sessionMode === 'time' ? 'Target duration' : 'Word count'}
                value={sessionLength}
                options={targetLengthOptions}
                onChange={(event) => {
                  const selected = targetLengthOptions.find(
                    (option) => option.value === event.currentTarget.value,
                  )
                  if (selected !== undefined) {
                    selectSessionLength(selected.value)
                  }
                }}
              />
            </label>
            {sessionMode === 'time' && practice.drillLabel === undefined && (
              <label className="control-field">
                <span>Structure</span>
                <SelectField
                  variant="compact"
                  aria-label="Session structure"
                  value={practice.structure}
                  options={[
                    { value: 'structured', label: '5 blocks' },
                    { value: 'continuous', label: 'Continuous' },
                  ]}
                  onChange={(event) =>
                    selectSessionStructure(
                      event.currentTarget.value === 'continuous'
                        ? 'continuous'
                        : 'structured',
                    )
                  }
                />
              </label>
            )}
            <span className="control-divider" aria-hidden="true" />
            <button
              className="quiet-button sound-toggle"
              type="button"
              aria-pressed={activeSettings.soundEnabled ?? false}
              onMouseDown={keepFocus}
              onClick={() => {
                const nextSound = !(activeSettings.soundEnabled ?? false)
                soundEnabledRef.current = nextSound
                if (nextSound) {
                  setSoundSettings({
                    profile: activeSettings.soundProfile ?? 'tactile',
                    volume: activeSettings.soundVolume ?? 70,
                  })
                  void playSoundPreview()
                }
                patchSettings({ soundEnabled: nextSound })
                focusTypingInput()
              }}
            >
              {activeSettings.soundEnabled ? 'Sound on' : 'Sound off'}
            </button>
            <button
              className="quiet-button restart-button"
              type="button"
              onMouseDown={keepFocus}
              onClick={() =>
                requestRestart({
                  profileId: runProfile.id,
                  mode: sessionMode,
                  length: sessionLength,
                })
              }
            >
              Restart
            </button>
            <button
              className="quiet-button pause-button"
              type="button"
              onMouseDown={keepFocus}
              onClick={() => {
                handleNormalizedEvent(
                  {
                    kind: 'blur',
                    t: performance.now(),
                  },
                  { explicitPause: true },
                )
                stopInput()
              }}
            >
              Pause <kbd className="keycap keycap-inline">Esc</kbd>
            </button>
          </div>
          <button
            className="minimal-toggle"
            type="button"
            aria-pressed={minimal}
            onMouseDown={keepFocus}
            onClick={() => {
              setMinimal(true)
              focusTypingInput()
            }}
          >
            Hide controls
          </button>
        </header>
      )}

      {minimal && !complete && (
        <button
          className="minimal-toggle is-minimal-toggle"
          type="button"
          aria-pressed={minimal}
          onMouseDown={keepFocus}
          onClick={() => {
            setMinimal(false)
            focusTypingInput()
          }}
        >
          Show controls
        </button>
      )}

      {appError !== null && (
        <p className="notice error-notice top-notice" role="alert">
          {appError}
        </p>
      )}

      {pendingConfirm !== null && !complete && (
        <div className="practice-confirm-bar" role="alertdialog" aria-label="Confirm session change">
          <span>{pendingConfirm.message}</span>
          <div className="data-actions">
            <button
              type="button"
              className="primary-button is-compact"
              onMouseDown={keepFocus}
              onClick={pendingConfirm.onConfirm}
            >
              {pendingConfirm.confirmLabel}
            </button>
            <button
              type="button"
              className="quiet-button"
              onMouseDown={keepFocus}
              onClick={() => {
                setPendingConfirm(null)
                resumePractice()
              }}
            >
              Keep typing
            </button>
          </div>
        </div>
      )}

      {!minimal && !complete && (
        <section className="focus-summary" aria-label="Session focus">
          <div className="focus-summary-row">
            <span className="focus-summary-label">
              {practice.drillLabel ?? 'Today’s plan'}
            </span>
            {practice.plan.focus.length > 0 ? (
              <div className="focus-summary-chips">
                {practice.plan.focus.map((focus) => (
                  <span className="focus-chip" key={focus.key}>
                    <strong>{focus.key}</strong>
                    <span>{focus.reason}</span>
                  </span>
                ))}
              </div>
            ) : (
              <span className="focus-summary-note">
                Baseline session
              </span>
            )}
            <button
              type="button"
              className="coach-toggle-button"
              aria-expanded={coachOpen}
              onMouseDown={keepFocus}
              onClick={() => {
                if (coachOpen) {
                  setCoachOpen(false)
                  if (paused) {
                    resumePractice()
                  } else {
                    focusTypingInput()
                  }
                } else {
                  if (
                    practice.state.startedAt !== null &&
                    practice.state.phase !== 'finished'
                  ) {
                    handleNormalizedEvent({
                      kind: 'blur',
                      t: performance.now(),
                    })
                    stopInput()
                  }
                  setCoachOpen(true)
                }
              }}
            >
              {coachOpen ? 'Hide coach' : 'Why this plan?'}
            </button>
          </div>
          {(practice.plan.reviewKeys.length > 0 ||
            practice.plan.bigrams.length > 0 ||
            guardrailActiveNow) && (
            <div className="focus-summary-meta">
              {practice.plan.reviewKeys.length > 0 && (
                <span>
                  Due review: {practice.plan.reviewKeys.join(', ')}
                </span>
              )}
              {practice.plan.bigrams.length > 0 && (
                <span>
                  Weak combinations:{' '}
                  {practice.plan.bigrams
                    .slice(0, 6)
                    .map((bigram) => bigram.replace(/ /g, '␣'))
                    .join(', ')}
                </span>
              )}
              {guardrailActiveNow && (
                <span>
                  Accuracy guardrail: pace eased 10% until 96%+
                </span>
              )}
            </div>
          )}
        </section>
      )}

      {!minimal && !complete && coachOpen && (
        <CoachDrawer
          narrative={practice.coachNarrative}
          onClose={() => {
            setCoachOpen(false)
            if (paused) {
              resumePractice()
            } else {
              focusTypingInput()
            }
          }}
        />
      )}

      {complete ? (
        <CompletionSummary
          target={practice.exercise.text}
          samples={practice.state.samples}
          hesitations={practice.state.hesitations}
          metrics={metrics}
          events={practice.state.events}
          currentPlan={practice.plan}
          nextPlan={nextPlan}
          recentProfileSummaries={(snapshotData?.summaries ?? [])
            .filter(
              (summary) =>
                summary.completed &&
                summary.profileId === runProfile.id &&
                summary.id !== practice.id,
            )
            .sort((a, b) => b.startedAtEpoch - a.startedAtEpoch)}
          blockPerformances={
            practice.structure === 'structured' ? practice.completedBlocks : []
          }
          saveStatus={practice.saveStatus}
          saveError={practice.saveError}
          onRetrySave={retrySave}
          onReturnToSetup={() => {
            updatePractice(null)
            setPaused(false)
          }}
          onPracticeAgain={() => requestRestart()}
          onStartDrill={(request) => {
            unlockAudio()
            void startTargetedDrill(runProfile.id, request)
          }}
        />
      ) : (
        <>
          {!minimal && (
          <section className="live-readout" aria-label="Live session metrics">
            <div className="live-metric">
              <span className="metric-label">Elapsed</span>
              <strong>{formatTime(elapsedMs)}</strong>
            </div>
            <div className="live-metric">
              <span className="metric-label">Net pace</span>
              <strong>{formatMetric(liveWpm, 1)}</strong>
              <span className="metric-unit">WPM</span>
            </div>
            <div className="live-metric">
              <span className="metric-label">First-pass accuracy</span>
              <strong>
                {liveFirstPassAccuracy === null
                  ? '—'
                  : formatMetric(liveFirstPassAccuracy, 1)}
              </strong>
              {liveFirstPassAccuracy !== null && (
                <span className="metric-unit">%</span>
              )}
            </div>
            <div
              className={`live-metric${metrics.errors > 0 ? ' has-errors' : ''}`}
            >
              <span className="metric-label">Errors</span>
              <strong>{metrics.errors}</strong>
              <span className="metric-unit">
                {metrics.corrections} corrected
              </span>
            </div>
          </section>
          )}

          {runKind === 'code' ? (
            <CodeEditorSurface
              profileLabel={runProfile.label}
              exercise={practice.exercise}
              state={practice.state}
              wordRanges={wordRanges}
              activeWordIndex={activeWordIndex}
              wrongCharacter={wrongCharacter}
              blockedPulse={blockedPulse}
              onFocusInput={focusTypingInput}
            />
          ) : (activeSettings.flowMode ?? 'paragraph') === 'paragraph' ? (
            <ParagraphFlowSurface
              exercise={practice.exercise}
              state={practice.state}
              wordRanges={wordRanges}
              activeWordIndex={activeWordIndex}
              wrongCharacter={wrongCharacter}
              blockedPulse={blockedPulse}
              onFocusInput={focusTypingInput}
            />
          ) : (
            <WordTapeSurface
              exercise={practice.exercise}
              state={practice.state}
              wordRanges={wordRanges}
              visibleWords={visibleWords}
              firstVisibleWord={firstVisibleWord}
              activeWordIndex={activeWordIndex}
              prefixOffset={prefixOffset}
              flowOffset={flowOffset}
              flowWordGap={FLOW_WORD_GAP}
              wrongCharacter={wrongCharacter}
              blockedPulse={blockedPulse}
              isActivelyTyping={isActivelyTyping}
              liveWpm={liveWpm}
              reducedMotion={activeSettings.reducedMotion}
              themeKey={`${activeSettings.theme}:${activeSettings.themePreset ?? 'graphite'}`}
              onFocusInput={focusTypingInput}
            />
          )}

          {!minimal && activeSettings.showHandGuide && (() => {
            const targetChar =
              practice.state.phase === 'error'
                ? expectedCharacter
                : practice.state.target[practice.state.position]
            const activeFinger =
              targetChar !== undefined ? fingerFor(targetChar) : null
            const activeRecipe =
              targetChar !== undefined ? describeKeystroke(targetChar) : null
            const focusSet = new Set(practice.plan.focus.map((f) => f.key))
            const isHighlighted =
              practice.state.phase === 'error' ||
              (targetChar !== undefined && focusSet.has(targetChar)) ||
              (activeRecipe !== null && activeRecipe.layer !== 'base')
            const leftFingers = ['pinky', 'ring', 'middle', 'index', 'thumb'] as const
            const rightFingers = ['thumb', 'index', 'middle', 'ring', 'pinky'] as const
            return (
              <div
                className={`hand-guide-strip${isHighlighted ? ' is-highlighted' : ''}`}
                aria-hidden="true"
              >
                <div className="hand-cluster">
                  {leftFingers.map((finger) => {
                    const intended =
                      activeFinger !== null &&
                      activeFinger.hand === 'left' &&
                      activeFinger.finger === finger
                    return (
                      <span
                        key={`left-${finger}`}
                        data-finger={finger}
                        className={`finger-bar${intended ? ' is-intended' : ''}${intended && practice.state.phase === 'error' ? ' is-error-finger' : ''}`}
                      />
                    )
                  })}
                </div>
                {activeRecipe !== null && activeRecipe.layer !== 'base' && (
                  <span className="hand-chord-tag">{activeRecipe.chord}</span>
                )}
                <div className="hand-cluster">
                  {rightFingers.map((finger) => {
                    const intended =
                      activeFinger !== null &&
                      activeFinger.hand === 'right' &&
                      activeFinger.finger === finger
                    return (
                      <span
                        key={`right-${finger}`}
                        data-finger={finger}
                        className={`finger-bar${intended ? ' is-intended' : ''}${intended && practice.state.phase === 'error' ? ' is-error-finger' : ''}`}
                      />
                    )
                  })}
                </div>
              </div>
            )
          })()}

          {(() => {
            const isError = practice.state.phase === 'error'
            const nextChar = practice.state.target[practice.state.position]
            const nextRecipe =
              !isError &&
              runKind === 'code' &&
              (activeSettings.showChordAhead ?? true) &&
              nextChar !== undefined
                ? describeKeystroke(nextChar)
                : null
            const showChordHint =
              nextRecipe !== null &&
              (nextRecipe.layer === 'altgr' || nextRecipe.dead)
            const visible = isError || showChordHint
            return (
              <div
                className={`correction-hint${visible ? ' is-visible' : ''}${isError ? ' is-error-hint' : ''}`}
                role="status"
                aria-live="polite"
              >
                {isError ? (
                  <>
                    <span className="error-mark" aria-hidden="true">!</span>
                    <span className="error-live-detail">
                      {wrongCharacter !== undefined &&
                      expectedCharacter !== undefined ? (
                        <>
                          Typed{' '}
                          <kbd className="keycap keycap-inline">
                            {wrongCharacter === ' '
                              ? 'Space'
                              : wrongCharacter === '\n'
                                ? '↵'
                                : wrongCharacter}
                          </kbd>{' '}
                          · Expected{' '}
                          <kbd className="keycap keycap-inline">
                            {expectedCharacter === ' '
                              ? 'Space'
                              : expectedCharacter === '\n'
                                ? '↵'
                                : expectedCharacter}
                          </kbd>{' '}
                          · <kbd className="keycap keycap-inline">⌫</kbd>{' '}
                          Backspace
                        </>
                      ) : (
                        <>
                          <kbd className="keycap keycap-inline">⌫</kbd>{' '}
                          Backspace to correct
                        </>
                      )}
                      {repeatedErrors >= 2 && expectedFinger !== null && (
                        <span className="finger-tip">
                          {' '}· {expectedFinger.hand} {expectedFinger.finger}
                        </span>
                      )}
                    </span>
                  </>
                ) : showChordHint && nextRecipe !== null ? (
                  <span>
                    Next symbol <span className="mono-token">{nextChar}</span> ·{' '}
                    <span className="hand-chord-tag">{nextRecipe.chord}</span>
                  </span>
                ) : null}
              </div>
            )
          })()}

          <p className="screen-reader-status sr-only" role="status" aria-live="polite">
            {complete
              ? 'Session complete. Your results are ready.'
              : practice.state.phase === 'error'
                ? `Incorrect character. Backspace to correct. Expected ${expectedCharacter ?? 'the highlighted character'}.`
                : srWordAnnouncement}
          </p>

          {practice.blockTransition !== null && (
            <div className="stage-overlay-scrim">
              <section
                ref={blockPanelRef}
                className="block-transition-panel"
                role="region"
                aria-live="polite"
                aria-label="Block complete"
              >
                <div className="block-transition-body">
                  <span className="block-transition-kicker">
                    Stage {practice.blockTransition.completedBlock.index + 1} of{' '}
                    {practice.schedule.length} complete
                    {practice.blockTransition.completedBlock.completedByTimeCap
                      ? ' · time cap'
                      : ''}
                  </span>
                  <h2>
                    {practice.blockTransition.completedBlock.label} —{' '}
                    {formatMetric(
                      practice.blockTransition.completedBlock.netWPM,
                      1,
                    )}{' '}
                    active WPM ·{' '}
                    {formatMetric(
                      practice.blockTransition.completedBlock.firstPassAccuracy *
                        100,
                      1,
                    )}
                    % accuracy
                  </h2>
                  {practice.blockTransition.guardrailNote !== null && (
                    <p className="block-transition-guardrail">
                      {practice.blockTransition.guardrailNote}
                    </p>
                  )}
                  {fatigueCheck.shouldSuggestStop && fatigueCheck.reason !== null && (
                    <p className="block-transition-guardrail">
                      {fatigueCheck.reason}
                    </p>
                  )}
                  {practice.blockTransition.nextBlock !== null && (
                    <p className="block-transition-next">
                      <strong>
                        Next ({practice.blockTransition.nextBlock.index + 1}/
                        {practice.schedule.length}):{' '}
                        {practice.blockTransition.nextBlock.label}
                      </strong>{' '}
                      —{' '}
                      {blockGoalSummary(
                        practice.blockTransition.nextBlock,
                        runKind,
                      )}
                    </p>
                  )}
                </div>
                <div className="block-transition-actions">
                  {fatigueCheck.shouldSuggestStop && (
                    <button
                      className="quiet-button"
                      type="button"
                      onClick={() => {
                        stopInput()
                        clearActiveSessionDraft()
                        setRecoveryDraft(null)
                        updatePractice(null)
                        setPaused(false)
                      }}
                    >
                      Stop for today
                    </button>
                  )}
                  <button
                    className="primary-button"
                    type="button"
                    onClick={continueNextBlock}
                  >
                    Continue <kbd className="keycap keycap-inline">Enter</kbd>
                  </button>
                </div>
              </section>
            </div>
          )}

          {paused &&
            !coachOpen &&
            pendingConfirm === null &&
            practice.blockTransition === null && (
              <div className="stage-overlay-scrim is-pause-scrim">
                <div ref={pausePanelRef} className="pause-panel">
                  <div>
                    <h2>Paused</h2>
                    <p>
                      {fatigueCheck.shouldSuggestStop &&
                      fatigueCheck.reason !== null
                        ? fatigueCheck.reason
                        : autoPaused
                          ? 'Paused after 5 seconds without typing. Your next keystroke will resume automatically.'
                          : 'Your progress is still here. Resume whenever you are ready.'}
                    </p>
                  </div>
                  <div className="data-actions">
                    {fatigueCheck.shouldSuggestStop && (
                      <button
                        className="quiet-button"
                        type="button"
                        onClick={() => {
                          stopInput()
                          clearActiveSessionDraft()
                          setRecoveryDraft(null)
                          updatePractice(null)
                          setPaused(false)
                        }}
                      >
                        Stop for today
                      </button>
                    )}
                    <button
                      className="primary-button"
                      type="button"
                      onClick={resumePractice}
                    >
                      Resume practice <kbd className="keycap keycap-inline">Esc</kbd>
                    </button>
                  </div>
                </div>
              </div>
            )}
        </>
      )}

      {!minimal && !complete && (
        <footer className="practice-footer">
          {practice.structure === 'structured' &&
            practice.schedule.length > 1 &&
            (() => {
              const activeIdx = activeBlockIndexForPosition(
                practice.schedule,
                visualPosition,
              )
              const activeBlock = practice.schedule[activeIdx]
              if (activeBlock === undefined) return null
              const blockMs = computeBlockActiveMs(
                practice.state,
                activeBlock.start,
                activeBlock.end,
                liveTail,
                running,
              )
              const remainingMs = Math.max(0, activeBlock.targetMs - blockMs)
              const focusParts = [
                ...(activeBlock.focusKeys.length > 0
                  ? [activeBlock.focusKeys.join(', ')]
                  : []),
                ...(activeBlock.targetWords !== undefined &&
                activeBlock.targetWords.length > 0
                  ? [`words: ${activeBlock.targetWords.join(', ')}`]
                  : []),
                ...(activeBlock.targetTerms !== undefined &&
                activeBlock.targetTerms.length > 0
                  ? [`tokens: ${activeBlock.targetTerms.join(', ')}`]
                  : []),
                ...(activeBlock.reviewKeys.length > 0
                  ? [`review ${activeBlock.reviewKeys.join(', ')}`]
                  : []),
              ]
              const focusTokens = focusParts.length > 0 ? focusParts.join(' · ') : null
              return (
                <span className="block-phase-label" aria-live="polite">
                  {activeIdx + 1}/{practice.schedule.length} · {activeBlock.label}
                  {focusTokens !== null ? ` · ${focusTokens}` : ''} ·{' '}
                  {remainingMs === 0 ? 'wrapping word' : formatTime(remainingMs)}
                </span>
              )
            })()}
          {practice.structure === 'structured' &&
          practice.schedule.length > 1 ? (
            <div
              className={`progress-track is-segmented${practice.state.phase === 'error' ? ' has-error' : ''}`}
              role="progressbar"
              aria-label="Session stage progress"
              aria-valuemin={0}
              aria-valuemax={progressTotal}
              aria-valuenow={progressCount}
            >
              {practice.schedule.map((block) => {
                const span = Math.max(1, block.end - block.start)
                const filled = Math.max(
                  0,
                  Math.min(1, (practice.state.position - block.start) / span),
                )
                return (
                  <div
                    key={`${block.index}-${block.kind}`}
                    className="progress-segment"
                    style={{ flexGrow: span }}
                    title={`${block.index + 1}. ${block.label}`}
                  >
                    <span style={{ transform: `scaleX(${filled})` }} />
                  </div>
                )
              })}
            </div>
          ) : (
            <div
              className={`progress-track${practice.state.phase === 'error' ? ' has-error' : ''}`}
              role="progressbar"
              aria-label={sessionMode === 'words' ? 'Word progress' : 'Passage progress'}
              aria-valuemin={0}
              aria-valuemax={progressTotal}
              aria-valuenow={progressCount}
            >
              <span style={{ transform: `scaleX(${Math.min(1, progress)})` }} />
            </div>
          )}
          <span>{progressCount.toLocaleString()} / {progressTotal.toLocaleString()}</span>
        </footer>
      )}
    </main>
  )
}

export default PracticeExperience

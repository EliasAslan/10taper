import { useLayoutEffect, useRef } from 'react'
import gsap from 'gsap'
import {
  deadKeyLegendForCode,
  type Exercise,
  type SessionState,
} from '../../engine'
import { MOTION_EASE, prefersReducedMotion } from '../../ui/motion'
import type { WordRange } from './CodeEditorSurface'
import { WordTapeShader } from './WordTapeShader'

export interface WordTapeSurfaceProps {
  exercise: Exercise
  state: SessionState
  wordRanges: readonly WordRange[]
  visibleWords: readonly WordRange[]
  firstVisibleWord: number
  activeWordIndex: number
  prefixOffset: number
  flowOffset: number
  flowWordGap: number
  wrongCharacter: string | undefined
  blockedPulse: number
  isActivelyTyping: boolean
  liveWpm: number
  reducedMotion: boolean
  themeKey: string
  onFocusInput: () => void
}

export function WordTapeSurface({
  exercise,
  state,
  wordRanges,
  visibleWords,
  firstVisibleWord,
  activeWordIndex,
  prefixOffset,
  flowOffset,
  flowWordGap,
  wrongCharacter,
  blockedPulse,
  isActivelyTyping,
  liveWpm,
  reducedMotion,
  themeKey,
  onFocusInput,
}: WordTapeSurfaceProps) {
  const windowRef = useRef<HTMLDivElement | null>(null)
  const railRef = useRef<HTMLDivElement | null>(null)
  const caretRef = useRef<HTMLSpanElement | null>(null)
  const initializedRef = useRef(false)
  const prevWordIndexRef = useRef(activeWordIndex)

  // GSAP kinetic carriage glide along the horizontal tape
  useLayoutEffect(() => {
    const rail = railRef.current
    if (rail === null) return
    if (!initializedRef.current || reducedMotion || prefersReducedMotion()) {
      gsap.set(rail, {
        x: `${-flowOffset}ch`,
        yPercent: -50,
        force3D: true,
      })
      initializedRef.current = true
      return
    }
    gsap.to(rail, {
      x: `${-flowOffset}ch`,
      yPercent: -50,
      duration: 0.145,
      ease: MOTION_EASE,
      overwrite: 'auto',
      force3D: true,
    })
  }, [flowOffset, reducedMotion])

  // Clean fade-and-rise entrance on new exercise
  useLayoutEffect(() => {
    initializedRef.current = false
    prevWordIndexRef.current = 0
    const rail = railRef.current
    if (rail === null || reducedMotion || prefersReducedMotion()) return
    const ctx = gsap.context(() => {
      gsap.fromTo(
        rail,
        { opacity: 0 },
        { opacity: 1, duration: 0.34, ease: MOTION_EASE },
      )
    }, windowRef)
    return () => ctx.revert()
  }, [exercise.hash, reducedMotion])

  // Subtle completed-word settle & caret breath when advancing to the next word
  useLayoutEffect(() => {
    const prev = prevWordIndexRef.current
    prevWordIndexRef.current = activeWordIndex
    if (activeWordIndex <= prev || reducedMotion || prefersReducedMotion()) {
      return
    }
    const rail = railRef.current
    if (rail === null) return
    const completed = rail.querySelector<HTMLElement>(
      `[data-word-index="${activeWordIndex - 1}"]:not(.has-mistake) .practice-word-visual`,
    )
    if (completed !== null) {
      gsap.fromTo(
        completed,
        { scale: 0.98, opacity: 0.78 },
        {
          scale: 0.93,
          opacity: 0.4,
          duration: 0.28,
          ease: MOTION_EASE,
          overwrite: 'auto',
          clearProps: 'scale,opacity',
        },
      )
    }
    const caret = caretRef.current
    if (caret !== null && state.phase !== 'error') {
      gsap.fromTo(
        caret,
        { scaleY: 1.12 },
        {
          scaleY: 1,
          duration: 0.18,
          ease: MOTION_EASE,
          overwrite: 'auto',
        },
      )
    }
  }, [activeWordIndex, reducedMotion, state.phase])

  // Crisp carriage recoil on wrong / blocked keystroke
  useLayoutEffect(() => {
    if (blockedPulse <= 0 || reducedMotion || prefersReducedMotion()) return
    const caret = caretRef.current
    if (caret === null) return
    const dir = blockedPulse % 2 === 0 ? -1 : 1
    gsap
      .timeline({ overwrite: 'auto' })
      .to(caret, { x: dir * 3, duration: 0.045, ease: 'power2.out' })
      .to(caret, { x: -dir * 2, duration: 0.05, ease: 'power2.inOut' })
      .to(caret, { x: 0, duration: 0.06, ease: MOTION_EASE })
  }, [blockedPulse, reducedMotion])

  return (
    <section
      className={`typing-surface${state.phase === 'error' ? ' is-error' : ''}`}
      aria-label="Typing passage"
      aria-describedby="practice-instructions"
      onClick={onFocusInput}
    >
      <p className="sr-only" id="practice-instructions">
        Type the centered word. If a character is wrong, press Backspace before
        continuing.
      </p>
      <div
        ref={windowRef}
        className="practice-flow-window"
        data-blocked-pulse={blockedPulse > 0 ? blockedPulse % 2 : undefined}
        data-strike-pulse={
          state.phase === 'ready' && state.position > 0
            ? state.position % 2
            : undefined
        }
      >
        <WordTapeShader
          strikeTick={state.phase === 'ready' ? state.position : 0}
          wordTick={activeWordIndex}
          errorTick={blockedPulse}
          isError={state.phase === 'error'}
          isTyping={isActivelyTyping}
          wpm={liveWpm}
          reducedMotion={reducedMotion}
          themeKey={themeKey}
        />
        <span
          ref={caretRef}
          className={`tape-center-caret${state.phase === 'error' ? ' is-error-caret' : ''}`}
          aria-hidden="true"
        >
          {state.timing.pendingDeadKey !== null && (
            <span className="dead-key-caret-badge">
              {deadKeyLegendForCode(state.timing.pendingDeadKey.code)}
            </span>
          )}
        </span>
        <div
          ref={railRef}
          className="practice-flow-rail"
          data-testid="practice-text"
          aria-hidden="true"
        >
          {prefixOffset > 0 && (
            <span
              className="practice-flow-spacer"
              style={{ width: `${prefixOffset}ch` }}
              aria-hidden="true"
            />
          )}
          {visibleWords.map((word, visibleIndex) => {
            const wordIndex = firstVisibleWord + visibleIndex
            const distance = wordIndex - activeWordIndex
            const isPast = distance < 0
            const hasMistake = state.firstAttempts
              .slice(
                word.start,
                Math.min(
                  state.firstAttempts.length,
                  word.end + (wordIndex < wordRanges.length - 1 ? 1 : 0),
                ),
              )
              .some((attempt) => attempt === 'wrong')
            const isWrongSeparator =
              state.phase === 'error' && state.position - 1 === word.end
            return (
              <span
                className={`practice-word${wordIndex === activeWordIndex ? ' is-active' : ''}${isPast ? ' is-past' : ''}${hasMistake ? ' has-mistake' : ''}`}
                data-distance={distance}
                data-word-index={wordIndex}
                style={{
                  marginRight: isWrongSeparator ? '0ch' : `${flowWordGap}ch`,
                }}
                key={wordIndex}
              >
                <span className="practice-word-visual">
                  {Array.from(word.text).map((targetCharacter, offset) => {
                    const index = word.start + offset
                    const actual = state.buffer[index]
                    const isWrong =
                      state.phase === 'error' && index === state.position - 1
                    const isCurrent =
                      index === state.position && state.phase === 'ready'
                    const isJustTyped =
                      wordIndex === activeWordIndex &&
                      state.phase === 'ready' &&
                      index === state.position - 1
                    const classNames = [
                      'practice-character',
                      index < state.position && !isWrong ? 'is-typed' : '',
                      isJustTyped ? 'is-just-typed' : '',
                      isWrong ? 'is-wrong' : '',
                      isCurrent ? 'is-current' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')
                    return (
                      <span
                        className={classNames}
                        data-position={index}
                        key={index}
                      >
                        {isWrong && actual !== undefined
                          ? actual === ' '
                            ? '·'
                            : actual
                          : targetCharacter}
                      </span>
                    )
                  })}
                  {isWrongSeparator && (
                    <span className="practice-character is-wrong separator-error">
                      {wrongCharacter === ' ' ? '·' : wrongCharacter}
                    </span>
                  )}
                </span>
              </span>
            )
          })}
        </div>
      </div>
      <span className="sr-only">{exercise.text}</span>
    </section>
  )
}

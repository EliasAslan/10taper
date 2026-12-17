import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import gsap from 'gsap'
import { deadKeyLegendForCode, type Exercise, type SessionState } from '../../engine'
import { MOTION_EASE, prefersReducedMotion } from '../../ui/motion'
import type { WordRange } from './CodeEditorSurface'

export interface ParagraphFlowSurfaceProps {
  exercise: Exercise
  state: SessionState
  wordRanges: readonly WordRange[]
  activeWordIndex: number
  wrongCharacter: string | undefined
  blockedPulse?: number
  onFocusInput: () => void
}

function getOffsetRelativeTo(
  el: HTMLElement,
  ancestor: HTMLElement,
): { x: number; y: number } {
  let x = 0
  let y = 0
  let current: HTMLElement | null = el
  while (current !== null && current !== ancestor) {
    x += current.offsetLeft
    y += current.offsetTop
    current = current.offsetParent as HTMLElement | null
  }
  return { x, y }
}

interface ParagraphWordProps {
  word: WordRange
  wordIndex: number
  distance: number
  hasMistake: boolean
  isActive: boolean
  position: number
  phase: SessionState['phase']
  activeWrongChar: string | undefined
}

const ParagraphWord = memo(function ParagraphWord({
  word,
  wordIndex,
  distance,
  hasMistake,
  isActive,
  position,
  phase,
  activeWrongChar,
}: ParagraphWordProps) {
  const isPast = distance < 0
  const isNext = distance === 1
  const isCursorAtWordEnd = isActive && phase !== 'error' && position === word.end
  const isWrongSeparator = isActive && phase === 'error' && position - 1 === word.end

  return (
    <span
      className={`paragraph-word practice-word${isActive ? ' is-active' : ''}${isPast ? ' is-past' : ''}${isNext ? ' is-next' : ''}${hasMistake ? ' has-mistake' : ''}`}
      data-distance={distance}
      data-word-index={wordIndex}
    >
      {Array.from(word.text).map((targetChar, charOffset) => {
        const index = word.start + charOffset
        const isWrong = isActive && phase === 'error' && index === position - 1
        const isCurrent = isActive && phase === 'ready' && index === position
        const isTyped = isPast || (index < position && !isWrong)
        const isJustTyped =
          isActive && phase === 'ready' && index === position - 1
        const classNames = [
          'practice-character',
          isTyped ? 'is-typed' : '',
          isJustTyped ? 'is-just-typed' : '',
          isWrong ? 'is-wrong' : '',
          isCurrent ? 'is-current' : '',
        ]
          .filter(Boolean)
          .join(' ')

        return (
          <span
            key={index}
            className={classNames}
            data-position={index}
          >
            {isWrong && activeWrongChar !== undefined
              ? activeWrongChar === ' '
                ? '·'
                : activeWrongChar
              : targetChar}
          </span>
        )
      })}
      {isWrongSeparator && (
        <span className="practice-character is-wrong separator-error">
          {activeWrongChar === ' ' ? '·' : activeWrongChar}
        </span>
      )}
      {isCursorAtWordEnd && (
        <span className="practice-caret" aria-hidden="true" />
      )}
      {isWrongSeparator && (
        <span
          className="practice-caret is-error-caret"
          aria-hidden="true"
        />
      )}
    </span>
  )
}, areParagraphWordsEqual)

function areParagraphWordsEqual(
  prev: ParagraphWordProps,
  next: ParagraphWordProps,
): boolean {
  if (
    prev.word !== next.word ||
    prev.wordIndex !== next.wordIndex ||
    prev.isActive !== next.isActive ||
    prev.hasMistake !== next.hasMistake
  ) {
    return false
  }
  // Inactive words distinguish past (< 0), immediate lookahead (=== 1), and further upcoming (> 1).
  if (!next.isActive && !prev.isActive) {
    const prevBucket = prev.distance < 0 ? -1 : prev.distance === 1 ? 1 : 2
    const nextBucket = next.distance < 0 ? -1 : next.distance === 1 ? 1 : 2
    return prevBucket === nextBucket
  }
  return (
    prev.position === next.position &&
    prev.phase === next.phase &&
    prev.activeWrongChar === next.activeWrongChar
  )
}

export function ParagraphFlowSurface({
  exercise,
  state,
  wordRanges,
  activeWordIndex,
  wrongCharacter,
  blockedPulse = 0,
  onFocusInput,
}: ParagraphFlowSurfaceProps) {
  const innerRef = useRef<HTMLDivElement | null>(null)
  const caretRef = useRef<HTMLSpanElement | null>(null)
  const caretInitializedRef = useRef(false)
  const caretQuickXRef = useRef<gsap.QuickToFunc | null>(null)
  const caretQuickYRef = useRef<gsap.QuickToFunc | null>(null)
  const metricsRef = useRef<{ fontSize: number; lineHeight: number }>({
    fontSize: 26,
    lineHeight: 46,
  })
  const [resizeTick, setResizeTick] = useState(0)
  const [scrollY, setScrollY] = useState(0)
  const [caret, setCaret] = useState<{
    x: number
    y: number
    height: number
    isError: boolean
  } | null>(null)

  const windowEnd = Math.min(
    wordRanges.length,
    Math.max(96, activeWordIndex + 64),
  )
  const visibleWords = wordRanges.slice(0, windowEnd)

  useEffect(() => {
    const inner = innerRef.current
    if (inner === null) return
    const updateMetrics = (): void => {
      const style = window.getComputedStyle(inner)
      const fontSize = parseFloat(style.fontSize) || 26
      const lineHeight = parseFloat(style.lineHeight) || Math.round(fontSize * 1.78)
      metricsRef.current = { fontSize, lineHeight }
      setResizeTick((v) => v + 1)
    }
    updateMetrics()
    const observer =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(updateMetrics)
        : null
    observer?.observe(inner)
    window.addEventListener('resize', updateMetrics)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', updateMetrics)
    }
  }, [])

  useLayoutEffect(() => {
    const inner = innerRef.current
    if (inner === null) return

    const activeWordEl = inner.querySelector<HTMLElement>(
      '.practice-word.is-active',
    )
    if (activeWordEl !== null) {
      const lineHeight =
        metricsRef.current.lineHeight > 0
          ? metricsRef.current.lineHeight
          : Math.max(32, activeWordEl.offsetHeight)
      const nextScroll = Math.max(0, activeWordEl.offsetTop - lineHeight)
      setScrollY((prev) => (Math.abs(prev - nextScroll) < 1 ? prev : nextScroll))
    }

    const currentTarget =
      inner.querySelector<HTMLElement>('.practice-character.is-current') ??
      inner.querySelector<HTMLElement>('.practice-caret')
    const wrongTarget =
      currentTarget === null
        ? inner.querySelector<HTMLElement>('.practice-character.is-wrong')
        : null
    const target = currentTarget ?? wrongTarget
    if (target === null) {
      setCaret(null)
      return
    }
    const wordEl = target.closest<HTMLElement>('.paragraph-word')
    const rel = getOffsetRelativeTo(target, inner)
    const caretHeight = Math.round(metricsRef.current.fontSize * 1.24)
    const caretX = rel.x + (wrongTarget !== null ? target.offsetWidth : 0)
    const wordTop = wordEl !== null ? wordEl.offsetTop : rel.y
    const wordHeight =
      wordEl !== null ? wordEl.offsetHeight : Math.max(24, target.offsetHeight)
    const caretY = wordTop + Math.round((wordHeight - caretHeight) / 2)
    setCaret({
      x: caretX,
      y: caretY,
      height: caretHeight,
      isError: state.phase === 'error',
    })
  }, [activeWordIndex, resizeTick, state.phase, state.position, windowEnd])

  // GSAP-driven smooth line scroll
  useLayoutEffect(() => {
    const inner = innerRef.current
    if (inner === null) return
    if (prefersReducedMotion()) {
      gsap.set(inner, { y: -scrollY, force3D: true })
    } else {
      gsap.to(inner, {
        y: -scrollY,
        duration: 0.24,
        ease: MOTION_EASE,
        overwrite: 'auto',
        force3D: true,
      })
    }
  }, [scrollY])

  // GSAP quickTo smooth caret glide (snaps on initial mount)
  useLayoutEffect(() => {
    const caretEl = caretRef.current
    if (caretEl === null || caret === null) {
      caretInitializedRef.current = false
      caretQuickXRef.current = null
      caretQuickYRef.current = null
      return
    }
    if (!caretInitializedRef.current || prefersReducedMotion()) {
      gsap.set(caretEl, { x: caret.x, y: caret.y, force3D: true })
      caretInitializedRef.current = true
      caretQuickXRef.current = gsap.quickTo(caretEl, 'x', {
        duration: 0.085,
        ease: MOTION_EASE,
        force3D: true,
      })
      caretQuickYRef.current = gsap.quickTo(caretEl, 'y', {
        duration: 0.11,
        ease: MOTION_EASE,
        force3D: true,
      })
      return
    }
    caretQuickXRef.current?.(caret.x)
    caretQuickYRef.current?.(caret.y)
  }, [caret])

  // Clean fade-in on new exercise load
  useLayoutEffect(() => {
    const inner = innerRef.current
    if (inner === null || prefersReducedMotion()) return
    const ctx = gsap.context(() => {
      gsap.fromTo(
        inner,
        { opacity: 0 },
        { opacity: 1, duration: 0.28, ease: MOTION_EASE },
      )
    }, innerRef)
    return () => ctx.revert()
  }, [exercise.hash])

  const pendingDead = state.timing.pendingDeadKey
  const deadGlyph =
    pendingDead !== null ? deadKeyLegendForCode(pendingDead.code) : null

  return (
    <section
      className={`typing-surface paragraph-surface${state.phase === 'error' ? ' is-error' : ''}`}
      aria-label="Typing passage"
      aria-describedby="practice-instructions"
      onClick={onFocusInput}
    >
      <p className="sr-only" id="practice-instructions">
        Type the passage. If a character is wrong, press Backspace before
        continuing.
      </p>

      <div className="paragraph-viewport">
        <div
          ref={innerRef}
          className="paragraph-inner"
          data-testid="practice-text"
          data-blocked-pulse={blockedPulse > 0 ? blockedPulse % 2 : undefined}
          aria-hidden="true"
        >
          {caret !== null && (
            <span
              ref={caretRef}
              className={`smooth-caret${caret.isError ? ' is-error-caret' : ''}${deadGlyph !== null ? ' has-dead-key' : ''}`}
              aria-hidden="true"
              style={{
                height: `${caret.height}px`,
              }}
            >
              {deadGlyph !== null && (
                <span className="dead-key-caret-badge">{deadGlyph}</span>
              )}
            </span>
          )}

          {visibleWords.map((word, wordIndex) => {
            const distance = wordIndex - activeWordIndex
            const isActive = wordIndex === activeWordIndex
            let hasMistake = false
            const checkEnd = Math.min(
              state.firstAttempts.length,
              word.end + (wordIndex < wordRanges.length - 1 ? 1 : 0),
            )
            for (let p = word.start; p < checkEnd; p += 1) {
              if (state.firstAttempts[p] === 'wrong') {
                hasMistake = true
                break
              }
            }

            return (
              <ParagraphWord
                key={wordIndex}
                word={word}
                wordIndex={wordIndex}
                distance={distance}
                hasMistake={hasMistake}
                isActive={isActive}
                position={isActive ? state.position : -1}
                phase={isActive ? state.phase : 'ready'}
                activeWrongChar={isActive ? wrongCharacter : undefined}
              />
            )
          })}
        </div>
      </div>

      <span className="sr-only">{exercise.text}</span>
    </section>
  )
}

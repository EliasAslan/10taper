import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { deadKeyLegendForCode, type Exercise, type SessionState } from '../../engine'
import { tokenizeCodeBlock } from './codeHighlight'

export interface WordRange {
  text: string
  start: number
  end: number
}

export interface CodeEditorSurfaceProps {
  profileLabel: string
  exercise: Exercise
  state: SessionState
  wordRanges: readonly WordRange[]
  activeWordIndex: number
  wrongCharacter: string | undefined
  blockedPulse?: number
  onFocusInput: () => void
}

interface CodeBlockSlice {
  id: string
  startWordIndex: number
  lines: readonly WordRange[]
}

function buildCodeBlocks(
  exercise: Exercise,
  wordRanges: readonly WordRange[],
): CodeBlockSlice[] {
  const blocks = exercise.snippetBlocks
  if (blocks === undefined || blocks.length === 0) {
    return [
      {
        id: 'block-0',
        startWordIndex: 0,
        lines: wordRanges,
      },
    ]
  }

  const result: CodeBlockSlice[] = []
  let offset = 0
  for (const block of blocks) {
    if (offset >= wordRanges.length) break
    const slice = wordRanges.slice(offset, offset + block.lineCount)
    if (slice.length > 0) {
      result.push({
        id: `${block.id}-${offset}`,
        startWordIndex: offset,
        lines: slice,
      })
    }
    offset += block.lineCount
  }

  if (offset < wordRanges.length) {
    result.push({
      id: `tail-${offset}`,
      startWordIndex: offset,
      lines: wordRanges.slice(offset),
    })
  }

  return result
}

function countLeadingSpaces(text: string): number {
  let count = 0
  while (count < text.length && text[count] === ' ') {
    count += 1
  }
  return count
}

export function CodeEditorSurface({
  profileLabel,
  exercise,
  state,
  wordRanges,
  activeWordIndex,
  wrongCharacter,
  blockedPulse = 0,
  onFocusInput,
}: CodeEditorSurfaceProps) {
  const blocks = useMemo(
    () => buildCodeBlocks(exercise, wordRanges),
    [exercise, wordRanges],
  )

  const currentBlockIndex = Math.max(
    0,
    blocks.findIndex(
      (block) =>
        activeWordIndex >= block.startWordIndex &&
        activeWordIndex < block.startWordIndex + block.lines.length,
    ),
  )
  const currentBlock = blocks[currentBlockIndex] ?? blocks[0]

  const lineTokens = useMemo(
    () =>
      currentBlock === undefined
        ? []
        : tokenizeCodeBlock(currentBlock.lines.map((line) => line.text)),
    [currentBlock],
  )

  const activeLineOffset =
    currentBlock === undefined
      ? 0
      : Math.max(0, activeWordIndex - currentBlock.startWordIndex)
  const activeLine = currentBlock?.lines[activeLineOffset]
  const column =
    activeLine === undefined
      ? 1
      : Math.max(1, state.position - activeLine.start + 1)

  const activeLeadingSpaces =
    activeLine === undefined ? 0 : countLeadingSpaces(activeLine.text)
  const isOnLeadingIndent =
    activeLine !== undefined &&
    activeLeadingSpaces > 0 &&
    state.phase === 'ready' &&
    state.position >= activeLine.start &&
    state.position < activeLine.start + activeLeadingSpaces

  const bodyRef = useRef<HTMLDivElement | null>(null)
  const fontSizeRef = useRef(17)
  const [resizeTick, setResizeTick] = useState(0)
  const [caretPos, setCaretPos] = useState<{
    x: number
    y: number
    height: number
    isError: boolean
  } | null>(null)

  useEffect(() => {
    const body = bodyRef.current
    if (body === null) return
    const updateMetrics = (): void => {
      fontSizeRef.current = parseFloat(window.getComputedStyle(body).fontSize) || 17
      setResizeTick((v) => v + 1)
    }
    updateMetrics()
    const observer =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(updateMetrics)
        : null
    observer?.observe(body)
    window.addEventListener('resize', updateMetrics)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', updateMetrics)
    }
  }, [currentBlock?.id])

  useLayoutEffect(() => {
    const body = bodyRef.current
    if (body === null) return
    const currentTarget =
      body.querySelector<HTMLElement>('.practice-character.is-current') ??
      body.querySelector<HTMLElement>('.practice-caret')
    const wrongTarget =
      currentTarget === null
        ? body.querySelector<HTMLElement>('.practice-character.is-wrong')
        : null
    const target = currentTarget ?? wrongTarget
    if (target === null) {
      setCaretPos(null)
      return
    }
    const lineEl = target.closest<HTMLElement>('.code-line')
    const bodyRect = body.getBoundingClientRect()
    const targetRect = target.getBoundingClientRect()
    const lineRect = (lineEl ?? target).getBoundingClientRect()
    const caretHeight = Math.round(fontSizeRef.current * 1.24)
    const caretX =
      targetRect.left -
      bodyRect.left +
      body.scrollLeft +
      (wrongTarget !== null ? targetRect.width : 0)
    const caretY =
      lineRect.top -
      bodyRect.top +
      body.scrollTop +
      Math.round((lineRect.height - caretHeight) / 2)

    setCaretPos({
      x: caretX,
      y: caretY,
      height: caretHeight,
      isError: state.phase === 'error',
    })

    // Keep active cursor comfortably in view horizontally and vertically
    const marginX = 56
    const gutterOffset = 54
    const visibleLeft = body.scrollLeft + gutterOffset
    const visibleRight = body.scrollLeft + body.clientWidth - marginX
    if (caretX > visibleRight) {
      body.scrollLeft = Math.max(0, caretX - body.clientWidth + marginX)
    } else if (caretX < visibleLeft) {
      body.scrollLeft = Math.max(0, caretX - gutterOffset - 12)
    }

    const marginY = 36
    if (caretY + caretHeight > body.scrollTop + body.clientHeight - marginY) {
      body.scrollTop = Math.max(
        0,
        caretY + caretHeight - body.clientHeight + marginY,
      )
    } else if (caretY < body.scrollTop + marginY) {
      body.scrollTop = Math.max(0, caretY - marginY)
    }
  }, [currentBlock?.id, resizeTick, state.phase, state.position])

  const pendingDead = state.timing.pendingDeadKey
  const deadGlyph =
    pendingDead !== null ? deadKeyLegendForCode(pendingDead.code) : null

  return (
    <section
      className={`typing-surface code-editor-surface${state.phase === 'error' ? ' is-error' : ''}`}
      aria-label="Code typing passage"
      aria-describedby="practice-instructions"
      onClick={onFocusInput}
    >
      <p className="sr-only" id="practice-instructions">
        Type the code block. Press Tab on leading indentation or type spaces
        manually. Press Enter at the end of each line. If a character is wrong,
        press Backspace before continuing.
      </p>

      <div className="code-editor" aria-hidden="true">
        <div className="code-editor-header">
          <div className="code-editor-title">
            <span className="code-editor-lang">{profileLabel}</span>
            {isOnLeadingIndent && (
              <span className="code-indent-hint">
                <kbd className="keycap keycap-inline">Tab</kbd> indent
              </span>
            )}
          </div>
          <span className="code-editor-meta">
            <span>
              Block {currentBlockIndex + 1}/{blocks.length}
            </span>
            <span>
              Ln {activeLineOffset + 1}, Col {column}
            </span>
          </span>
        </div>

        <div
          key={currentBlock?.id ?? 'empty'}
          ref={bodyRef}
          className="code-editor-body"
          data-testid="practice-text"
          data-blocked-pulse={blockedPulse > 0 ? blockedPulse % 2 : undefined}
        >
          {caretPos !== null && (
            <span
              className={`smooth-caret${caretPos.isError ? ' is-error-caret' : ''}${deadGlyph !== null ? ' has-dead-key' : ''}`}
              aria-hidden="true"
              style={{
                height: `${caretPos.height}px`,
                transform: `translate3d(${caretPos.x}px, ${caretPos.y}px, 0)`,
              }}
            >
              {deadGlyph !== null && (
                <span className="dead-key-caret-badge">{deadGlyph}</span>
              )}
            </span>
          )}
          {currentBlock?.lines.map((line, lineOffset) => {
            const wordIndex = currentBlock.startWordIndex + lineOffset
            const distance = wordIndex - activeWordIndex
            const isActiveLine = distance === 0
            const isCompletedLine = distance < 0
            const isJustCompletedLine = distance === -1
            const tokens = lineTokens[lineOffset] ?? []
            const leadingSpaces = countLeadingSpaces(line.text)
            const isCursorAtLineEnd =
              state.phase !== 'error' && state.position === line.end
            const isWrongSeparator =
              state.phase === 'error' && state.position - 1 === line.end
            const isLastLineInBlock =
              lineOffset === currentBlock.lines.length - 1 &&
              currentBlockIndex === blocks.length - 1

            return (
              <div
                key={wordIndex}
                className={`code-line practice-word${isActiveLine ? ' is-active' : ''}${isCompletedLine ? ' is-completed' : ''}${isJustCompletedLine ? ' is-just-completed' : ''}`}
                data-distance={distance}
                data-word-index={wordIndex}
                data-line-number={lineOffset + 1}
              >
                <span className="code-gutter">{lineOffset + 1}</span>
                <span className="code-line-content">
                  {Array.from(line.text).map((targetChar, charOffset) => {
                    const index = line.start + charOffset
                    const actual = state.buffer[index]
                    const isWrong =
                      state.phase === 'error' && index === state.position - 1
                    const isCurrent =
                      index === state.position && state.phase === 'ready'
                    const isTyped = index < state.position && !isWrong
                    const isJustTyped =
                      isActiveLine &&
                      state.phase === 'ready' &&
                      index === state.position - 1
                    const tokenKind = tokens[charOffset] ?? 'plain'
                    const isIndentSpace = charOffset < leadingSpaces
                    const isIndentGuide = isIndentSpace && charOffset % 2 === 0
                    const displayChar =
                      isWrong && actual !== undefined
                        ? actual === ' '
                          ? '·'
                          : actual
                        : targetChar

                    const classNames = [
                      'practice-character',
                      `token-${tokenKind}`,
                      isIndentSpace ? 'is-indent-space' : '',
                      isIndentGuide ? 'is-indent-guide' : '',
                      isTyped ? 'is-typed' : '',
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
                        {displayChar}
                      </span>
                    )
                  })}
                  {isWrongSeparator && (
                    <span className="practice-character is-wrong separator-error">
                      {wrongCharacter === ' ' ? '·' : wrongCharacter}
                    </span>
                  )}
                  {isCursorAtLineEnd && (
                    <span className="practice-caret" aria-hidden="true" />
                  )}
                  {isWrongSeparator && (
                    <span
                      className="practice-caret is-error-caret"
                      aria-hidden="true"
                    />
                  )}
                  {!isLastLineInBlock && (
                    <span
                      className={`code-newline-hint${isCursorAtLineEnd ? ' is-next' : ''}`}
                    >
                      ↵
                    </span>
                  )}
                </span>
              </div>
            )
          })}
        </div>
      </div>

      <span className="sr-only">{exercise.text}</span>
    </section>
  )
}

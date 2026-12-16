import { useCallback, useEffect, useRef, useState } from 'react'
import type { Layer } from '../engine/types'
import {
  DEAD_KEY_CHARS,
  REQUIRED_CHARS,
  detectLayer,
  modifierLabel,
  safeAltGraph,
  visible,
} from './layout'
import './diagnostic.css'

interface LogEntry {
  id: number
  wallMs: number
  kind: string
  t: number
  code: string
  key: string
  keyCode: number
  repeat: boolean
  layer: Layer | null
  data: string | null
  inputType: string
  isComposing: boolean
  altGraph: boolean
  modifiers: string
  value: string
}

type CopyState = 'idle' | 'copied' | 'error'

function KeyboardDiagnostic() {
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const nextId = useRef(1)

  const [entries, setEntries] = useState<LogEntry[]>([])
  const [seen, setSeen] = useState<Set<string>>(() => new Set())
  const [lastKey, setLastKey] = useState<LogEntry | null>(null)
  const [focused, setFocused] = useState(false)
  const [composing, setComposing] = useState(false)
  const [layoutMap, setLayoutMap] = useState<Array<[string, string]>>([])
  const [copyState, setCopyState] = useState<CopyState>('idle')

  const append = useCallback((entry: Omit<LogEntry, 'id' | 'wallMs'>) => {
    const next: LogEntry = {
      ...entry,
      id: nextId.current,
      wallMs: performance.now(),
    }
    nextId.current += 1
    setEntries((previous) => [next, ...previous].slice(0, 200))
  }, [])

  useEffect(() => {
    const element = textareaRef.current
    if (!element) {
      return
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      const entry: Omit<LogEntry, 'id' | 'wallMs'> = {
        kind: 'keydown',
        t: event.timeStamp,
        code: event.code,
        key: event.key,
        keyCode: event.keyCode,
        repeat: event.repeat,
        layer: detectLayer(event),
        data: null,
        inputType: '',
        isComposing: event.isComposing,
        altGraph: safeAltGraph(event),
        modifiers: modifierLabel(event),
        value: element.value,
      }
      append(entry)
      setLastKey({ ...entry, id: nextId.current, wallMs: performance.now() })
    }

    const handleKeyUp = (event: KeyboardEvent) => {
      append({
        kind: 'keyup',
        t: event.timeStamp,
        code: event.code,
        key: event.key,
        keyCode: event.keyCode,
        repeat: event.repeat,
        layer: detectLayer(event),
        data: null,
        inputType: '',
        isComposing: event.isComposing,
        altGraph: safeAltGraph(event),
        modifiers: modifierLabel(event),
        value: element.value,
      })
    }

    const handleBeforeInput = (event: InputEvent) => {
      append({
        kind: 'beforeinput',
        t: event.timeStamp,
        code: '',
        key: '',
        keyCode: 0,
        repeat: false,
        layer: null,
        data: event.data,
        inputType: event.inputType,
        isComposing: event.isComposing,
        altGraph: false,
        modifiers: '',
        value: element.value,
      })
    }

    const handleInput = (event: InputEvent) => {
      const data = event.data
      if (data !== null && data.length > 0) {
        setSeen((previous) => {
          let changed = false
          const next = new Set(previous)
          for (const character of Array.from(data)) {
            if (!next.has(character)) {
              next.add(character)
              changed = true
            }
          }
          return changed ? next : previous
        })
      }

      append({
        kind: 'input',
        t: event.timeStamp,
        code: '',
        key: '',
        keyCode: 0,
        repeat: false,
        layer: null,
        data,
        inputType: event.inputType,
        isComposing: event.isComposing,
        altGraph: false,
        modifiers: '',
        value: element.value,
      })
    }

    const handleCompositionStart = (event: CompositionEvent) => {
      setComposing(true)
      append({
        kind: 'compositionstart',
        t: event.timeStamp,
        code: '',
        key: '',
        keyCode: 0,
        repeat: false,
        layer: 'dead',
        data: event.data,
        inputType: '',
        isComposing: true,
        altGraph: false,
        modifiers: '',
        value: element.value,
      })
    }

    const handleCompositionUpdate = (event: CompositionEvent) => {
      append({
        kind: 'compositionupdate',
        t: event.timeStamp,
        code: '',
        key: '',
        keyCode: 0,
        repeat: false,
        layer: 'dead',
        data: event.data,
        inputType: '',
        isComposing: true,
        altGraph: false,
        modifiers: '',
        value: element.value,
      })
    }

    const handleCompositionEnd = (event: CompositionEvent) => {
      setComposing(false)
      append({
        kind: 'compositionend',
        t: event.timeStamp,
        code: '',
        key: '',
        keyCode: 0,
        repeat: false,
        layer: 'dead',
        data: event.data,
        inputType: '',
        isComposing: false,
        altGraph: false,
        modifiers: '',
        value: element.value,
      })
    }

    const handleFocus = (event: FocusEvent) => {
      setFocused(true)
      append({
        kind: 'focus',
        t: event.timeStamp,
        code: '',
        key: '',
        keyCode: 0,
        repeat: false,
        layer: null,
        data: null,
        inputType: '',
        isComposing: false,
        altGraph: false,
        modifiers: '',
        value: element.value,
      })
    }

    const handleBlur = (event: FocusEvent) => {
      setFocused(false)
      setComposing(false)
      append({
        kind: 'blur',
        t: event.timeStamp,
        code: '',
        key: '',
        keyCode: 0,
        repeat: false,
        layer: null,
        data: null,
        inputType: '',
        isComposing: false,
        altGraph: false,
        modifiers: '',
        value: element.value,
      })
    }

    element.addEventListener('keydown', handleKeyDown)
    element.addEventListener('keyup', handleKeyUp)
    element.addEventListener('beforeinput', handleBeforeInput)
    element.addEventListener('input', handleInput)
    element.addEventListener('compositionstart', handleCompositionStart)
    element.addEventListener('compositionupdate', handleCompositionUpdate)
    element.addEventListener('compositionend', handleCompositionEnd)
    element.addEventListener('focus', handleFocus)
    element.addEventListener('blur', handleBlur)

    return () => {
      element.removeEventListener('keydown', handleKeyDown)
      element.removeEventListener('keyup', handleKeyUp)
      element.removeEventListener('beforeinput', handleBeforeInput)
      element.removeEventListener('input', handleInput)
      element.removeEventListener('compositionstart', handleCompositionStart)
      element.removeEventListener('compositionupdate', handleCompositionUpdate)
      element.removeEventListener('compositionend', handleCompositionEnd)
      element.removeEventListener('focus', handleFocus)
      element.removeEventListener('blur', handleBlur)
    }
  }, [append])

  useEffect(() => {
    type KeyboardLayoutApi = {
      getLayoutMap?: () => Promise<Map<string, string>>
    }
    const keyboard = (navigator as Navigator & { keyboard?: KeyboardLayoutApi })
      .keyboard

    if (!keyboard?.getLayoutMap) {
      return
    }

    keyboard
      .getLayoutMap()
      .then((map) => setLayoutMap([...map.entries()]))
      .catch(() => setLayoutMap([]))
  }, [])

  useEffect(() => {
    textareaRef.current?.focus()
  }, [])

  const foundCount = REQUIRED_CHARS.filter((character) => seen.has(character)).length

  const buildPayload = () => ({
    capturedAt: new Date().toISOString(),
    language: navigator.language,
    languages: navigator.languages,
    platform: navigator.platform,
    userAgent: navigator.userAgent,
    required: REQUIRED_CHARS,
    seen: [...seen],
    layoutMap,
    entries,
  })

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(buildPayload(), null, 2))
      setCopyState('copied')
      window.setTimeout(() => setCopyState('idle'), 1500)
    } catch {
      setCopyState('error')
    }
  }

  const handleDownload = () => {
    const blob = new Blob([JSON.stringify(buildPayload(), null, 2)], {
      type: 'application/json',
    })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'swiss-keyboard-spike.json'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const handleClear = () => {
    setEntries([])
    setSeen(new Set())
    setLastKey(null)
    setComposing(false)
    if (textareaRef.current) {
      textareaRef.current.value = ''
      textareaRef.current.focus()
    }
  }

  return (
    <main className="diag">
      <header className="diag-head">
        <p className="eyebrow">Phase 0 · input spike</p>
        <h1>Swiss keyboard diagnostic</h1>
        <p className="lede">
          Type into the input area and inspect the raw events. This page is a
          disposable diagnostic, not the product interface.
        </p>
      </header>

      <section className="status-grid" aria-label="Environment">
        <div className="status-card">
          <span className="status-label">Language</span>
          <strong>{navigator.language}</strong>
          <small>{navigator.languages.join(', ')}</small>
        </div>
        <div className="status-card">
          <span className="status-label">Platform</span>
          <strong>{navigator.platform}</strong>
          <small>Active layout should be Swiss German 00000807</small>
        </div>
        <div className="status-card">
          <span className="status-label">Input</span>
          <strong>{focused ? 'focused' : 'click the box'}</strong>
          <small>{composing ? 'composition in progress' : 'idle'}</small>
        </div>
        <div className="status-card">
          <span className="status-label">Required characters</span>
          <strong>
            {foundCount} / {REQUIRED_CHARS.length}
          </strong>
          <small>{foundCount === REQUIRED_CHARS.length ? 'complete' : 'keep typing'}</small>
        </div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>Required characters</h2>
          <span className="muted">
            AltGr for brackets and symbols; dead keys for accents
          </span>
        </div>
        <div className="chips">
          {REQUIRED_CHARS.map((character) => (
            <span
              className={`chip ${seen.has(character) ? 'chip-ok' : ''}`}
              key={character}
            >
              <span className="chip-char">{visible(character)}</span>
              <span className="chip-state">{seen.has(character) ? 'seen' : 'missing'}</span>
            </span>
          ))}
        </div>
        <p className="hint">
          Suggested sequence: <code>[ ] {'{'} {'}'} @ | \ ^ ` ~ ´ ¨</code>. Backtick
          is <strong>Shift + ^</strong>, then <strong>Space</strong>. Swiss German has
          no <code>ß</code>; use <code>ss</code>.
        </p>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>Input area</h2>
          <span className="muted">
            {focused ? 'listening' : 'click to focus'} · {composing ? 'composing' : 'idle'}
          </span>
        </div>
        <textarea
          ref={textareaRef}
          className="typing-box"
          rows={4}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          aria-label="Keyboard diagnostic input"
          placeholder="Click here, then type the required characters…"
        />
        <div className="actions">
          <button type="button" onClick={handleClear}>
            Clear
          </button>
          <button type="button" onClick={handleCopy}>
            {copyState === 'copied'
              ? 'Copied'
              : copyState === 'error'
                ? 'Copy failed'
                : 'Copy JSON'}
          </button>
          <button type="button" onClick={handleDownload}>
            Download JSON
          </button>
        </div>
      </section>

      <div className="two-col">
        <section className="panel">
          <div className="panel-head">
            <h2>Last key</h2>
            <span className="muted">keydown</span>
          </div>
          {lastKey ? (
            <dl className="key-details">
              <div>
                <dt>code</dt>
                <dd>{lastKey.code || '·'}</dd>
              </div>
              <div>
                <dt>key</dt>
                <dd>{visible(lastKey.key)}</dd>
              </div>
              <div>
                <dt>keyCode</dt>
                <dd>{lastKey.keyCode}</dd>
              </div>
              <div>
                <dt>layer</dt>
                <dd>
                  <span className={`layer layer-${lastKey.layer ?? 'none'}`}>
                    {lastKey.layer ?? 'none'}
                  </span>
                </dd>
              </div>
              <div>
                <dt>modifiers</dt>
                <dd>{lastKey.modifiers}</dd>
              </div>
              <div>
                <dt>AltGraph</dt>
                <dd>{lastKey.altGraph ? 'true' : 'false'}</dd>
              </div>
              <div>
                <dt>repeat</dt>
                <dd>{lastKey.repeat ? 'true' : 'false'}</dd>
              </div>
              <div>
                <dt>timeStamp</dt>
                <dd>{lastKey.t.toFixed(2)} ms</dd>
              </div>
            </dl>
          ) : (
            <p className="empty">Press a key to inspect it.</p>
          )}
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2>Base layout map</h2>
            <span className="muted">Keyboard.getLayoutMap()</span>
          </div>
          <table className="layout-table">
            <thead>
              <tr>
                <th>char</th>
                <th>physical code</th>
              </tr>
            </thead>
            <tbody>
              {REQUIRED_CHARS.map((character) => {
                const codes = layoutMap
                  .filter(([, label]) => label === character)
                  .map(([code]) => code)
                return (
                  <tr key={character}>
                    <td className="mono">{visible(character)}</td>
                    <td className="mono">
                      {codes.length > 0 ? codes.join(', ') : 'not in base map'}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <p className="hint">
            The base map does not always include AltGr or dead-key output; the event
            log is authoritative.
          </p>
        </section>
      </div>

      <section className="panel">
        <div className="panel-head">
          <h2>Event log</h2>
          <span className="muted">{entries.length} recent events</span>
        </div>
        <div className="table-wrap">
          <table className="log-table">
            <thead>
              <tr>
                <th>t</th>
                <th>event</th>
                <th>code</th>
                <th>key</th>
                <th>data</th>
                <th>layer</th>
                <th>repeat</th>
                <th>composing</th>
                <th>value</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => (
                <tr key={entry.id}>
                  <td className="mono">{entry.t.toFixed(1)}</td>
                  <td>
                    <span className={`event event-${entry.kind}`}>{entry.kind}</span>
                  </td>
                  <td className="mono">{entry.code || '·'}</td>
                  <td className="mono">{visible(entry.key)}</td>
                  <td className="mono">{visible(entry.data)}</td>
                  <td>
                    {entry.layer ? (
                      <span className={`layer layer-${entry.layer}`}>{entry.layer}</span>
                    ) : (
                      '·'
                    )}
                  </td>
                  <td>{entry.repeat ? 'yes' : '·'}</td>
                  <td>{entry.isComposing ? 'yes' : '·'}</td>
                  <td className="mono value-cell">{visible(entry.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {entries.length === 0 ? (
            <p className="empty">No events yet. Click the input area and type.</p>
          ) : null}
        </div>
      </section>

      <section className="panel panel-note">
        <h2>Manual checks</h2>
        <ul>
          <li>Windows layout is Swiss German <code>00000807</code>.</li>
          <li>AltGr symbols: <code>[ ] {'{'} {'}'} @ | \</code>.</li>
          <li>Dead keys: <code>^ ` ~ ´ ¨</code>; inspect composition events.</li>
          <li>Backtick: <code>Shift + ^</code>, then <code>Space</code>.</li>
          <li>Hold a key to confirm repeat events do not duplicate text.</li>
          <li>Try Caps Lock, Shift, and Num Lock states.</li>
          <li>Repeat on Chrome, Edge, and Firefox on the target machine.</li>
        </ul>
        <p className="hint">
          <code>DEAD_KEY_CHARS</code> currently contains{' '}
          {[...DEAD_KEY_CHARS].map((character) => visible(character)).join(' ')}.
        </p>
      </section>
    </main>
  )
}

export default KeyboardDiagnostic

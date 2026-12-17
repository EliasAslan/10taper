import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import gsap from 'gsap'
import {
  detectSwissLayoutMismatch,
  layerLabel,
  type InputEvent,
  type SessionSummary,
  type SwissLayoutMismatch,
} from '../../engine'
import { createAdapter, type InputAdapter } from '../../input/adapter'
import {
  parseSnapshotJson,
  serializeSnapshotJson,
  summariesToCsv,
  type AppSettings,
  type DatabaseSnapshot,
  type FlowMode,
  type MigrateResult,
  type SoundProfile,
  type ThemePreset,
} from '../../storage'
import {
  playKeyClick,
  playSoundPreview,
  setSoundSettings,
} from '../practice/sound'
import { SelectField } from '../../ui/SelectField'
import { MOTION_EASE, prefersReducedMotion } from '../../ui/motion'
import { CHANGELOG } from '../../content/changelog'

function formatReleaseDate(iso: string): string {
  const [year, month, day] = iso.split('-').map(Number)
  if (!year || !month || !day) return iso
  return new Date(year, month - 1, day).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

export interface SettingsScreenProps {
  settings: AppSettings
  summaries: readonly SessionSummary[]
  sessionCount: number
  eventLogCount: number
  onUpdateSettings: (next: AppSettings) => Promise<void>
  onExportSnapshot: () => Promise<DatabaseSnapshot>
  onImportSnapshot: (
    snapshot: DatabaseSnapshot,
    now: number,
  ) => Promise<MigrateResult>
  onDataChanged: () => Promise<void>
  onDeleteAllData: () => Promise<void>
  onOpenOnboarding: () => void
  onOpenBaseline?: () => void
}

function downloadTextFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.append(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

function todayStamp(): string {
  return new Date().toISOString().slice(0, 10)
}

const WPM_MIN = 20
const WPM_MAX = 180

const PALETTE_SWATCHES: ReadonlyArray<{
  id: ThemePreset
  label: string
  dark: readonly [string, string, string]
  light: readonly [string, string, string]
}> = [
  {
    id: 'graphite',
    label: 'Graphite',
    dark: ['#141415', '#19191b', '#8ec9a3'],
    light: ['#f7f6f2', '#efede7', '#225c3a'],
  },
  {
    id: 'serika',
    label: 'Serika',
    dark: ['#1c1d1f', '#232528', '#e2b714'],
    light: ['#f7f6f2', '#efede7', '#8c6700'],
  },
  {
    id: 'nord',
    label: 'Nord',
    dark: ['#1d222b', '#242a35', '#88c0d0'],
    light: ['#f5f7fa', '#eceff4', '#215e74'],
  },
  {
    id: 'midnight',
    label: 'Midnight',
    dark: ['#0b0d14', '#11141c', '#7da6f8'],
    light: ['#f5f7fb', '#eceff6', '#234ca1'],
  },
]

function TargetWpmInput({
  id,
  value,
  onCommit,
}: {
  id: string
  value: number
  onCommit: (value: number) => void
}) {
  const [draft, setDraft] = useState(String(value))
  const [lastValue, setLastValue] = useState(value)
  if (value !== lastValue) {
    setLastValue(value)
    setDraft(String(value))
  }

  const commit = (raw: string): void => {
    const parsed = Number(raw)
    if (raw.trim() === '' || !Number.isFinite(parsed)) {
      setDraft(String(value))
      return
    }
    const clamped = Math.max(WPM_MIN, Math.min(WPM_MAX, Math.round(parsed)))
    setDraft(String(clamped))
    if (clamped !== value) onCommit(clamped)
  }

  return (
    <input
      id={id}
      type="number"
      inputMode="numeric"
      min={WPM_MIN}
      max={WPM_MAX}
      step={5}
      value={draft}
      onChange={(event) => {
        const raw = event.currentTarget.value
        setDraft(raw)
        const inputType = (event.nativeEvent as { inputType?: string }).inputType
        if (inputType === undefined) commit(raw)
      }}
      onBlur={(event) => commit(event.currentTarget.value)}
      onKeyDown={(event) => {
        if (event.key === 'Enter') commit(event.currentTarget.value)
        if (event.key === 'Escape') setDraft(String(value))
      }}
    />
  )
}

interface DiagnosticRow {
  id: number
  kind: string
  char: string
  code: string
  layer: string
  flags: string
  atMs: number
}

function InputDiagnosticsPanel() {
  const [active, setActive] = useState(false)
  const [rows, setRows] = useState<DiagnosticRow[]>([])
  const [mismatch, setMismatch] = useState<SwissLayoutMismatch | null>(null)
  const adapterRef = useRef<InputAdapter | null>(null)
  const seqRef = useRef(0)

  useEffect(() => {
    const adapter = createAdapter({
      ariaLabel: 'Live input diagnostics capture',
      onEvent: (event: InputEvent) => {
        if (event.kind === 'focus') {
          setActive(true)
          return
        }
        if (event.kind === 'blur') {
          setActive(false)
          return
        }
        seqRef.current += 1
        const id = seqRef.current
        if (event.kind === 'insert') {
          const found = detectSwissLayoutMismatch({
            code: event.code,
            char: event.char,
            layer: event.layer,
            fromDeadKey: event.fromDeadKey,
          })
          if (found !== null) setMismatch(found)
          const flags = [
            event.repeat ? 'repeat' : null,
            event.fromDeadKey ? 'dead-flush' : null,
          ]
            .filter(Boolean)
            .join(', ')
          setRows((prev) => [
            {
              id,
              kind: 'insert',
              char:
                event.char === ' '
                  ? 'Space'
                  : event.char === '\n'
                    ? '↵'
                    : event.char,
              code: event.code,
              layer: layerLabel(event.layer),
              flags: flags || '—',
              atMs: Math.round(event.t),
            },
            ...prev.slice(0, 7),
          ])
        } else if (event.kind === 'backspace') {
          setRows((prev) => [
            {
              id,
              kind: 'backspace',
              char: '⌫',
              code: 'Backspace',
              layer: 'base',
              flags: event.repeat ? 'repeat' : '—',
              atMs: Math.round(event.t),
            },
            ...prev.slice(0, 7),
          ])
        } else if (event.kind === 'deadKey') {
          setRows((prev) => [
            {
              id,
              kind: 'deadKey',
              char: 'pending',
              code: event.code,
              layer: 'accent key',
              flags: '—',
              atMs: Math.round(event.t),
            },
            ...prev.slice(0, 7),
          ])
        }
      },
    })
    adapter.start()
    adapterRef.current = adapter
    return () => {
      adapter.stop()
      adapterRef.current = null
    }
  }, [])

  return (
    <div className="diagnostics-panel" aria-label="Input diagnostics">
      <button
        type="button"
        className={`calibration-textarea diagnostics-capture${active ? ' is-listening' : ''}`}
        onClick={() => adapterRef.current?.element.focus()}
      >
        {active
          ? 'Listening — press any key, AltGr chord, or dead key…'
          : 'Select here to inspect live normalized input events'}
      </button>
      {mismatch !== null && (
        <p className="notice error-notice" role="alert">
          {mismatch.message}
        </p>
      )}
      {rows.length > 0 && (
        <table className="diagnostics-table">
          <thead>
            <tr>
              <th>Kind</th>
              <th>Char</th>
              <th>Code</th>
              <th>Layer</th>
              <th>Flags</th>
              <th>t (ms)</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td>{row.kind}</td>
                <td>
                  <code>{row.char}</code>
                </td>
                <td>
                  <code>{row.code}</code>
                </td>
                <td>{row.layer}</td>
                <td>{row.flags}</td>
                <td className="tabular-cell">{row.atMs}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}

export function SettingsScreen({
  settings,
  summaries,
  sessionCount,
  onUpdateSettings,
  onExportSnapshot,
  onImportSnapshot,
  onDataChanged,
  onDeleteAllData,
  onOpenOnboarding,
  onOpenBaseline,
}: SettingsScreenProps) {
  const [statusMessage, setStatusMessage] = useState<string | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [pendingImportFile, setPendingImportFile] = useState<File | null>(null)
  const [showDiagnostics, setShowDiagnostics] = useState(false)
  const [section, setSection] = useState<'preferences' | 'changelog'>(
    'preferences',
  )
  const [busy, setBusy] = useState(false)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const changelogRef = useRef<HTMLDivElement | null>(null)

  useLayoutEffect(() => {
    if (section !== 'changelog') return
    const el = changelogRef.current
    if (el === null || prefersReducedMotion()) return
    const ctx = gsap.context(() => {
      gsap.from('.changelog-release', {
        y: 10,
        opacity: 0,
        duration: 0.32,
        stagger: 0.06,
        ease: MOTION_EASE,
        clearProps: 'transform,opacity',
      })
    }, changelogRef)
    return () => ctx.revert()
  }, [section])

  async function save(next: AppSettings): Promise<void> {
    setErrorMessage(null)
    try {
      await onUpdateSettings(next)
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "Couldn't save settings.",
      )
    }
  }

  async function handleTargetWpmChange(profileId: string, value: number) {
    const next: AppSettings = {
      ...settings,
      profiles: settings.profiles.map((profile) =>
        profile.id === profileId ? { ...profile, targetWpm: value } : profile,
      ),
    }
    await save(next)
  }

  async function handleSessionLengthChange(profileId: string, minutes: number) {
    const next: AppSettings = {
      ...settings,
      profiles: settings.profiles.map((profile) =>
        profile.id === profileId
          ? { ...profile, sessionLengthMinutes: minutes }
          : profile,
      ),
    }
    await save(next)
  }

  async function handleExportJson() {
    setErrorMessage(null)
    setStatusMessage(null)
    setBusy(true)
    try {
      const snapshot: DatabaseSnapshot = await onExportSnapshot()
      downloadTextFile(
        `10finger-backup-${todayStamp()}.json`,
        serializeSnapshotJson(snapshot),
        'application/json',
      )
      setStatusMessage('Exported JSON backup.')
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "Couldn't export JSON.",
      )
    } finally {
      setBusy(false)
    }
  }

  function handleExportCsv() {
    setErrorMessage(null)
    setStatusMessage(null)
    try {
      const csv = summariesToCsv(summaries)
      downloadTextFile(
        `10finger-sessions-${todayStamp()}.csv`,
        csv,
        'text/csv;charset=utf-8',
      )
      setStatusMessage(
        `Exported ${summaries.length} ${summaries.length === 1 ? 'session' : 'sessions'} as CSV.`,
      )
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "Couldn't export CSV.",
      )
    }
  }

  async function executeImport(file: File) {
    setErrorMessage(null)
    setStatusMessage(null)
    setBusy(true)
    try {
      const text = await file.text()
      const snapshot = parseSnapshotJson(text)
      const result = await onImportSnapshot(snapshot, Date.now())
      await onDataChanged()
      setPendingImportFile(null)
      setStatusMessage(`Imported ${result.snapshot.sessions.length} sessions.`)
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? `Import failed. Your existing data is unchanged. ${error.message}`
          : 'Import failed. Your existing data is unchanged.',
      )
    } finally {
      setBusy(false)
      if (fileInputRef.current !== null) {
        fileInputRef.current.value = ''
      }
    }
  }

  async function handleImportFile(file: File | undefined) {
    if (file === undefined) return
    setErrorMessage(null)
    setStatusMessage(null)
    if (sessionCount > 0) {
      setPendingImportFile(file)
      return
    }
    await executeImport(file)
  }

  async function handleDeleteConfirmed() {
    setErrorMessage(null)
    setStatusMessage(null)
    setBusy(true)
    try {
      await onDeleteAllData()
      setConfirmDelete(false)
      setStatusMessage('Deleted all local data.')
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "Couldn't delete data.",
      )
    } finally {
      setBusy(false)
    }
  }

  const isLightPreview = settings.theme === 'light'
  const activePreset = settings.themePreset ?? 'graphite'
  const activeFlow: FlowMode = settings.flowMode ?? 'paragraph'
  const activeSoundProfile: SoundProfile = settings.soundProfile ?? 'tactile'

  return (
    <section className="settings-screen" aria-labelledby="settings-title">
      <div className="screen-header">
        <div>
          <h1 id="settings-title">
            {section === 'changelog' ? 'Changelog' : 'Settings'}
          </h1>
          <p className="screen-subtitle">
            {section === 'changelog'
              ? 'Recorded design, typing, and engineering updates in this workspace'
              : 'Display, sound, speed goals, keyboard check, and local backups'}
          </p>
        </div>
        <div className="screen-header-controls">
          <div
            className="segmented-pills"
            role="group"
            aria-label="Settings sections"
          >
            <button
              type="button"
              aria-pressed={section === 'preferences'}
              className={`pill-button${section === 'preferences' ? ' is-selected' : ''}`}
              onClick={() => setSection('preferences')}
            >
              Preferences
            </button>
            <button
              type="button"
              aria-pressed={section === 'changelog'}
              className={`pill-button${section === 'changelog' ? ' is-selected' : ''}`}
              onClick={() => setSection('changelog')}
            >
              Changelog ({CHANGELOG.length})
            </button>
          </div>
        </div>
      </div>

      {section === 'changelog' ? (
        <div
          ref={changelogRef}
          className="changelog-timeline"
          aria-label="Release notes"
        >
          {CHANGELOG.map((entry, entryIndex) => {
            const allFiles = [
              ...new Set(entry.changes.flatMap((item) => item.files ?? [])),
            ]
            const isLatest = entryIndex === 0
            return (
              <article
                className={`changelog-release${isLatest ? ' is-latest' : ''}`}
                key={entry.id}
              >
                <div className="changelog-rail">
                  <div className="changelog-rail-meta">
                    <span className="changelog-version">{entry.version}</span>
                    {isLatest && (
                      <span className="changelog-latest-tag">Latest</span>
                    )}
                  </div>
                  <time className="changelog-date" dateTime={entry.date}>
                    {formatReleaseDate(entry.date)}
                  </time>
                </div>

                <div className="changelog-card">
                  <header className="changelog-card-header">
                    <h2>{entry.title}</h2>
                    <p className="changelog-summary">{entry.summary}</p>
                  </header>

                  <ul className="changelog-highlights">
                    {entry.changes.map((item, index) => (
                      <li
                        className="changelog-highlight"
                        key={`${entry.id}-${index}`}
                      >
                        <div className="changelog-highlight-top">
                          <span
                            className={`changelog-badge is-${item.area.toLowerCase()}`}
                          >
                            {item.area}
                          </span>
                          <strong>{item.title}</strong>
                        </div>
                        <p>{item.description}</p>
                      </li>
                    ))}
                  </ul>

                  {allFiles.length > 0 && (
                    <details className="changelog-tech-details">
                      <summary>
                        Technical details ({allFiles.length}{' '}
                        {allFiles.length === 1 ? 'file' : 'files'})
                      </summary>
                      <div className="changelog-files">
                        {allFiles.map((file) => (
                          <code key={file}>{file}</code>
                        ))}
                      </div>
                    </details>
                  )}
                </div>
              </article>
            )
          })}
        </div>
      ) : (
        <>

      {statusMessage !== null && (
        <p className="notice status-notice" role="status">
          {statusMessage}
        </p>
      )}
      {errorMessage !== null && (
        <p className="notice error-notice" role="alert">
          {errorMessage}
        </p>
      )}

      <div className="settings-grid">
        <section className="settings-card" aria-label="Appearance">
          <h2>Appearance</h2>

          <div className="settings-row">
            <span>Theme mode</span>
            <div className="segmented-pills" role="group" aria-label="Theme mode">
              {(
                [
                  { id: 'system', label: 'System' },
                  { id: 'dark', label: 'Dark' },
                  { id: 'light', label: 'Light' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={settings.theme === item.id}
                  className={`pill-button${settings.theme === item.id ? ' is-selected' : ''}`}
                  onClick={() => void save({ ...settings, theme: item.id })}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div className="settings-row is-top-aligned">
            <div>
              <span>Color palette</span>
              <span className="settings-row-hint">
                Applies across both dark and light modes
              </span>
            </div>
            <div
              className="palette-swatch-grid"
              role="group"
              aria-label="Color palette"
            >
              {PALETTE_SWATCHES.map((swatch) => {
                const colors = isLightPreview ? swatch.light : swatch.dark
                const selected = activePreset === swatch.id
                return (
                  <button
                    key={swatch.id}
                    type="button"
                    aria-pressed={selected}
                    className={`palette-swatch-tile${selected ? ' is-selected' : ''}`}
                    onClick={() =>
                      void save({ ...settings, themePreset: swatch.id })
                    }
                  >
                    <span>{swatch.label}</span>
                    <span className="swatch-chips" aria-hidden="true">
                      <span style={{ background: colors[0] }} />
                      <span style={{ background: colors[1] }} />
                      <span style={{ background: colors[2] }} />
                    </span>
                  </button>
                )
              })}
            </div>
          </div>

          <div className="settings-row">
            <span>Text layout</span>
            <div className="segmented-pills" role="group" aria-label="Text layout">
              {(
                [
                  { id: 'paragraph', label: '3-line flow' },
                  { id: 'tape', label: 'Word tape' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={activeFlow === item.id}
                  className={`pill-button${activeFlow === item.id ? ' is-selected' : ''}`}
                  onClick={() => void save({ ...settings, flowMode: item.id })}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div className="settings-row">
            <div>
              <span>Timed session structure</span>
              <span className="settings-row-hint">
                5-block stages (Warm-up to Flow) or one continuous passage
              </span>
            </div>
            <div
              className="segmented-pills"
              role="group"
              aria-label="Timed session structure"
            >
              {(
                [
                  { id: 'structured', label: 'Structured blocks' },
                  { id: 'continuous', label: 'Continuous' },
                ] as const
              ).map((item) => {
                const selected =
                  (settings.sessionStructure ?? 'structured') === item.id
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={selected}
                    className={`pill-button${selected ? ' is-selected' : ''}`}
                    onClick={() =>
                      void save({ ...settings, sessionStructure: item.id })
                    }
                  >
                    {item.label}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="settings-row">
            <label htmlFor="setting-font-scale">Text size</label>
            <SelectField
              id="setting-font-scale"
              variant="compact"
              value={String(settings.fontScale ?? 100)}
              options={[
                { value: '100', label: '100%' },
                { value: '125', label: '125%' },
                { value: '150', label: '150%' },
                { value: '175', label: '175%' },
                { value: '200', label: '200%' },
              ]}
              onChange={(event) => {
                const fontScale = Number(event.currentTarget.value)
                void save({ ...settings, fontScale })
              }}
            />
          </div>

          <div className="settings-row">
            <div id="desc-reduced-motion">
              <span>Reduced motion</span>
              <span className="settings-row-hint">
                Turn off caret and rail transitions
              </span>
            </div>
            <label className="rocker-switch" aria-label="Reduced motion">
              <input
                id="setting-reduced-motion"
                type="checkbox"
                role="switch"
                aria-describedby="desc-reduced-motion"
                checked={settings.reducedMotion}
                onChange={(event) =>
                  void save({
                    ...settings,
                    reducedMotion: event.currentTarget.checked,
                  })
                }
              />
              <span className="rocker-switch-track" aria-hidden="true" />
            </label>
          </div>
        </section>

        <section className="settings-card" aria-label="Sound and coaching">
          <h2>Sound and coaching</h2>

          <div className="settings-row">
            <div id="desc-sound">
              <span>Keystroke sound</span>
              <span className="settings-row-hint">
                Subtle synthesized mechanical switch feedback on every keypress
              </span>
            </div>
            <label className="rocker-switch" aria-label="Keystroke sound">
              <input
                id="setting-sound"
                type="checkbox"
                role="switch"
                aria-describedby="desc-sound"
                checked={settings.soundEnabled ?? false}
                onChange={(event) => {
                  const enabled = event.currentTarget.checked
                  if (enabled) {
                    setSoundSettings({
                      profile: activeSoundProfile,
                      volume: settings.soundVolume ?? 70,
                    })
                    void playSoundPreview()
                  }
                  void save({ ...settings, soundEnabled: enabled })
                }}
              />
              <span className="rocker-switch-track" aria-hidden="true" />
            </label>
          </div>

          <div
            className={`settings-row${!(settings.soundEnabled ?? false) ? ' is-muted-row' : ''}`}
          >
            <span>Switch profile</span>
            <div
              className="segmented-pills"
              role="group"
              aria-label="Switch sound profile"
            >
              {(
                [
                  { id: 'tactile', label: 'Tactile' },
                  { id: 'thocky', label: 'Thocky' },
                  { id: 'typewriter', label: 'Typewriter' },
                  { id: 'quiet', label: 'Quiet' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={activeSoundProfile === item.id}
                  className={`pill-button${activeSoundProfile === item.id ? ' is-selected' : ''}`}
                  onClick={() => {
                    setSoundSettings({
                      profile: item.id,
                      volume: settings.soundVolume ?? 70,
                    })
                    if (settings.soundEnabled) void playSoundPreview()
                    void save({ ...settings, soundProfile: item.id })
                  }}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div
            className={`settings-row${!(settings.soundEnabled ?? false) ? ' is-muted-row' : ''}`}
          >
            <label htmlFor="setting-volume">
              Sound volume ({settings.soundVolume ?? 70}%)
            </label>
            <div className="sound-volume-controls">
              <input
                id="setting-volume"
                type="range"
                min={10}
                max={100}
                step={5}
                value={settings.soundVolume ?? 70}
                onChange={(event) => {
                  const vol = Number(event.currentTarget.value)
                  setSoundSettings({ volume: vol })
                  void save({ ...settings, soundVolume: vol })
                }}
                onPointerUp={() => {
                  if (settings.soundEnabled) playKeyClick()
                }}
              />
              <button
                type="button"
                className="quiet-button is-compact"
                onClick={() => {
                  setSoundSettings({
                    profile: activeSoundProfile,
                    volume: settings.soundVolume ?? 70,
                  })
                  void playSoundPreview()
                }}
              >
                Test
              </button>
            </div>
          </div>

          <div className="settings-row">
            <div id="desc-hand-guide">
              <span>Adaptive hand guide</span>
              <span className="settings-row-hint">
                Shows intended finger on focus keys, chords, and errors (Alt+F)
              </span>
            </div>
            <label className="rocker-switch" aria-label="Adaptive hand guide">
              <input
                id="setting-hand-guide"
                type="checkbox"
                role="switch"
                aria-describedby="desc-hand-guide"
                checked={settings.showHandGuide ?? false}
                onChange={(event) =>
                  void save({
                    ...settings,
                    showHandGuide: event.currentTarget.checked,
                  })
                }
              />
              <span className="rocker-switch-track" aria-hidden="true" />
            </label>
          </div>

          <div className="settings-row">
            <div id="desc-chord-ahead">
              <span>Code chord hints</span>
              <span className="settings-row-hint">
                Show upcoming AltGr and accent-key combinations in code profiles
              </span>
            </div>
            <label className="rocker-switch" aria-label="Code chord hints">
              <input
                id="setting-chord-ahead"
                type="checkbox"
                role="switch"
                aria-describedby="desc-chord-ahead"
                checked={settings.showChordAhead ?? true}
                onChange={(event) =>
                  void save({
                    ...settings,
                    showChordAhead: event.currentTarget.checked,
                  })
                }
              />
              <span className="rocker-switch-track" aria-hidden="true" />
            </label>
          </div>
        </section>

        <section className="settings-card" aria-label="Profile targets">
          <h2>Profile targets &amp; session length</h2>
          <p className="summary-note">
            Sets your target WPM and preferred timed-session length per profile.
          </p>
          <div className="target-wpm-list">
            {settings.profiles.map((profile) => (
              <div className="settings-row" key={profile.id}>
                <label htmlFor={`wpm-${profile.id}`}>{profile.label}</label>
                <div className="profile-target-controls">
                  <TargetWpmInput
                    id={`wpm-${profile.id}`}
                    value={profile.targetWpm}
                    onCommit={(value) =>
                      void handleTargetWpmChange(profile.id, value)
                    }
                  />
                  <span className="wpm-unit-tag" aria-hidden="true">
                    WPM
                  </span>
                  <SelectField
                    variant="compact"
                    aria-label={`${profile.label} session length`}
                    value={String(profile.sessionLengthMinutes ?? 14)}
                    options={[
                      { value: '5', label: '5 min' },
                      { value: '10', label: '10 min' },
                      { value: '14', label: '14 min' },
                    ]}
                    onChange={(event) => {
                      const minutes = Number(event.currentTarget.value)
                      void handleSessionLengthChange(profile.id, minutes)
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="settings-card" aria-label="Local data and keyboard">
          <h2>Keyboard and local data</h2>
          <p className="summary-note">
            Verify Swiss German symbols, record baseline samples, or inspect raw
            normalized keystrokes in this browser.
          </p>
          <div className="data-actions">
            <button
              className="quiet-button"
              type="button"
              onClick={onOpenOnboarding}
            >
              Test keyboard
            </button>
            {onOpenBaseline !== undefined && (
              <button
                className="quiet-button"
                type="button"
                onClick={onOpenBaseline}
              >
                Baseline assessment
              </button>
            )}
            <button
              className="quiet-button"
              type="button"
              aria-expanded={showDiagnostics}
              onClick={() => setShowDiagnostics((open) => !open)}
            >
              {showDiagnostics ? 'Hide diagnostics' : 'Input diagnostics'}
            </button>
          </div>

          {showDiagnostics && <InputDiagnosticsPanel />}

          <div className="danger-zone">
            <p className="summary-note">
              Stored on this device: {sessionCount}{' '}
              {sessionCount === 1 ? 'session' : 'sessions'} (detailed logs kept
              for 30 days).
            </p>
            <div className="data-actions">
              <button
                className="quiet-button"
                type="button"
                disabled={busy}
                onClick={() => void handleExportJson()}
              >
                Export JSON backup
              </button>
              <button
                className="quiet-button"
                type="button"
                disabled={busy}
                onClick={handleExportCsv}
              >
                Export CSV
              </button>
              <label
                className={`quiet-button file-upload-button${busy ? ' is-disabled' : ''}`}
              >
                Import JSON backup
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/json,.json"
                  disabled={busy}
                  onChange={(event) =>
                    void handleImportFile(event.currentTarget.files?.[0])
                  }
                />
              </label>
            </div>

            {pendingImportFile !== null && (
              <div className="delete-confirm" role="alert">
                <p>
                  Replace all {sessionCount} local sessions and your settings
                  with <code>{pendingImportFile.name}</code>? This can&apos;t be
                  undone.
                </p>
                <div className="data-actions">
                  <button
                    className="danger-button"
                    type="button"
                    disabled={busy}
                    onClick={() => void executeImport(pendingImportFile)}
                  >
                    Replace local data
                  </button>
                  <button
                    className="quiet-button"
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setPendingImportFile(null)
                      if (fileInputRef.current !== null) {
                        fileInputRef.current.value = ''
                      }
                    }}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="danger-zone">
            {!confirmDelete ? (
              <button
                className="danger-button"
                type="button"
                disabled={busy}
                onClick={() => setConfirmDelete(true)}
              >
                Delete all local data
              </button>
            ) : (
              <div className="delete-confirm" role="alert">
                <p>
                  Permanently delete all {sessionCount} sessions and custom
                  settings from this browser? This can&apos;t be undone.
                </p>
                <div className="data-actions">
                  <button
                    className="danger-button"
                    type="button"
                    disabled={busy}
                    onClick={() => void handleDeleteConfirmed()}
                  >
                    Delete everything
                  </button>
                  <button
                    className="quiet-button"
                    type="button"
                    disabled={busy}
                    onClick={() => setConfirmDelete(false)}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
        </>
      )}
    </section>
  )
}

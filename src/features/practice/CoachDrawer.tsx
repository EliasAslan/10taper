import { useEffect, useRef } from 'react'
import type { CoachNarrative, CoachNarrativeEntry } from '../../engine'

export interface CoachDrawerProps {
  narrative: CoachNarrative
  onClose: () => void
}

const BADGE_LABELS: Record<CoachNarrativeEntry['kind'], string> = {
  focus: 'Focus',
  bigram: 'Letter pairs',
  review: 'Review',
  mastered: 'Graduated',
  guardrail: 'Pace ease',
  baseline: 'Baseline',
}

export function CoachDrawer({ narrative, onClose }: CoachDrawerProps) {
  const closeRef = useRef<HTMLButtonElement | null>(null)

  useEffect(() => {
    closeRef.current?.focus()
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !event.repeat) {
        event.preventDefault()
        event.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [onClose])

  return (
    <aside
      className="coach-drawer"
      aria-label="Session plan reasoning"
      role="region"
    >
      <div className="coach-drawer-header">
        <div>
          <h2>Why this plan</h2>
          <p>{narrative.headline}</p>
        </div>
        <button
          ref={closeRef}
          type="button"
          className="quiet-button"
          onClick={onClose}
        >
          Close <kbd className="keycap keycap-inline">Esc</kbd>
        </button>
      </div>

      <ul className="coach-log-list">
        {narrative.entries.map((entry, index) => (
          <li
            key={`${entry.kind}-${entry.title}-${index}`}
            className={`coach-log-item is-${entry.kind}`}
          >
            <span className="coach-badge">{BADGE_LABELS[entry.kind]}</span>
            <div>
              <strong>{entry.title}</strong>
              <p>{entry.detail}</p>
            </div>
          </li>
        ))}
      </ul>
    </aside>
  )
}

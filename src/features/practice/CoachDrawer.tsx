import { useEffect, useLayoutEffect, useRef } from 'react'
import gsap from 'gsap'
import type { CoachNarrative, CoachNarrativeEntry } from '../../engine'
import { MOTION_EASE, prefersReducedMotion } from '../../ui/motion'

export interface CoachDrawerProps {
  narrative: CoachNarrative
  onClose: () => void
}

const BADGE_LABELS: Record<CoachNarrativeEntry['kind'], string> = {
  focus: 'Focus',
  bigram: 'Letter pairs',
  words: 'Word / token focus',
  review: 'Review',
  mastered: 'Graduated',
  guardrail: 'Pace ease',
  pace: 'Pace adjustment',
  baseline: 'Baseline',
}

export function CoachDrawer({ narrative, onClose }: CoachDrawerProps) {
  const closeRef = useRef<HTMLButtonElement | null>(null)
  const drawerRef = useRef<HTMLElement | null>(null)

  useLayoutEffect(() => {
    const el = drawerRef.current
    if (el === null || prefersReducedMotion()) return
    const ctx = gsap.context(() => {
      gsap.fromTo(
        el,
        { y: -8, opacity: 0 },
        {
          y: 0,
          opacity: 1,
          duration: 0.24,
          ease: MOTION_EASE,
          clearProps: 'transform,opacity',
        },
      )
      gsap.from('.coach-log-item', {
        y: 6,
        opacity: 0,
        duration: 0.24,
        stagger: 0.04,
        delay: 0.05,
        ease: MOTION_EASE,
        clearProps: 'transform,opacity',
      })
    }, drawerRef)
    return () => ctx.revert()
  }, [])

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
      ref={drawerRef}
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

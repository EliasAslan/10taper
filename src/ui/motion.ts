/**
 * Shared reduced-motion check for GSAP choreography.
 * Respects both the in-app `data-reduced-motion="true"` toggle and the OS
 * `prefers-reduced-motion: reduce` media query.
 */
export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return true
  if (document.documentElement.dataset.reducedMotion === 'true') return true
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
}

/** Shared GSAP easing curve matching the CSS `--ease` token. */
export const MOTION_EASE = 'power3.out'

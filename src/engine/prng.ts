/**
 * Small, auditable deterministic PRNG. `Math.random` is forbidden in
 * `src/engine`; every generator takes a numeric seed.
 */

export interface Rng {
  /** Uniform float in [0, 1). */
  next(): number
  /** Uniform integer in [0, max). */
  int(max: number): number
  /** Pick one element; returns undefined only for an empty array. */
  pick<T>(items: readonly T[]): T | undefined
  /** True with probability `p`. */
  chance(p: number): boolean
}

/**
 * mulberry32. Fast, good enough for content selection and simulations, and
 * trivial to reimplement, which matters for golden tests.
 */
export function createRng(seed: number): Rng {
  let state = normalizeSeed(seed)

  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }

  return {
    next,
    int(max: number): number {
      if (!Number.isFinite(max) || max <= 0) return 0
      return Math.floor(next() * max)
    },
    pick<T>(items: readonly T[]): T | undefined {
      if (items.length === 0) return undefined
      return items[Math.floor(next() * items.length)]
    },
    chance(p: number): boolean {
      if (p <= 0) return false
      if (p >= 1) return true
      return next() < p
    },
  }
}

/** Coerce any finite number to an unsigned 32-bit seed. */
export function normalizeSeed(seed: number): number {
  if (!Number.isFinite(seed)) return 0
  return Math.trunc(seed) >>> 0
}

/** Turn a string into a stable unsigned 32-bit seed. */
export function seedFromString(value: string): number {
  return hash32(value)
}

/**
 * FNV-1a, 32-bit. Used for seeds and content/exercise identities; it is not a
 * cryptographic hash.
 */
export function hash32(value: string): number {
  let hash = 0x811c9dc5
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return hash >>> 0
}

/** Same hash as `hash32`, rendered as eight lowercase hex digits. */
export function hashString(value: string): string {
  return hash32(value).toString(16).padStart(8, '0')
}

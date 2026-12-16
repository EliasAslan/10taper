import { describe, expect, it } from 'vitest'
import { createRng, hash32, hashString, normalizeSeed, seedFromString } from './prng'

describe('deterministic PRNG', () => {
  it('repeats the same sequence for the same seed', () => {
    const a = createRng(42)
    const b = createRng(42)
    const first = Array.from({ length: 20 }, () => a.next())
    const second = Array.from({ length: 20 }, () => b.next())
    expect(first).toEqual(second)
  })

  it('produces different sequences for different seeds', () => {
    const a = createRng(1)
    const b = createRng(2)
    expect(a.next()).not.toBe(b.next())
  })

  it('keeps floats in [0, 1) and ints in bounds', () => {
    const rng = createRng(7)
    for (let index = 0; index < 1000; index += 1) {
      const value = rng.next()
      expect(value).toBeGreaterThanOrEqual(0)
      expect(value).toBeLessThan(1)
      const int = rng.int(6)
      expect(Number.isInteger(int)).toBe(true)
      expect(int).toBeGreaterThanOrEqual(0)
      expect(int).toBeLessThan(6)
    }
    expect(rng.int(0)).toBe(0)
    expect(rng.int(-4)).toBe(0)
  })

  it('handles chance() edges without consuming randomness incorrectly', () => {
    const rng = createRng(3)
    expect(rng.chance(0)).toBe(false)
    expect(rng.chance(1)).toBe(true)
    expect(rng.chance(-1)).toBe(false)
    expect(rng.chance(2)).toBe(true)
  })

  it('normalizes seeds and hashes strings stably', () => {
    expect(normalizeSeed(-1)).toBe(0xffffffff)
    expect(normalizeSeed(1.9)).toBe(1)
    expect(normalizeSeed(Number.NaN)).toBe(0)
    expect(normalizeSeed(Number.POSITIVE_INFINITY)).toBe(0)

    expect(seedFromString('abc')).toBe(hash32('abc'))
    expect(hashString('abc')).toBe(hash32('abc').toString(16).padStart(8, '0'))
    expect(hashString('abc')).toMatch(/^[0-9a-f]{8}$/)
    expect(hashString('abc')).not.toBe(hashString('abd'))
    expect(hashString('')).toBe('811c9dc5')
  })
})

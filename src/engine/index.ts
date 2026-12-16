/**
 * Public surface of the pure training engine.
 *
 * Nothing in `src/engine` may import React, DOM APIs, IndexedDB, `window`,
 * `document`, `Date.now`, or `Math.random`. See `docs/AGENTS.md` §4.
 */

export * from './types'
export * from './prng'
export * from './layout'
export * from './session'
export * from './metrics'
export * from './stats'
export * from './adaptation'
export * from './planner'
export * from './generator'
export * from './simulate'
export * from './analysis'
export * from './blocks'
export * from './evaluation'

/**
 * Public surface of the storage layer.
 *
 * `schema.ts`, `migrations.ts` and `retention.ts` are plain data and run in
 * Node. `indexeddb.ts` is the browser adapter; it only touches IndexedDB when
 * one of its functions is called, so importing this barrel is safe in tests.
 */

export * from './schema'
export * from './migrations'
export * from './retention'
export * from './indexeddb'
export * from './export'
export * from './recovery'

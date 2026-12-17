// Bump on every release that changes caching behaviour.
const CACHE_VERSION = 'v4'
const SHELL_CACHE = `10finger-shell-${CACHE_VERSION}`
const ASSET_CACHE = `10finger-assets-${CACHE_VERSION}`
// Base path the app is served from (e.g. '/' locally, '/10taper/' on GitHub Pages).
const BASE = new URL(self.registration.scope).pathname
const SHELL_URLS = [BASE, `${BASE}index.html`, `${BASE}manifest.webmanifest`, `${BASE}favicon.svg`]
const MAX_ASSET_ENTRIES = 80

/** Precache the shell plus every hashed asset index.html references. */
async function precache() {
  const shell = await caches.open(SHELL_CACHE)
  await shell.addAll(SHELL_URLS)
  try {
    const response = await fetch(`${BASE}index.html`, { cache: 'no-store' })
    const html = await response.text()
    const assets = new Set()
    for (const match of html.matchAll(/(?:src|href)="([^"]*\/assets\/[^"]+)"/g)) {
      assets.add(match[1])
    }
    if (assets.size > 0) {
      const assetCache = await caches.open(ASSET_CACHE)
      await assetCache.addAll([...assets])
    }
  } catch {
    // Offline during install: the runtime cache fills in on first use.
  }
}

async function trimCache(name, maxEntries) {
  const cache = await caches.open(name)
  const keys = await cache.keys()
  for (let index = 0; index < keys.length - maxEntries; index += 1) {
    await cache.delete(keys[index])
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(precache().then(() => self.skipWaiting()))
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== SHELL_CACHE && key !== ASSET_CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return

  // Navigations: network-first, then the cached shell for any path or query.
  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          const response = await fetch(request)
          if (response.ok) {
            const copy = response.clone()
            event.waitUntil(
              caches.open(SHELL_CACHE).then((cache) => cache.put(`${BASE}index.html`, copy)),
            )
          }
          return response
        } catch {
          return (
            (await caches.match(`${BASE}index.html`)) ??
            (await caches.match(BASE)) ??
            new Response('Offline', { status: 503, statusText: 'Offline' })
          )
        }
      })(),
    )
    return
  }

  // Hashed assets are immutable: cache-first.
  if (url.pathname.startsWith(`${BASE}assets/`)) {
    event.respondWith(
      (async () => {
        const cached = await caches.match(request)
        if (cached !== undefined) return cached
        try {
          const response = await fetch(request)
          if (response.ok) {
            const copy = response.clone()
            event.waitUntil(
              caches
                .open(ASSET_CACHE)
                .then((cache) => cache.put(request, copy))
                .then(() => trimCache(ASSET_CACHE, MAX_ASSET_ENTRIES)),
            )
          }
          return response
        } catch {
          return new Response('', { status: 504, statusText: 'Offline' })
        }
      })(),
    )
    return
  }

  // Everything else: stale-while-revalidate, never resolving to undefined.
  event.respondWith(
    (async () => {
      const cached = await caches.match(request)
      const network = fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone()
            event.waitUntil(
              caches.open(SHELL_CACHE).then((cache) => cache.put(request, copy)),
            )
          }
          return response
        })
        .catch(() => undefined)
      if (cached !== undefined) {
        event.waitUntil(network)
        return cached
      }
      return (
        (await network) ??
        new Response('', { status: 504, statusText: 'Offline' })
      )
    })(),
  )
})

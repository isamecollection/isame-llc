const CACHE_NAME = 'isame-crm-v4' // Bumped to v4 to force clear old broken caches
const API_CACHE = 'isame-api-v1'
const SYNC_QUEUE = 'isame-sync-queue'

// Pages to precache
const PRECACHE_URLS = [
  '/',
  '/crm/dashboard',
  '/crm/accounts',
  '/crm/login',
  '/crm/profile',
  '/manifest.json',
]

// Install
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS)))
  self.skipWaiting()
})

// Activate
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((names) => {
      return Promise.all(names.filter((n) => n !== CACHE_NAME).map((n) => caches.delete(n)))
    }),
  )
  self.clients.claim()
})

// Fetch
self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)

  // 1. NEVER intercept non-GET requests. Fixes POST /api/payments 500 error.
  if (request.method !== 'GET') return

  // 2. Skip non-http(s)
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return

  // 3. API requests: Network ONLY. Do not cache.
  // Caching API GETs causes stale balances after payments.
  if (url.pathname.startsWith('/api/')) {
    event.respondWith(fetch(request))
    return
  }

  // 4. Page requests (Navigation): Network first, cache fallback.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.status === 200) {
            const clone = response.clone()
            caches.open(CACHE_NAME).then((cache) => cache.put(request, clone))
          }
          return response
        })
        .catch(() => caches.match(request).then((r) => r || caches.match('/crm/login'))),
    )
    return
  }

  // 5. Static assets (JS, CSS, Images): Cache first.
  if (
    url.origin === self.location.origin &&
    /\.(js|css|png|jpe?g|svg|webp|ico|woff2?)$/i.test(url.pathname)
  ) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((res) => {
            if (res && res.status === 200) {
              const clone = res.clone()
              caches.open(CACHE_NAME).then((cache) => cache.put(request, clone))
            }
            return res
          }),
      ),
    )
    return
  }
})

// Listen for sync events when back online
self.addEventListener('sync', (event) => {
  if (event.tag === 'sync-pending-changes') {
    event.waitUntil(syncPendingChanges())
  }
})

// Process pending changes stored in IndexedDB
async function syncPendingChanges() {
  const db = await openSyncDB()
  const tx = db.transaction('changes', 'readonly')
  const store = tx.objectStore('changes')
  const changes = await store.getAll()

  for (const change of changes) {
    try {
      const response = await fetch(change.url, {
        method: change.method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(change.body),
      })
      if (response.ok) {
        const deleteTx = db.transaction('changes', 'readwrite')
        deleteTx.objectStore('changes').delete(change.id)
        await deleteTx.complete
      }
    } catch (err) {
      console.error('Sync failed for:', change.url, err)
    }
  }
}

function openSyncDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('IsameSyncDB', 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore('changes', { keyPath: 'id', autoIncrement: true })
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

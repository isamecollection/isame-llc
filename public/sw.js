const CACHE_NAME = 'isame-crm-v5' // Bumped to v5 to force clear old caches
const PRECACHE_URLS = [
  '/',
  '/crm/dashboard',
  '/crm/accounts',
  '/crm/login',
  '/crm/profile',
  '/manifest.json',
]

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS)))
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((names) => {
      return Promise.all(names.filter((n) => n !== CACHE_NAME).map((n) => caches.delete(n)))
    }),
  )
  self.clients.claim()
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)

  // 1. CRITICAL: Ignore ALL non-GET requests (POST, PUT, DELETE, PATCH)
  // This prevents the SW from intercepting payment POSTs and causing state loss
  if (request.method !== 'GET') return

  // 2. CRITICAL: Ignore ALL API routes so Payload handles them natively
  if (url.pathname.startsWith('/api/')) return

  // 3. Skip non-http(s) protocols
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return

  // 4. Page requests (Navigation): Network first, cache fallback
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

  // 5. Static assets (JS, CSS, Images): Cache first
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

// Background sync for offline payments (keep your existing logic)
self.addEventListener('sync', (event) => {
  if (event.tag === 'sync-pending-changes') {
    event.waitUntil(syncPendingChanges())
  }
})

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

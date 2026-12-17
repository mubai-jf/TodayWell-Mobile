import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const dist = resolve(root, 'dist/build/h5')

if (!existsSync(dist)) {
  console.error('dist/build/h5 not found, run uni build first')
  process.exit(1)
}

cpSync(resolve(root, 'src/static/manifest.webmanifest'), resolve(dist, 'manifest.webmanifest'))
mkdirSync(resolve(dist, 'static/icons'), { recursive: true })
for (const name of ['icon-192.png', 'icon-512.png', 'apple-touch-icon.png']) {
  cpSync(resolve(root, 'src/static/icons', name), resolve(dist, 'static/icons', name))
}

const sw = `const CACHE = 'todaywell-h5-v2'
const CORE = ['./', './index.html']

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(CORE))
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== CACHE && !k.startsWith('todaywell-kv-'))
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone()
          caches.open(CACHE).then((cache) => cache.put('./index.html', copy))
          return res
        })
        .catch(() =>
          caches.match('./index.html').then((hit) => hit || caches.match('./')),
        ),
    )
    return
  }

  event.respondWith(
    caches.match(req).then(
      (cached) =>
        cached ||
        fetch(req).then((res) => {
          if (res && res.ok) {
            const copy = res.clone()
            caches.open(CACHE).then((cache) => cache.put(req, copy))
          }
          return res
        }),
    ),
  )
})
`
writeFileSync(resolve(dist, 'sw.js'), sw)

console.log('PWA files written to dist/build/h5')

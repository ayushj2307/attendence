const CACHE_NAME = 'fyba-attendance-v5';
const CORE = [
  './',
  './index.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-192.png',
  './icon-maskable-512.png'
];

// Cache each core file on its own, so one missing file can't break the whole install.
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache =>
      Promise.allSettled(CORE.map(url => cache.add(url)))
    )
  );
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

function fetchWithTimeout(request, ms){
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms);
    fetch(request).then(r => { clearTimeout(t); resolve(r); }, e => { clearTimeout(t); reject(e); });
  });
}

// Pages: network first (so edits show up without bumping the cache name),
// falling back to the cached copy when offline or the network is slow.
async function networkFirst(request){
  const cache = await caches.open(CACHE_NAME);
  try{
    const fresh = await fetchWithTimeout(request, 4000);
    if(fresh && fresh.ok) cache.put(request, fresh.clone());
    return fresh;
  }catch(e){
    const cached = await cache.match(request, {ignoreSearch:true})
                || await cache.match('./index.html')
                || await cache.match('./');
    return cached || new Response('Offline', {status:503, statusText:'Offline'});
  }
}

// Everything else: serve the cached copy instantly, refresh it in the background.
async function staleWhileRevalidate(request){
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  const network = fetch(request).then(res => {
    if(res && (res.ok || res.type === 'opaque')) cache.put(request, res.clone());
    return res;
  }).catch(() => null);
  return cached || (await network) || new Response('', {status:504});
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if(req.method !== 'GET') return;
  const url = new URL(req.url);
  // Live database traffic must never be cached.
  if(url.hostname.endsWith('firestore.googleapis.com') || url.hostname.endsWith('identitytoolkit.googleapis.com')) return;

  if(req.mode === 'navigate'){
    event.respondWith(networkFirst(req));
  }else if(url.origin === self.location.origin && /\.(html|json)$/.test(url.pathname)){
    event.respondWith(networkFirst(req));
  }else{
    event.respondWith(staleWhileRevalidate(req));
  }
});

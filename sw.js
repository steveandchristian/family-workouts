// Keeps the app opening without a signal. Fresh files win when the network answers within 3 seconds.
// Other sites on the same github.io address share this storage, so only this app's own caches are touched.
const C='family-workouts-8',FILES=['./','./backend.js','./manifest.webmanifest','./icon-v2-192.png'];
self.addEventListener('install',e=>e.waitUntil(caches.open(C).then(c=>c.addAll(FILES)).then(()=>skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(n=>n.startsWith('family-workouts-')&&n!==C).map(n=>caches.delete(n)))).then(()=>clients.claim())));
self.addEventListener('fetch',e=>{const u=new URL(e.request.url),own=e.request.url.startsWith(registration.scope),font=/^fonts\.(gstatic|googleapis)\.com$/.test(u.hostname);if(e.request.method!=='GET'||!(own||font))return;
 e.respondWith((async()=>{const c=await caches.open(C),hit=await c.match(e.request);if(font&&hit)return hit;
  const net=fetch(e.request).then(r=>{if(r.ok||r.type==='opaque')c.put(e.request,r.clone());return r});
  if(!hit)return net;net.catch(()=>{});return Promise.race([net.catch(()=>hit),new Promise(r=>setTimeout(()=>r(hit),3000))])})())});

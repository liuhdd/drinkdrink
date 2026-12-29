// The build script replaces the version with a content digest; never caches ledger or API responses.
const CACHE='drinkdrink-party-BUILD_VERSION';
const FILES=['/party/index.html','/party/style.css','/party/party.js'];
self.addEventListener('install',event=>{event.waitUntil((async()=>{const cache=await caches.open(CACHE);await cache.addAll(FILES.map(url=>new Request(url,{cache:'reload'})));await self.skipWaiting();})());});
self.addEventListener('activate',event=>{event.waitUntil((async()=>{await self.clients.claim();for(const key of await caches.keys())if(key.startsWith('drinkdrink-party-')&&key!==CACHE)await caches.delete(key);})());});
self.addEventListener('fetch',event=>{
 const url=new URL(event.request.url);
 const path=url.pathname==='/party/'?'/party/index.html':url.pathname;
 if(event.request.method!=='GET'||url.origin!==self.location.origin||!FILES.includes(path))return;
 event.respondWith((async()=>{
  const cache=await caches.open(CACHE);const cached=await cache.match(path);
  if(!cached)return fetch(event.request);
  // A static hosting redirect must not leak into offline navigation.
  return cached.redirected?new Response(await cached.arrayBuffer(),{status:cached.status,headers:cached.headers}):cached;
 })());
});
self.addEventListener('message',event=>{if(event.data==='check-cache'&&event.ports[0])event.waitUntil((async()=>{const cache=await caches.open(CACHE);event.ports[0].postMessage((await Promise.all(FILES.map(url=>cache.match(url)))).every(Boolean));})());});

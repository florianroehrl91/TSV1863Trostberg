'use strict';
// One cache per app location: the main app and the beta share the github.io origin.
const SCOPE=new URL('./',self.location).pathname,PREFIX='schiessbuch:'+SCOPE+':',CACHE=PREFIX+'f2b788140f01';
const SUBAPPS=['beta/']; // apps below this one (beta/) handle their own requests
const FILES=['./','./index.html','./manifest.webmanifest','./icons/icon-192.png','./icons/icon-512.png','./icons/icon-maskable-512.png','./icons/apple-touch-icon.png','./assets/sample-22.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES)).then(()=>self.skipWaiting()));});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE&&(k.startsWith(PREFIX)||(SUBAPPS.length&&k.startsWith('schiessbuch-')))).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));});
self.addEventListener('fetch',e=>{
 const req=e.request,url=new URL(req.url);if(req.method!=='GET'||url.origin!==location.origin||SUBAPPS.some(p=>url.pathname.startsWith(SCOPE+p)))return;
 // Page: network first so updates arrive, cached copy when offline.
 if(req.mode==='navigate'){e.respondWith(fetch(req).then(r=>{const copy=r.clone();caches.open(CACHE).then(c=>c.put('./index.html',copy));return r;}).catch(()=>caches.match('./index.html')));return;}
 e.respondWith(caches.match(req).then(hit=>hit||fetch(req)));
});

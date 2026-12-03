/* ASTIG service worker: app shell works offline. Firestore/Auth traffic is never cached here
   (Firestore has its own persistent cache). Bump CACHE when you change files. */
const CACHE="astig-v5";
const SHELL=["./","index.html","style.css","manifest.json","astig.png","logo.png","icon-192.png","icon-512.png",
  "js/roster.js","js/app.js","js/firebase.js","js/converter.js","js/qr-maker.js"];
const LIBS=["https://www.gstatic.com/firebasejs/","https://cdn.jsdelivr.net/npm/jszip","https://cdnjs.cloudflare.com/ajax/libs/jszip"];
self.addEventListener("install",e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(SHELL)).then(()=>self.skipWaiting()));});
self.addEventListener("activate",e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==CACHE).map(x=>caches.delete(x)))).then(()=>self.clients.claim()));});
self.addEventListener("fetch",e=>{
  const req=e.request,url=req.url;
  if(req.method!=="GET"||req.headers.has("range"))return;               // video, uploads, writes: leave alone
  const same=url.startsWith(self.location.origin),lib=LIBS.some(p=>url.startsWith(p));
  if(!same&&!lib)return;                                                  // Firestore, Auth, everything else: network only
  if(same&&url.endsWith("tutorial.mp4"))return;
  e.respondWith(caches.open(CACHE).then(async c=>{
    const hit=await c.match(req,{ignoreSearch:false});
    const net=fetch(req).then(r=>{if(r&&(r.ok||r.type==="opaque"))c.put(req,r.clone());return r;}).catch(()=>hit);
    return hit||net;                                                      // cached first, refreshed in the background
  }));
});

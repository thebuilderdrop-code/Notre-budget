// Réseau d'abord (3 s maximum), copie locale sinon : l'appli s'ouvre aussi sans connexion.
const C='budget-v1', F=['./','index.html','style.css','app.js','logic.js','store.js','config.js','firebase.js','manifest.webmanifest','icon-180.png','icon-192.png','icon-512.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(F.map(f=>new Request(f,{cache:'reload'})))).then(()=>self.skipWaiting()));});
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET'||new URL(e.request.url).origin!==location.origin) return;
  e.respondWith((async()=>{
    const c=await caches.open(C);
    const net=fetch(e.request,{cache:'no-cache'}).then(r=>{if(r.ok)c.put(e.request,r.clone());return r;});
    net.catch(()=>{});
    const old=()=>c.match(e.request,{ignoreSearch:true});
    try{ const r=await Promise.race([net,new Promise((_,ko)=>setTimeout(ko,3000))]); return r; }
    catch{ return (await old())||(e.request.mode==='navigate'&&await c.match('index.html'))||net; }
  })());
});

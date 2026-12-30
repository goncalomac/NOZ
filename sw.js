// Keeps a copy of the app on the phone so it opens without internet.
// Online it always asks for the newest files first. Your data never passes through here.
const C='noz-shell-3',FILES=['./','app.css','app.js','manifest.webmanifest','vendor/supabase-2.45.4.js','excel.js','import.js','fonts/figtree-400.woff2','fonts/figtree-500.woff2','fonts/figtree-600.woff2','fonts/bricolage-500.woff2','fonts/bricolage-700.woff2','icons/icon-192.png'];
self.addEventListener('install',e=>e.waitUntil(caches.open(C).then(c=>c.addAll(FILES.map(f=>new Request(f,{cache:'no-cache'})))).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(n=>n.startsWith('noz-shell-')&&n!==C).map(n=>caches.delete(n)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!=='GET'||u.origin!==location.origin||u.search==='?v')return;
 const key=e.request.mode==='navigate'?'./':e.request.url;
 e.respondWith((async()=>{const c=await caches.open(C),old=await c.match(key,{ignoreSearch:true});
  const net=fetch(e.request.url,{cache:'no-cache',credentials:'same-origin'}).then(async r=>{if(r.ok)await c.put(key,r.clone());return r});
  if(!old)return net;
  const slow=new Promise(ok=>setTimeout(()=>ok(old),3000));net.catch(()=>{});
  return Promise.race([net.then(r=>r.ok?r:old,()=>old),slow])})())});

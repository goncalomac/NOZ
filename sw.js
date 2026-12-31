// Keeps a copy of the app on the phone so it opens without internet.
// Online it always asks for the newest files first. Your data never passes through here.
const C='noz-shell-4',FILES=['./','app.css','app.js','manifest.webmanifest','vendor/supabase-2.45.4.js','excel.js','import.js','avisos.js','fonts/figtree-400.woff2','fonts/figtree-500.woff2','fonts/figtree-600.woff2','fonts/bricolage-500.woff2','fonts/bricolage-700.woff2','icons/icon-192.png','icons/aviso.png'];
self.addEventListener('install',e=>e.waitUntil(caches.open(C).then(c=>c.addAll(FILES.map(f=>new Request(f,{cache:'no-cache'})))).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(n=>n.startsWith('noz-shell-')&&n!==C).map(n=>caches.delete(n)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!=='GET'||u.origin!==location.origin||u.search==='?v')return;
 const key=e.request.mode==='navigate'?'./':e.request.url;
 e.respondWith((async()=>{const c=await caches.open(C),old=await c.match(key,{ignoreSearch:true});
  const net=fetch(e.request.url,{cache:'no-cache',credentials:'same-origin'}).then(async r=>{if(r.ok)await c.put(key,r.clone());return r});
  if(!old)return net;
  const slow=new Promise(ok=>setTimeout(()=>ok(old),3000));net.catch(()=>{});
  return Promise.race([net.then(r=>r.ok?r:old,()=>old),slow])})())});
// A reminder has arrived. The server only says which one; the title is kept on this phone (see avisos.js) or is still locked in the message.
const box=async()=>{const d=await new Promise((ok,no)=>{const q=indexedDB.open('noz');q.onupgradeneeded=()=>q.transaction.abort();q.onsuccess=()=>ok(q.result);q.onerror=()=>no(q.error)});d.onversionchange=()=>d.close();
 return{get:(s,k)=>new Promise((ok,no)=>{const q=d.transaction(s).objectStore(s).get(k);q.onsuccess=()=>ok(q.result);q.onerror=()=>no(q.error)}),end:()=>d.close()}};
const un64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0)),text=async(iv,k,c,ad)=>JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv,...(ad?{additionalData:new TextEncoder().encode(ad)}:{})},k,c)));
async function what(m){const b=await box();try{const a=await b.get('data',m.u+'|avisos').catch(()=>null),k=a&&await b.get('data',m.u+'|avkey');
  if(k){const x=(await text(a.iv,k,a.c).catch(()=>({})))[m.i];if(x)return x}
  const K=m.b&&await b.get('keys',m.u);if(K){const p=m.b.split('.'),r=await text(un64(p[1]),K.shared,un64(p[2]),'noz|'+m.e+'|shared');return{t:a&&!a.t?'':r.t,d:r.rep==='none'?r.d:'',h:r.time}}
 }finally{b.end()}}
const day=(d,n=0)=>{const x=new Date();x.setDate(x.getDate()+n);return d===x.getFullYear()+'-'+String(x.getMonth()+1).padStart(2,'0')+'-'+String(x.getDate()).padStart(2,'0')};
self.addEventListener('push',e=>e.waitUntil((async()=>{let m={},x=null;try{m=e.data.json();if(!m.test)x=await what(m)}catch(z){}
 const d=x&&x.d||'',w=!d?'':day(d)?'Hoje':day(d,1)?'Amanhã':new Date(d+'T12:00').toLocaleDateString('pt-PT',{weekday:'long',day:'numeric',month:'long'}),h=x&&x.h?'às '+x.h:x&&w?'todo o dia':'',b=[w,h].filter(Boolean).join(h==='todo o dia'?', ':' ');
 await self.registration.showNotification(m.test?'Está a funcionar':x&&x.t||'Tens um evento',{body:m.test?'Os avisos da NOZ chegam a este telemóvel.':b?b[0].toUpperCase()+b.slice(1):'Abre a NOZ para ver.',tag:m.i||'noz',icon:'icons/icon-192.png',badge:'icons/aviso.png',lang:'pt-PT',data:{d,test:m.test}})})()));
self.addEventListener('notificationclick',e=>{e.notification.close();const{d,test}=e.notification.data||{};e.waitUntil((async()=>{const c=(await self.clients.matchAll({type:'window',includeUncontrolled:true}))[0];
 if(c){await c.focus().catch(()=>{});if(!test)c.postMessage({dia:d||''});return}
 await self.clients.openWindow(test?'./':'./#dia='+(d||''))})())});

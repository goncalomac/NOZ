'use strict';
/* NOZ: private money app for two. Everything in items.blob is encrypted on this phone. */
const SB_URL='https://cwfqmdopuaefshunxupr.supabase.co',SB_KEY='sb_publishable_aypphruQVLr-5ozLK8CcAg_9wScFkTi';
const $=id=>document.getElementById(id);
let sb=null,ME=null,KEYS=null,chan=null,busy=false;
const ROWS=new Map(); // id -> {id,owner,shared,created_at,rec}
let BAD=0;

/* ---------- small helpers ---------- */
const pad=n=>String(n).padStart(2,'0');
const today=()=>{const d=new Date();return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())};
const addM=(m,n)=>{const[y,k]=m.split('-').map(Number),x=new Date(y,k-1+n,15);return x.getFullYear()+'-'+pad(x.getMonth()+1)};
const dDiff=(a,b)=>Math.round((Date.parse(b)-Date.parse(a))/864e5),dAdd=(d,n)=>new Date(Date.parse(d)+n*864e5).toISOString().slice(0,10);
const dayIn=(m,day)=>{const[y,k]=m.split('-').map(Number);return m+'-'+pad(Math.min(+day,new Date(y,k,0).getDate()))};
// Amounts are whole cents. Anything that is not a plain amount gives 0 (or null when a sign is allowed).
const cents=v=>{const m=/^(\d{1,9})?(?:[.,](\d{0,2}))?$/.exec(String(v||'').trim());return m?(+(m[1]||0))*100+ +((m[2]||'').padEnd(2,'0')):0};
const centsS=v=>{const s=String(v||'').trim().replace('−','-'),neg=s[0]==='-',b=neg?s.slice(1):s;if(!b)return neg?null:0;if(!/^(\d{1,9})?([.,]\d{0,2})?$/.test(b)||!/\d/.test(b))return null;return neg?-cents(b):cents(b)};
// The screens are built from text, so typed text must never be able to act as HTML.
const clean=s=>String(s==null?'':s).replace(/</g,'‹').replace(/>/g,'›').replace(/"/g,'”');
const okDate=d=>/^\d{4}-\d\d-\d\d$/.test(d||'');
const other=u=>u==='a'?'b':'a';
const ls={get(k){try{return localStorage.getItem('noz.'+k)||''}catch(e){return ''}},set(k,v){try{localStorage.setItem('noz.'+k,v)}catch(e){}},del(k){try{localStorage.removeItem('noz.'+k)}catch(e){}}};

/* ---------- encryption: PBKDF2 (310,000 rounds) + AES-GCM. Do not change: old data would become unreadable. ---------- */
const ROUNDS=310000,te=new TextEncoder(),td=new TextDecoder();
const b64=u=>{let s='';for(let i=0;i<u.length;i+=8192)s+=String.fromCharCode.apply(null,u.subarray(i,i+8192));return btoa(s)};
const unb64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
async function makeKey(pass,salt){const k=await crypto.subtle.importKey('raw',te.encode(pass.normalize('NFKC')),'PBKDF2',false,['deriveKey']);
 return crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt:te.encode(salt),iterations:ROUNDS},k,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])}
const privSalt=()=>'noz|v1|private|'+ME,sharedSalt=()=>'noz|v1|shared|cwfqmdopuaefshunxupr';
const aad=(id,sh)=>te.encode('noz|'+id+'|'+(sh?'shared':'private'));
async function seal(id,sh,rec,key){const iv=crypto.getRandomValues(new Uint8Array(12));
 const c=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(id,sh)},key||(sh?KEYS.shared:KEYS.priv),te.encode(JSON.stringify(rec)));
 return 'n1.'+b64(iv)+'.'+b64(new Uint8Array(c))}
async function unseal(r,key){const p=String(r.blob).split('.');if(p[0]!=='n1'||p.length!==3)throw new Error('format');
 const c=await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(p[1]),additionalData:aad(r.id,r.shared)},key||(r.shared?KEYS.shared:KEYS.priv),unb64(p[2]));
 return JSON.parse(td.decode(c))}
// A fixed id for things that must exist only once, so two phones cannot create it twice.
async function fixedId(name){const h=new Uint8Array(await crypto.subtle.digest('SHA-256',te.encode('noz|'+name))).slice(0,16);h[6]=h[6]&15|80;h[8]=h[8]&63|128;
 const x=[...h].map(v=>v.toString(16).padStart(2,'0')).join('');return x.slice(0,8)+'-'+x.slice(8,12)+'-'+x.slice(12,16)+'-'+x.slice(16,20)+'-'+x.slice(20)}
// The shared passphrase is kept as a private record, locked with my private key, so I only type mine.
const spId=()=>fixedId('sharedpass|'+ME);
const linkId=tx=>fixedId('link|'+ME+'|'+tx);

/* ---------- optional: keep the (non-exportable) keys on this phone ---------- */
const kdb=()=>new Promise((ok,no)=>{const q=indexedDB.open('noz',2);q.onupgradeneeded=()=>['keys','data'].forEach(n=>q.result.objectStoreNames.contains(n)||q.result.createObjectStore(n));q.onsuccess=()=>{q.result.onversionchange=()=>q.result.close();ok(q.result)};q.onerror=()=>no(q.error)});
async function kv(store,mode,fn){const d=await kdb();try{return await new Promise((ok,no)=>{const t=d.transaction(store,mode),q=fn(t.objectStore(store));t.oncomplete=()=>ok(q&&q.result);t.onerror=t.onabort=()=>no(t.error)})}finally{d.close()}}
const keysSave=()=>kv('keys','readwrite',s=>s.put(KEYS,ME)),keysLoad=()=>kv('keys','readonly',s=>s.get(ME)).catch(()=>null),keysForget=()=>kv('keys','readwrite',s=>s.clear()).catch(()=>{});
/* A copy of the rows (still encrypted) stays on the phone, plus the changes waiting for internet. */
const dGet=k=>kv('data','readonly',s=>s.get(ME+'|'+k)).catch(()=>null),dPut=(k,v)=>kv('data','readwrite',s=>s.put(v,ME+'|'+k));
let OUT=[],SEEN=null,oldPriv=null,cacheT=null;
const rawOf=r=>({id:r.id,owner:r.owner,shared:r.shared,created_at:r.created_at,blob:r.blob});
function cacheRows(){clearTimeout(cacheT);const me=ME;cacheT=setTimeout(()=>{if(ME===me&&KEYS)dPut('rows',[...ROWS.values()].map(rawOf)).catch(()=>{})},150)}
const saveSeen=()=>dPut('seen',[...SEEN.values()]).catch(()=>{});
async function loadLocal(){OUT=await dGet('out')||[];const v=await dGet('seen');SEEN=v?new Map(v.map(r=>[r.id,r])):null;return await dGet('rows')||[]}

/* ---------- database ---------- */
function nice(e){const m=String(e&&e.message||e||'');
 if(/fetch|network|load failed/i.test(m)||navigator.onLine===false)return 'Sem ligação ao servidor. Verifica a internet e tenta outra vez.';
 if(e&&(e.code==='PGRST301'||/jwt/i.test(m)))return 'A tua sessão expirou. Entra outra vez.';
 if(e&&e.code==='42501')return 'O servidor recusou. Este email pode não estar na lista autorizada.';
 return m==='offline'?'Sem ligação ao servidor. Verifica a internet e tenta outra vez.':m||'Algo correu mal.'}
// Every request goes through here: it gives up after a few seconds and says when there is no internet.
const OFF=new Error('offline'),NOLOGIN=new Error('nologin'),RELOCK=new Error('relock');
const isOff=e=>e===OFF||e.status===0||e.status>=500||/fetch|network|load failed|abort/i.test(String(e.message||''));
async function req(q,ms=8000){if(navigator.onLine===false)throw OFF;const c=new AbortController();let t;const late=new Promise((_,no)=>{t=setTimeout(()=>{c.abort();no(OFF)},ms)});
 try{return await Promise.race([late,(async()=>{const{data:{session},error}=await sb.auth.getSession();if(!session)throw error?OFF:NOLOGIN;
   const x=await q(c.signal);if(x.error)throw Object.assign(new Error(x.error.message||'erro'),{code:x.error.code,status:x.status});return x.data})()])}finally{clearTimeout(t)}}
async function fetchRows(){const out=[];let last=null; // pages, so there is no 1,000 row limit
 for(;;){const data=await req(g=>{let q=sb.from('items').select('id,owner,shared,blob,created_at').order('id').limit(1000);if(last)q=q.gt('id',last);return q.abortSignal(g)},20000);
  if(!data.length)return out;out.push(...data);last=data[data.length-1].id}}
let changes=0;
async function reload(){for(let i=0;i<3;i++){const c=changes,raw=await fetchRows();if(c!==changes&&i<2)continue;
  if(!raw.length&&ROWS.size&&!await req(g=>sb.rpc('is_member').abortSignal(g)))throw NOLOGIN;return openRows(raw)}}
async function openRows(raw){const m=new Map(raw.map(r=>[r.id,r])),chk=await fixedId('check|'+ME);
 for(const op of OUT){op.rows.forEach(r=>{const o=m.get(r.id);m.set(r.id,{...r,created_at:o?o.created_at:op.at})});op.dels.forEach(d=>m.delete(d))}
 const got=await Promise.all([...m.values()].map(async r=>{const o=ROWS.get(r.id);if(o&&o.blob===r.blob&&o.shared===r.shared)return{...rawOf(r),rec:o.rec};return unseal(r).then(rec=>({...rawOf(r),rec}),()=>r.id===chk?RELOCK:null)}));
 if(got.includes(RELOCK)){newRows=raw;throw RELOCK}
 ROWS.clear();got.forEach(r=>r&&ROWS.set(r.id,r));BAD=got.filter(r=>!r).length;rebuild();cacheRows()}
async function send(op,ms){let back=[];
 if(op.rows.length)back=await req(g=>{const t=sb.from('items');return(op.ins?t.insert(op.rows):t.upsert(op.rows)).select('id,owner,shared,created_at').abortSignal(g)},ms);
 if(op.dels.length)await req(g=>sb.from('items').delete().in('id',op.dels).abortSignal(g),ms);return back}
const waiting=()=>OUT.filter(o=>!o.err);let flushing=null;
const flush=()=>flushing||(flushing=(async()=>{for(const op of OUT.slice()){try{await send(op)}catch(e){if(isOff(e)||e===NOLOGIN)return;if(e.code!=='23505'){op.err=nice(e);await dPut('out',OUT);continue}}OUT=OUT.filter(o=>o!==op);await dPut('out',OUT)}})().finally(()=>{flushing=null}));
// Saves to the server. Without internet the change waits on this phone, encrypted, and goes out later.
// must: only for steps that cannot wait.
async function commit(ups,dels=[],insertOnly,must){changes++;if(dels.length)avSig='';
 const rows=await Promise.all(ups.map(async u=>({id:u.id,owner:u.owner||(ROWS.has(u.id)?ROWS.get(u.id).owner:ME),shared:!!u.shared,blob:await seal(u.id,!!u.shared,u.rec)})));
 const op={rows,dels,ins:!!insertOnly,at:new Date().toISOString()};let back=null;
 if(!must&&waiting().length&&!st.off)await flush();
 if(must||!waiting().length){try{back=await send(op);st.off=false}catch(e){if(must||!isOff(e))throw e;st.off=true}}
 if(!back){OUT.push(op);await dPut('out',OUT)}
 rows.forEach((x,i)=>{const b=back&&back.find(d=>d.id===x.id),o=ROWS.get(x.id);ROWS.set(x.id,{...x,created_at:b?b.created_at:o?o.created_at:op.at,rec:ups[i].rec})});dels.forEach(i=>ROWS.delete(i));
 if(SEEN){rows.forEach(x=>x.shared&&SEEN.set(x.id,rawOf(ROWS.get(x.id))));dels.forEach(i=>SEEN.delete(i));saveSeen()}
 changes++;rebuild();cacheRows()}
// Same as commit, but shows "Anular" for a few seconds.
async function undoable(ups,dels,msg,after){const ids=[...new Set([...ups.map(u=>u.id),...dels])],was=ids.map(i=>ROWS.get(i)).filter(Boolean).map(r=>({id:r.id,owner:r.owner,shared:r.shared,rec:r.rec})),fresh=ids.filter(i=>!was.some(w=>w.id===i));
 await commit(ups,dels);after();toast(msg,7000,()=>act(async()=>{await commit(was,fresh);refresh();if($('sheet').classList.contains('on')&&$('cat-list'))openCats(st.ck);toast('Anulado')}))}
async function act(fn){if(busy)return;busy=true;document.body.classList.add('busy');
 try{await fn()}catch(e){console.error(e);toast('Não foi guardado. '+nice(e),4500)}finally{busy=false;document.body.classList.remove('busy')}}
let evq=Promise.resolve(),chT;
function onChange(p){changes++;evq=evq.then(async()=>{if(!KEYS)return;
  if(p.eventType==='DELETE'){avSig='';ROWS.delete(p.old.id)}
  else{const r=p.new,h=ROWS.get(r.id);if(h&&h.blob===r.blob)return;try{if(OUT.some(o=>o.rows.some(x=>x.id===r.id)||o.dels.includes(r.id)))return;ROWS.set(r.id,{...rawOf(r),rec:await unseal(r)})}catch(e){sync();return}}
  clearTimeout(chT);chT=setTimeout(()=>{if(!KEYS)return;rebuild();cacheRows();refresh()},60)}).catch(e=>console.error(e))}
async function refresh(){if(!KEYS)return;const q=document.activeElement&&document.activeElement.id==='q',m=$('main'),y=m.scrollTop,p=q?$('q').selectionStart:0;render();m.scrollTop=y;if(q){$('q').focus();try{$('q').setSelectionRange(p,p)}catch(e){}}}
let syncing=false;
async function sync(){if(!KEYS||syncing||busy)return;syncing=true;const n=today();if(n!==TODAY){const k=TODAY.slice(0,7);if(st.hm===k)st.hm=n.slice(0,7);if(st.tm===k)st.tm=n.slice(0,7);TODAY=n}
 try{await reload();const had=waiting().length;await flush();if(had)await reload();st.off=waiting().length>0;if(!st.off)ls.set('sync',Date.now());if(!chan){const{data:{session}}=await sb.auth.getSession();if(session&&KEYS)live(session.access_token)}}
 catch(e){if(e===NOLOGIN){syncing=false;return kicked()}if(e===RELOCK){syncing=false;return relock()}if(isOff(e))st.off=true;else{console.error(e);toast(nice(e),3500)}}
 finally{syncing=false}
 if(KEYS){refresh();await news()}}
setInterval(()=>{if(KEYS&&document.visibilityState==='visible'&&(st.off||waiting().length))sync()},20000);
function kicked(){avDrop();ls.del('me');wipe();gLogin('A tua sessão terminou. Entra outra vez.')}
// The private passphrase was changed on another phone.
let newRows=null;
async function relock(){oldPriv=KEYS.priv;await keysForget();wipe();if(newRows)await dPut('rows',newRows).catch(()=>{});newRows=null;openStart('A tua frase privada foi mudada noutro telemóvel. Escreve a nova.')}

/* ---------- what changed since the last time ---------- */
const NEWS={tx:1,ev:1,rec:1};
async function news(){if(!KEYS||document.visibilityState!=='visible'||$('sheet').classList.contains('on')||$('pop').classList.contains('on'))return;
 const now=[...ROWS.values()].filter(r=>r.shared);if(!SEEN){SEEN=new Map(now.map(r=>[r.id,rawOf(r)]));saveSeen();return}
 const L=[];for(const r of now){const o=SEEN.get(r.id);if(!NEWS[r.rec.type]||(o&&o.blob===r.blob))continue;if(!o?r.owner!==ME:r.rec.by!==ME)L.push({how:o?'mudou':'novo',id:r.id,type:r.rec.type})}
 for(const o of SEEN.values())if(!ROWS.has(o.id)){try{const rec=await unseal(o);if(NEWS[rec.type])L.push({how:'apagado',type:rec.type,rec})}catch(e){}}
 if(!KEYS)return;if(!L.length)return markSeen();
 const line=x=>{let t,sub,ic='📅';
  if(x.type==='ev'){const e=x.rec||EV.find(e=>e.id===x.id);if(!e)return'';t=clean(e.t);sub=okDate(e.d)?fmtD(e.d)+(okDate(e.de)&&e.de>e.d?' a '+fmtD(e.de):'')+(e.time?', '+clean(e.time):''):''}
  else if(x.type==='rec'){const e=x.rec||R.find(e=>e.id===x.id);if(!e)return'';t=clean(e.t);ic='🔁';sub='Movimento fixo, '+eur(e.amt)}
  else{const e=x.rec||T.find(e=>e.id===x.id);if(!e)return'';t=e.kind==='pay'?'Pagamento entre os dois':clean(e.t);ic=e.kind==='pay'?'⇄':CAT[e.cat]?CAT[e.cat][1]:'📦';sub=eur(e.amt)+(okDate(e.d)?', '+fmtD(e.d):'')}
  const h=`<span class="ic" style="background:var(--line);color:var(--ink)">${ic}</span><span class="t"><b>${t}</b><span class="sm mute">${sub}</span></span><span class="tag how-${x.how}">${x.how}</span>`;
  return x.rec||x.type==='rec'?`<div class="row">${h}</div>`:`<button class="row" data-nw="${x.id}" data-nt="${x.type}">${h}</button>`};
 $('pop').innerHTML=`<h2 style="font-size:22px">O que mudou</h2><p class="sm mute" style="margin:2px 0 8px">Desde a última vez que abriste a NOZ.</p><div class="poplist">${L.slice(0,60).map(line).join('')}</div>${L.length>60?`<p class="sm mute">E mais ${L.length-60}.</p>`:''}<button class="save" id="popok">Já vi</button>`;
 $('pop').classList.add('on');$('scrim').classList.add('on')}
function markSeen(){SEEN=new Map([...ROWS.values()].filter(r=>r.shared).map(r=>[r.id,rawOf(r)]));return saveSeen()}
function popClose(){if(!$('pop').classList.contains('on'))return;$('pop').classList.remove('on');if(!$('sheet').classList.contains('on'))$('scrim').classList.remove('on');if(KEYS)markSeen()}
function live(token){if(chan)sb.removeChannel(chan);if(token)sb.realtime.setAuth(token);let first=true;
 chan=sb.channel('items-live').on('postgres_changes',{event:'*',schema:'public',table:'items'},onChange).subscribe(s=>{if(s==='SUBSCRIBED'){if(!first)sync();first=false}})}

/* ---------- records -> what the screens use. In the app 'a' is always me and 'b' my partner.
   Shared records say who wrote them (by), so the other phone swaps a and b when reading. ---------- */
const CAT={};let MOVED={};
const BASE={home:['Casa','🏠','#4F5FE8','exp'],food:['Comida','🛒','#E8873A','exp'],eating:['Restaurantes','🍽️','#D4574B','exp'],transport:['Transportes','🚌','#2E9E78','exp'],fun:['Lazer','🎉','#C250A5','exp'],bills:['Contas','💡','#7A8594','exp'],health:['Saúde','💊','#2E9BC9','exp'],shopping:['Compras','🛍️','#8A5CD6','exp'],travel:['Viagens','✈️','#D9A62E','exp'],gifts:['Presentes','🎁','#5F9E3A','exp'],pets:['Animais','🐾','#E8873A','exp'],other:['Outros','📦','#7A8594','exp'],salary:['Salário','💼','#2E9E78','inc'],rent:['Renda','🏠','#4F5FE8','exp','home'],electricity:['Eletricidade','💡','#D9A62E','exp','home'],water:['Água','💧','#2E9BC9','exp','home'],internet:['Internet','📶','#8A5CD6','exp','home'],freelance:['Trabalho extra','💻','#4F5FE8','inc'],giftin:['Presentes recebidos','🎁','#C250A5','inc'],otherinc:['Outras receitas','💰','#7A8594','inc']};
let U={a:'Eu',b:'Par'},ACC=[],T=[],R=[],EV=[],LINK={},TODAY=today();
function rebuild(){const all=[...ROWS.values()].sort((x,y)=>String(x.created_at).localeCompare(String(y.created_at))||x.id.localeCompare(y.id)),of=t=>all.filter(r=>r.rec&&r.rec.type===t);
 const pp=of('people').pop();st.pc={};U={a:myName||'Eu',b:'Par'};
 if(pp){const mine=pp.rec.by===ME;['a','b'].forEach(k=>{const p=pp.rec[mine?k:other(k)]||{};if(p.n)U[k]=clean(p.n);if(/^#[0-9a-f]{6}$/i.test(p.c||''))st.pc[k]=p.c})}
 ['a','b'].forEach(k=>st.pc[k]?document.documentElement.style.setProperty('--'+k,st.pc[k]):document.documentElement.style.removeProperty('--'+k));
 Object.keys(CAT).forEach(k=>delete CAT[k]);Object.keys(BASE).forEach(k=>CAT[k]=BASE[k].slice());const moved=MOVED={};
 of('cat').forEach(({rec:c})=>{if(!/^\w+$/.test(c.key))return;if(c.gone){delete CAT[c.key];moved[c.key]=c.to}else CAT[c.key]=[clean(c.n),clean(c.i),/^#[0-9a-f]{6}$/i.test(c.c)?c.c:'#7A8594',c.k==='inc'?'inc':'exp',c.p||undefined]});
 Object.keys(CAT).forEach(k=>{const p=CAT[k][4];if(p&&(!CAT[p]||CAT[p][4]))CAT[k][4]=undefined});
 const catOf=(k,kind)=>{for(let i=0;i<9&&!CAT[k]&&moved[k];i++)k=moved[k];return CAT[k]?k:kind==='inc'?'otherinc':'other'};
 ACC=of('acc').map(r=>({id:r.id,o:'a',n:clean(r.rec.n),open:r.rec.open|0,ty:clean(r.rec.ty),gt:r.rec.gt||'none',ga:r.rec.ga|0}));
 const has=id=>ACC.some(a=>a.id===id)?id:null;
 LINK={};of('link').forEach(r=>{LINK[r.rec.tx]=has(r.rec.acct)});
 T=of('tx').filter(r=>okDate(r.rec.d)&&Number.isInteger(r.rec.amt)).map(r=>{const c=r.rec,mine=c.by===ME,p=u=>mine?u:other(u),o={id:r.id,at:String(r.created_at),kind:c.kind,t:c.kind==='tr'?'Transferência':clean(c.t),amt:c.amt,d:c.d};
  if(c.kind==='pay'){o.from=p(c.from);o.to=other(o.from);o.note=clean(c.note);o.t='Pagamento a '+U[o.to];o.acct=LINK[r.id]||undefined}
  else if(c.kind==='tr'){o.from=c.from;o.to=c.to}
  else{o.cat=catOf(c.cat,c.kind);if(r.shared){o.shared=1;o.paid=p(c.paid);o.split=mine?{a:c.split.a,b:c.split.b}:{a:c.split.b,b:c.split.a};o.fund={a:LINK[r.id]||null,b:null}}else o.acct=has(c.acct)}
  return o});
 R=of('rec').map(r=>{const c=r.rec,mine=c.by===ME;return{id:r.id,t:clean(c.t),cat:catOf(c.cat,c.kind),kind:c.kind,amt:c.amt,day:c.day,last:c.last,shared:r.shared?1:0,paid:r.shared?(mine?c.paid:other(c.paid)):'a',r:r.shared&&!mine?1-c.r:c.r,acct:r.shared?LINK[r.id]||null:has(c.acct)}});
 EV=of('ev').filter(r=>okDate(r.rec.d)).map(r=>{const c=r.rec;return{id:r.id,t:clean(c.t),d:c.d,time:clean(c.time),end:clean(c.end),note:clean(c.note),rep:REP[c.rep]?c.rep:'none',until:okDate(c.until)?c.until:'',de:okDate(c.de)&&c.de>c.d?c.de:'',n:okDate(c.de)&&c.de>c.d?Math.min(dDiff(c.d,c.de),366):0,ex:Array.isArray(c.ex)?c.ex.filter(okDate):[],...avOf(c),c:/^#[0-9a-f]{6}$/i.test(c.c||'')?c.c:'',sh:r.shared?1:0,o:c.by===ME?'a':'b',who:c.who==='a'||c.who==='b'?(c.by===ME?c.who:other(c.who)):'ab'}});if(KEYS)avSoon()}
let myName='';
const uuid=()=>crypto.randomUUID();
// My own account for a shared entry is a separate private record: my partner's phone never receives it.
const toLink=()=>T.filter(t=>t.shared&&t.kind==='exp'&&t.paid==='a'&&!(t.id in LINK));
async function linkOps(tx,acct){const id=await linkId(tx);if(acct)return{ups:[{id,shared:false,rec:{type:'link',tx,acct}}],dels:[]};return{ups:[],dels:ROWS.has(id)?[id]:[]}}
async function savePeople(ch){const p={a:{n:U.a,c:st.pc.a||''},b:{n:U.b,c:st.pc.b||''}};Object.keys(ch).forEach(k=>Object.assign(p[k],ch[k]));
 await commit([{id:await fixedId('people'),shared:true,rec:{type:'people',by:ME,a:p.a,b:p.b}}])}
async function saveCat(key,o){const id=await fixedId('cat|'+key);await commit([{id,shared:true,rec:{type:'cat',key,...o,...keepIm(id)}}])}

/* ---------- sign in and unlock ---------- */
function gate(h){$('app').hidden=true;$('fab').hidden=true;$('gate').hidden=false;$('gate').innerHTML=`<div class="brand" style="justify-content:center;margin:0 0 26px">${logo(44,11)}<b style="font-size:28px">NOZ</b></div>${h}`}
const gmsg=(t,ok)=>{const e=$('gmsg');if(e){e.textContent=t;e.className='gmsg'+(ok?' mute':' neg')}};
// The name alone is enough: the rest of the email is always the same. A full email also works.
const fullMail=x=>{x=x.trim().toLowerCase();return !x.includes('@')?x+'@noz.test':x.endsWith('@noz')?x+'.test':x};
function gLogin(msg){gate(`<form id="f-login" class="card gf"><h2>Entrar</h2><label>Nome<input id="g-em" type="text" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" required></label><label>Palavra-passe<input id="g-pw" type="password" autocomplete="current-password" required></label><p id="gmsg" class="gmsg neg" role="alert"></p><button class="save">Entrar</button></form>`);if(msg)gmsg(msg)}
function gWait(t){gate(`<p class="mute" style="text-align:center">${t}</p>`)}
function gRetry(t){gate(`<div class="card gf"><p id="gmsg" class="gmsg neg" role="alert"></p><button class="save" id="g-retry">Tentar outra vez</button><button class="del" id="g-out">Terminar sessão</button></div>`);gmsg(t)}
let need=null;
function gUnlock(priv,shared,raw,msg,sp,cached){need={priv,shared,raw,sp,cached};
 const f=(id,t,isNew,h)=>`<label>${isNew?'Cria a tua ':''}${isNew?t.toLowerCase():t}<input id="${id}" type="password" autocomplete="off" required></label>${isNew?`<label>Repete<input id="${id}2" type="password" autocomplete="off" required></label>`:''}<p class="sm mute">${h}</p>`;
 gate(`<form id="f-unlock" class="card gf" autocomplete="off"><h2>${priv?'Desbloquear':'Define as tuas frases secretas'}</h2>
 ${f('g-pp','Frase privada',!priv,'Só para ti. Protege as tuas contas e os teus movimentos.')}
 ${sp?'':f('g-ps','Frase partilhada',!shared,(shared?'A que os dois usam.':'Os dois escrevem esta mesma frase. Combinem-na juntos.')+' Só a escreves desta vez. Depois, a tua frase privada desbloqueia tudo.')}
 ${priv&&shared?'':'<p class="sm"><b>Escreve-as num sítio seguro.</b> A NOZ nunca as envia de forma legível e ninguém as pode recuperar. Se perderes a tua frase privada, perdes os teus dados privados.</p>'}
 <label class="ckl"><input id="g-show" type="checkbox"> Mostrar o que escrevo</label>
 <label class="ckl"><input id="g-keep" type="checkbox"> Manter desbloqueada neste telemóvel</label>
 <p class="sm mute" style="margin-top:-6px">Se ativares isto, quem conseguir abrir o teu telemóvel consegue abrir a NOZ.</p>
 <p id="gmsg" class="gmsg neg" role="alert"></p><button class="save">${priv&&shared?'Desbloquear':'Guardar e abrir'}</button><button type="button" class="del" id="g-out">Terminar sessão</button></form>`);if(msg)gmsg(msg)}
async function opens(rows,key){for(const r of rows){try{await unseal(r,key);return true}catch(e){}}return false}
async function unlockWith(raw,msg,cached){const pr=raw.filter(r=>!r.shared),sh=raw.filter(r=>r.shared),saved=await keysLoad();
 if(saved&&pr.length&&sh.length&&await opens(pr,saved.priv)&&await opens(sh,saved.shared)){KEYS=saved;return enter(raw)}
 const sid=await spId();gUnlock(pr.length>0,sh.length>0,raw,msg||'',pr.some(r=>r.id===sid),cached)}
const setMe=(id,em)=>{ME=id;myName=clean((em||'').split('@')[0]);myName=myName.charAt(0).toUpperCase()+myName.slice(1)};
async function afterLogin(msg){gWait('A abrir…');
 try{const{data:{session},error}=await sb.auth.getSession();if(!session){if(error)throw error;return gLogin()}
  setMe(session.user.id,session.user.email);
  if(!await req(g=>sb.rpc('is_member').abortSignal(g))){await sb.auth.signOut();return gLogin('Este email não está na lista autorizada da NOZ.')}
  await loadLocal();const raw=await fetchRows();ls.set('me',JSON.stringify([ME,session.user.email]));await unlockWith(raw,msg,false)}
 catch(e){if(e===NOLOGIN)return gLogin();console.error(e);gRetry(nice(e))}}
// Opens from the copy on this phone first, so it is quick and works without internet.
async function openStart(msg){if(!window.avReady)await loadPart('avisos.js');let me=null;try{me=JSON.parse(ls.get('me'))}catch(e){}
 if(me&&me[0]){setMe(me[0],me[1]);const raw=await loadLocal();if(raw.length)return unlockWith(raw,msg,true)}
 return afterLogin(msg)}
async function doUnlock(){const pp=$('g-pp').value,n=need;let ps=n.sp?null:$('g-ps').value;const keep=$('g-keep').checked;
 for(const[isNew,v,id,nm]of[[!n.priv,pp,'g-pp','privada'],[!n.shared&&!n.sp,ps,'g-ps','partilhada']])if(isNew){
  if(v.length<12)return gmsg(`A frase ${nm} tem de ter pelo menos 12 caracteres. Algumas palavras ao acaso funcionam bem.`);
  if(v!==$(id+'2').value)return gmsg(`As duas frases ${nm}s não são iguais.`)}
 if(pp===ps)return gmsg('Usa duas frases diferentes.');
 gmsg('A desbloquear, demora uns segundos…',1);const a=await makeKey(pp,privSalt());
 if(n.priv&&n.cached&&!await opens(n.raw.filter(r=>!r.shared),a)){try{n.raw=await fetchRows();n.cached=false;const sid=await spId();if(!n.raw.some(r=>r.id===sid))n.sp=false}catch(e){}}
 if(n.priv&&!await opens(n.raw.filter(r=>!r.shared),a))return gmsg('A frase privada não está certa.');
 if(n.sp){const sid=await spId();try{ps=(await unseal(n.raw.find(r=>r.id===sid),a)).p}catch(e){}}
 const again=()=>gUnlock(n.priv,n.shared,n.raw,'Escreve a frase partilhada mais uma vez.');
 if(!ps)return again();
 const b=await makeKey(ps,sharedSalt());
 if(n.shared&&!await opens(n.raw.filter(r=>r.shared),b))return n.sp?again():gmsg('A frase partilhada não está certa.');
 KEYS={priv:a,shared:b};
 try{if(!n.priv)await commit([{id:await fixedId('check|'+ME),shared:false,rec:{type:'check'}}],[],true,true);
  if(!n.shared)await commit([{id:await fixedId('check|shared'),shared:true,rec:{type:'check'}}],[],true,true);
  if(!n.sp)await commit([{id:await spId(),shared:false,rec:{type:'sharedpass',p:ps}}])}
 catch(e){KEYS=null;if(e.code!=='23505')throw e;const raw=await fetchRows();return gUnlock(raw.some(r=>!r.shared),raw.some(r=>r.shared),raw,'A frase partilhada acabou de ser criada noutro telemóvel. Escreve essa.')}
 if(keep)await keysSave().catch(()=>{});else await keysForget();
 if(oldPriv){for(const op of OUT)for(const x of op.rows)if(!x.shared&&!await opens([x],KEYS.priv))try{x.blob=await seal(x.id,false,await unseal(x,oldPriv))}catch(e){}oldPriv=null;await dPut('out',OUT)}
 if(!n.priv||!n.shared||!n.sp){try{n.raw=await fetchRows()}catch(e){}}
 await enter(n.raw)}
async function enter(raw){try{await openRows(raw)}catch(e){if(e===RELOCK)return relock();throw e}
 need=null;$('gate').innerHTML='';$('gate').hidden=true;$('app').hidden=false;$('fab').hidden=false;st.tab='home';st.hm=st.tm=TODAY.slice(0,7);render();draftLoad();avGo();sync()}
function wipe(){clearTimeout(cacheT);draftKeep();st.nw=0;st.dr=st.im=null;st.amt=st.title='';KEYS=null;ROWS.clear();T=[];ACC=[];R=[];EV=[];LINK={};st.space='me';st.q='';st.so=0;if(chan){sb.removeChannel(chan);chan=null}$('main').innerHTML='';$('sheet').innerHTML='';$('pop').classList.remove('on');close();toastOff()}
function showSp(b){const r=[...ROWS.values()].find(x=>x.rec.type==='sharedpass'),t=$('sp-t');
 if(b.textContent==='Esconder'){openSettings('seguranca');return}
 if(!r){t.textContent='Ainda não está guardada neste utilizador. Bloqueia a NOZ e desbloqueia-a outra vez para a guardar.';b.remove();return}
 t.textContent=r.rec.p;t.className='';t.style.cssText='font-weight:600;overflow-wrap:anywhere;user-select:text';b.textContent='Esconder'}
async function lock(){await dPut('rows',[...ROWS.values()].map(rawOf)).catch(()=>{});await keysForget();wipe();await openStart()}
async function signOut(b){if(OUT.length&&!b.dataset.sure){b.dataset.sure='1';b.textContent=`Tens ${OUT.length} por enviar. Toca outra vez para sair e perder`;return}
 if(ls.get('push'))await avOff().catch(()=>{});
 await keysForget();wipe();await Promise.all(['rows','out','seen','draft','avisos','avkey'].map(k=>kv('data','readwrite',s=>s.delete(ME+'|'+k)).catch(()=>{})));ls.del('me');
 await Promise.race([sb.auth.signOut({scope:'local'}).catch(()=>{}),new Promise(k=>setTimeout(k,3000))]);
 try{Object.keys(localStorage).filter(k=>k.startsWith('sb-')).forEach(k=>localStorage.removeItem(k))}catch(e){}location.reload()}
/* ---------- change the private passphrase: every private row is locked again with the new key, in one step ---------- */
function passSheet(){const f=(i,t)=>`<label>${t}<input id="${i}" type="password" autocomplete="off" required></label>`;
 $('sheet').innerHTML=`<form id="f-pass" class="gf" style="padding:0" autocomplete="off"><h2 style="font-size:22px">Mudar a frase privada</h2>${f('np-0','Frase atual')}${f('np-1','Frase nova')}${f('np-2','Repete a frase nova')}<label class="ckl"><input id="np-show" type="checkbox"> Mostrar o que escrevo</label>
 <p class="sm mute">Escreve a nova num sítio seguro antes de guardar. Ninguém a pode recuperar. Nos teus outros telemóveis, a NOZ vai pedir a nova.</p><p id="pmsg" class="gmsg neg" role="alert"></p><button class="save">Mudar frase</button></form>`;showSheet()}
async function changePass(){const m=(t,ok)=>{const e=$('pmsg');if(e){e.textContent=t;e.className='gmsg'+(ok?' mute':' neg')}},[c,n,n2]=['np-0','np-1','np-2'].map(i=>$(i).value),sp=[...ROWS.values()].find(r=>r.rec.type==='sharedpass');
 if(n.length<12)return m('A frase nova tem de ter pelo menos 12 caracteres.');if(n!==n2)return m('As duas frases novas não são iguais.');if(n===c)return m('A frase nova é igual à atual.');if(sp&&sp.rec.p===n)return m('Usa uma frase diferente da partilhada.');
 m('A mudar, demora uns segundos…',1);const chk=ROWS.get(await fixedId('check|'+ME)),a=await makeKey(c,privSalt());
 if(!chk||!await opens([chk],a))return m('A frase atual não está certa.');
 try{await flush();if(OUT.length)throw OFF;await reload();
  const k=await makeKey(n,privSalt()),mine=[...ROWS.values()].filter(r=>!r.shared),rows=await Promise.all(mine.map(async r=>({id:r.id,owner:r.owner,shared:false,blob:await seal(r.id,false,r.rec,k)})));
  await send({rows,dels:[],ins:false},60000);const kept=await keysLoad();KEYS={priv:k,shared:KEYS.shared};rows.forEach(x=>{ROWS.get(x.id).blob=x.blob});if(kept)await keysSave().catch(()=>{});cacheRows();draftSave();close();toast('Frase privada mudada',3000)}
 catch(e){if(e===RELOCK){close();return relock()}m(isOff(e)?'Precisas de internet para mudar a frase. Nada foi mudado neste telemóvel.':nice(e))}}
let gbusy=false;
document.addEventListener('submit',async e=>{e.preventDefault();if(gbusy)return;gbusy=true;const b=e.target.querySelector('.save');b.disabled=true;
 try{if(e.target.id==='f-login'){gmsg('A entrar…',1);const{error}=await sb.auth.signInWithPassword({email:fullMail($('g-em').value),password:$('g-pw').value});
   if(error)gmsg(error.code==='invalid_credentials'||/invalid login/i.test(error.message)?'Nome ou palavra-passe errados.':nice(error));else await afterLogin()}
  else if(e.target.id==='f-unlock')await doUnlock();else if(e.target.id==='f-pass'){busy=true;try{await changePass()}finally{busy=false}}else if(e.target.id==='f-rest')await restoreOpen()}
 catch(x){console.error(x);gmsg(nice(x))}finally{gbusy=false;b.disabled=false}});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')sync();else draftKeep()});
window.addEventListener('online',()=>sync());window.addEventListener('offline',()=>{st.off=true;if(KEYS)refresh()});
function boot(){if(!window.supabase||!window.crypto||!crypto.subtle){gate('<p class="gmsg neg">A NOZ não conseguiu abrir. Abre-a pelo endereço https:// no Chrome e recarrega.</p>');return}
 sb=supabase.createClient(SB_URL,SB_KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}});
 sb.auth.onAuthStateChange(ev=>{if(ev==='SIGNED_OUT'&&KEYS)setTimeout(kicked,0);if(ev==='TOKEN_REFRESHED'&&KEYS&&st.off)setTimeout(sync,0)});
 if('serviceWorker'in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
 setHide(ls.get('hide')==='1');openStart().catch(e=>{console.error(e);gRetry(nice(e))})}

/* ---------- screens ---------- */
let st={al:ls.get('al'),tm:TODAY.slice(0,7),off:false,q:'',wp:null,ty:'all',df:'',du:'',rp:0,hm:TODAY.slice(0,7),hb:ls.get('hb'),lastAcct:ls.get('last'),gr:6,gc:null,gs:null,cs:1,af:'all',cf:[],cfs:[],fo:0,pc:{},cal:{m:TODAY.slice(0,7),d:TODAY},sm:'eq',pv:'',inc:{a:1,b:1},tab:'home',space:'me',kind:'exp',cat:'food',shared:0,amt:'',acct:'',paid:'a'};
const NF={minimumFractionDigits:2,maximumFractionDigits:2,useGrouping:'always'},NB='\u00a0';
const eur=c=>st.hide?'•••'+NB+'€':eurR(c);
// Always the real amount: for what is being typed right now.
const eurR=c=>(Math.abs(c)/100).toLocaleString('pt-PT',NF)+NB+'€';
const inp=c=>(c/100).toFixed(2).replace('.',',');
const cap=x=>x.charAt(0).toUpperCase()+x.slice(1);
const sum=a=>a.reduce((x,y)=>x+y,0);
const eurS=c=>(c<0&&!st.hide?'−':'')+eur(c);
// What one entry adds to, or takes from, one account.
const effect=(t,id)=>{let v=0;if(t.kind==='pay')return t.acct===id?(t.to==='a'?t.amt:-t.amt):0;if(t.kind==='tr'){if(t.from===id)v-=t.amt;if(t.to===id)v+=t.amt}if(t.acct===id)v+=t.kind==='inc'?t.amt:-t.amt;if(t.shared&&t.kind==='exp'&&t.fund[t.paid]===id)v-=t.amt;return v};
const bal=id=>{const ac=ACC.find(a=>a.id===id);if(!ac)return 0;let v=ac.open;T.forEach(t=>{if(t.d<=TODAY)v+=effect(t,id)});return v};
// The most this account has ever owed, looking at the end of each day.
const lowest=id=>{const ac=ACC.find(a=>a.id===id),by={};T.forEach(t=>{if(t.d<=TODAY){const x=effect(t,id);if(x)by[t.d]=(by[t.d]||0)+x}});let v=ac.open,lo=v;Object.keys(by).sort().forEach(d=>{v+=by[d];if(v<lo)lo=v});return lo};
// what a person's space "sees": their direct items + their share of shared items
function items(u){const out=[];T.forEach(t=>{
 if(t.kind==='pay'){out.push({...t,my:t.amt,tag:1})}
 else if(t.kind==='tr'){if(u==='a')out.push({...t,my:t.amt})}
 else if(t.shared){out.push({...t,my:t.split[u],kind:t.kind,tag:1})}
 else if(u==='a')out.push({...t,my:t.amt})});return out}
function view(sp){ // returns list for a space; partner space hides private items
 if(sp==='together')return T.filter(t=>t.shared||t.kind==='pay').map(t=>({...t,my:t.amt}));
 const u=sp==='me'?'a':'b';let l=items(u);if(sp==='partner')l=l.filter(t=>t.tag);return l}
const month=l=>l.filter(t=>t.d.startsWith(st.hm)&&t.d<=TODAY);
const mName=()=>cap(new Date(st.hm+'-01T12:00').toLocaleDateString('pt-PT',{month:'long',year:'numeric'}));
const monthNav=()=>`<div class="hrow"><button class="filt" data-hm="-1" aria-label="Mês anterior">‹</button><b class="num" style="font-size:20px">${mName()}</b><button class="filt" data-hm="1" aria-label="Mês seguinte">›</button></div>`;
const due=()=>R.filter(r=>addM(r.last,1)<=TODAY.slice(0,7));
const spentIn=(id,m)=>sum(T.filter(t=>t.kind==='exp'&&t.d<=TODAY&&t.d.startsWith(m)).map(t=>t.shared?['a','b'].reduce((x,u)=>x+(t.fund[u]===id?t.split[u]:0),0):t.acct===id?t.amt:0));
function prog(a){if(!a||!a.gt||a.gt==='none'||(!a.ga&&a.gt!=='goal'))return null;
 if(a.gt==='goal'&&(!a.ga||a.open<0)){const b=bal(a.id),lo=lowest(a.id),all=a.ga-lo,left=Math.max(a.ga-b,0),done=Math.max(all-left,0),debt=!a.ga;
  return{pct:all>0?Math.min(done/all,1):1,l:debt?'Pagar a dívida':'Objetivo',t:left?'Faltam '+eur(left):debt?'Dívida paga':'Objetivo atingido',s:all>0?(debt?'Já pagaste ':'Já juntaste ')+eur(done)+' de '+eur(all):'',c:'var(--brand)'}}
 if(a.gt==='goal'){const b=Math.max(bal(a.id),0);return{pct:Math.min(b/a.ga,1),l:'Objetivo de poupança',t:eur(b)+' de '+eur(a.ga),s:b>=a.ga?'Objetivo atingido':'Faltam '+eur(a.ga-b),c:'var(--brand)'}}
 const v=spentIn(a.id,TODAY.slice(0,7)),o=v>a.ga;return{pct:Math.min(v/a.ga,1),l:'Orçamento deste mês',t:eur(v)+' de '+eur(a.ga),s:o?eur(v-a.ga)+' acima do orçamento':'Restam '+eur(a.ga-v),c:o?'#D4574B':'var(--brand)'}}
const progBar=a=>{const p=prog(a);return p?`<div class="prog"><div class="ph"><span>${p.l}</span><span>${p.t}</span></div><div class="pt"><i style="width:${p.pct*100}%;background:${p.c}"></i></div><div class="sm mute">${p.s}</div></div>`:''};
const net=()=>{let n=0;const T1=T.filter(t=>t.d<=TODAY);T1.filter(t=>t.shared&&t.kind==='exp').forEach(t=>{n+=(t.paid==='a'?t.amt:0)-t.split.a});T1.filter(t=>t.kind==='pay').forEach(t=>{n+=t.from==='a'?t.amt:-t.amt});return n};
const fmtD=d=>{const x=new Date(d+'T12:00');return x.toLocaleDateString('pt-PT',{month:'long',day:'numeric'})};

function switcher(){const o=[['me',U.a,'one'],['partner',U.b,'two'],['together','Juntos','']];
 return `<div class="sw" role="tablist">${o.map(([k,n,c])=>`<button class="${st.space===k?'on':''}" data-sp="${k}"><span class="dots ${c}"><i></i><i></i></span>${n}</button>`).join('')}</div>`}
function lockNote(){return st.space==='partner'?`<div class="lock">🔒 <span class="sm">Aqui só vês a parte de ${U.b} nas despesas partilhadas. As contas privadas continuam privadas.</span></div>`:''}

function chartCard(sp){const kd=sp==='me'&&st.gk==='inc'?'inc':'exp';if(st.gc&&(!CAT[st.gc]||CAT[st.gc][3]!==kd))st.gc=st.gs=null;const cc=st.gc,gs=st.gs,sub=cc?kids(cc):[],ex=view(sp).filter(t=>t.kind===kd&&t.d<=TODAY);
 const by={};ex.filter(t=>(!cc||topOf(t.cat)===cc)&&(!gs||t.cat===gs)).forEach(t=>{const k=t.d.slice(0,7);by[k]=(by[k]||0)+t.my});
 const cur=TODAY.slice(0,7);let [y,m]=cur.split('-').map(Number),ms=[];for(let i=0;i<st.gr;i++){ms.unshift(y+'-'+String(m).padStart(2,'0'));m--;if(m<1){m=12;y--}}const vals=ms.map(k=>by[k]||0),mx=Math.max(...vals,1),mag=10**Math.floor(Math.log10(mx)),top=[1,1.5,2,3,4,5,6,8,10].find(f=>f*mag>=mx)*mag;
 const W=340,H=190,L=52,Rt=8,T=14,B=26,pw=W-L-Rt,ph=H-T-B,sl=pw/ms.length,bw=Math.min(40,sl*.6),color=cc?col(gs||cc):kd==='inc'?'var(--ok)':'var(--brand)';
 const fk=v=>st.hide?'':(v>=100000?(v/100000).toFixed(1).replace('.0','').replace('.',',')+NB+'mil':Math.round(v/100))+NB+'€';
 let svg=[0,.5,1].map(f=>{const yy=T+ph-ph*f;return `<line x1="${L}" x2="${W-Rt}" y1="${yy}" y2="${yy}" style="stroke:var(--line)"/><text x="${L-6}" y="${yy+4}" text-anchor="end" font-size="10" style="fill:var(--mute)">${fk(top*f)}</text>`}).join('');
 ms.forEach((k,i)=>{const v=vals[i],h=v/top*ph,x=L+sl*i+(sl-bw)/2,lab=cap(new Date(k+'-01T12:00').toLocaleDateString('pt-PT',{month:'short'})).replace('.','');
  svg+=`<rect x="${x}" y="${T+ph-h}" width="${bw}" height="${h}" rx="5" style="fill:${color}"/>${ms.length<=8&&v?`<text x="${x+bw/2}" y="${T+ph-h-4}" text-anchor="middle" font-size="10" style="fill:var(--ink)">${fk(v)}</text>`:''}<text x="${x+bw/2}" y="${H-8}" text-anchor="middle" font-size="${ms.length>8?9:11}" style="fill:var(--mute)">${lab}</text>`});
 const row=h=>`<div class="atabs" style="margin:0 -16px 10px;padding:0 16px">${h}</div>`;
 const ks=Object.keys(CAT).filter(k=>!CAT[k][4]&&CAT[k][3]===kd);
 return `<div class="sec">${kd==='inc'?'Receitas':'Gastos'} por mês</div><div class="card">${sp==='me'?`<div class="seg" style="margin-bottom:10px"><button data-gk="exp" class="${kd==='exp'?'on':''}">Gastos</button><button data-gk="inc" class="${kd==='inc'?'on':''}">Receitas</button></div>`:''}<div class="seg" style="margin-bottom:10px"><button data-gr="6" class="${st.gr===6?'on':''}">6 meses</button><button data-gr="12" class="${st.gr===12?'on':''}">12 meses</button></div>${row(`<button class="chip ${!cc?'on':''}" data-gc="all">Todas</button>${ks.map(k=>`<button class="chip ${cc===k?'on':''}" data-gc="${k}">${CAT[k][1]} ${CAT[k][0]}</button>`).join('')}`)}
 ${sub.length?row(`<button class="chip ${!gs?'on':''}" data-gs="all">Tudo em ${CAT[cc][0]}</button>${sub.map(k=>`<button class="chip ${gs===k?'on':''}" data-gs="${k}">${CAT[k][1]} ${CAT[k][0]}</button>`).join('')}`):''}
 <svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${kd==='inc'?'Dinheiro recebido':'Dinheiro gasto'} por mês">${svg}</svg></div>`}
const eye=()=>`<button class="eye" data-hide="1" aria-label="${st.hide?'Mostrar valores':'Esconder valores'}"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>${st.hide?'<path d="M4 4l16 16"/>':''}</svg></button>`;
function home(){const sp=st.space,l=month(view(sp));
 const inc=sum(l.filter(t=>t.kind==='inc').map(t=>t.my)),exp=sum(l.filter(t=>t.kind==='exp').map(t=>t.my));
 let head,lbl;
 if(sp==='me'){const mine=ACC.filter(a=>a.o==='a'),h=mine.find(a=>a.id===st.hb);head=h?bal(h.id):sum(mine.map(a=>bal(a.id)));lbl=`<select id="hb" aria-label="Saldo mostrado no Início" style="font:inherit;font-weight:600;color:inherit;background:var(--line);border:0;border-radius:99px;padding:6px 10px"><option value="">Saldo total</option>${mine.map(a=>`<option value="${a.id}" ${st.hb===a.id?'selected':''}>${a.n}</option>`).join('')}</select>`}
 else if(sp==='partner'){head=exp;lbl='Parte de '+U.b+' nas despesas partilhadas'}
 else{head=exp;lbl='Gasto em conjunto, '+mName().toLowerCase()}
 let extra='';
 if(sp==='together'){const n=net();
  extra=`<div class="card owed"><div><div class="sm" style="opacity:.7">${n===0?'Contas certas':(n>0?U.b+' deve a '+U.a:U.a+' deve a '+U.b)}</div><div class="num">${eur(n)}</div></div><button id="settle">${n?'Acertar contas':'Enviar dinheiro'}</button></div>`}
 if(BAD)extra+=`<p class="sm neg" style="margin:0 0 10px">Não foi possível desbloquear ${BAD} registos com as tuas frases.</p>`;
 if(sp==='me'&&!ACC.length)extra+='<button class="addacc" data-addacc="1" style="margin:0 0 4px">+ Adicionar a primeira conta</button>';
 const tl=sp==='me'&&ACC.length?toLink().length:0;
 if(due().length)extra+=`<button class="addacc" data-more="Recurring" style="margin:0 0 4px">${due().length===1?'1 movimento fixo':due().length+' movimentos fixos'} por confirmar ›</button>`;
 const ac=ACC.filter(a=>sp==='me'?a.o==='a':0);
 return `${switcher()}${lockNote()}<div class="hero"><div class="lbl">${lbl}${eye()}</div><div class="num${head<0?' neg':''}">${eurS(head)}</div>${tl?`<button data-tolink="1" class="sm" style="color:var(--brand);font-weight:600;padding:0;margin:-8px 0 12px;text-align:left">${tl===1?'Falta 1 despesa':'Faltam '+tl+' despesas'} neste saldo ›</button>`:''}${sp==='me'?progBar(ACC.find(a=>a.id===st.hb)):''}</div>
 ${monthNav()}${ringCard()}
 ${sp==='me'?`<div class="flow"><div><span class="mute sm">Receitas</span><b class="pos">${eur(inc)}</b></div><div><span class="mute sm">Gastos</span><b>${eur(exp)}</b></div></div>`:'<div style="height:14px"></div>'}
 ${extra}
 ${chartCard(sp)}${sp==='me'?balChart():''}`}

const nmA=id=>(ACC.find(a=>a.id===id)||{n:'Sem conta'}).n;
const onAcc=(t,id)=>t.acct===id||(t.fund&&(t.fund.a===id||t.fund.b===id))||t.from===id||t.to===id;
function txRow(t){const tr=t.kind==='tr'||t.kind==='pay',pay=t.kind==='pay',sign=t.kind==='inc'?'+':'−',sh=t.shared&&st.space!=='together';
 return `<button class="row" data-edtx="${t.id}" aria-label="Editar ${t.t}"><div class="ic" style="background:${tr?'var(--mute)':col(t.cat)}">${tr?'⇄':CAT[t.cat][1]}</div>
 <div class="t"><b>${t.t}${sh?'<span class="tag">partilhada</span>':''}${t.d>TODAY?'<span class="tag">agendado</span>':''}</b><span class="sm mute">${pay?'De '+U[t.from]+' para '+U[t.to]+(t.note?', '+t.note:''):tr?'De '+nmA(t.from)+' para '+nmA(t.to):t.shared?'Pago por '+U[t.paid]+(t.paid==='a'&&!t.fund.a?', falta escolher a conta':''):nmA(t.acct)}</span></div>
 <div class="amt ${t.kind==='inc'?'pos':''}">${tr?'':sign}${eur(t.my)}${sh?`<small>de ${eur(t.amt)}</small>`:''}</div></button>`}
function txs(){st.cf=st.cf.filter(k=>CAT[k]&&!CAT[k][4]);st.cfs=st.cfs.filter(k=>CAT[k]&&st.cf.includes(topOf(k)));
 const sp=st.space,accs=sp==='me'?ACC.filter(a=>a.o==='a'):[],cf=st.cf;
 if(st.af!=='all'&&!accs.some(a=>a.id===st.af))st.af='all';
 let l=view(sp).slice().sort((a,b)=>b.d.localeCompare(a.d)||b.at.localeCompare(a.at));
 if(st.af!=='all')l=l.filter(t=>t.shared?t.fund[t.paid]===st.af:onAcc(t,st.af));
 if(st.wp)l=l.filter(t=>t.shared&&t.paid===st.wp);
 if(st.ty!=='all')l=l.filter(t=>t.kind===st.ty);
 if(st.df)l=l.filter(t=>t.d>=st.df);if(st.du)l=l.filter(t=>t.d<=st.du);
 const qq=st.q.trim().toLowerCase();if(qq)l=l.filter(t=>t.t.toLowerCase().includes(qq)||(t.cat&&CAT[t.cat][0].toLowerCase().includes(qq))||String(t.amt/100).includes(qq.replace(',','.')));
 if(cf.length)l=l.filter(t=>{if(!t.cat)return false;const top=topOf(t.cat),p=st.cfs.filter(x=>topOf(x)===top);return cf.includes(top)&&(!p.length||p.includes(t.cat))});
 const every=!!(qq||st.df||st.du),all=every||st.al;if(!all)l=l.filter(t=>t.d.startsWith(st.tm));
 const on=!!(st.cf.length||st.wp||st.ty!=='all'||st.df||st.du),tsum=k=>eur(sum(l.filter(t=>t.kind===k).map(t=>t.my)));
 const totals=on||every?`<div class="card" style="padding:12px 16px"><b>${l.length} resultado${l.length===1?'':'s'}</b><div class="sm">Gastos ${tsum('exp')}, receitas ${tsum('inc')}</div>${on?'<button data-cfx="1" class="sm" style="color:var(--brand);font-weight:600">Limpar filtros</button>':''}</div>`:'';
 const tabs=accs.length?`<div class="atabs"><button class="chip ${st.af==='all'?'on':''}" data-af="all">Todas</button>${accs.map(a=>`<button class="chip ${st.af===a.id?'on':''}" data-af="${a.id}">${a.n}</button>`).join('')}</div>`:'';
 const ks=Object.keys(CAT).filter(k=>!CAT[k][4]);
 const panel=st.fo?`<div class="card" style="margin-bottom:12px"><div class="seg">${[['all','Tudo'],['exp','Despesas'],['inc','Receitas']].map(([k,n])=>`<button data-ty="${k}" class="${st.ty===k?'on':''}">${n}</button>`).join('')}</div><div class="f"><span>De</span><input id="df" type="date" value="${st.df}"></div><div class="f"><span>Até</span><input id="du" type="date" value="${st.du}"></div><div class="sm mute" style="margin:4px 0 8px">Quem pagou (partilhadas)</div><div class="chips">${[['','Todos'],['a',U.a],['b',U.b]].map(([k,n])=>`<button class="chip ${(st.wp||'')===k?'on':''}" data-wp="${k||'all'}">${n}</button>`).join('')}</div><div class="sm mute" style="margin-bottom:8px">Categoria</div><div class="chips" style="margin:0">${topCats(ks,cf,st.fm).map(k=>`<button class="chip ${cf.includes(k)?'on':''}" data-cf="${k}">${CAT[k][1]} ${CAT[k][0]}</button>`).join('')}<button class="chip" data-fm="1">${st.fm?'Menos':'Mais'}</button></div>${cf.filter(k=>kids(k).length).map(k=>`<div class="sm mute" style="margin:12px 0 8px">Dentro de ${CAT[k][0]}</div><div class="chips" style="margin:0"><button class="chip ${st.cfs.some(x=>topOf(x)===k)?'':'on'}" data-cfa="${k}">Todas</button>${[k,...kids(k)].map(x=>`<button class="chip ${st.cfs.includes(x)?'on':''}" data-cfs="${x}">${x===k?'Geral':CAT[x][1]+' '+CAT[x][0]}</button>`).join('')}</div>`).join('')}</div>`:'';
 const note=cf.length?`<div class="sm mute" style="margin-bottom:8px">Filtrado por ${cf.map(k=>CAT[k][0]).join(', ')} · <button data-cfx="1" style="color:var(--brand);font-weight:600">Limpar</button></div>`:'';
 const tot=accs.length?(st.af==='all'?sum(accs.map(a=>bal(a.id))):bal(st.af)):null,ab=tot===null?'':`<div class="hero" style="margin:2px 0 14px"><div class="lbl">${st.af==='all'?'Saldo total':nmA(st.af)}${eye()}</div><div class="num${tot<0?' neg':''}">${eurS(tot)}</div></div>`;
 const mx=T.reduce((m,t)=>t.d.slice(0,7)>m?t.d.slice(0,7):m,TODAY.slice(0,7)),seg=every?'':`<div class="seg">${[['','Por mês'],['1','Todos']].map(([k,n])=>`<button data-al="${k||0}" class="${(st.al||'')===k?'on':''}" aria-pressed="${(st.al||'')===k}">${n}</button>`).join('')}</div>`,nav=all?seg:seg+`<div class="hrow"><button class="filt" data-tm="-1" aria-label="Mês anterior">‹</button><b class="num" style="font-size:20px">${cap(new Date(st.tm+'-01T12:00').toLocaleDateString('pt-PT',{month:'long',year:'numeric'}))}</b><button class="filt" data-tm="1" aria-label="Mês seguinte" ${st.tm>=mx?'disabled style="opacity:.3"':''}>›</button></div>${on?'':`<div class="card" style="padding:12px 16px;display:flex;justify-content:space-between"><span class="sm"><span class="mute">Gastos</span> <b>${tsum('exp')}</b></span>${sp==='me'?`<span class="sm"><span class="mute">Receitas</span> <b class="pos">${tsum('inc')}</b></span>`:''}</div>`}`;
 const key=JSON.stringify([sp,st.af,cf,st.cfs,st.wp,st.ty,st.df,st.du,qq,all,all||st.tm]);if(key!==st.lk){st.lk=key;st.ln=80}
 TXL={l,all};if(all)TXL.sum=l.reduce((o,t)=>{const m=o[t.d.slice(0,7)]=o[t.d.slice(0,7)]||{exp:0,inc:0};if(t.kind in m)m[t.kind]+=t.my;return o},{});const h=txPart(0,st.ln);
 return switcher()+lockNote()+tabs+ab+progBar(ACC.find(a=>a.id===st.af))+`<div class="hrow"><h2 style="font-size:24px;flex:1">Movimentos</h2><button class="filt ${st.so?'on':''}" data-so="1" aria-label="${st.so?'Fechar pesquisa':'Procurar'}" aria-expanded="${!!st.so}"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/></svg></button><button class="filt ${cf.length?'on':''}" data-filt="1" aria-label="Filtrar" aria-expanded="${!!st.fo}"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 5h18l-7 8v6l-4-2v-4z"/></svg>${on?'<i></i>':''}</button></div>${st.so?`<input id="q" class="srch" type="search" enterkeyhint="search" placeholder="Procurar título, categoria ou valor" value="${st.q.replace(/"/g,'&quot;')}" aria-label="Procurar movimentos">`:''}${panel}${nav}${totals}`+(h?h+'<div id="txend"></div>':`<p class="mute" style="margin-top:12px">${!T.length?'Ainda não há nada. Toca em + para adicionar o primeiro movimento.':on||every?'Nada encontrado.':all?'Ainda não há movimentos aqui.':st.af!=='all'?'Nada nesta conta neste mês.':'Nada neste mês.'}</p>${T.length&&!all?`<button class="addacc" data-al="1">Ver ${on?'em todos os meses':'todos os movimentos'}</button>`:''}`)}
// The list grows as you scroll. With more than one month in it, each month has its own heading.
let TXL={l:[]};
function txPart(from,to){const{l,all,sum:s}=TXL;let h='';for(let i=from;i<Math.min(to,l.length);i++){const t=l[i],p=l[i-1],m=t.d.slice(0,7);
  if(all&&(!p||p.d.slice(0,7)!==m))h+=`<div class="mon"><b>${cap(new Date(m+'-01T12:00').toLocaleDateString('pt-PT',{month:'long',year:'numeric'}))}</b><span>${s[m].exp?'−'+eur(s[m].exp):''}${s[m].inc?` <span class="pos">+${eur(s[m].inc)}</span>`:''}</span></div>`;
  if(!p||p.d!==t.d)h+=`<div class="day">${fmtD(t.d)}</div>`;h+=txRow(t)}
 if(h&&all&&to>=l.length)h+=`<p class="sm mute" style="text-align:center;margin-top:20px">${nMov(l.length)}. Não há mais.</p>`;return h}
function txMore(){const e=$('txend'),m=$('main');if(!e||st.ln>=TXL.l.length||e.getBoundingClientRect().top>m.getBoundingClientRect().bottom+1500)return;const n=st.ln;st.ln+=80;e.insertAdjacentHTML('beforebegin',txPart(n,st.ln));txMore()}
$('main').addEventListener('scroll',txMore,{passive:true});
const PCOLS=['#3347E0','#E8873A','#2E9E78','#C250A5','#D4574B','#D9A62E','#2E9BC9','#8A5CD6'];
const weekend=d=>[0,6].includes(new Date(d+'T12:00').getDay());
const REP={none:'Não se repete',daily:'Todos os dias',weekdays:'De segunda a sexta',weekly:'Todas as semanas',monthly:'Todos os meses',yearly:'Todos os anos'};
// ex: days taken out of a repeated event.
const occ=(e,d)=>{const r=e.rep||'none';if(e.ex&&e.ex.includes(d))return false;if(r==='weekdays'&&weekend(d))return false;if(e.d===d)return true;if(r==='none'||d<e.d||(e.until&&d>e.until))return false;const n=Math.round((Date.parse(d)-Date.parse(e.d))/864e5);
 return r==='daily'||r==='weekdays'||(r==='weekly'&&n%7===0)||(r==='monthly'&&d.slice(8)===e.d.slice(8))||(r==='yearly'&&d.slice(5)===e.d.slice(5))};
// The day an event began, if it covers day d. Events can last several days.
const occStart=(e,d)=>{for(let i=0;i<=e.n;i++){const x=i?dAdd(d,-i):d;if(x<e.d)return null;if(occ(e,x))return x}return null};
const evSpace=e=>st.space==='together'||e.who.includes(st.space==='me'?'a':'b');
const evFor=d=>EV.filter(e=>evSpace(e)&&occStart(e,d)).sort((a,b)=>b.n-a.n||(a.time||'').localeCompare(b.time||''));
// In Juntos an event of only one person shows just its time, always in red, and that the person is busy.
const SOLO='#D4574B',evBusy=e=>e.who!=='ab'&&st.space==='together',evCol=e=>evBusy(e)?SOLO:e.c||(e.who==='ab'?'var(--brand)':`var(--${e.who})`);
const evTint=e=>{const c=evCol(e);return`background:var(--line);background:color-mix(in srgb,${c} 17%,var(--card));color:var(--ink);color:color-mix(in srgb,${c} 45%,var(--ink));border-left-color:${c}`};
const evRow=(e,d)=>{const busy=evBusy(e),s=e.n?occStart(e,d)||e.d:d,z=e.n?dAdd(s,e.n):d,range=e.n?fmtD(s)+' a '+fmtD(z):'',meta=[range,busy?'':e.rep!=='none'?'↻ '+REP[e.rep]:'',busy?'':e.note||''].filter(Boolean).join(', '),
 big=t=>`<b>${t}</b>`,all=t=>`<b style="font-size:15px">${t}</b>`,tm=!e.time?all('Todo o dia'):!e.n?big(e.time)+(e.end?`<small>até ${e.end}</small>`:''):d===s?big(e.time):d===z&&e.end?'<small>até</small>'+big(e.end):all('Todo o dia'),
 inner=`<span class="tm${busy?' neg':''}">${tm}</span><i class="bar" style="background:${evCol(e)}"></i><span class="tt"><b>${busy?'Ocupado':e.t}<span class="tag">${e.who==='ab'?'os dois':U[e.who]}</span></b>${meta?`<span class="sm mute">${meta}</span>`:''}</span>`;
 return busy?`<div class="evr">${inner}</div>`:`<button class="evr" data-edev="${e.id}" data-ed="${s}" aria-label="Editar ${e.t}">${inner}</button>`};
// Red is kept for "only one person" in Juntos, so it is not offered here.
const EVCOL=PCOLS.filter(c=>c!==SOLO);
function addEv(d,time){const h=time?+time.slice(0,2):0;st.ev={...avOf({}),id:null,t:'',d:d||st.cal.d,de:'',c:'',time:time||'',note:'',rep:'none',until:'',end:time&&h<23?pad(h+1)+':00':'',who:{me:'a',partner:'b',together:'ab'}[st.space]};evSheet();showSheet()}
function evSheet(){const e=st.ev,q=x=>(x||'').replace(/"/g,'&quot;'),rp=e.rep!=='none',op=(o,v)=>Object.entries(o).map(([k,l])=>`<option value="${k}" ${v===k?'selected':''}>${l}</option>`).join(''),def=e.who==='ab'?'var(--brand)':`var(--${e.who})`;$('sheet').innerHTML=`<h2 style="font-size:22px;margin-bottom:10px">${e.id?'Editar evento':'Novo evento'}</h2>
 <div class="f" style="border:0"><span>Título</span><input id="evt" maxlength="40" placeholder="Ex.: Jantar com amigos" value="${q(e.t)}"></div>
 <div class="f evd"><span>Começa</span><input id="evd" type="date" value="${e.d}" aria-label="Dia em que começa"><input id="evh" type="time" value="${e.time}" aria-label="Hora de início"></div>
 <div class="f evd"><span>Acaba</span><input id="evz" type="date" value="${e.de||e.d}" aria-label="Dia em que acaba"><input id="evk" type="time" value="${e.end||''}" aria-label="Hora de fim"></div>
 <div class="sm mute" style="margin:-2px 0 4px">Sem horas, conta como todo o dia.</div>
 <div class="f"><span>Repetir</span><select id="evr">${op(REP,e.rep)}</select></div>
 ${rp?`<div class="f"><span>Repetir até</span><input id="evu" type="date" value="${e.until}"></div><div class="sm mute" style="margin:-2px 0 4px">${e.rep==='weekdays'?'Não aparece ao sábado nem ao domingo. ':''}Deixa vazio para repetir sempre. As alterações aplicam-se a todas as repetições.</div>`:''}
 ${avBox(e)}
 <div class="f"><span>Nota</span><input id="evn" maxlength="60" placeholder="Opcional" value="${q(e.note)}"></div>
 <div class="sm mute" style="margin:12px 0 6px">De quem é o evento</div><div class="seg" style="margin-bottom:6px">${[['a',U.a],['b',U.b],['ab','Os dois']].map(([k,n])=>`<button data-evw="${k}" class="${e.who===k?'on':''}">${n}</button>`).join('')}</div>
 <div class="sm mute">${e.who==='ab'?'Aparece nas três abas.':'Em Juntos só aparece a hora e “ocupado”. Os detalhes ficam na aba de '+U[e.who]+'.'}</div>
 <div class="sm mute" style="margin:14px 0 6px">Cor</div><div class="evcs">${['',...EVCOL].map(c=>`<button class="${e.c===c?'on':''}" style="background:${c||def}" data-evc="${c||'auto'}" aria-pressed="${e.c===c}" aria-label="${c?'Cor '+c:'Cor habitual'}">${c?'':'A'}</button>`).join('')}</div>
 <div class="sm mute" style="margin-top:6px">${e.who==='ab'?'A é a cor habitual.':'A é a cor de '+U[e.who]+'. Em Juntos fica sempre a vermelho.'}</div>
 <button class="save" id="evsave">${e.id?'Guardar alterações':'Guardar evento'}</button>${e.id?EV.some(x=>x.id===e.id&&x.rep!=='none')?'<button class="del" data-evask="1">Apagar…</button>':`<button class="del" data-evdel="${e.id}">Apagar evento</button>`:''}`}
const evRec=(e,o)=>({type:'ev',by:ME,who:e.who,t:e.t.trim(),d:e.d,time:e.time,end:e.end,note:e.note.trim(),rep:e.rep,until:e.until,de:e.de,c:e.c,ex:e.ex||[],...(e.av?{av:1,am:e.am,ad:e.ad,ah:e.ah}:{}),...o});
// The day being deleted: the one that was tapped or, coming from elsewhere, the next one.
function evAt(e){if(st.ev.at&&occ(e,st.ev.at))return st.ev.at;for(let i=0,d=e.d>TODAY?e.d:TODAY;i<=366;i++,d=dAdd(d,1))if(occ(e,d))return d;return null}
// Taking out what follows never touches what already happened.
const evCut=at=>at&&at>TODAY?at:TODAY;
const evLeft=e=>{if(!e.until)return true;for(let d=e.d;d<=e.until;d=dAdd(d,1))if(occ(e,d))return true;return false};
function evDel(){const e=EV.find(x=>x.id===st.ev.id);if(!e)return;const at=evAt(e),cut=evCut(at),more=!e.until||e.until>=cut,day=d=>new Date(d+'T12:00').toLocaleDateString('pt-PT',{weekday:'long',day:'numeric',month:'long'}),op=(k,t,x)=>`<button class="acc" style="width:100%;text-align:left" data-evd="${k}"><span><b>${t}</b><div class="sm mute">${x}</div></span><span class="mute">›</span></button>`;
 $('sheet').innerHTML=`<button class="mute" id="s-back" style="margin-bottom:6px">‹ Voltar</button><h2 style="font-size:22px">Apagar “${e.t}”</h2><p class="sm mute" style="margin:2px 0 12px">Repete-se: ${REP[e.rep].toLowerCase()}.</p><div class="card">${at?op('one','Só este dia',cap(day(at))+'. Os outros ficam.'):''}${more?op('next',at&&at>=TODAY?'Este e todos os seguintes':'Todos a partir de hoje',(at===TODAY||!at||at<TODAY?'De hoje':'De '+fmtD(at))+' em diante. Os anteriores ficam registados.'):''}${op('all','Todos','Também os que já passaram.')}</div>`}
function evDelRun(k){const e=EV.find(x=>x.id===st.ev.id);if(!e)return;const at=evAt(e),n=k==='one'?{...e,ex:[...new Set([...e.ex,at])].sort()}:k==='next'?{...e,until:dAdd(evCut(at),-1)}:null;
 if(n&&n.until&&n.ex)n.ex=n.ex.filter(d=>d<=n.until||d===n.d);
 const keep=n&&!(n.until&&n.until<n.d)&&evLeft(n);
 act(()=>undoable(keep?[{id:e.id,shared:!!e.sh,rec:evRec(n)}]:[],keep?[]:[e.id],k==='one'?'Evento apagado nesse dia':k==='next'?'Apagados os seguintes':'Evento apagado',()=>{close();render()}))}
function readEv(){const e=st.ev;e.t=$('evt').value;e.d=$('evd').value||e.d;e.de=$('evz').value;if(e.de===e.d)e.de='';e.time=$('evh').value;e.end=$('evk').value;e.note=$('evn').value;e.rep=$('evr').value;e.until=$('evu')?$('evu').value:e.until;avRead(e)}
function nextEv(skip){const out=[];for(let i=0;i<=90&&out.length<5;i++){const d=dAdd(TODAY,i);if(d===skip)continue;
  evFor(d).filter(e=>!i||!e.n||occStart(e,d)===d).forEach(e=>{if(out.length<5)out.push(`<div class="day" style="margin:12px 0 0">${i===0?'Hoje':i===1?'Amanhã':cap(new Date(d+'T12:00').toLocaleDateString('pt-PT',{weekday:'long',day:'numeric',month:'long'}))}</div>${evRow(e,d)}`)})}
 return out.length?`<div class="sec">Próximos eventos</div>${out.join('')}`:''}
const monday=d=>dAdd(d,-((new Date(d+'T12:00').getDay()+6)%7)),WD=['Seg','Ter','Qua','Qui','Sex','Sáb','Dom'];
function calGo(d,dir){st.cal.d=d;st.cal.m=d.slice(0,7);st.slide=dir||0;render();st.slide=0}
function calMove(n){if(st.cv==='w')return calGo(dAdd(st.cal.d,7*n),n);const k=addM(st.cal.m,n);calGo(k===TODAY.slice(0,7)?TODAY:k+'-01',n)}
// Events of seven days as bars: which columns each one covers and on which line it fits.
function segs(days,pick){const L=[];EV.filter(e=>evSpace(e)&&pick(e)).forEach(e=>days.forEach((d,i)=>{const s=occStart(e,d);if(s&&(!i||s===d))L.push({e,s,a:i,z:Math.min(6,i+e.n-dDiff(s,d)),more:i+e.n-dDiff(s,d)>6,cont:s!==d})}));
 L.sort((x,y)=>(y.e.n>0)-(x.e.n>0)||x.a-y.a||y.z-x.z||(x.e.time||'').localeCompare(y.e.time||''));const used=[];
 L.forEach(x=>{let k=0;while(used[k]&&used[k].slice(x.a,x.z+1).some(Boolean))k++;used[k]=used[k]||Array(7).fill(0);for(let i=x.a;i<=x.z;i++)used[k][i]=1;x.k=k});return L}
const segBar=(x,tap,txt)=>{const t=`class="evb${x.cont?' ct':''}${x.more?' mo':''}" style="grid-column:${x.a+1}/${x.z+2};grid-row:${x.k+1};${evTint(x.e)}${txt.dim?';opacity:.45':''}"`;return tap?`<button ${t} ${evBusy(x.e)?`data-busy="${x.e.who}"`:`data-edev="${x.e.id}" data-ed="${x.s}"`}>${txt.t}</button>`:`<span ${t}>${txt.t}</span>`};
function monthView(){const M=st.cal.m,sd=st.cal.d;let g=`<div class="mh">${WD.map(x=>`<span>${x}</span>`).join('')}</div>`;
 for(let w=monday(M+'-01');w.slice(0,7)<=M;w=dAdd(w,7)){const days=WD.map((_,i)=>dAdd(w,i)),L=segs(days,()=>true),hid=Array(7).fill(0);L.filter(x=>x.k>2).forEach(x=>{for(let i=x.a;i<=x.z;i++)hid[i]++});
  const top=Math.min(3,Math.max(0,...L.map(x=>x.k+1))),plus=hid.some(Boolean),n=days.map((d,i)=>L.filter(x=>x.a<=i&&x.z>=i).length);
  g+=`<div class="mw" style="height:${Math.max(62,32+top*18+(plus?14:0))}px">${days.map((d,i)=>`<button class="${d===sd?'sel':''}${d===TODAY?' td':''}${d.slice(0,7)===M?'':' out'}" data-cd="${d}" aria-label="${fmtD(d)}${n[i]?', '+n[i]+' evento'+(n[i]===1?'':'s'):''}"><b>${+d.slice(8)}</b></button>`).join('')}<div class="ml">${L.filter(x=>x.k<3).map(x=>segBar(x,false,{t:evBusy(x.e)?x.e.n?'Ocupado':x.e.time||'Ocupado':x.e.t,dim:days[x.a].slice(0,7)!==M&&days[x.z].slice(0,7)!==M})).join('')}${hid.map((h,i)=>h?`<span class="mp" style="grid-column:${i+1};grid-row:4">+${h}</span>`:'').join('')}</div></div>`}
 const rows=evFor(sd).map(e=>evRow(e,sd)).join('');
 return`<div class="card mv">${g}</div>${st.space==='together'?`<div class="sm mute" style="margin:8px 2px 0"><i style="font-style:normal;color:${SOLO}">●</i> Só de uma pessoa</div>`:''}<div class="hrow" style="margin-top:16px"><b class="num" style="font-size:18px">${cap(new Date(sd+'T12:00').toLocaleDateString('pt-PT',{weekday:'long',month:'long',day:'numeric'}))}</b><button class="chip" data-addev="1" style="font-weight:600;color:var(--brand);border-color:var(--brand)">+ Evento</button></div>
 ${rows||'<p class="mute">Nada marcado para este dia.</p>'}${nextEv(sd)}`}
const HH=36,mins=t=>+t.slice(0,2)*60+ +t.slice(3,5);
function weekView(){const days=WD.map((_,i)=>dAdd(monday(st.cal.d),i)),timed=e=>e.time&&!e.n,band=segs(days,e=>!timed(e)),lanes=Math.max(0,...band.map(x=>x.k+1));
 const by=days.map(d=>EV.filter(e=>evSpace(e)&&timed(e)&&occ(e,d)).map(e=>{const a=mins(e.time),z=e.end?mins(e.end):Math.min(a+60,1440);return{e,a,z:Math.max(z,a+25)}}).sort((x,y)=>x.a-y.a||y.z-x.z)),all=by.flat();
 // Events at the same time share the width of the day.
 by.forEach(l=>{let grp=[],end=0;const done=()=>grp.forEach(x=>x.of=Math.max(...grp.map(y=>y.c))+1);l.forEach(x=>{if(x.a>=end){done();grp=[];end=0}const t=new Set(grp.filter(y=>y.z>x.a).map(y=>y.c));x.c=0;while(t.has(x.c))x.c++;grp.push(x);end=Math.max(end,x.z)});done()});
 const h0=Math.min(7,...all.map(x=>Math.floor(x.a/60))),h1=Math.min(24,Math.max(22,...all.map(x=>Math.ceil(x.z/60)))),y=m=>(m/60-h0)*HH,now=new Date(),nm=now.getHours()*60+now.getMinutes();
 return`<div class="card wv"><div class="wg wh"><span></span>${days.map((d,i)=>`<button class="${d===TODAY?'td':''}" data-wd="${d}" aria-label="Ver ${fmtD(d)}">${WD[i]}<b>${+d.slice(8)}</b></button>`).join('')}</div>
 ${lanes?`<div class="wb" style="grid-template-rows:repeat(${lanes},20px)">${band.map(x=>segBar(x,true,{t:evBusy(x.e)?U[x.e.who]:x.e.t})).join('')}</div>`:''}
 <div class="wt" style="height:${(h1-h0)*HH}px">${Array.from({length:h1-h0},(_,i)=>`<i style="top:${i*HH}px"><span>${h0+i}h</span></i>`).join('')}<div class="wc">${days.map((d,i)=>`<div><button class="slot" data-slot="${d}" data-h0="${h0}" aria-label="Novo evento a ${fmtD(d)}"></button>${by[i].map(x=>`<button class="wev" ${evBusy(x.e)?`data-busy="${x.e.who}"`:`data-edev="${x.e.id}" data-ed="${d}"`} aria-label="${evBusy(x.e)?U[x.e.who]+', ocupado':x.e.t}, ${x.e.time}" style="top:${y(x.a)}px;height:${y(x.z)-y(x.a)-2}px;left:${x.c/x.of*100}%;width:calc(${100/x.of}% - 2px);${evTint(x.e)}">${x.of>2?'':evBusy(x.e)?U[x.e.who]:x.e.t}</button>`).join('')}${d===TODAY&&nm>=h0*60&&nm<h1*60?`<u style="top:${y(nm)}px"></u>`:''}</div>`).join('')}</div></div></div>
 <div class="sm mute" style="margin:8px 2px 0">${st.space==='together'?`<i style="font-style:normal;color:${SOLO}">●</i> Uma pessoa ocupada. `:''}Toca numa hora vazia para marcar.</div>`}
function cal(){const w=st.cv==='w',a=monday(st.cal.d),z=dAdd(a,6),mn=(d,o)=>new Date(d+'T12:00').toLocaleDateString('pt-PT',o),yr=z.slice(0,4)===TODAY.slice(0,4)?'':' de '+z.slice(0,4),
 title=w?(a.slice(0,7)===z.slice(0,7)?+a.slice(8)+' a '+fmtD(z):mn(a,{day:'numeric',month:'short'}).replace('.','')+' a '+mn(z,{day:'numeric',month:'short'}).replace('.',''))+yr:cap(mn(st.cal.m+'-01',{month:'long',year:'numeric'})),here=w?a===monday(TODAY):st.cal.d===TODAY;
 return switcher()+`<div class="calw"><div class="ch"><div class="seg">${[['m','Mês'],['w','Semana']].map(([k,n])=>`<button data-cv="${k}" class="${w===(k==='w')?'on':''}">${n}</button>`).join('')}</div><button class="chip" data-today="1" ${here?'disabled':''}>Hoje</button></div>
 <div class="hrow"><button class="filt" data-cm="-1" aria-label="${w?'Semana':'Mês'} anterior">‹</button><b class="num" style="font-size:20px">${title}</b><button class="filt" data-cm="1" aria-label="${w?'Semana':'Mês'} seguinte">›</button></div><div class="${st.slide?st.slide>0?'sl-n':'sl-p':''}">${w?weekView():monthView()}</div></div>`}
const logo=(s,r)=>`<svg class="logo" width="${s}" height="${s}" viewBox="0 0 64 64" role="img" aria-label="NOZ"><rect width="64" height="64" rx="${r}" fill="#2F4BE8"/><g fill="#fff" font-family="'Bricolage Grotesque',Figtree,sans-serif" font-weight="700" font-size="20" text-anchor="middle"><text x="17.1" y="39">N</text><text x="33.1" y="39">O</text><text x="47.8" y="39">Z</text></g></svg>`;
function setCol(k,c){act(async()=>{await savePeople({[k]:{c}});render();openSettings('perfil')})}
function pcard(k){const cur=(st.pc[k]||getComputedStyle(document.documentElement).getPropertyValue(k==='a'?'--a':'--b')).trim().toLowerCase();
 return `<div class="f" style="border:0;padding:6px 0"><span class="dots ${k==='a'?'one':'two'}" style="margin-right:12px"><i></i><i></i></span><input id="pn-${k}" value="${U[k]}" maxlength="14" aria-label="Nome" style="text-align:left;font-weight:600;width:100%"></div>
 <div class="grid" style="margin:4px 0 12px">${PCOLS.map(c=>`<button class="pick ${cur===c.toLowerCase()?'on':''}" style="background:${c}" data-pcol="${k}|${c}" aria-label="Cor ${c}"></button>`).join('')}</div>`}

function accounts(){const sp=st.space;
 if(sp==='together')return switcher()+`<div class="hrow"><h2 style="font-size:24px">Contas</h2><button class="mute" data-tab="more">‹ Mais</button></div><p class="mute">Juntos não tem contas próprias. Cada um liga a sua conta às despesas partilhadas.</p>`;
 if(sp==='partner')return switcher()+lockNote()+`<p class="mute">As contas de ${U.b} são privadas.</p>`;
 const l=ACC.filter(a=>sp==='me'?a.o==='a':a.o==='s');
 return switcher()+`<div class="hrow"><h2 style="font-size:24px">Contas</h2><button class="mute" data-tab="more">‹ Mais</button></div><div class="card">${l.length?'':'<p class="mute">Ainda não há contas. Adiciona o banco, dinheiro ou poupanças para veres o teu saldo.</p>'}${l.map(a=>`<button class="acc" style="width:100%;text-align:left" data-edit="${a.id}" aria-label="Editar ${a.n}"><div><b>${a.n}</b><div class="sm mute">${a.ty?(TYN[a.ty]||a.ty)+', ':''}privada</div></div><div class="num${bal(a.id)<0?' neg':''}" style="font-size:20px;font-weight:700">${eurS(bal(a.id))}</div></button>${progBar(a)}`).join('')}</div>
 <div style="display:flex;gap:10px"><button class="addacc" data-addacc="1">+ Adicionar conta</button>${sp==='me'?'<button class="addacc" data-tr="1">Transferir</button>':''}</div>`}

function linkSheet(){const l=toLink().sort((a,b)=>b.d.localeCompare(a.d)),opt=ACC.map(a=>`<option value="${a.id}">${a.n}</option>`).join(''),def=ACC.some(a=>a.id===st.lastAcct)?st.lastAcct:ACC[0]&&ACC[0].id;
 if(!l.length){close();render();return}
 $('sheet').innerHTML=`<h2 style="font-size:22px">De que conta saiu?</h2><p class="sm mute" style="margin:2px 0 12px">Estas despesas partilhadas foram pagas por ti. Escolhe a conta para o teu saldo ficar certo. Só tu vês esta escolha.</p>
 ${l.length>1?`<div class="card" style="margin-bottom:12px"><div class="f" style="border:0;padding:0"><span>Ligar as ${l.length} a</span><select id="lk-all">${opt.replace(`value="${def}"`,`value="${def}" selected`)}</select></div><button class="save" style="position:static" id="lk-go">Ligar todas</button></div>`:''}
 ${l.slice(0,50).map(t=>`<div class="f"><span style="min-width:0"><b>${t.t}</b><span class="sm mute" style="display:block">${fmtD(t.d)}, ${eur(t.amt)}</span></span><select data-lk="${t.id}" aria-label="Conta de ${t.t}"><option value="">Escolher</option>${opt}<option value="none">Não contar</option></select></div>`).join('')}`;showSheet()}
async function linkMany(ids,acct){await commit(await Promise.all(ids.map(async tx=>({id:await linkId(tx),shared:false,rec:{type:'link',tx,acct}}))));if(acct!=='none'){st.lastAcct=acct;ls.set('last',acct)}render();linkSheet();toast(acct==='none'?'Não conta para o saldo':'Conta ligada')}
function recSheet(id){const x=R.find(r=>r.id===id);if(!x)return;st.re=x.id;const o=(l,v)=>l.map(([k,n])=>`<option value="${k}" ${k===v?'selected':''}>${n}</option>`).join('');
 $('sheet').innerHTML=`<h2 style="font-size:22px;margin-bottom:10px">Editar movimento fixo</h2>
 <div class="big"><input id="rx-a" inputmode="decimal" value="${inp(x.amt)}" aria-label="Valor"><span>€</span></div>
 <div class="f"><span>Descrição</span><input id="rx-t" maxlength="40" value="${x.t}"></div>
 <div class="f"><span>Dia do mês</span><input id="rx-d" inputmode="numeric" maxlength="2" value="${+x.day}"></div>
 <div class="f"><span>Categoria</span><select id="rx-c">${o(Object.keys(CAT).filter(k=>CAT[k][3]===x.kind).map(k=>[k,(CAT[k][4]?CAT[CAT[k][4]][0]+' › ':'')+CAT[k][0]]),x.cat)}</select></div>
 ${x.shared?`<div class="f"><span>Quem paga</span><select id="rx-p">${o([['a',U.a],['b',U.b]],x.paid)}</select></div><div class="f"><span>A tua parte (%)</span><input id="rx-r" inputmode="decimal" value="${String(Math.round(x.r*10000)/100).replace('.',',')}"></div>`:''}
 <div class="f"><span>A minha conta</span><select id="rx-k"><option value="">${x.shared?'Por escolher':'Sem conta'}</option>${o(ACC.map(a=>[a.id,a.n]),x.acct)}</select></div>
 <div class="sm mute" style="margin-top:8px">Muda os próximos meses. Os movimentos já confirmados ficam como estão.</div>
 <button class="save" id="rx-s">Guardar alterações</button>`;showSheet()}
function saveRec(){const x=R.find(r=>r.id===st.re),A=cents($('rx-a').value),d=+$('rx-d').value,t=$('rx-t').value.trim();if(!x)return;
 if(!A){toast('Escreve um valor, por exemplo 12,50');return}if(!Number.isInteger(d)||d<1||d>31){toast('O dia tem de ser entre 1 e 31');return}
 const n={...x,t:t||x.t,day:pad(d),cat:$('rx-c').value,acct:$('rx-k').value};
 if(x.shared){const v=$('rx-r').value.trim().replace(',','.'),p=+v;if(!v||!(p>=0&&p<=100)){toast('A tua parte tem de ser entre 0 e 100');return}n.paid=$('rx-p').value;if(Math.abs(p/100-x.r)>=.00005)n.r=p/100}
 act(async()=>{const l=x.shared?await linkOps(x.id,n.acct):{ups:[],dels:[]};await commit([recRec(n,x.last,A),...l.ups],l.dels);render();openRec();toast('Alterações guardadas')})}
function openRec(){const m=TODAY.slice(0,7);$('sheet').innerHTML=`<h2 style="font-size:22px">Movimentos fixos</h2><p class="sm mute" style="margin:4px 0 12px">Vê se o valor está certo e confirma. Nada é adicionado sem confirmares.</p>${R.map(r=>`<div class="card" style="margin-bottom:10px"><b>${CAT[r.cat]?CAT[r.cat][1]:''} ${r.t}</b><div class="sm mute">Todos os meses, dia ${+r.day}${r.shared?', pago por '+U[r.paid]:''}</div>${addM(r.last,1)<=m?`<div class="f"><span>Valor (€)</span><span><input id="ra${r.id}" inputmode="decimal" value="${inp(r.amt)}"></span></div><button class="save" style="position:static" data-rok="${r.id}" data-rm="${addM(r.last,1)}">Confirmar ${new Date(addM(r.last,1)+'-01T12:00').toLocaleDateString('pt-PT',{month:'long'})}</button>`:'<div class="sm pos">Em dia</div>'}<div style="display:flex;gap:10px"><button class="del" style="color:var(--ink)" data-redit="${r.id}">Editar</button><button class="del" data-rstop="${r.id}">Deixar de repetir</button></div></div>`).join('')||'<p class="mute">Ainda nada se repete. Ativa “Repete todos os meses” ao adicionar um movimento.</p>'}`;showSheet()}
function more(){const r=[['Accounts','Contas','Saldos e transferências'],['Settle up','Acertar contas','Registar um pagamento entre os dois'],['Recurring','Movimentos fixos','Renda, subscrições e contas'],['Categories','Categorias','Partilhadas pelos dois'],['Settings','Definições','Perfil, segurança e os meus dados']];
 return `<h2 style="font-size:24px;margin-bottom:8px">Mais</h2><div class="card">${r.map(x=>`<button class="acc" style="width:100%;text-align:left" data-more="${x[0]}"><span><b>${x[1]}</b><div class="sm mute">${x[2]}</div></span><span class="mute">›</span></button>`).join('')}</div>`}

function statusLine(){const w=waiting().length,x=OUT.length-w;return(x?`<button class="stat neg" data-outbox="1">${x===1?'1 alteração foi recusada':x+' alterações foram recusadas'} pelo servidor ›</button>`:'')+(w?`<div class="stat">${st.off?'Sem internet. ':''}${w===1?'1 alteração por enviar':w+' alterações por enviar'}</div>`:st.off?'<div class="stat">Sem internet. A mostrar os últimos dados.</div>':'')}
function outSheet(){const l=OUT.filter(o=>o.err);$('sheet').innerHTML=`<h2 style="font-size:22px">Alterações recusadas</h2><p class="sm mute" style="margin:2px 0 12px">Estão guardadas só neste telemóvel.</p>${l.map(o=>`<div class="card sm" style="margin-bottom:8px">${clean(o.err)}</div>`).join('')}<button class="save" id="ox-try">Tentar outra vez</button><button class="del" id="ox-drop">Descartar</button>`;showSheet()}
function render(){const v={home,txs,cal,accounts,more}[st.tab]();$('main').innerHTML='<div class="brand top0"><b>NOZ</b></div>'+statusLine()+v;$('fab').setAttribute('aria-label',st.tab==='cal'?'Adicionar evento':'Adicionar movimento');
 const n=[['home','Início','◔'],['txs','Movimentos','≡'],['sp',''],['cal','Calendário','▦'],['more','Mais','⋯']];
 $('nav').innerHTML=n.map(([k,l,i])=>k==='sp'?'<span class="sp"></span>':`<button class="${st.tab===k||(k==='more'&&st.tab==='accounts')?'on':''}" data-tab="${k}"><span style="font-size:18px">${i}</span>${l}</button>`).join('');
 const s=$('sheet');if($('det')&&s.classList.contains('on')){const y=s.scrollTop;detSheet();s.scrollTop=y}}

function topCats(keys,sel,all){if(all)return keys;const n=k=>T.filter(t=>t.cat&&CAT[t.cat]&&topOf(t.cat)===k).length,top=[...keys].sort((a,b)=>n(b)-n(a)).slice(0,4);return top.concat(sel.filter(k=>keys.includes(k)&&!top.includes(k)))}
function balChart(){const mine=ACC.filter(a=>a.o==='a'),all=T,ms=[...new Set(all.map(t=>t.d.slice(0,7)))].filter(m=>m<=TODAY.slice(0,7)).sort().slice(-12);
 const v=ms.map(m=>{T=all.filter(t=>t.d<=m+'-31');return sum(mine.map(a=>bal(a.id)))});T=all;if(!v.length)return '';
 const lo=Math.min(0,...v),hi=Math.max(1,...v)*1.15,x=i=>ms.length<2?170:30+i*280/(ms.length-1),y=n=>130-(n-lo)/(hi-lo)*110,p=v.map((n,i)=>x(i)+','+y(n)).join(' '),d=v[v.length-1]-v[0];
 return `<div class="sec">Dinheiro ao longo do tempo</div><div class="card"><div class="sm mute">Todas as tuas contas no fim de cada mês (este mês até hoje)</div><svg viewBox="0 0 340 160" width="100%" role="img" aria-label="Saldo total por mês"><line x1="10" x2="330" y1="${y(0)}" y2="${y(0)}" style="stroke:var(--line)"/><polyline points="${p}" fill="none" stroke-width="3" stroke-linejoin="round" style="stroke:var(--brand)"/>${v.map((n,i)=>`<circle cx="${x(i)}" cy="${y(n)}" r="4" style="fill:var(--brand)"/>${ms.length<7||i%2===(ms.length-1)%2?`<text x="${x(i)}" y="${y(n)-10}" text-anchor="middle" font-size="10" style="fill:var(--ink)">${st.hide?'':(n<0?'−':'')+Math.round(Math.abs(n)/100).toLocaleString('pt-PT',{useGrouping:'always'})+NB+'€'}</text><text x="${x(i)}" y="152" text-anchor="middle" font-size="11" style="fill:var(--mute)">${cap(new Date(ms[i]+'-01T12:00').toLocaleDateString('pt-PT',{month:'short'})).replace('.','')}</text>`:''}`).join('')}</svg><div class="sm ${d<0?'neg':'pos'}">${d<0?'Menos':'Mais'} ${eur(d)} desde ${new Date(ms[0]+'-01T12:00').toLocaleDateString('pt-PT',{month:'long'})}</div></div>`}
function catBox(){const cats=Object.keys(CAT).filter(k=>CAT[k][3]===st.kind&&!CAT[k][4]);
 return `<div class="sm mute" style="margin-bottom:8px" aria-live="polite">Categoria${st.ca&&!st.editId?', escolhida pela descrição':''}</div><div class="chips">${topCats(cats,[topOf(st.cat)],st.mc).map(k=>`<button class="chip ${topOf(st.cat)===k?'on':''}" data-c="${k}">${CAT[k][1]} ${CAT[k][0]}</button>`).join('')}${st.mc?'<button class="chip" data-newcat="1">+ Nova</button>':''}<button class="chip" data-mc="1">${st.mc?'Menos':'Mais'}</button></div>
 ${kids(topOf(st.cat)).length?`<div class="sm mute" style="margin:-6px 0 8px">Dentro de ${CAT[topOf(st.cat)][0]}</div><div class="chips"><button class="chip ${st.cat===topOf(st.cat)?'on':''}" data-c="${topOf(st.cat)}">Geral</button>${kids(topOf(st.cat)).map(k=>`<button class="chip ${st.cat===k?'on':''}" data-c="${k}">${CAT[k][1]} ${CAT[k][0]}</button>`).join('')}<button class="chip" data-newcat="${topOf(st.cat)}">+ Nova</button></div>`:''}`}
function sheet(){const _t=$('ttl'),_d=$('dt');if(_t)st.title=_t.value;if(_d&&_d.value)st.date=_d.value;const mine=ACC;if(!CAT[st.cat]||CAT[st.cat][3]!==st.kind)st.cat=Object.keys(CAT).find(k=>CAT[k][3]===st.kind);const A=cents(st.amt);
 $('sheet').innerHTML=`${st.editId?(ups.length?'<button class="mute" id="s-back" style="margin-bottom:6px">‹ Voltar</button>':'')+'<h2 style="font-size:22px;margin-bottom:10px">Editar movimento</h2>':''}${st.dshow&&!st.editId?'<div class="draft"><span>Continuas onde ficaste.</span><button id="dr-x">Começar de novo</button></div>':''}
 <div class="seg"><button data-k="exp" class="${st.kind==='exp'?'on':''}">Despesa</button><button data-k="inc" class="${st.kind==='inc'?'on':''}">Receita</button>${st.editId?'':'<button data-k="pay">Entre nós</button>'}</div>
 <div class="big"><input id="amt" inputmode="decimal" placeholder="0" value="${String(st.amt).replace(/"/g,'&quot;')}" aria-label="Valor"><span>€</span></div>
 <div class="f" style="border:0;margin-bottom:6px"><span>Descrição</span><input id="ttl" maxlength="40" placeholder="${CAT[st.cat][0]}" value="${(st.title||'').replace(/"/g,'&quot;')}"></div>
 <div id="catbox">${catBox()}</div>
 ${st.kind==='exp'?`<div class="seg"><button data-s="0" class="${!st.shared?'on':''}">Pessoal</button><button data-s="1" class="${st.shared?'on':''}">Partilhada com ${U.b}</button></div>`:''}
 <div class="f"><span>Data</span><input id="dt" type="date" value="${st.date}"></div>
 <div class="f"><span>${st.shared?(st.paid==='a'?'Pago com a conta':'A minha parte conta em'):'Conta'}</span><select id="acct"><option value="">${st.shared?'Por escolher':'Sem conta'}</option>${mine.map(a=>`<option value="${a.id}" ${st.acct===a.id?'selected':''}>${a.n}</option>`).join('')}</select></div>
 ${st.shared&&st.kind==='exp'?`<div class="sm mute" style="margin:-4px 0 8px">Só tu vês a tua conta. ${U.b} escolhe a sua.</div><div class="f"><span>Quem pagou</span><select id="paid"><option value="a" ${st.paid==='a'?'selected':''}>${U.a}</option><option value="b" ${st.paid==='b'?'selected':''}>${U.b}</option></select></div>
 <div style="padding-top:4px">${splitUI(A)}
</div>`:''}
 ${st.editId?'':`<button class="f" data-rp="1" style="width:100%" aria-pressed="${!!st.rp}"><span>Repete todos os meses</span><span class="chip ${st.rp?'on':''}">${st.rp?'Sim':'Não'}</span></button>`}
 <button class="save" id="save">${st.editId?'Guardar alterações':'Guardar '+(st.kind==='inc'?'receita':'despesa')}</button>${st.editId?`<button class="del" data-del="${st.editId}">Apagar movimento</button>`:''}`}
const TYN={Bank:'Banco',Savings:'Poupança',Cash:'Dinheiro',Spending:'Gastos',Debt:'Dívida'};function accSheet(){const e=st.ed,TY=['Bank','Savings','Cash','Spending','Debt'];
 $('sheet').innerHTML=`<div class="grab"></div><h2 style="font-size:22px;margin-bottom:6px">${e.id?'Editar conta':'Nova conta'}</h2>
 <div class="gf" style="padding:0;margin:12px 0 14px"><label>Nome da conta<input id="an" value="${e.n.replace(/"/g,'&quot;')}" placeholder="O nome que quiseres" maxlength="30"></label></div>
 <div class="sm mute" style="margin-bottom:8px">Tipo (opcional, é só uma etiqueta)</div><div class="chips">${TY.map(x=>`<button class="chip ${e.t===x?'on':''}" data-t="${x}" aria-pressed="${e.t===x}">${TYN[x]}</button>`).join('')}</div>
 <div class="f"><span>Saldo inicial (€)</span><span><input id="ao" inputmode="text" autocomplete="off" value="${e.open}" placeholder="0 ou -250"></span></div>
 <div class="sm mute" style="margin:-4px 0 8px">Usa o sinal menos para dívidas, por exemplo -250.</div>
 ${e.id?`<div class="sm mute" style="margin:-4px 0 8px">Saldo atual: ${eurS(bal(e.id))}. Se mudares o saldo inicial, este muda no mesmo valor.</div>`:''}
 <div class="sm mute" style="margin:12px 0 6px">Plano para esta conta</div><div class="seg">${[['none','Nenhum'],['goal','Objetivo'],['budget','Orçamento mensal']].map(([k,n])=>`<button data-gt="${k}" class="${e.gt===k?'on':''}">${n}</button>`).join('')}</div>${e.gt!=='none'?`<div class="f"><span>${e.gt==='goal'?'Chegar a (€)':'Valor por mês (€)'}</span><span><input id="ag" inputmode="decimal" value="${e.ga}"></span></div>${e.gt==='goal'?'<div class="sm mute">Para pagar uma dívida, põe 0. A barra mostra quanto falta.</div>':''}`:''}
 <button class="save" id="asave">Guardar conta</button>${e.id?'<button class="del" id="adel">Apagar conta</button>':''}`}
function readAcc(){st.ed.n=$('an').value;st.ed.open=$('ao').value.trim();if($('ag'))st.ed.ga=$('ag').value.trim()}
function openAcc(id){const a=ACC.find(x=>x.id===id);st.ed=a?{id,n:a.n,open:String(a.open/100).replace('.',','),vis:a.o,t:a.ty||'',gt:a.gt||'none',ga:a.ga||a.gt==='goal'?String(a.ga/100).replace('.',','):''}:{id:null,n:'',open:'',vis:'a',t:'',gt:'none',ga:''};accSheet();showSheet()}
function openTr(id){const m=ACC,t=id?T.find(x=>x.id===id):null;if(!t&&m.length<2){toast('Adiciona primeiro uma segunda conta');return}
 st.tr={id:id||null,from:t?t.from:m[0].id,to:t?t.to:(m[1]||m[0]).id,d:t?t.d:TODAY};
 const opt=s=>(id&&!m.some(a=>a.id===s)?'<option value="" selected>Sem conta</option>':'')+m.map(a=>`<option value="${a.id}" ${s===a.id?'selected':''}>${a.n} (${eurS(bal(a.id))})</option>`).join('');
 $('sheet').innerHTML=`<h2 style="font-size:22px;margin-bottom:6px">${id?'Editar transferência':'Transferir entre as minhas contas'}</h2>
 <div class="big"><input id="tam" inputmode="decimal" placeholder="0" value="${t?inp(t.amt):''}" aria-label="Valor"><span>€</span></div>
 <div class="f"><span>De</span><select id="tf">${opt(st.tr.from)}</select></div>
 <div class="f"><span>Para</span><select id="tt">${opt(st.tr.to)}</select></div>
 <div class="f"><span>Data</span><input id="tdt" type="date" value="${st.tr.d}"></div>
 <div class="sm mute" style="margin-top:8px">As transferências só mudam o dinheiro de sítio. Não contam como receita nem como gasto.</div>
 <button class="save" id="trsave">${id?'Guardar alterações':'Guardar transferência'}</button>${id?`<button class="del" data-del="${id}">Apagar transferência</button>`:''}`;
 showSheet()}
const ICONS=['🏠','🛒','🍽️','☕','🚌','🚗','✈️','🎉','💡','📺','💊','🏋️','🛍️','👕','🎁','🐾','📚','👶','💼','💻','💰','🔧'];
const COLS=['#E0447C','#F0809C','#9C2F3F','#D4574B','#F0A98C','#E8873A','#8B5E3C','#D9A62E','#7C7A1F','#A9CC4F','#5F9E3A','#1F6B4F','#2E9E78','#4CC9B0','#2E9BC9','#7CC4F2','#7A8594','#4A5568','#2B4A9B','#4F5FE8','#B8A2F2','#8A5CD6','#6B2F8A','#C250A5'];
// A new category starts with the free colour that looks least like the ones in use.
const freeCol=()=>{const v=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)),u=Object.values(CAT).map(c=>v(c[2])),far=c=>Math.min(...u.map(x=>Math.hypot(...x.map((n,i)=>n-v(c)[i]))));return COLS.reduce((a,b)=>far(b)>far(a)?b:a)};
const PROT=['other','otherinc'];
const col=k=>CAT[k][2];
const topOf=k=>CAT[k][4]||k;
const kids=k=>Object.keys(CAT).filter(x=>CAT[x][4]===k);
/* ---------- where the money went: a simple ring on the home page, everything else in its own window ---------- */
const nMov=n=>n===1?'1 movimento':n+' movimentos',pctOf=(v,t)=>t?(v&&v/t<.005?'<1%':Math.round(v/t*100)+'%'):'';
function spent(){const l=month(view(st.space)).filter(t=>t.kind==='exp'),by={},n={};l.forEach(t=>{const k=topOf(t.cat);by[k]=(by[k]||0)+t.my;n[k]=(n[k]||0)+1});return{l,n,cats:Object.entries(by).sort((a,b)=>b[1]-a[1]),tot:sum(l.map(t=>t.my))}}
function ring(cats,tot){let acc=0;const g=tot>0?cats.map(([k,v])=>{const a=acc/tot*100;acc+=v;return `${col(k)} ${a}% ${acc/tot*100}%`}).join(','):'var(--line) 0 100%';return `<div class="ring" style="background:conic-gradient(${g})"><span>${eur(tot)}<small>gastos</small></span></div>`}
function ringCard(){const{cats,tot}=spent();if(!cats.length)return `<div class="card donut" style="margin-bottom:12px">${ring([],0)}<span class="mute" style="text-align:center">Ainda sem gastos</span></div>`;
 return `<button class="card donut" data-det="1" style="margin-bottom:12px">${ring(cats,tot)}<span class="mini">${cats.slice(0,3).map(([k,v])=>`<span><i style="background:${col(k)}"></i>${CAT[k][0]} <small>${pctOf(v,tot)}</small></span>`).join('')}</span><b class="go">Ver em pormenor ›</b></button>`}
function detSheet(){const d=st.det;if(d.k&&!CAT[d.k])d.k=null;const{l,n,cats,tot}=spent(),k=d.k;let h;
 if(!k)h=`<h2 style="font-size:22px;margin-bottom:8px">${st.space==='partner'?'Gastos de '+U.b:st.space==='together'?'Gastos em conjunto':'Os meus gastos'}</h2>${monthNav()}${ring(cats,tot)}<div class="leg" style="margin-top:18px">${cats.map(([c,v])=>`<button data-dk="${c}"><span class="ic" style="background:${col(c)}">${CAT[c][1]}</span><span class="lt"><b>${CAT[c][0]}</b><small>${nMov(n[c])}</small></span><span class="lv"><b>${eur(v)}</b><small>${pctOf(v,tot)}</small></span><span class="mute">›</span></button>`).join('')||'<span class="mute">Ainda sem gastos</span>'}</div>`;
 else{const all=l.filter(t=>topOf(t.cat)===k),ks=[k,...kids(k)].filter(x=>all.some(t=>t.cat===x)),s=ks.length>1&&ks.includes(d.s)?d.s:null,m=all.filter(t=>!s||t.cat===s).sort((a,b)=>b.d.localeCompare(a.d)||b.at.localeCompare(a.at)),v=sum(m.map(t=>t.my)),by=x=>sum(all.filter(t=>t.cat===x).map(t=>t.my));let day='',rows='';
  m.forEach(t=>{if(t.d!==day){day=t.d;rows+=`<div class="day">${fmtD(day)}</div>`}rows+=txRow(t)});
  h=`<button class="mute" id="s-back" style="margin-bottom:6px">‹ Todas as categorias</button><h2 style="font-size:22px;margin-bottom:8px">${CAT[k][1]} ${CAT[k][0]}</h2>${monthNav()}<div class="num" style="font-size:34px;font-weight:700;line-height:1.1;margin-top:6px">${eur(v)}</div><div class="sm mute" style="margin-bottom:14px">${m.length?nMov(m.length)+', '+pctOf(v,tot)+' dos gastos do mês':'Sem gastos neste mês'}</div>${ks.length>1?`<div class="chips" style="margin-bottom:4px"><button class="chip ${s?'':'on'}" data-ds="all">Tudo</button>${ks.map(x=>`<button class="chip ${s===x?'on':''}" data-ds="${x}">${x===k?'Geral':CAT[x][1]+' '+CAT[x][0]} ${eur(by(x))}</button>`).join('')}</div>`:''}${rows}`}
 $('sheet').innerHTML=`<div id="det">${h}</div>`}
// Goes one step in; Back returns to where the list was.
function deeper(show){const y=$('sheet').scrollTop;subPage(()=>{detSheet();$('sheet').scrollTop=y});show();$('sheet').scrollTop=0}
const VER='1.20',VDAY='31 de dezembro de 2026';
const setRow=(k,t,d,x='')=>`<button class="acc" style="width:100%;text-align:left" data-set="${k}"><span><b>${t}</b><div class="sm mute">${d}</div></span><span class="mute">${x||'›'}</span></button>`;
const ago=t=>{if(!t)return'Ainda não';const m=Math.floor((Date.now()-t)/60000),d=new Date(t),h=pad(d.getHours())+':'+pad(d.getMinutes()),k=d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());return m<1?'Agora mesmo':m<60?`Há ${m} minuto${m===1?'':'s'}`:k===today()?'Hoje às '+h:fmtD(k)+' às '+h};
const SETS={
 avisos:()=>avPage(),
 perfil:()=>`<p class="sm mute" style="margin-bottom:10px">Os nomes e as cores aparecem nos dois telemóveis.</p><div class="card" style="margin-bottom:12px">${pcard('a')}</div><div class="card">${pcard('b')}</div>`,
 seguranca:()=>`<div class="card"><button class="acc" style="width:100%;text-align:left" id="s-hide" role="switch" aria-checked="${!!st.hide}"><span><b>Esconder valores</b><div class="sm mute">Mostra pontos em vez do dinheiro, só neste telemóvel. O olho no Início faz o mesmo.</div></span><span class="tg ${st.hide?'on':''}" style="flex:none"><i></i></span></button></div>
 <div class="card" style="margin-top:12px"><b>Frase privada</b><div class="sm mute">Protege as tuas contas e abre a NOZ.</div><button class="chip" id="s-np" style="margin-top:10px">Mudar frase</button></div>
 <div class="card" style="margin-top:12px" id="sp-box"><b>Frase partilhada</b><div class="sm mute" id="sp-t">É precisa para configurar outro telemóvel ou um novo utilizador.</div><button class="chip" id="s-sp" style="margin-top:10px">Mostrar</button></div>
 <button class="addacc" id="s-lock">Bloquear a NOZ</button>`,
 dados:()=>{const k=ls.get('bk.'+ME);return`<div class="card"><b>Guardar em Excel</b><div class="sm mute">Resumo com gráficos, movimentos, contas e calendário. O mesmo ficheiro serve de cópia de segurança.</div><button class="save" style="position:static" data-export="1">Guardar Excel</button><div class="sm mute" style="margin-top:10px">Última cópia neste telemóvel: ${okDate(k)?fmtD(k)+' de '+k.slice(0,4):'nenhuma'}</div></div>
 <div class="card" style="margin-top:12px"><b>Repor uma cópia</b><div class="sm mute">Escolhe um Excel guardado pela NOZ. Vês primeiro o que falta e só depois decides.</div><button class="chip" id="s-rb" style="margin-top:10px">Escolher ficheiro</button><input type="file" id="rb-f" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden></div>
 <div class="card" style="margin-top:12px"><b>Importar da MyExpenses</b><div class="sm mute">Lê o ficheiro CSV dessa app, aqui no telemóvel. Vês primeiro o que vai entrar.</div><button class="chip" id="s-im" style="margin-top:10px">Escolher ficheiro</button><input type="file" id="im-f" accept=".csv,text/csv,application/octet-stream" hidden>${[...ROWS.values()].filter(r=>r.rec.type==='imp').sort((a,b)=>b.rec.at.localeCompare(a.rec.at)).map(r=>`<div class="acc" style="margin-top:4px"><span class="sm">Importação de ${fmtD(r.rec.at)}<br><span class="mute">${!r.rec.n?'Só saldos':r.rec.n===1?'1 movimento':r.rec.n+' movimentos'}</span></span><button class="chip neg" data-imx="${r.id}">Anular</button></div>`).join('')}</div>
 <p class="sm mute" style="margin-top:12px">Guarda o Excel num sítio seguro: quem o tiver consegue ler as folhas normais. As contas privadas de ${U.b} nunca lá estão.</p>`},
 sobre:()=>{const w=waiting().length;return`<div class="card"><div class="acc"><span><b>Versão ${VER}</b><div class="sm mute" id="ver-t">${VDAY}</div></span></div><div class="acc"><span><b>Última sincronização</b><div class="sm mute" id="syn-t">${ago(+ls.get('sync'))}${st.off?'. Sem internet agora':''}</div></span></div><div class="acc"><span><b>Por enviar</b><div class="sm mute">${w?(w===1?'1 alteração':w+' alterações'):'Nada, está tudo enviado'}</div></span></div></div><button class="addacc" id="s-sync">Sincronizar agora</button>`}};
const SETT={perfil:'Perfil',avisos:'Notificações',seguranca:'Segurança',dados:'Os meus dados',sobre:'Sobre'};
function openSettings(p){st.set=p||'';if(!p){$('sheet').innerHTML=`<h2 style="font-size:22px;margin-bottom:12px">Definições</h2><div class="card">${setRow('perfil','Perfil','Nomes e cores')}${setRow('avisos','Notificações','Avisos dos eventos neste telemóvel')}${setRow('seguranca','Segurança','Esconder valores, frases secretas e bloquear')}${setRow('dados','Os meus dados','Guardar em Excel e repor uma cópia')}${setRow('sobre','Sobre','Versão e última sincronização')}</div><button class="del" id="s-out">Terminar sessão</button>`;showSheet();return}
 $('sheet').innerHTML=`<button class="mute" id="s-back" style="margin-bottom:6px">‹ Definições</button><h2 style="font-size:22px;margin-bottom:12px">${SETT[p]}</h2>${SETS[p]()}`;showSheet();if(p==='sobre')checkVer()}
// Is there a newer version online? Skips the copy kept on the phone.
async function checkVer(){let t=VDAY;try{const x=/const VER='([\d.]+)'/.exec(await(await fetch('app.js?v',{cache:'no-store'})).text());t=x&&x[1]!==VER?'new':'Tens a versão mais recente, de '+VDAY}catch(e){}
 const e=$('ver-t');if(!e)return;if(t==='new'){e.innerHTML='Há uma versão nova. <button id="s-new" style="color:var(--brand);font-weight:600">Atualizar</button>'}else e.textContent=t}
function setHide(v){st.hide=v?1:0;ls.set('hide',v?'1':'');document.body.classList.toggle('hid',!!v)}
const loadPart=f=>new Promise((ok,no)=>{const s=document.createElement('script');s.src=f;s.onload=ok;s.onerror=()=>{s.remove();no()};document.head.appendChild(s)});
const loadXlsx=()=>window.makeBook?Promise.resolve():loadPart('excel.js');
async function withImport(fn){if(!window.importReady)try{await loadPart('import.js')}catch(e){toast('Esta parte não carregou. Verifica a internet.',3500);return}await fn()}
async function withXlsx(fn){try{await loadXlsx()}catch(e){toast('A parte do Excel não carregou. Verifica a internet.',3500);return}if(!window.CompressionStream){toast('Atualiza o Chrome para usar o Excel',3500);return}await fn()}
function openPay(from,amt,settle,id){const t=id?T.find(x=>x.id===id):null;st.pay=t?{id,from:t.from,amt:inp(t.amt),note:t.note||'',acct:t.acct||'',d:t.d,settle:false}:{from,amt:amt?inp(amt):'',note:'',acct:'',d:TODAY,settle:!!settle};paySheet();showSheet()}
function readPay(){const p=st.pay;p.amt=$('pamt').value;p.note=$('pnote').value;p.acct=$('pacct').value;p.d=$('pdt').value||p.d}
function paySheet(){const p=st.pay,n=net(),mine=ACC.filter(a=>a.o==='a'),to=p.from==='a'?'b':'a';
 $('sheet').innerHTML=`<h2 style="font-size:22px">${p.id?'Editar pagamento':p.settle?'Acertar contas':'Enviar dinheiro entre os dois'}</h2>
 <p class="sm mute" style="margin:2px 0 12px">${n===0?'Neste momento têm as contas certas.':'Neste momento, '+(n>0?U.b+' deve '+eur(n)+' a '+U.a:U.a+' deve '+eur(n)+' a '+U.b)+'.'}</p>
 <div class="seg"><button data-pf="a" class="${p.from==='a'?'on':''}">${U.a} paga a ${U.b}</button><button data-pf="b" class="${p.from==='b'?'on':''}">${U.b} paga a ${U.a}</button></div>
 <div class="big"><input id="pamt" inputmode="decimal" placeholder="0" value="${p.amt}" aria-label="Valor"><span>€</span></div>
 <div class="f"><span>Data</span><input id="pdt" type="date" value="${p.d}"></div>
 <div class="f"><span>Nota</span><input id="pnote" placeholder="Opcional" maxlength="40" value="${p.note.replace(/"/g,'&quot;')}"></div>
 <div class="f"><span>Atualizar a minha conta</span><select id="pacct"><option value="">Não, só registar</option>${mine.map(a=>`<option value="${a.id}" ${p.acct===a.id?'selected':''}>${a.n}</option>`).join('')}</select></div>
 <div class="sm mute" style="margin-top:8px">${p.from==='a'?'O valor sai da':'O valor entra na'} conta que escolheres. O pagamento conta sempre para quem deve a quem.</div>
 ${p.id?`<button class="save" id="psave">Guardar alterações</button><button class="del" data-del="${p.id}">Apagar pagamento</button>`:`<button class="hold" id="phold"><span>Mantém premido para confirmar</span></button>`}`}
function confirmPay(){readPay();const p=st.pay,A=cents(p.amt);
 if(!A){toast('Escreve um valor, por exemplo 12,50');return}
 act(async()=>{const id=p.id||uuid(),l=await linkOps(id,p.acct);
  await commit([{id,shared:true,rec:{type:'tx',by:ME,kind:'pay',from:p.from,amt:A,d:p.d,note:p.note.trim()}},...l.ups],l.dels);
  if(p.fd){draftDrop();st.nw=0}done();render();toast(p.id?'Alterações guardadas':'Pagamento registado')})}
function openEdit(id){const t=T.find(x=>x.id===id);if(!t)return;
 if(t.kind==='tr'){openTr(id);return}
 if(t.kind==='pay'){openPay(0,0,false,id);return}
 st.editId=id;st.nw=0;st.dshow=0;st.kind=t.kind;st.cat=t.cat;st.amt=inp(t.amt);st.title=t.t;st.date=t.d;st.shared=t.shared?1:0;st.inc={a:1,b:1};
 if(t.shared){st.acct=t.fund.a||'';st.paid=t.paid;if(Math.abs(t.split.a-t.split.b)<=1){st.sm='eq';st.pv=''}else{st.sm='amt';st.pv=inp(t.split.a)}}else{st.acct=t.acct||'';st.paid='a';st.sm='eq';st.pv=''}
 $('sheet').innerHTML='';sheet();showSheet()}
let holdT=null;
function holdStart(){const h=$('phold');if(!h||holdT)return;h.classList.add('go');holdT=setTimeout(()=>{holdT=null;h.classList.remove('go');confirmPay()},900)}
function holdStop(){if(!holdT)return;clearTimeout(holdT);holdT=null;const h=$('phold');if(h)h.classList.remove('go');toast('Continua a premir para confirmar')}
document.addEventListener('pointerdown',e=>{if(e.target.closest&&e.target.closest('#phold'))holdStart()});
['pointerup','pointercancel'].forEach(n=>document.addEventListener(n,holdStop));
document.addEventListener('contextmenu',e=>{if(e.target.closest&&e.target.closest('#phold'))e.preventDefault()});
document.addEventListener('keydown',e=>{if((e.key==='Enter'||e.key===' ')&&e.target.id==='phold'&&!e.repeat){e.preventDefault();holdStart()}});
document.addEventListener('keyup',e=>{if((e.key==='Enter'||e.key===' ')&&e.target.id==='phold')holdStop()});
function showSheet(){const s=$('sheet');if(!s.classList.contains('on'))s.scrollTop=0;s.classList.add('on');$('scrim').classList.add('on')}
function shares(A){const m=st.sm,i=st.inc,p=parseFloat(String(st.pv).replace(',','.'));let a;
 if(m==='eq')a=i.a&&!i.b?A:(!i.a&&i.b?0:Math.round(A/2));
 else if(m==='pct')a=Math.round(A*Math.min(100,Math.max(0,isNaN(p)?50:p))/100);
 else a=isNaN(p)?Math.round(A/2):Math.min(A,Math.max(0,Math.round(p*100)));
 return{a,b:A-a}}
function splitUI(A){const m=st.sm,s=shares(A),i=st.inc,nv=x=>String(Math.round(x*100)/100).replace('.',','),pa=st.pv===''?50:(parseFloat(st.pv)||0);
 const row=k=>{
  if(m==='eq')return `<button class="srow" data-inc="${k}" aria-pressed="${i[k]?'true':'false'}"><span class="ck ${i[k]?'on':''}">✓</span><span>${U[k]}</span><em>${eurR(s[k])}</em></button>`;
  const v=k==='a'?(m==='pct'?nv(pa):(st.pv===''?inp(s.a):String(st.pv).replace('.',','))):(m==='pct'?nv(100-pa):inp(s.b));
  return `<div class="srow"><span>${U[k]}</span><span class="in"><input id="s${k}" inputmode="decimal" value="${v}" aria-label="${U[k]}">${m==='pct'?'%':'€'}</span>${m==='pct'?`<em id="sv${k}" style="min-width:70px;text-align:right">${eurR(s[k])}</em>`:''}</div>`};
 const note=m==='eq'?(i.a&&i.b?'Dividido em partes iguais':'O valor todo conta para '+(i.a?U.a:U.b)):'Muda um lado e o outro ajusta-se.';
 return `<div id="splitbox"><div class="seg" style="margin-bottom:4px">${[['eq','Igual'],['pct','Percentagem'],['amt','Valor']].map(([k,l])=>`<button data-sm="${k}" class="${m===k?'on':''}">${l}</button>`).join('')}</div>${row('a')}${row('b')}<div class="sm mute">${note}</div></div>`}
function splitInput(el){st.amt=$('amt').value;const A=cents(st.amt),n=parseFloat(el.value.replace(',','.'))||0,r=x=>String(Math.round(x*100)/100);
 if(el.id==='sa')st.pv=el.value.replace(',','.');else st.pv=st.sm==='pct'?r(100-n):r(A/100-n);
 const s=shares(A),o=$(el.id==='sa'?'sb':'sa');
 if(o)o.value=(el.id==='sa'?(st.sm==='pct'?r(100-n):inp(s.b)):st.pv).replace('.',',');
 const ea=$('sva'),eb=$('svb');if(ea)ea.textContent=eurR(s.a);if(eb)eb.textContent=eurR(s.b)}
function openCats(k){k=k||'exp';st.ck=k;const ks=[];Object.keys(CAT).filter(x=>CAT[x][3]===k&&!CAT[x][4]).forEach(x=>{ks.push(x);kids(x).forEach(y=>ks.push(y))});
 $('sheet').innerHTML=`<div class="grab"></div><h2 style="font-size:22px" id="cat-list">Categorias</h2><p class="sm mute" style="margin:2px 0 12px">Partilhadas pelos dois. As alterações aparecem nos dois telemóveis.</p>
 <div class="seg"><button data-ck="exp" class="${k==='exp'?'on':''}">Despesas</button><button data-ck="inc" class="${k==='inc'?'on':''}">Receitas</button></div>
 ${ks.map(x=>`<button class="acc" style="width:100%;text-align:left;${CAT[x][4]?'padding-left:30px':''}" data-ec="${x}"><span style="display:flex;align-items:center;gap:12px"><span class="ic" style="background:${col(x)}">${CAT[x][1]}</span><b>${CAT[x][0]}</b></span><span class="mute">›</span></button>`).join('')}
 <button class="addacc" data-nc="1">+ Nova categoria</button>`;showSheet()}
function openCatEd(key,kind,from,p){const c=key?CAT[key]:null;st.ce={key,n:c?c[0]:'',i:c?c[1]:ICONS[0],c:c?c[2]:freeCol(),k:c?c[3]:kind,p:c?(c[4]||''):(p||''),from};catEd()}
function catEd(){const e=st.ce,same=Object.keys(CAT).filter(x=>x!==e.key&&CAT[x][3]===e.k&&(CAT[x][4]||'')===(e.p||'')&&CAT[x][2].toLowerCase()===e.c.toLowerCase()).map(x=>CAT[x][0]);
 $('sheet').innerHTML=`<div class="grab"></div><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px"><button class="mute" data-cback="1">Voltar</button><b>${e.key?'Editar categoria':'Nova categoria'}</b><span style="width:40px"></span></div>
 <div class="f"><span>Nome</span><input id="cn" value="${e.n.replace(/"/g,'&quot;')}" placeholder="Ex.: Café" maxlength="24"></div>
 ${e.key&&kids(e.key).length?'':`<div class="f"><span>Dentro de</span><select id="cp"><option value="">Nenhuma (categoria principal)</option>${Object.keys(CAT).filter(x=>!CAT[x][4]&&CAT[x][3]===e.k&&x!==e.key).map(x=>`<option value="${x}" ${e.p===x?'selected':''}>${CAT[x][0]}</option>`).join('')}</select></div>`}
 <div class="sm mute" style="margin:12px 0 8px">Ícone</div><div class="grid">${ICONS.map(x=>`<button class="pick ${e.i===x?'on':''}" data-ci="${x}">${x}</button>`).join('')}</div>
 <div class="sm mute" style="margin:12px 0 8px">Cor</div><div class="grid">${COLS.map(x=>`<button class="pick ${e.c===x?'on':''}" style="background:${x}" data-cc="${x}" aria-label="Cor ${x}"></button>`).join('')}</div>${same.length?`<div class="sm mute" style="margin-top:8px">Esta cor também está em ${same.join(', ')}.</div>`:''}
 ${e.key&&!e.p?`<button class="addacc" data-sub="${e.key}">+ Adicionar subcategoria</button>`:''}
 <button class="save" id="csave">Guardar categoria</button>
 ${e.key&&!PROT.includes(e.key)?`<button class="del" id="cdel">Apagar categoria</button>`:''}`;showSheet()}
// Deleting a category: first choose where its entries go. Always asked, because the partner may have private ones there that I cannot see. Subcategories go with it.
const inCat=k=>{const ks=[k,...kids(k)];return{ks,n:T.filter(t=>ks.includes(t.cat)).length,r:R.filter(x=>ks.includes(x.cat)).length}};
function catDel(){const e=st.ce,{ks,n,r}=inCat(e.key),fb=CAT[e.key][4]||(e.k==='inc'?'otherinc':'other'),tops=Object.keys(CAT).filter(k=>CAT[k][3]===e.k&&!CAT[k][4]&&!ks.includes(k)),op=k=>`<option value="${k}" ${k===fb?'selected':''}>${CAT[k][4]?'— ':''}${CAT[k][1]} ${CAT[k][0]}</option>`,subs=ks.slice(1).map(k=>CAT[k][0]);
 $('sheet').innerHTML=`<button class="mute" id="s-back" style="margin-bottom:6px">‹ Voltar</button><h2 style="font-size:22px">Apagar “${CAT[e.key][0]}”</h2><p style="margin:6px 0 12px">${n+r?'':'Não tens movimentos aqui. Para onde passam os que '+U.b+' possa ter?'}${n+r?'Tem ':''}${[n?nMov(n):'',r?r===1?'1 movimento fixo':r+' movimentos fixos':''].filter(Boolean).join(' e ')}${n+r?`. Para onde ${n+r===1?'passa':'passam'}?`:''}</p>
 <div class="card"><div class="f imr" style="border:0"><span>Passar para</span><select id="cto" aria-label="Categoria de destino">${tops.map(k=>op(k)+kids(k).filter(x=>!ks.includes(x)).map(op).join('')).join('')}</select></div></div>
 <p class="sm mute" style="margin-top:12px">${subs.length?`${subs.length===1?'A subcategoria':'As subcategorias'} ${subs.join(', ')} também ${subs.length===1?'é apagada':'são apagadas'}. `:''}As categorias são dos dois: os movimentos de ${U.b} nesta categoria também passam. Os valores não mudam.</p><button class="save" id="cdgo">${n+r?'Mover e apagar':'Apagar categoria'}</button>`;$('sheet').scrollTop=0}
function catGone(to){const e=st.ce,{ks,n,r}=inCat(e.key);act(async()=>{await undoable(await Promise.all(ks.map(async x=>({id:await fixedId('cat|'+x),shared:true,rec:{type:'cat',key:x,gone:1,to}}))),[],'Categoria apagada'+(n+r?'. '+(n+r===1?'O movimento passou':'Os movimentos passaram')+' para '+CAT[to][0]:''),()=>{render();if(ups.length)goUp();else openCats(e.k)})})}
function fresh(){Object.assign(st,{amt:'',title:'',date:TODAY,kind:'exp',cm:0,ca:0,mc:0,dshow:0,shared:st.space==='together'?1:0,acct:ACC.some(a=>a.id===st.lastAcct)?st.lastAcct:ACC.length?ACC[0].id:'',paid:'a',sm:'eq',pv:'',inc:{a:1,b:1},rp:0});if(!CAT[st.cat]||CAT[st.cat][3]!=='exp')st.cat=Object.keys(CAT).find(k=>CAT[k][3]==='exp');st.c0=st.cat}
function open(){if(st.tab==='cal'){addEv();return}st.editId=null;fresh();const d=st.dr;
 if(d){Object.assign(st,d,{inc:{...d.inc},date:d.date===d.day?TODAY:d.date,dshow:1});if(!ACC.some(a=>a.id===st.acct))st.acct='';if(!CAT[st.c0]||CAT[st.c0][3]!==st.kind)st.c0=Object.keys(CAT).find(k=>CAT[k][3]===st.kind)}
 st.nw=1;toastOff();$('sheet').innerHTML='';sheet();showSheet();if(!d)setTimeout(()=>{const i=$('amt');i&&i.focus()},260)}
function close(){draftKeep();if(st.nw&&st.dr)toast('Rascunho guardado. Continua no +',2600);st.nw=0;$('sheet').classList.remove('on');$('scrim').classList.remove('on')}
/* ---------- draft: a new entry left halfway. On the phone it is kept locked with the private key, like everything else ---------- */
const DRF=['kind','cat','cm','ca','c0','amt','title','date','shared','acct','paid','sm','pv','rp'];let drSeq=0,drT;
function draftKeep(){clearTimeout(drT);if(!st.nw||!KEYS)return;const a=$('amt'),t=$('ttl'),d=$('dt');if(a&&t){st.amt=a.value;st.title=t.value;if(d&&d.value)st.date=d.value}
 if(!st.amt.trim()&&!st.title.trim()){if(st.dr)draftDrop();return}
 st.dr={inc:{...st.inc},day:TODAY};DRF.forEach(k=>st.dr[k]=st[k]);draftSave()}
function draftSave(){if(!st.dr||!KEYS)return;const v=++drSeq,me=ME;seal('draft',false,st.dr).then(b=>{if(v===drSeq&&me===ME)return dPut('draft',b)}).catch(()=>{})}
function draftDrop(){clearTimeout(drT);drSeq++;st.dr=null;kv('data','readwrite',s=>s.delete(ME+'|draft')).catch(()=>{})}
async function draftLoad(){const v=drSeq,b=await dGet('draft');if(b&&KEYS)try{const d=await unseal({id:'draft',shared:false,blob:b});if(v===drSeq&&!st.nw)st.dr=d}catch(e){}}
/* ---------- the category that fits a description: first what was chosen before, then a list of common words ---------- */
const WORDS={food:'continente|pingo doce|lidl|aldi|auchan|mercadona|intermarche|minipreco|supermercado|mercearia|mercado|talho|peixaria|padaria|frutaria|compras da semana',
 eating:'restaurante|cafe|pastelaria|pequeno almoco|almoco|jantar|lanche|pizza|sushi|hamburguer|mcdonalds|burger king|kfc|uber eats|glovo|bolt food|takeaway|gelado|cervejaria|tasca',
 transport:'gasolina|gasoleo|combustivel|galp|repsol|bp|cepsa|prio|uber|bolt|taxi|metro|autocarro|comboio|cp|carris|passe|portagem|portagens|via verde|estacionamento|parque|oficina|inspecao|pneus',
 fun:'netflix|spotify|disney|hbo|cinema|concerto|teatro|bilhetes|jogo|festival|museu|bar|discoteca',health:'farmacia|medico|medica|dentista|consulta|hospital|clinica|oculista|analises|medicamentos|psicologo|psicologa',
 shopping:'zara|primark|ikea|worten|fnac|amazon|roupa|sapatos|sapatilhas|decathlon|leroy merlin|shein|temu|vinted',travel:'hotel|airbnb|booking|voo|ryanair|tap|easyjet|viagem|ferias',gifts:'prenda|presente',pets:'veterinario|veterinaria|racao|gato|cao',
 rent:'renda|prestacao da casa',electricity:'luz|eletricidade|electricidade|edp|endesa|iberdrola|goldenergy',water:'agua|epal|aguas',internet:'internet|nos|meo|vodafone|nowo|digi|fibra',bills:'telemovel|seguro|condominio|irs|imi|gas',
 salary:'salario|ordenado|vencimento|subsidio',freelance:'biscate|freelance|trabalho extra',giftin:'prenda|presente',otherinc:'reembolso|juros|venda'};
const norm=x=>String(x).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,' ').trim();
function guess(title,kind){const n=norm(title);if(n.length<3)return null;const fits=k=>CAT[k]&&CAT[k][3]===kind,long=n.split(' ').filter(w=>w.length>3),hit={1:[],2:[],3:[]};
 T.forEach(t=>{if(t.kind!==kind||!fits(t.cat))return;const m=norm(t.t);if(!m)return;const p=m===n?3:(' '+m).includes(' '+n)||(m.length>2&&n.startsWith(m+' '))?2:long.some(w=>(' '+m+' ').includes(' '+w+' '))?1:0;if(p)hit[p].push(t)});
 const best=l=>{const c={};l.sort((a,b)=>b.d.localeCompare(a.d)||b.at.localeCompare(a.at)).slice(0,10).forEach(t=>c[t.cat]=(c[t.cat]||0)+1);return Object.keys(c).sort((a,b)=>c[b]-c[a])[0]};
 if(hit[3].length)return best(hit[3]);if(hit[2].length)return best(hit[2]);
 const nm=Object.keys(CAT).filter(k=>fits(k)&&!PROT.includes(k)).find(k=>{const c=norm(CAT[k][0]);return c.length>2&&((n.length>3&&c.startsWith(n))||(' '+n+' ').includes(' '+c+' '))});if(nm)return nm;
 if(hit[1].length)return best(hit[1]);
 let w=null,len=0;Object.keys(WORDS).filter(fits).forEach(k=>WORDS[k].split('|').forEach(p=>{const whole=n===p||n.startsWith(p+' ')||(p.length>3&&(' '+n+' ').includes(' '+p+' '))||(p.length>5&&(' '+n).includes(' '+p)),q=whole?p.length+100:n.length>3&&p.startsWith(n)?1:0;if(q>len){len=q;w=k}}));return w}
function autoCat(){if(!st.nw||st.cm)return false;const g=guess(st.title,st.kind),was=st.cat+st.ca;st.ca=g?1:0;st.cat=g||st.c0;return was!==st.cat+st.ca}
let toastT,toastFn=null;function toastOff(){$('toast').classList.remove('on','tap');toastFn=null}
function toast(m,ms,undo){const t=$('toast');t.textContent=m;toastFn=undo||null;if(undo){const b=document.createElement('button');b.id='undo';b.textContent='Anular';t.appendChild(b)}t.classList.toggle('tap',!!undo);t.classList.add('on');clearTimeout(toastT);toastT=setTimeout(toastOff,ms||1800)}

// Keeps the mark of the import a record came from.
const keepIm=id=>{const r=ROWS.get(id);return r&&r.rec.im?{im:r.rec.im}:{}};
const txRec=o=>({type:'tx',by:ME,...o});
function recRec(r,last,amt){const o={type:'rec',by:ME,t:r.t,cat:r.cat,kind:r.kind,amt,day:r.day,last,r:r.r};if(r.shared)o.paid=r.paid;else o.acct=r.acct||'';return{id:r.id,shared:!!r.shared,rec:o}}
function confirmRec(r,A,m){act(async()=>{if(r.last>=m){openRec();toast('Já foi adicionado');return}const id=await fixedId('recurring|'+r.id+'|'+m),o={kind:r.kind,t:r.t,cat:r.cat,amt:A,d:dayIn(m,r.day)},sa=Math.round(A*r.r),l=r.shared?await linkOps(id,r.acct):{ups:[]};
  if(r.shared){o.paid=r.paid;o.split={a:sa,b:A-sa}}else o.acct=r.acct||'';
  let dup=false;try{await commit([{id,shared:!!r.shared,rec:txRec(o)},...l.ups],[],true)}catch(e){if(e.code!=='23505')throw e;dup=true}
  if(dup)await reload();else await commit([recRec(r,m,A)]);
  if(dup&&R.some(x=>x.id===r.id&&x.last<m))await commit([recRec(r,m,A)]);
  render();openRec();toast(dup?'Já foi adicionado':'Adicionado')})}
function saveTx(){const A=cents($('amt').value);if(!A){toast('Escreve um valor, por exemplo 12,50');return}
 const old=st.editId?T.find(x=>x.id===st.editId):null,shared=!!(st.shared&&st.kind==='exp'),acct=$('acct').value,flip=old&&!!old.shared!==shared,id=old&&!flip?old.id:uuid();
 const o={kind:st.kind,t:$('ttl').value.trim()||CAT[st.cat][0],cat:st.cat,amt:A,d:$('dt').value||st.date};
 if(shared){const s=shares(A);o.paid=st.paid;o.split=old&&old.shared&&old.amt===A&&st.sm==='eq'&&st.inc.a&&st.inc.b&&Math.abs(old.split.a-old.split.b)<=1?old.split:{a:s.a,b:s.b}}else o.acct=acct;
 act(async()=>{const ups=[{id,shared,rec:txRec({...o,...(old?keepIm(old.id):{})})}],dels=[];
  if(shared){const l=await linkOps(id,acct);ups.push(...l.ups);dels.push(...l.dels)}
  if(flip){dels.push(old.id);const l=await linkId(old.id);if(ROWS.has(l))dels.push(l)}
  if(!old&&st.rp){const r={id:uuid(),t:o.t,cat:o.cat,kind:o.kind,day:o.d.slice(8),shared,paid:o.paid,r:shared?o.split.a/A:1,acct};ups.push(recRec(r,o.d.slice(0,7),A));if(shared)ups.push(...(await linkOps(r.id,acct)).ups)}
  await commit(ups,dels);if(!old&&acct){st.lastAcct=acct;ls.set('last',acct)}
  if(!old)draftDrop();st.nw=0;st.editId=null;st.amt='';st.sm='eq';st.pv='';st.inc={a:1,b:1};done();render();toast(old?'Alterações guardadas':'Guardado')})}
document.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;
 if(b.id==='undo'){const f=toastFn;toastOff();if(f&&KEYS)f();return}
 if(b.id==='g-retry'){openStart();return}if(b.id==='g-out'||b.id==='s-out'){signOut(b);return}if(b.id==='s-lock'){lock();return}if(b.id==='s-sp'&&KEYS){showSp(b);return}
 if(!KEYS||busy)return;
 if(b.id==='popok'){popClose();render()}
 else if(b.dataset.nw){const id=b.dataset.nw;popClose();if(b.dataset.nt==='ev'){const e=EV.find(x=>x.id===id);if(e){st.ev={...e};evSheet();showSheet()}}else openEdit(id)}
 else if(b.dataset.tolink)linkSheet();
 else if(b.id==='lk-go'){const a=$('lk-all').value;act(()=>linkMany(toLink().map(t=>t.id),a))}
 else if(b.dataset.redit)recSheet(b.dataset.redit);
 else if(b.id==='rx-s')saveRec();
 else if(b.id==='s-np')passSheet();
 else if(b.dataset.outbox)outSheet();
 else if(b.id==='ox-try'){OUT.forEach(o=>delete o.err);close();sync()}
 else if(b.id==='ox-drop'){if(!b.dataset.armed){b.dataset.armed='1';b.textContent='Toca outra vez para descartar';return}OUT=OUT.filter(o=>!o.err);dPut('out',OUT);ROWS.clear();close();sync()}
 else if(b.dataset.tm){st.tm=addM(st.tm,+b.dataset.tm);render()}
 else if(b.dataset.al){st.al=b.dataset.al==='1'?'1':'';ls.set('al',st.al);const m=$('main'),y=m.scrollTop;render();m.scrollTop=y}
 else if(b.dataset.sp){st.space=b.dataset.sp;st.af='all';st.cf=[];st.cfs=[];st.gc=null;st.gs=null;render()}
 else if(b.dataset.cs){st.cs=st.cs?0:1;render()}
 else if(b.dataset.addev){addEv()}
 else if(b.dataset.edev){const e=EV.find(x=>x.id===b.dataset.edev);if(!e)return;toastOff();st.ev=avInit({...e,at:b.dataset.ed});evSheet();showSheet()}
 else if(b.dataset.evw){readEv();st.ev.who=b.dataset.evw;evSheet()}
 else if(b.id==='evsave'){readEv();const e=st.ev;if(!e.t.trim()){toast('Dá um título ao evento');return}
  if(e.de&&e.de<e.d){toast('O dia em que acaba é antes do dia em que começa');return}
  if(e.de&&e.rep!=='none'&&dDiff(e.d,e.de)>={daily:1,weekdays:1,weekly:7,monthly:28,yearly:365}[e.rep]){toast('Este evento repetia-se antes de acabar. Muda a repetição ou os dias.',3500);return}
  if(e.end&&!e.time){toast('Escolhe primeiro a hora de início');return}if(e.end&&!e.de&&e.end<=e.time){toast('A hora de fim tem de ser depois do início');return}
  const old=EV.find(x=>x.id===e.id);e.ex=e.rep==='none'?[]:(e.ex||[]).filter(d=>d!==e.d||(old&&old.d===d));
  if(e.rep==='weekdays'&&weekend(e.d)){const d=dAdd(monday(e.d),7),n=dDiff(e.d,d);e.d=d;if(e.de)e.de=dAdd(e.de,n)}
  act(async()=>{const o=old,flip=o&&!o.sh,id=o&&!flip?o.id:uuid();
   await commit([{id,shared:true,rec:evRec(e)}],flip?[o.id]:[]);
   st.cal.d=e.d;st.cal.m=e.d.slice(0,7);close();render();toast(e.id?'Evento guardado':'Evento adicionado')})}
 else if(b.dataset.evask){readEv();subPage(()=>evSheet());evDel();$('sheet').scrollTop=0}
 else if(b.dataset.evd)evDelRun(b.dataset.evd);
 else if(b.dataset.evdel){if(b.dataset.armed){act(async()=>{await undoable([],[b.dataset.evdel],'Evento apagado',()=>{close();render()})})}else{b.dataset.armed='1';const lb=b.textContent;b.textContent='Toca outra vez para apagar';setTimeout(()=>{if(b.isConnected){delete b.dataset.armed;b.textContent=lb}},3000)}}
 else if(b.dataset.gk){const a=$('main').scrollTop;st.gk=b.dataset.gk;st.gc=st.gs=null;render();$('main').scrollTop=a}
 else if(b.dataset.gr){const a=$('main').scrollTop,w=window.scrollY;st.gr=+b.dataset.gr;render();$('main').scrollTop=a;window.scrollTo(0,w)}
 else if(b.dataset.gc||b.dataset.gs){const a=$('main').scrollTop,w=window.scrollY;if(b.dataset.gc){st.gc=b.dataset.gc==='all'?null:b.dataset.gc;st.gs=null}else st.gs=b.dataset.gs==='all'?null:b.dataset.gs;render();$('main').scrollTop=a;window.scrollTo(0,w)}
 else if(b.dataset.af){st.af=b.dataset.af;render()}
 else if(b.dataset.so){st.so=st.so?0:1;st.q='';render();if(st.so)$('q').focus()}
 else if(b.dataset.filt){st.fo=st.fo?0:1;render()}
 else if(b.dataset.cf){const k=b.dataset.cf,i=st.cf.indexOf(k);i<0?st.cf.push(k):st.cf.splice(i,1);render()}
 else if(b.dataset.cfs){const k=b.dataset.cfs,i=st.cfs.indexOf(k);i<0?st.cfs.push(k):st.cfs.splice(i,1);render()}
 else if(b.dataset.cfa){st.cfs=st.cfs.filter(x=>topOf(x)!==b.dataset.cfa);render()}
 else if(b.dataset.cfx){st.cf=[];st.cfs=[];st.wp=null;st.ty='all';st.df=st.du='';render()}
 else if(b.dataset.cm){calMove(+b.dataset.cm)}
 else if(b.dataset.cd){const m=$('main'),y=m.scrollTop;st.cal.d=b.dataset.cd;st.cal.m=st.cal.d.slice(0,7);render();m.scrollTop=y}
 else if(b.dataset.cv){st.cv=b.dataset.cv;st.cal.m=st.cal.d.slice(0,7);render()}
 else if(b.dataset.today)calGo(TODAY);
 else if(b.dataset.wd){st.cv='m';calGo(b.dataset.wd)}
 else if(b.dataset.slot){const y=e.clientY-b.getBoundingClientRect().top,h=e.detail===0?9:Math.min(23,Math.max(0,+b.dataset.h0+Math.floor(y/HH)));addEv(b.dataset.slot,pad(h)+':00')}
 else if(b.dataset.busy)toast('Os detalhes estão na aba de '+U[b.dataset.busy]);
 else if(b.dataset.evc){readEv();st.ev.c=b.dataset.evc==='auto'?'':b.dataset.evc;evSheet()}
 else if(b.dataset.pcol){const p=b.dataset.pcol.split('|');setCol(p[0],p[1])}
 else if(b.dataset.tab){if(!st.q)st.so=0;st.tab=b.dataset.tab;st.lk='';render();$('main').scrollTop=0}
 else if(b.id==='sx'){close()}
 else if(b.id==='fab'){open()}
 else if(b.id==='settle'||b.dataset.more==='Settle up'){const n=net();openPay(n<0||!n?'a':'b',Math.abs(n),!!n)}
 else if(b.dataset.mc){st.mc=st.mc?0:1;st.amt=$('amt').value;sheet()}
 else if(b.dataset.fm){st.fm=st.fm?0:1;render()}
 else if(b.dataset.pay){openPay('a',0,false)}
 else if(b.dataset.pf){readPay();st.pay.from=b.dataset.pf;paySheet()}
 else if(b.dataset.edit){openAcc(b.dataset.edit)}
 else if(b.dataset.addacc){openAcc(null)}
 else if(b.dataset.t){readAcc();const e=st.ed;e.t=e.t===b.dataset.t?'':b.dataset.t;if(e.t==='Debt'&&e.gt==='none'){e.gt='goal';e.ga='0'}accSheet()}
 else if(b.dataset.edtx){const id=b.dataset.edtx;if($('det')&&b.closest('#sheet'))deeper(()=>openEdit(id));else openEdit(id)}
 else if(b.id==='psave'){confirmPay()}
 else if(b.dataset.del){if(b.dataset.armed){act(async()=>{const id=b.dataset.del,l=await linkId(id);await undoable([],ROWS.has(l)?[id,l]:[id],'Movimento apagado',()=>{done();render()})})}else{b.dataset.armed='1';b.textContent='Toca outra vez para apagar';setTimeout(()=>{if(b.isConnected){delete b.dataset.armed;b.textContent='Apagar'}},3000)}}
 else if(b.dataset.det){st.det={k:null,s:null};detSheet();showSheet()}
 else if(b.dataset.dk){const k=b.dataset.dk,y=$('sheet').scrollTop;subPage(()=>{st.det.k=null;detSheet();$('sheet').scrollTop=y});st.det={k,s:null};detSheet();$('sheet').scrollTop=0}
 else if(b.dataset.ds){st.det.s=b.dataset.ds==='all'?null:b.dataset.ds;detSheet()}
 else if(b.dataset.sub){openCatEd(null,CAT[b.dataset.sub][3],false,b.dataset.sub)}
 else if(b.dataset.tr){openTr()}
 else if(b.dataset.sm){st.amt=$('amt').value;st.sm=b.dataset.sm;st.pv='';sheet()}
 else if(b.dataset.inc){const k=b.dataset.inc,o=k==='a'?'b':'a';if(!st.inc[k]||st.inc[o])st.inc[k]=st.inc[k]?0:1;st.amt=$('amt').value;sheet()}
 else if(b.dataset.ck){openCats(b.dataset.ck)}
 else if(b.dataset.ec){openCatEd(b.dataset.ec,null,false)}
 else if(b.dataset.nc){openCatEd(null,st.ck,false)}
 else if(b.dataset.newcat){st.amt=$('amt').value;st.title=$('ttl').value;st.date=$('dt').value||st.date;openCatEd(null,st.kind,true,b.dataset.newcat==='1'?'':b.dataset.newcat)}
 else if(b.dataset.ci){st.ce.n=$('cn').value;st.ce.i=b.dataset.ci;catEd()}
 else if(b.dataset.cc){st.ce.n=$('cn').value;st.ce.c=b.dataset.cc;catEd()}
 else if(b.dataset.cback){st.ce.from?sheet():openCats(st.ce.k)}
 else if(b.id==='csave'){const e=st.ce,n=$('cn').value.trim();if(!n){toast('Dá um nome à categoria');return}
  act(async()=>{const key=e.key||'c'+uuid().replace(/-/g,'');await saveCat(key,{n,i:e.i,c:e.c,k:e.k,p:e.p||''});render();
   if(e.from){st.cat=key;st.cm=1;st.ca=0;sheet()}else openCats(e.k);toast('Categoria guardada')})}
 else if(b.id==='cdgo'){const to=$('cto').value;if(CAT[to])catGone(to)}
 else if(b.id==='cdel'){st.ce.n=$('cn').value;subPage(()=>CAT[st.ce.key]?catEd():openCats(st.ce.k));catDel()}
 else if(b.id==='trsave'){const A=cents($('tam').value),x=st.tr;
  if(!A){toast('Escreve um valor, por exemplo 12,50');return}
  if(x.from===x.to){toast('Escolhe duas contas diferentes');return}
  const d=$('tdt').value||x.d;act(async()=>{await commit([{id:x.id||uuid(),shared:false,rec:{type:'tx',by:ME,kind:'tr',t:'Transfer',amt:A,from:x.from,to:x.to,d,...keepIm(x.id)}}]);close();render();toast('Transferência guardada')})}
 else if(b.id==='asave'){readAcc();const n=st.ed.n.trim();if(!n){toast('Dá um nome à conta');return}
  const e=st.ed,o=centsS(e.open),g=e.gt==='none'?0:cents(e.ga);if(o===null){toast('O saldo inicial deve ser um número, como 250 ou -250');return}
  if(e.t==='Debt'&&o>0){toast('Numa dívida, o saldo inicial leva sinal menos, por exemplo -250',4000);return}
  const zero=e.gt==='goal'&&/^0+([.,]0{0,2})?$/.test(e.ga.trim());if(e.gt!=='none'&&!g&&!zero){toast('Escreve o valor do plano');return}
  if(zero&&e.t!=='Debt'&&o>=0&&!(e.id&&bal(e.id)<0)){toast('O objetivo 0 é para dívidas. Põe o saldo inicial negativo, por exemplo -250',4000);return}
  act(async()=>{await commit([{id:e.id||uuid(),shared:false,rec:{type:'acc',n,open:o,ty:e.t,gt:e.gt,ga:g,...keepIm(e.id)}}]);close();render();toast('Conta guardada')})}
 else if(b.id==='adel'){const id=st.ed.id;if(T.some(t=>onAcc(t,id))||R.some(r=>r.acct===id)){toast('Esta conta tem movimentos, por isso não pode ser apagada',3500);return}
  if(!b.dataset.armed){b.dataset.armed='1';b.textContent='Toca outra vez para apagar';return}act(async()=>{await undoable([],[id],'Conta apagada',()=>{close();render()})})}
 else if(b.dataset.more==='Recurring'){openRec()}
 else if(b.dataset.rok){const r=R.find(x=>x.id===b.dataset.rok);if(!r)return;const A=cents($('ra'+r.id).value);if(!A){toast('Escreve um valor, por exemplo 12,50');return}confirmRec(r,A,b.dataset.rm)}
 else if(b.dataset.rstop){if(!b.dataset.armed){b.dataset.armed='1';b.textContent='Toca outra vez para parar';return}const id=b.dataset.rstop;act(async()=>{const l=await linkId(id);await undoable([],ROWS.has(l)?[id,l]:[id],'Deixou de se repetir',()=>{render();openRec()})})}
 else if(b.dataset.rp){st.rp=st.rp?0:1;st.amt=$('amt').value;sheet()}
 else if(b.dataset.hm){const[y,m]=st.hm.split('-').map(Number),x=new Date(y,m-1+ +b.dataset.hm,15),k=x.getFullYear()+'-'+String(x.getMonth()+1).padStart(2,'0');if(k<=TODAY.slice(0,7)){st.hm=k;render()}}
 else if(b.dataset.wp){st.wp=b.dataset.wp==='all'?null:b.dataset.wp;render()}
 else if(b.dataset.ty){st.ty=b.dataset.ty;render()}
 else if(b.dataset.gt){readAcc();st.ed.gt=b.dataset.gt;accSheet()}
 else if(b.dataset.export){if(b.disabled)return;b.disabled=true;b.textContent='A preparar…';withXlsx(async()=>{await exportXlsx();if(st.set==='dados'&&b.isConnected)openSettings('dados')}).catch(e=>{console.error(e);toast('Não consegui criar o Excel',3500)}).finally(()=>{b.disabled=false;b.textContent='Guardar Excel'})}
 else if(b.dataset.set){openSettings(b.dataset.set);subPage(()=>openSettings())}
 else if(b.id==='s-back'){history.back()}
 else if(b.id==='s-hide'){setHide(!st.hide);render();openSettings('seguranca')}
 else if(b.dataset.hide){setHide(!st.hide);const m=$('main'),y=m.scrollTop;render();m.scrollTop=y}
 else if(b.id==='s-rb'){$('rb-f').click()}
 else if(b.id==='s-im')withImport(()=>$('im-f').click());
 else if(b.id==='rb-miss'||b.id==='rb-all'){act(()=>restoreRun(b.id==='rb-all'))}
 else if(b.id==='s-new'){location.reload()}
 else if(b.id==='s-sync'){b.textContent='A sincronizar…';sync().then(()=>{if(st.set==='sobre'&&$('syn-t'))openSettings('sobre')})}
 else if(b.dataset.more==='Accounts'){st.tab='accounts';render()}
 else if(b.dataset.more==='Settings'){openSettings()}
 else if(b.dataset.more==='Categories'){openCats('exp')}
 else if(b.dataset.more){toast('Ainda não disponível')}
 else if(b.id==='dr-x'){draftDrop();$('sheet').innerHTML='';fresh();sheet();$('amt').focus()}
 else if(b.dataset.k==='pay'){st.amt=$('amt').value;st.title=$('ttl').value;openPay('a',cents(st.amt),false);st.pay.fd=1}
 else if(b.dataset.k){if(st.kind===b.dataset.k)return;st.kind=b.dataset.k;st.cat=st.c0=Object.keys(CAT).find(x=>CAT[x][3]===b.dataset.k);st.cm=st.ca=0;if(st.kind==='inc')st.shared=0;st.amt=$('amt').value;st.title=$('ttl').value;autoCat();sheet()}
 else if(b.dataset.c){st.amt=$('amt').value;st.cat=b.dataset.c;st.cm=1;st.ca=0;sheet()}
 else if(b.dataset.s){st.amt=$('amt').value;st.shared=+b.dataset.s;sheet()}
 else if(b.id==='save')saveTx();
});
document.addEventListener('input',e=>{if(e.target.id==='q'){st.q=e.target.value;const p=e.target.selectionStart;render();const i=$('q');i.focus();try{i.setSelectionRange(p,p)}catch(x){}return}if(e.target.id==='sa'||e.target.id==='sb')return splitInput(e.target);if(st.nw&&(e.target.id==='amt'||e.target.id==='ttl')){clearTimeout(drT);drT=setTimeout(draftKeep,600)}if(e.target.id==='ttl'){st.title=e.target.value;if(autoCat()){$('catbox').innerHTML=catBox();e.target.placeholder=CAT[st.cat][0]}return}if(e.target.id==='amt'){st.amt=e.target.value;const bx=$('splitbox');if(bx)bx.outerHTML=splitUI(cents(st.amt))}});
document.addEventListener('change',e=>{if(e.target.id==='im-f'){const f=e.target.files[0];e.target.value='';if(f&&KEYS)withImport(()=>importFile(f));return}if(e.target.id==='rb-f'){const f=e.target.files[0];e.target.value='';if(f&&KEYS)withXlsx(()=>restoreFile(f)).catch(x=>{console.error(x);toast('Não consegui abrir a cópia',3500)});return}if(e.target.id==='np-show'){['np-0','np-1','np-2'].forEach(i=>{$(i).type=e.target.checked?'text':'password'});return}if(e.target.dataset&&e.target.dataset.lk){const id=e.target.dataset.lk,v=e.target.value;if(v&&KEYS)act(()=>linkMany([id],v));return}if(e.target.id==='g-show'){['g-pp','g-pp2','g-ps','g-ps2'].forEach(i=>{if($(i))$(i).type=e.target.checked?'text':'password'});return}if(!KEYS)return;if(e.target.id==='hb'){st.hb=e.target.value;ls.set('hb',st.hb);render();return}if(e.target.id==='df'||e.target.id==='du'){st[e.target.id]=e.target.value;render();return}if(e.target.id==='evd'){const z=$('evz'),n=dDiff(st.ev.d,st.ev.de||st.ev.d),d=e.target.value;if(d){z.value=dAdd(d,n);readEv()}return}if(e.target.id==='evz'){readEv();return}if(e.target.id==='evr'){readEv();if(st.ev.rep==='none')st.ev.until='';evSheet();return}if(e.target.id==='pn-a'||e.target.id==='pn-b'){const k=e.target.id.slice(3),n=e.target.value.trim();if(!n)e.target.value=U[k];else act(async()=>{await savePeople({[k]:{n}});render();toast('Nome guardado')});return}if(e.target.id==='acct')st.acct=e.target.value;if(e.target.id==='cp')st.ce.p=e.target.value;if(e.target.id==='tf')st.tr.from=e.target.value;if(e.target.id==='tt')st.tr.to=e.target.value;if(e.target.id==='paid'){st.paid=e.target.value;st.amt=$('amt').value;sheet()}});
(function(){const v=window.visualViewport;if(!v)return;const fit=()=>{const e=$('sheet');e.style.height=v.height+'px';e.style.top=v.offsetTop+'px'};v.addEventListener('resize',fit);v.addEventListener('scroll',fit);fit()})();
document.addEventListener('focusin',e=>{const t=e.target;if(t.closest&&t.closest('#sheet')&&/INPUT|SELECT/.test(t.tagName))setTimeout(()=>t.scrollIntoView({block:'center',behavior:'smooth'}),300)});
// Swiping sideways on the calendar changes the month or the week.
(function(){let x=0,y=0,on=false;const m=$('main');m.addEventListener('touchstart',e=>{on=st.tab==='cal'&&e.touches.length===1&&!!e.target.closest('.calw');x=e.touches[0].clientX;y=e.touches[0].clientY},{passive:true});m.addEventListener('touchcancel',()=>{on=false});
 m.addEventListener('touchend',e=>{if(!on||!KEYS||busy)return;on=false;const dx=e.changedTouches[0].clientX-x,dy=e.changedTouches[0].clientY-y;if(Math.abs(dx)>55&&Math.abs(dx)>2*Math.abs(dy))calMove(dx<0?1:-1)},{passive:true})})();
$('scrim').onclick=()=>{popClose();close()};
// Android's Back button closes an open panel instead of leaving the app.
// Inside a window with several pages it first goes back one page.
let subPage,goUp;const ups=[];(function(){let deep=0,mine=0;const mo=new MutationObserver(()=>{const on=$('sheet').classList.contains('on')||$('pop').classList.contains('on');
  if(on&&!deep){deep=1;history.pushState({sheet:1},'')}else if(!on&&deep){const n=deep;deep=0;ups.length=0;mine++;history.go(-n)}});['sheet','pop'].forEach(i=>mo.observe($(i),{attributes:true,attributeFilter:['class']}));
 subPage=back=>{if(!deep)return;ups.push(back);deep++;history.pushState({sheet:deep},'')};
 goUp=()=>{const f=ups.pop();deep--;mine++;history.back();f()};
 window.addEventListener('popstate',()=>{if(mine){mine--;return}if(deep>1&&busy){history.pushState({sheet:deep},'');return}if(deep>1){deep--;const f=ups.pop();if(f&&KEYS)f();return}if(deep){deep=0;popClose();close()}})})();
const done=()=>ups.length?goUp():close();
boot();

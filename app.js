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
const dayIn=(m,day)=>{const[y,k]=m.split('-').map(Number);return m+'-'+pad(Math.min(+day,new Date(y,k,0).getDate()))};
// Amounts are whole cents. Anything that is not a plain amount gives 0 (or null when a sign is allowed).
const cents=v=>{const m=/^(\d{1,9})?(?:[.,](\d{0,2}))?$/.exec(String(v||'').trim());return m?(+(m[1]||0))*100+ +((m[2]||'').padEnd(2,'0')):0};
const centsS=v=>{const s=String(v||'').trim().replace('−','-'),neg=s[0]==='-',b=neg?s.slice(1):s;if(!b)return neg?null:0;if(!/^(\d{1,9})?([.,]\d{0,2})?$/.test(b)||!/\d/.test(b))return null;return neg?-cents(b):cents(b)};
// The screens are built from text, so typed text must never be able to act as HTML.
const clean=s=>String(s==null?'':s).replace(/</g,'‹').replace(/>/g,'›').replace(/"/g,'”');
const okDate=d=>/^\d{4}-\d\d-\d\d$/.test(d||'');
const other=u=>u==='a'?'b':'a';
const ls={get(k){try{return localStorage.getItem('noz.'+k)||''}catch(e){return ''}},set(k,v){try{localStorage.setItem('noz.'+k,v)}catch(e){}}};

/* ---------- encryption: PBKDF2 (310,000 rounds) + AES-GCM. Do not change: old data would become unreadable. ---------- */
const ROUNDS=310000,te=new TextEncoder(),td=new TextDecoder();
const b64=u=>{let s='';for(let i=0;i<u.length;i+=8192)s+=String.fromCharCode.apply(null,u.subarray(i,i+8192));return btoa(s)};
const unb64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
async function makeKey(pass,salt){const k=await crypto.subtle.importKey('raw',te.encode(pass.normalize('NFKC')),'PBKDF2',false,['deriveKey']);
 return crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt:te.encode(salt),iterations:ROUNDS},k,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])}
const privSalt=()=>'noz|v1|private|'+ME,sharedSalt=()=>'noz|v1|shared|cwfqmdopuaefshunxupr';
const aad=(id,sh)=>te.encode('noz|'+id+'|'+(sh?'shared':'private'));
async function seal(id,sh,rec){const iv=crypto.getRandomValues(new Uint8Array(12));
 const c=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(id,sh)},sh?KEYS.shared:KEYS.priv,te.encode(JSON.stringify(rec)));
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
const kdb=()=>new Promise((ok,no)=>{const q=indexedDB.open('noz',1);q.onupgradeneeded=()=>q.result.createObjectStore('keys');q.onsuccess=()=>ok(q.result);q.onerror=()=>no(q.error)});
async function kv(mode,fn){const d=await kdb();try{return await new Promise((ok,no)=>{const t=d.transaction('keys',mode),q=fn(t.objectStore('keys'));t.oncomplete=()=>ok(q.result);t.onerror=()=>no(t.error)})}finally{d.close()}}
const keysSave=()=>kv('readwrite',s=>s.put(KEYS,ME)),keysLoad=()=>kv('readonly',s=>s.get(ME)).catch(()=>null),keysForget=()=>kv('readwrite',s=>s.clear()).catch(()=>{});

/* ---------- database ---------- */
function nice(e){const m=String(e&&e.message||e||'');
 if(/fetch|network|load failed/i.test(m)||navigator.onLine===false)return 'No connection to the server. Check your internet and try again.';
 if(e&&(e.code==='PGRST301'||/jwt/i.test(m)))return 'Your sign-in has expired. Please sign in again.';
 if(e&&e.code==='42501')return 'The server refused this. This email may not be on the allowed list.';
 return m||'Something went wrong.'}
async function fetchRows(){const out=[];let last=null; // pages, so there is no 1,000 row limit
 for(;;){let q=sb.from('items').select('id,owner,shared,blob,created_at').order('id').limit(1000);if(last)q=q.gt('id',last);
  const{data,error}=await q;if(error)throw error;if(!data.length)return out;out.push(...data);last=data[data.length-1].id}}
let changes=0;
async function reload(){for(let i=0;i<3;i++){const c=changes,raw=await fetchRows();if(c!==changes&&i<2)continue;return openRows(raw)}}
async function openRows(raw){const got=await Promise.all(raw.map(r=>unseal(r).then(rec=>({...r,blob:null,rec}),()=>null)));
 ROWS.clear();got.forEach(r=>r&&ROWS.set(r.id,r));BAD=got.filter(r=>!r).length;rebuild()}
// Saves first, then updates the screen, so what you see is really stored.
async function commit(ups,dels,insertOnly){changes++;
 if(ups.length){const rows=await Promise.all(ups.map(async u=>({id:u.id,owner:ROWS.has(u.id)?ROWS.get(u.id).owner:ME,shared:!!u.shared,blob:await seal(u.id,!!u.shared,u.rec)})));
  const t=sb.from('items'),{data,error}=await(insertOnly?t.insert(rows):t.upsert(rows)).select('id,owner,shared,created_at');if(error)throw error;
  data.forEach(d=>ROWS.set(d.id,{...d,rec:ups.find(u=>u.id===d.id).rec}))}
 if(dels&&dels.length){const{error}=await sb.from('items').delete().in('id',dels);if(error){rebuild();throw error}dels.forEach(i=>ROWS.delete(i))}
 changes++;rebuild()}
async function act(fn){if(busy)return;busy=true;document.body.classList.add('busy');
 try{await fn()}catch(e){console.error(e);toast('Not saved. '+nice(e),4500)}finally{busy=false;document.body.classList.remove('busy')}}
let evq=Promise.resolve();
function onChange(p){changes++;evq=evq.then(async()=>{if(!KEYS)return;
  if(p.eventType==='DELETE')ROWS.delete(p.old.id);
  else{const r=p.new;try{ROWS.set(r.id,{...r,blob:null,rec:await unseal(r)})}catch(e){if(!ROWS.has(r.id))BAD++}}
  rebuild();refresh()}).catch(e=>console.error(e))}
async function refresh(){if(!KEYS)return;const q=document.activeElement&&document.activeElement.id==='q',m=$('main'),y=m.scrollTop,p=q?$('q').selectionStart:0;render();m.scrollTop=y;if(q){$('q').focus();try{$('q').setSelectionRange(p,p)}catch(e){}}}
async function resync(){if(!KEYS||busy)return;const n=today();if(n!==TODAY){if(st.hm===TODAY.slice(0,7))st.hm=n.slice(0,7);TODAY=n}
 try{await reload();refresh()}catch(e){toast(nice(e),3500)}}
function live(token){if(chan)sb.removeChannel(chan);if(token)sb.realtime.setAuth(token);let first=true;
 chan=sb.channel('items-live').on('postgres_changes',{event:'*',schema:'public',table:'items'},onChange).subscribe(s=>{if(s==='SUBSCRIBED'){if(!first)resync();first=false}})}

/* ---------- records -> what the screens use. In the app 'a' is always me and 'b' my partner.
   Shared records say who wrote them (by), so the other phone swaps a and b when reading. ---------- */
const CAT={};
const BASE={home:['Home','🏠','#4F5FE8','exp'],food:['Food','🛒','#E8873A','exp'],eating:['Eating out','🍽️','#D4574B','exp'],transport:['Transport','🚌','#2E9E78','exp'],fun:['Fun','🎉','#C250A5','exp'],bills:['Bills','💡','#7A8594','exp'],health:['Health','💊','#2E9BC9','exp'],shopping:['Shopping','🛍️','#8A5CD6','exp'],travel:['Travel','✈️','#D9A62E','exp'],gifts:['Gifts','🎁','#5F9E3A','exp'],pets:['Pets','🐾','#E8873A','exp'],other:['Other','📦','#7A8594','exp'],salary:['Salary','💼','#2E9E78','inc'],rent:['Rent','🏠','#4F5FE8','exp','home'],electricity:['Electricity','💡','#D9A62E','exp','home'],water:['Water','💧','#2E9BC9','exp','home'],internet:['Internet','📶','#8A5CD6','exp','home'],freelance:['Freelance','💻','#4F5FE8','inc'],giftin:['Gifts received','🎁','#C250A5','inc'],otherinc:['Other income','💰','#7A8594','inc']};
let U={a:'Me',b:'Partner'},ACC=[],T=[],R=[],EV=[],LINK={},TODAY=today();
function rebuild(){const all=[...ROWS.values()].sort((x,y)=>String(x.created_at).localeCompare(String(y.created_at))||x.id.localeCompare(y.id)),of=t=>all.filter(r=>r.rec&&r.rec.type===t);
 const pp=of('people').pop();st.pc={};U={a:myName||'Me',b:'Partner'};
 if(pp){const mine=pp.rec.by===ME;['a','b'].forEach(k=>{const p=pp.rec[mine?k:other(k)]||{};if(p.n)U[k]=clean(p.n);if(/^#[0-9a-f]{6}$/i.test(p.c||''))st.pc[k]=p.c})}
 ['a','b'].forEach(k=>st.pc[k]?document.documentElement.style.setProperty('--'+k,st.pc[k]):document.documentElement.style.removeProperty('--'+k));
 Object.keys(CAT).forEach(k=>delete CAT[k]);Object.keys(BASE).forEach(k=>CAT[k]=BASE[k].slice());const moved={};
 of('cat').forEach(({rec:c})=>{if(!/^\w+$/.test(c.key))return;if(c.gone){delete CAT[c.key];moved[c.key]=c.to}else CAT[c.key]=[clean(c.n),clean(c.i),/^#[0-9a-f]{6}$/i.test(c.c)?c.c:'#7A8594',c.k==='inc'?'inc':'exp',c.p||undefined]});
 Object.keys(CAT).forEach(k=>{const p=CAT[k][4];if(p&&(!CAT[p]||CAT[p][4]))CAT[k][4]=undefined});
 const catOf=(k,kind)=>{for(let i=0;i<9&&!CAT[k]&&moved[k];i++)k=moved[k];return CAT[k]?k:kind==='inc'?'otherinc':'other'};
 ACC=of('acc').map(r=>({id:r.id,o:'a',n:clean(r.rec.n),open:r.rec.open|0,ty:clean(r.rec.ty),gt:r.rec.gt||'none',ga:r.rec.ga|0}));
 const has=id=>ACC.some(a=>a.id===id)?id:null;
 LINK={};of('link').forEach(r=>{LINK[r.rec.tx]=has(r.rec.acct)});
 T=of('tx').filter(r=>okDate(r.rec.d)&&Number.isInteger(r.rec.amt)).map(r=>{const c=r.rec,mine=c.by===ME,p=u=>mine?u:other(u),o={id:r.id,at:String(r.created_at),kind:c.kind,t:clean(c.t),amt:c.amt,d:c.d};
  if(c.kind==='pay'){o.from=p(c.from);o.to=other(o.from);o.note=clean(c.note);o.t='Payment to '+U[o.to];o.acct=LINK[r.id]||undefined}
  else if(c.kind==='tr'){o.from=c.from;o.to=c.to}
  else{o.cat=catOf(c.cat,c.kind);if(r.shared){o.shared=1;o.paid=p(c.paid);o.split=mine?{a:c.split.a,b:c.split.b}:{a:c.split.b,b:c.split.a};o.fund={a:LINK[r.id]||null,b:null}}else o.acct=has(c.acct)}
  return o});
 R=of('rec').map(r=>{const c=r.rec,mine=c.by===ME;return{id:r.id,t:clean(c.t),cat:catOf(c.cat,c.kind),kind:c.kind,amt:c.amt,day:c.day,last:c.last,shared:r.shared?1:0,paid:r.shared?(mine?c.paid:other(c.paid)):'a',r:r.shared&&!mine?1-c.r:c.r,acct:r.shared?LINK[r.id]||null:has(c.acct)}});
 EV=of('ev').filter(r=>okDate(r.rec.d)).map(r=>{const c=r.rec;return{id:r.id,t:clean(c.t),d:c.d,time:clean(c.time),end:clean(c.end),note:clean(c.note),rep:REP[c.rep]?c.rep:'none',until:okDate(c.until)?c.until:'',sh:r.shared?1:0,o:c.by===ME?'a':'b'}})}
let myName='';
const uuid=()=>crypto.randomUUID();
// My own account for a shared entry is a separate private record: my partner's phone never receives it.
async function linkOps(tx,acct){const id=await linkId(tx);if(acct)return{ups:[{id,shared:false,rec:{type:'link',tx,acct}}],dels:[]};return{ups:[],dels:ROWS.has(id)?[id]:[]}}
async function savePeople(ch){const p={a:{n:U.a,c:st.pc.a||''},b:{n:U.b,c:st.pc.b||''}};Object.keys(ch).forEach(k=>Object.assign(p[k],ch[k]));
 await commit([{id:await fixedId('people'),shared:true,rec:{type:'people',by:ME,a:p.a,b:p.b}}])}
async function saveCat(key,o){await commit([{id:await fixedId('cat|'+key),shared:true,rec:{type:'cat',key,...o}}])}

/* ---------- sign in and unlock ---------- */
function gate(h){$('app').hidden=true;$('fab').hidden=true;$('gate').hidden=false;$('gate').innerHTML=`<div class="brand" style="justify-content:center;margin:0 0 26px">${logo(44,11)}<b style="font-size:28px">NOZ</b></div>${h}`}
const gmsg=(t,ok)=>{const e=$('gmsg');if(e){e.textContent=t;e.className='gmsg'+(ok?' mute':' neg')}};
function gLogin(msg){gate(`<form id="f-login" class="card gf"><h2>Sign in</h2><label>Email<input id="g-em" type="email" autocomplete="username" autocapitalize="none" required></label><label>Password<input id="g-pw" type="password" autocomplete="current-password" required></label><p id="gmsg" class="gmsg neg" role="alert"></p><button class="save">Sign in</button></form>`);if(msg)gmsg(msg)}
function gWait(t){gate(`<p class="mute" style="text-align:center">${t}</p>`)}
function gRetry(t){gate(`<div class="card gf"><p id="gmsg" class="gmsg neg" role="alert"></p><button class="save" id="g-retry">Try again</button><button class="del" id="g-out">Sign out</button></div>`);gmsg(t)}
let need=null;
function gUnlock(priv,shared,raw,msg,sp){need={priv,shared,raw,sp};
 const f=(id,t,isNew,h)=>`<label>${isNew?'Create your ':''}${isNew?t.toLowerCase():t}<input id="${id}" type="password" autocomplete="off" required></label>${isNew?`<label>Repeat it<input id="${id}2" type="password" autocomplete="off" required></label>`:''}<p class="sm mute">${h}</p>`;
 gate(`<form id="f-unlock" class="card gf" autocomplete="off"><h2>${priv?'Unlock':'Set your passphrases'}</h2>
 ${f('g-pp','Private passphrase',!priv,'Only for you. Protects your own accounts and entries.')}
 ${sp?'':f('g-ps','Shared passphrase',!shared,(shared?'The one you and your partner both use.':'You and your partner both type this same one. Agree on it together.')+' You only type it this once. After that your private one unlocks it.')}
 ${priv&&shared?'':'<p class="sm"><b>Write them down somewhere safe.</b> NOZ never sends them in readable form, and nobody can recover them. If you lose your private one, your private data is gone.</p>'}
 <label class="ckl"><input id="g-show" type="checkbox"> Show what I type</label>
 <label class="ckl"><input id="g-keep" type="checkbox"> Stay unlocked on this phone</label>
 <p class="sm mute" style="margin-top:-6px">If you tick this, anyone who can open your phone can open NOZ.</p>
 <p id="gmsg" class="gmsg neg" role="alert"></p><button class="save">${priv&&shared?'Unlock':'Save and open'}</button><button type="button" class="del" id="g-out">Sign out</button></form>`);if(msg)gmsg(msg)}
async function opens(rows,key){for(const r of rows){try{await unseal(r,key);return true}catch(e){}}return false}
async function afterLogin(){gWait('Opening…');const{data:{session}}=await sb.auth.getSession();if(!session)return gLogin();
 try{ME=session.user.id;myName=clean((session.user.email||'').split('@')[0]);myName=myName.charAt(0).toUpperCase()+myName.slice(1);
  const m=await sb.rpc('is_member');if(m.error)throw m.error;
  if(!m.data){await sb.auth.signOut();return gLogin('This email is not on the allowed list for NOZ.')}
  const raw=await fetchRows(),pr=raw.filter(r=>!r.shared),sh=raw.filter(r=>r.shared),saved=await keysLoad();
  if(saved&&pr.length&&sh.length&&await opens(pr,saved.priv)&&await opens(sh,saved.shared)){KEYS=saved;return enter(raw)}
  const sid=await spId();gUnlock(pr.length>0,sh.length>0,raw,'',pr.some(r=>r.id===sid))}
 catch(e){console.error(e);gRetry(nice(e))}}
async function doUnlock(){const pp=$('g-pp').value,n=need;let ps=n.sp?null:$('g-ps').value;const keep=$('g-keep').checked;
 for(const[isNew,v,id,nm]of[[!n.priv,pp,'g-pp','private'],[!n.shared&&!n.sp,ps,'g-ps','shared']])if(isNew){
  if(v.length<12)return gmsg(`Make the ${nm} passphrase at least 12 characters. A few random words work well.`);
  if(v!==$(id+'2').value)return gmsg(`The two ${nm} passphrases are not the same.`)}
 if(pp===ps)return gmsg('Use two different passphrases.');
 gmsg('Unlocking, this takes a few seconds…',1);const a=await makeKey(pp,privSalt());
 if(n.priv&&!await opens(n.raw.filter(r=>!r.shared),a))return gmsg('That private passphrase is not right.');
 if(n.sp){const sid=await spId();try{ps=(await unseal(n.raw.find(r=>r.id===sid),a)).p}catch(e){}}
 const again=()=>gUnlock(n.priv,n.shared,n.raw,'Please type the shared passphrase once more.');
 if(!ps)return again();
 const b=await makeKey(ps,sharedSalt());
 if(n.shared&&!await opens(n.raw.filter(r=>r.shared),b))return n.sp?again():gmsg('That shared passphrase is not right.');
 KEYS={priv:a,shared:b};
 try{if(!n.priv)await commit([{id:await fixedId('check|'+ME),shared:false,rec:{type:'check'}}],[],true);
  if(!n.shared)await commit([{id:await fixedId('check|shared'),shared:true,rec:{type:'check'}}],[],true);
  if(!n.sp)await commit([{id:await spId(),shared:false,rec:{type:'sharedpass',p:ps}}])}
 catch(e){KEYS=null;if(e.code!=='23505')throw e;const raw=await fetchRows();return gUnlock(raw.some(r=>!r.shared),raw.some(r=>r.shared),raw,'Your partner has just created the shared passphrase. Type that one.')}
 if(keep)await keysSave().catch(()=>{});else await keysForget();
 await enter(null)}
async function enter(raw){if(raw)await openRows(raw);else await reload();need=null;$('gate').innerHTML='';$('gate').hidden=true;$('app').hidden=false;$('fab').hidden=false;st.tab='home';render();
 const{data:{session}}=await sb.auth.getSession();live(session&&session.access_token)}
function wipe(){KEYS=null;ROWS.clear();T=[];ACC=[];R=[];EV=[];LINK={};st.space='me';st.q='';if(chan){sb.removeChannel(chan);chan=null}$('main').innerHTML='';$('sheet').innerHTML='';close()}
function showSp(b){const r=[...ROWS.values()].find(x=>x.rec.type==='sharedpass'),t=$('sp-t');
 if(b.textContent==='Hide'){openSettings();return}
 if(!r){t.textContent='Not stored on this login yet. Lock NOZ and unlock it again to store it.';b.remove();return}
 t.textContent=r.rec.p;t.className='';t.style.cssText='font-weight:600;overflow-wrap:anywhere;user-select:text';b.textContent='Hide'}
async function lock(){await keysForget();wipe();await afterLogin()}
async function signOut(){await keysForget();wipe();await sb.auth.signOut({scope:'local'});ME=null;gLogin()}
let gbusy=false;
document.addEventListener('submit',async e=>{e.preventDefault();if(gbusy)return;gbusy=true;const b=e.target.querySelector('.save');b.disabled=true;
 try{if(e.target.id==='f-login'){gmsg('Signing in…',1);const{error}=await sb.auth.signInWithPassword({email:$('g-em').value.trim().toLowerCase(),password:$('g-pw').value});
   if(error)gmsg(error.code==='invalid_credentials'||/invalid login/i.test(error.message)?'Wrong email or password.':nice(error));else await afterLogin()}
  else if(e.target.id==='f-unlock')await doUnlock()}
 catch(x){console.error(x);gmsg(nice(x))}finally{gbusy=false;b.disabled=false}});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')resync()});
window.addEventListener('online',resync);
function boot(){if(!window.supabase||!window.crypto||!crypto.subtle){gate('<p class="gmsg neg">NOZ could not start. Open it from its https:// address in Chrome and reload.</p>');return}
 sb=supabase.createClient(SB_URL,SB_KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}});
 sb.auth.onAuthStateChange(ev=>{if(ev==='SIGNED_OUT'&&KEYS)setTimeout(()=>{keysForget();wipe();gLogin('You were signed out. Please sign in again.')},0)});
 afterLogin().catch(e=>gRetry(nice(e)))}

/* ---------- screens ---------- */
let st={q:'',wp:null,ty:'all',df:'',du:'',rp:0,hm:TODAY.slice(0,7),hb:ls.get('hb'),lastAcct:ls.get('last'),gr:6,gc:null,gs:null,cs:1,af:'all',cf:[],cfs:[],fo:0,pc:{},cal:{m:TODAY.slice(0,7),d:TODAY},sm:'eq',pv:'',inc:{a:1,b:1},tab:'home',space:'me',kind:'exp',cat:'food',shared:0,amt:'',acct:'',paid:'a'};
const eur=c=>'€'+(Math.abs(c)/100).toLocaleString('en',{minimumFractionDigits:2,maximumFractionDigits:2});
const sum=a=>a.reduce((x,y)=>x+y,0);
const eurS=c=>(c<0?'−':'')+eur(c);
const bal=id=>{const ac=ACC.find(a=>a.id===id);if(!ac)return 0;let v=ac.open;
 T.forEach(t=>{if(t.kind==='pay'){if(t.acct===id)v+=t.to==='a'?t.amt:-t.amt;return}if(t.kind==='tr'){if(t.from===id)v-=t.amt;if(t.to===id)v+=t.amt}if(t.acct===id)v+=t.kind==='inc'?t.amt:-t.amt;if(t.shared&&t.kind==='exp'&&t.fund[t.paid]===id)v-=t.amt});return v};
// what a person's space "sees": their direct items + their share of shared items
function items(u){const out=[];T.forEach(t=>{
 if(t.kind==='pay'){out.push({...t,my:t.amt,tag:1})}
 else if(t.kind==='tr'){if(u==='a')out.push({...t,my:t.amt})}
 else if(t.shared){out.push({...t,my:t.split[u],kind:t.kind,tag:1})}
 else if(u==='a')out.push({...t,my:t.amt})});return out}
function view(sp){ // returns list for a space; partner space hides private items
 if(sp==='together')return T.filter(t=>t.shared||t.kind==='pay').map(t=>({...t,my:t.amt}));
 const u=sp==='me'?'a':'b';let l=items(u);if(sp==='partner')l=l.filter(t=>t.tag);return l}
const month=l=>l.filter(t=>t.d.startsWith(st.hm));
const mName=()=>new Date(st.hm+'-01T12:00').toLocaleDateString('en',{month:'long',year:'numeric'});
const monthNav=()=>`<div class="hrow"><button class="filt" data-hm="-1" aria-label="Previous month">‹</button><b class="num" style="font-size:20px">${mName()}</b><button class="filt" data-hm="1" aria-label="Next month">›</button></div>`;
const due=()=>R.filter(r=>addM(r.last,1)<=TODAY.slice(0,7));
const spentIn=(id,m)=>sum(T.filter(t=>t.kind==='exp'&&t.d.startsWith(m)).map(t=>t.shared?['a','b'].reduce((x,u)=>x+(t.fund[u]===id?t.split[u]:0),0):t.acct===id?t.amt:0));
function prog(a){if(!a||!a.gt||a.gt==='none'||!a.ga)return null;
 if(a.gt==='goal'){const b=Math.max(bal(a.id),0);return{pct:Math.min(b/a.ga,1),l:'Savings goal',t:eur(b)+' of '+eur(a.ga),s:b>=a.ga?'Goal reached':eur(a.ga-b)+' to go',c:'var(--brand)'}}
 const v=spentIn(a.id,TODAY.slice(0,7)),o=v>a.ga;return{pct:Math.min(v/a.ga,1),l:'Budget this month',t:eur(v)+' of '+eur(a.ga),s:o?eur(v-a.ga)+' over budget':eur(a.ga-v)+' left',c:o?'#D4574B':'var(--brand)'}}
const progBar=a=>{const p=prog(a);return p?`<div class="prog"><div class="ph"><span>${p.l}</span><span>${p.t}</span></div><div class="pt"><i style="width:${p.pct*100}%;background:${p.c}"></i></div><div class="sm mute">${p.s}</div></div>`:''};
const net=()=>{let n=0;T.filter(t=>t.shared&&t.kind==='exp').forEach(t=>{n+=(t.paid==='a'?t.amt:0)-t.split.a});T.filter(t=>t.kind==='pay').forEach(t=>{n+=t.from==='a'?t.amt:-t.amt});return n};
const fmtD=d=>{const x=new Date(d+'T12:00');return x.toLocaleDateString('en',{month:'short',day:'numeric'})};

function switcher(){const o=[['me',U.a,'one'],['partner',U.b,'two'],['together','Together','']];
 return `<div class="sw" role="tablist">${o.map(([k,n,c])=>`<button class="${st.space===k?'on':''}" data-sp="${k}"><span class="dots ${c}"><i></i><i></i></span>${n}</button>`).join('')}</div>`}
function lockNote(){return st.space==='partner'?`<div class="lock">🔒 <span class="sm">You only see ${U.b}’s part of shared expenses here. Private accounts stay private.</span></div>`:''}

function chartCard(sp){const cc=st.gc,gs=st.gs,sub=cc?kids(cc):[],ex=view(sp).filter(t=>t.kind==='exp');
 const by={};ex.filter(t=>(!cc||topOf(t.cat)===cc)&&(!gs||t.cat===gs)).forEach(t=>{const k=t.d.slice(0,7);by[k]=(by[k]||0)+t.my});
 const cur=TODAY.slice(0,7);let [y,m]=cur.split('-').map(Number),ms=[];for(let i=0;i<st.gr;i++){ms.unshift(y+'-'+String(m).padStart(2,'0'));m--;if(m<1){m=12;y--}}const vals=ms.map(k=>by[k]||0),mx=Math.max(...vals,1),mag=10**Math.floor(Math.log10(mx)),top=[1,1.5,2,3,4,5,6,8,10].find(f=>f*mag>=mx)*mag;
 const W=340,H=190,L=42,Rt=8,T=14,B=26,pw=W-L-Rt,ph=H-T-B,sl=pw/ms.length,bw=Math.min(40,sl*.6),color=cc?col(gs||cc):'var(--brand)';
 const fk=v=>'€'+(v>=100000?(v/100000).toFixed(1).replace('.0','')+'k':Math.round(v/100));
 let svg=[0,.5,1].map(f=>{const yy=T+ph-ph*f;return `<line x1="${L}" x2="${W-Rt}" y1="${yy}" y2="${yy}" style="stroke:var(--line)"/><text x="${L-6}" y="${yy+4}" text-anchor="end" font-size="10" style="fill:var(--mute)">${fk(top*f)}</text>`}).join('');
 ms.forEach((k,i)=>{const v=vals[i],h=v/top*ph,x=L+sl*i+(sl-bw)/2,lab=new Date(k+'-01T12:00').toLocaleDateString('en',{month:'short'});
  svg+=`<rect x="${x}" y="${T+ph-h}" width="${bw}" height="${h}" rx="5" style="fill:${color}"/>${ms.length<=8&&v?`<text x="${x+bw/2}" y="${T+ph-h-4}" text-anchor="middle" font-size="10" style="fill:var(--ink)">${fk(v)}</text>`:''}<text x="${x+bw/2}" y="${H-8}" text-anchor="middle" font-size="${ms.length>8?9:11}" style="fill:var(--mute)">${lab}</text>`});
 const row=h=>`<div class="atabs" style="margin:0 -16px 10px;padding:0 16px">${h}</div>`;
 const ks=Object.keys(CAT).filter(k=>!CAT[k][4]&&CAT[k][3]==='exp');
 return `<div class="sec">Spending by month</div><div class="card"><div class="seg" style="margin-bottom:10px"><button data-gr="6" class="${st.gr===6?'on':''}">6 months</button><button data-gr="12" class="${st.gr===12?'on':''}">12 months</button></div>${row(`<button class="chip ${!cc?'on':''}" data-gc="all">All</button>${ks.map(k=>`<button class="chip ${cc===k?'on':''}" data-gc="${k}">${CAT[k][1]} ${CAT[k][0]}</button>`).join('')}`)}
 ${sub.length?row(`<button class="chip ${!gs?'on':''}" data-gs="all">All ${CAT[cc][0]}</button>${sub.map(k=>`<button class="chip ${gs===k?'on':''}" data-gs="${k}">${CAT[k][1]} ${CAT[k][0]}</button>`).join('')}`):''}
 <svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Money spent per month">${svg}</svg></div>`}
function home(){const sp=st.space,l=month(view(sp));
 const inc=sum(l.filter(t=>t.kind==='inc').map(t=>t.my)),exp=sum(l.filter(t=>t.kind==='exp').map(t=>t.my));
 let head,lbl;
 if(sp==='me'){const mine=ACC.filter(a=>a.o==='a'),h=mine.find(a=>a.id===st.hb);head=h?bal(h.id):sum(mine.map(a=>bal(a.id)));lbl=`<select id="hb" aria-label="Balance shown on Home" style="font:inherit;font-weight:600;color:inherit;background:var(--line);border:0;border-radius:99px;padding:6px 10px"><option value="">Total balance</option>${mine.map(a=>`<option value="${a.id}" ${st.hb===a.id?'selected':''}>${a.n}</option>`).join('')}</select>`}
 else if(sp==='partner'){head=exp;lbl=U.b+'’s share of shared spending'}
 else{head=exp;lbl='Spent together in '+mName()}
 const dr=st.drill&&CAT[st.drill]?st.drill:null;const by={};l.filter(t=>t.kind==='exp'&&(!dr||topOf(t.cat)===dr)).forEach(t=>{const k=dr?t.cat:topOf(t.cat);by[k]=(by[k]||0)+t.my});
 const cats=Object.entries(by).sort((a,b)=>b[1]-a[1]),tot=sum(cats.map(c=>c[1]))||1;
 let acc=0;const grad=cats.map(([k,v])=>{const s=acc/tot*100;acc+=v;return `${col(k)} ${s}% ${acc/tot*100}%`}).join(',')||'var(--line) 0 100%';
 let extra='';
 if(sp==='together'){const n=net();
  extra=`<div class="card owed"><div><div class="sm" style="opacity:.7">${n===0?'All settled':(n>0?U.b+' owes '+U.a:U.a+' owes '+U.b)}</div><div class="num">${eur(n)}</div></div><button id="settle">${n?'Settle up':'Send money'}</button></div>`}
 if(BAD)extra+=`<p class="sm neg" style="margin:0 0 10px">${BAD} entries could not be unlocked with your passphrases.</p>`;
 if(sp==='me'&&!ACC.length)extra+='<button class="addacc" data-addacc="1" style="margin:0 0 4px">+ Add your first account</button>';
 if(due().length)extra+=`<button class="addacc" data-more="Recurring" style="margin:0 0 4px">${due().length} recurring to confirm ›</button>`;
 const ac=ACC.filter(a=>sp==='me'?a.o==='a':0);
 return `<div class="brand">${logo(30,8)}<b>NOZ</b></div>${switcher()}${lockNote()}<div class="hero"><div class="lbl">${lbl}</div><div class="num${head<0?' neg':''}">${eurS(head)}</div>${sp==='me'?progBar(ACC.find(a=>a.id===st.hb)):''}</div>
 ${dr?`<div class="sec"><button class="mute" data-dr="" style="margin-right:10px">‹ All</button>${CAT[dr][1]} ${CAT[dr][0]}</div>`:''}
 ${monthNav()}<div class="card donut" style="margin-bottom:12px">${chartBlock(by,dr)}</div>
 ${sp==='me'?`<div class="flow"><div><span class="mute sm">Income</span><b class="pos">${eur(inc)}</b></div><div><span class="mute sm">Spent</span><b>${eur(exp)}</b></div></div>`:'<div style="height:14px"></div>'}
 ${extra}
 ${chartCard(sp)}${sp==='me'?balChart():''}`}

const nmA=id=>(ACC.find(a=>a.id===id)||{n:'No account'}).n;
const onAcc=(t,id)=>t.acct===id||(t.fund&&(t.fund.a===id||t.fund.b===id))||t.from===id||t.to===id;
function txRow(t){const tr=t.kind==='tr'||t.kind==='pay',pay=t.kind==='pay',sign=t.kind==='inc'?'+':'−',sh=t.shared&&st.space!=='together';
 return `<button class="row" data-edtx="${t.id}" aria-label="Edit ${t.t}"><div class="ic" style="background:${tr?'var(--mute)':col(t.cat)}">${tr?'⇄':CAT[t.cat][1]}</div>
 <div class="t"><b>${t.t}${sh?'<span class="tag">shared</span>':''}</b><span class="sm mute">${pay?U[t.from]+' paid '+U[t.to]+(t.note?', '+t.note:''):tr?nmA(t.from)+' to '+nmA(t.to):t.shared?'Paid by '+U[t.paid]+(t.paid==='a'&&!t.fund.a?', no account picked':''):nmA(t.acct)}</span></div>
 <div class="amt ${t.kind==='inc'?'pos':''}">${tr?'':sign}${eur(t.my)}${sh?`<small>of ${eur(t.amt)}</small>`:''}</div></button>`}
function txs(){st.cf=st.cf.filter(k=>CAT[k]&&!CAT[k][4]);st.cfs=st.cfs.filter(k=>CAT[k]&&st.cf.includes(topOf(k)));
 const sp=st.space,accs=sp==='me'?ACC.filter(a=>a.o==='a'):[],cf=st.cf;
 if(st.af!=='all'&&!accs.some(a=>a.id===st.af))st.af='all';
 let l=view(sp).slice().sort((a,b)=>b.d.localeCompare(a.d)||b.at.localeCompare(a.at));
 if(st.af!=='all')l=l.filter(t=>t.shared?t.fund[t.paid]===st.af:onAcc(t,st.af));
 if(st.wp)l=l.filter(t=>t.shared&&t.paid===st.wp);
 if(st.ty!=='all')l=l.filter(t=>t.kind===st.ty);
 if(st.df)l=l.filter(t=>t.d>=st.df);if(st.du)l=l.filter(t=>t.d<=st.du);
 const qq=st.q.trim().toLowerCase();if(qq)l=l.filter(t=>t.t.toLowerCase().includes(qq)||(t.cat&&CAT[t.cat][0].toLowerCase().includes(qq))||String(t.amt/100).includes(qq.replace(',','.')));
 const on=!!(st.cf.length||st.wp||st.ty!=='all'||st.df||st.du),tsum=k=>eur(sum(l.filter(t=>t.kind===k).map(t=>t.my)));
 const totals=on||qq?`<div class="card" style="padding:12px 16px"><b>${l.length} result${l.length===1?'':'s'}</b><div class="sm">Spent ${tsum('exp')}, income ${tsum('inc')}</div>${on?'<button data-cfx="1" class="sm" style="color:var(--brand);font-weight:600">Clear filters</button>':''}</div>`:'';
 if(cf.length)l=l.filter(t=>{if(!t.cat)return false;const top=topOf(t.cat),p=st.cfs.filter(x=>topOf(x)===top);return cf.includes(top)&&(!p.length||p.includes(t.cat))});
 const tabs=accs.length?`<div class="atabs"><button class="chip ${st.af==='all'?'on':''}" data-af="all">All</button>${accs.map(a=>`<button class="chip ${st.af===a.id?'on':''}" data-af="${a.id}">${a.n}</button>`).join('')}</div>`:'';
 const ks=Object.keys(CAT).filter(k=>!CAT[k][4]);
 const panel=st.fo?`<div class="card" style="margin-bottom:12px"><div class="seg">${[['all','All'],['exp','Expenses'],['inc','Income']].map(([k,n])=>`<button data-ty="${k}" class="${st.ty===k?'on':''}">${n}</button>`).join('')}</div><div class="f"><span>From</span><input id="df" type="date" value="${st.df}"></div><div class="f"><span>To</span><input id="du" type="date" value="${st.du}"></div><div class="sm mute" style="margin:4px 0 8px">Who paid (shared)</div><div class="chips">${[['','Anyone'],['a',U.a],['b',U.b]].map(([k,n])=>`<button class="chip ${(st.wp||'')===k?'on':''}" data-wp="${k||'all'}">${n}</button>`).join('')}</div><div class="sm mute" style="margin-bottom:8px">Category</div><div class="chips" style="margin:0">${topCats(ks,cf,st.fm).map(k=>`<button class="chip ${cf.includes(k)?'on':''}" data-cf="${k}">${CAT[k][1]} ${CAT[k][0]}</button>`).join('')}<button class="chip" data-fm="1">${st.fm?'Less':'More'}</button></div>${cf.filter(k=>kids(k).length).map(k=>`<div class="sm mute" style="margin:12px 0 8px">Inside ${CAT[k][0]}</div><div class="chips" style="margin:0"><button class="chip ${st.cfs.some(x=>topOf(x)===k)?'':'on'}" data-cfa="${k}">All</button>${[k,...kids(k)].map(x=>`<button class="chip ${st.cfs.includes(x)?'on':''}" data-cfs="${x}">${x===k?'General':CAT[x][1]+' '+CAT[x][0]}</button>`).join('')}</div>`).join('')}</div>`:'';
 const note=cf.length?`<div class="sm mute" style="margin-bottom:8px">Filtered by ${cf.map(k=>CAT[k][0]).join(', ')} · <button data-cfx="1" style="color:var(--brand);font-weight:600">Clear</button></div>`:'';
 const tot=accs.length?(st.af==='all'?sum(accs.map(a=>bal(a.id))):bal(st.af)):null,ab=tot===null?'':`<div class="hero" style="margin:2px 0 14px"><div class="lbl">${st.af==='all'?'Total balance':nmA(st.af)}</div><div class="num${tot<0?' neg':''}">${eurS(tot)}</div></div>`;
 let d='',h='';l.forEach(t=>{if(t.d!==d){d=t.d;h+=`<div class="day">${fmtD(d)}</div>`}h+=txRow(t)});
 return switcher()+lockNote()+tabs+ab+progBar(ACC.find(a=>a.id===st.af))+`<input id="q" class="srch" type="search" placeholder="Search title, category or amount" value="${st.q.replace(/"/g,'&quot;')}" aria-label="Search transactions"><div class="hrow"><h2 style="font-size:24px">Transactions</h2><button class="filt ${cf.length?'on':''}" data-filt="1" aria-label="Filter by category" aria-expanded="${!!st.fo}"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 5h18l-7 8v6l-4-2v-4z"/></svg>${on?'<i></i>':''}</button></div>${panel}${totals}`+(h||`<p class="mute" style="margin-top:12px">${on||qq||st.af!=='all'?'Nothing matches here.':'Nothing here yet. Tap + to add your first transaction.'}</p>`)}
const REP={none:'Does not repeat',daily:'Daily',weekly:'Weekly',monthly:'Monthly',yearly:'Yearly'};
const occ=(e,d)=>{if(e.d===d)return true;const r=e.rep||'none';if(r==='none'||d<e.d||(e.until&&d>e.until))return false;const n=Math.round((Date.parse(d)-Date.parse(e.d))/864e5);
 return r==='daily'||(r==='weekly'&&n%7===0)||(r==='monthly'&&d.slice(8)===e.d.slice(8))||(r==='yearly'&&d.slice(5)===e.d.slice(5))};
const evFor=d=>EV.filter(e=>occ(e,d)).sort((a,b)=>(a.time||'').localeCompare(b.time||''));
const evRow=e=>{const meta=[e.rep!=='none'?'↻ '+REP[e.rep]:'',e.note||''].filter(Boolean).join(', ');
 return `<button class="evr" data-edev="${e.id}" aria-label="Edit ${e.t}"><span class="tm">${e.time?`<b>${e.time}</b>${e.end?`<small>to ${e.end}</small>`:''}`:`<b style="font-size:15px">All day</b>`}</span><i class="bar" style="background:var(--${e.o})"></i><span class="tt"><b>${e.t}<span class="tag">${U[e.o]}</span></b>${meta?`<span class="sm mute">${meta}</span>`:''}</span></button>`};
function addEv(){st.ev={id:null,t:'',d:st.cal.d,time:'',note:'',rep:'none',until:'',end:''};evSheet();showSheet()}
function evSheet(){const e=st.ev,q=x=>(x||'').replace(/"/g,'&quot;'),rp=e.rep!=='none',op=(o,v)=>Object.entries(o).map(([k,l])=>`<option value="${k}" ${v===k?'selected':''}>${l}</option>`).join('');$('sheet').innerHTML=`<h2 style="font-size:22px;margin-bottom:10px">${e.id?'Edit event':'New event'}</h2>
 <div class="f" style="border:0"><span>Title</span><input id="evt" maxlength="40" placeholder="e.g. Dinner with friends" value="${q(e.t)}"></div>
 <div class="f"><span>${rp?'Starts':'Date'}</span><input id="evd" type="date" value="${e.d}"></div>
 <div class="f"><span>Start time</span><input id="evh" type="time" value="${e.time}"></div>
 <div class="f"><span>End time</span><input id="evk" type="time" value="${e.end||''}"></div>
 <div class="f"><span>Repeat</span><select id="evr">${op(REP,e.rep)}</select></div>
 ${rp?`<div class="f"><span>Repeat until</span><input id="evu" type="date" value="${e.until}"></div><div class="sm mute" style="margin:-2px 0 4px">Leave empty to repeat forever. Changes apply to every repeat.</div>`:''}
 <div class="f"><span>Note</span><input id="evn" maxlength="60" placeholder="Optional" value="${q(e.note)}"></div>
 <div class="sm mute" style="margin-top:10px">You and ${U.b} both see every event.</div>
 <button class="save" id="evsave">${e.id?'Save changes':'Save event'}</button>${e.id?`<button class="del" data-evdel="${e.id}">${rp?'Delete all repeats':'Delete event'}</button>`:''}`}
function readEv(){const e=st.ev;e.t=$('evt').value;e.d=$('evd').value||e.d;e.time=$('evh').value;e.end=$('evk').value;e.note=$('evn').value;e.rep=$('evr').value;e.until=$('evu')?$('evu').value:e.until}
function dots(d){return[...new Set(evFor(d).map(e=>e.o))].sort().map(o=>`<i style="background:var(--${o})"></i>`).join('')}
function calMove(n){const[y,m]=st.cal.m.split('-').map(Number),x=new Date(y,m-1+n,1),k=x.getFullYear()+'-'+String(x.getMonth()+1).padStart(2,'0');
st.cal.m=k;st.cal.d=k===TODAY.slice(0,7)?TODAY:k+'-01';render()}
function cal(){const M=st.cal.m,[y,m]=M.split('-').map(Number),first=(new Date(y,m-1,1).getDay()+6)%7,n=new Date(y,m,0).getDate(),sp=st.space,sd=st.cal.d,
 title=new Date(y,m-1,1).toLocaleDateString('en',{month:'long',year:'numeric'});
 let g=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(x=>`<span>${x}</span>`).join('');for(let i=0;i<first;i++)g+='<span></span>';
 for(let i=1;i<=n;i++){const d=M+'-'+String(i).padStart(2,'0');g+=`<button class="${d===sd?'sel':''} ${d===TODAY?'td':''}" data-cd="${d}" aria-label="${fmtD(d)}">${i}<span class="cd">${dots(d)}</span></button>`}
 const rows=evFor(sd).map(evRow).join('');
 return `<h2 style="font-size:24px;margin-bottom:8px">Calendar</h2><div class="hrow"><button class="filt" data-cm="-1" aria-label="Previous month">‹</button><b class="num" style="font-size:20px">${title}</b><button class="filt" data-cm="1" aria-label="Next month">›</button></div>
 <div class="card" style="padding:10px"><div class="cal">${g}</div></div>
 <div class="hrow" style="margin-top:16px"><b class="num" style="font-size:18px">${new Date(sd+'T12:00').toLocaleDateString('en',{weekday:'long',month:'short',day:'numeric'})}</b><button class="chip" data-addev="1" style="font-weight:600;color:var(--brand);border-color:var(--brand)">+ Add event</button></div>
 ${rows||'<p class="mute">Nothing planned for this day.</p>'}`}
const logo=(s,r)=>`<svg class="logo" width="${s}" height="${s}" viewBox="0 0 64 64" role="img" aria-label="NOZ"><rect width="64" height="64" rx="${r}" fill="#2F4BE8"/><g fill="#fff" font-family="'Bricolage Grotesque',Figtree,sans-serif" font-weight="700" font-size="20" text-anchor="middle"><text x="16" y="39">N</text><text x="32" y="39">O</text><text transform="translate(48 0) scale(-1 1)" y="39">S</text></g></svg>`;
const PCOLS=['#3347E0','#E8873A','#2E9E78','#C250A5','#D4574B','#D9A62E','#2E9BC9','#8A5CD6'];
function setCol(k,c){act(async()=>{await savePeople({[k]:{c}});render();openSettings()})}
function pcard(k){const cur=(st.pc[k]||getComputedStyle(document.documentElement).getPropertyValue(k==='a'?'--a':'--b')).trim().toLowerCase();
 return `<div class="f" style="border:0;padding:6px 0"><span class="dots ${k==='a'?'one':'two'}" style="margin-right:12px"><i></i><i></i></span><input id="pn-${k}" value="${U[k]}" maxlength="14" aria-label="Name" style="text-align:left;font-weight:600;width:100%"></div>
 <div class="grid" style="margin:4px 0 12px">${PCOLS.map(c=>`<button class="pick ${cur===c.toLowerCase()?'on':''}" style="background:${c}" data-pcol="${k}|${c}" aria-label="Colour ${c}"></button>`).join('')}</div>`}

function accounts(){const sp=st.space;
 if(sp==='together')return switcher()+`<div class="hrow"><h2 style="font-size:24px">Accounts</h2><button class="mute" data-tab="more">‹ More</button></div><p class="mute">Together has no accounts of its own. Each of you links your own account to shared entries.</p>`;
 if(sp==='partner')return switcher()+lockNote()+`<p class="mute">${U.b}’s accounts are private.</p>`;
 const l=ACC.filter(a=>sp==='me'?a.o==='a':a.o==='s');
 return switcher()+`<div class="hrow"><h2 style="font-size:24px">Accounts</h2><button class="mute" data-tab="more">‹ More</button></div><div class="card">${l.length?'':'<p class="mute">No accounts yet. Add your bank, cash or savings to see your balance.</p>'}${l.map(a=>`<button class="acc" style="width:100%;text-align:left" data-edit="${a.id}" aria-label="Edit ${a.n}"><div><b>${a.n}</b><div class="sm mute">${a.ty?a.ty+', ':''}${a.o==='s'?'shared with '+U.b:'private'}</div></div><div class="num${bal(a.id)<0?' neg':''}" style="font-size:20px;font-weight:700">${eurS(bal(a.id))}</div></button>${progBar(a)}`).join('')}</div>
 <div style="display:flex;gap:10px"><button class="addacc" data-addacc="1">+ Add account</button>${sp==='me'?'<button class="addacc" data-tr="1">Transfer</button>':''}</div>`}

function openRec(){const m=TODAY.slice(0,7);$('sheet').innerHTML=`<h2 style="font-size:22px">Recurring</h2><p class="sm mute" style="margin:4px 0 12px">Check the amount, then confirm. Nothing is added until you do.</p>${R.map(r=>`<div class="card" style="margin-bottom:10px"><b>${CAT[r.cat]?CAT[r.cat][1]:''} ${r.t}</b><div class="sm mute">Monthly on day ${+r.day}${r.shared?', paid by '+U[r.paid]:''}</div>${addM(r.last,1)<=m?`<div class="f"><span>Amount (€)</span><span><input id="ra${r.id}" inputmode="decimal" value="${(r.amt/100).toFixed(2)}"></span></div><button class="save" style="position:static" data-rok="${r.id}" data-rm="${addM(r.last,1)}">Confirm ${new Date(addM(r.last,1)+'-01T12:00').toLocaleDateString('en',{month:'long'})}</button>`:'<div class="sm pos">Up to date</div>'}<button class="del" data-rstop="${r.id}">Stop repeating</button></div>`).join('')||'<p class="mute">Nothing repeats yet. Turn on “Repeats monthly” when adding a transaction.</p>'}`;showSheet()}
function more(){const r=[['Accounts','Balances and transfers'],['Settle up','Record a payment between you'],['Recurring','Rent, subscriptions and bills'],['Categories','Shared by both of you'],['Export to Excel','Download everything as a spreadsheet'],['Settings','Names, colours, lock and sign out']];
 return `<h2 style="font-size:24px;margin-bottom:8px">More</h2><div class="card">${r.map(x=>`<button class="acc" style="width:100%;text-align:left" data-more="${x[0]}"><span><b>${x[0]}</b><div class="sm mute">${x[1]}</div></span><span class="mute">›</span></button>`).join('')}</div>`}

function render(){const v={home,txs,cal,accounts,more}[st.tab]();$('main').innerHTML=v;$('fab').setAttribute('aria-label',st.tab==='cal'?'Add event':'Add transaction');
 const n=[['home','Home','◔'],['txs','Activity','≡'],['sp',''],['cal','Calendar','▦'],['more','More','⋯']];
 $('nav').innerHTML=n.map(([k,l,i])=>k==='sp'?'<span class="sp"></span>':`<button class="${st.tab===k||(k==='more'&&st.tab==='accounts')?'on':''}" data-tab="${k}"><span style="font-size:18px">${i}</span>${l}</button>`).join('')}

function topCats(keys,sel,all){if(all)return keys;const n=k=>T.filter(t=>t.cat&&CAT[t.cat]&&topOf(t.cat)===k).length,top=[...keys].sort((a,b)=>n(b)-n(a)).slice(0,4);return top.concat(sel.filter(k=>keys.includes(k)&&!top.includes(k)))}
function balChart(){const mine=ACC.filter(a=>a.o==='a'),all=T,ms=[...new Set(all.map(t=>t.d.slice(0,7)))].filter(m=>m<=TODAY.slice(0,7)).sort().slice(-12);
 const v=ms.map(m=>{T=all.filter(t=>t.d<=m+'-31');return sum(mine.map(a=>bal(a.id)))});T=all;if(!v.length)return '';
 const lo=Math.min(0,...v),hi=Math.max(1,...v)*1.15,x=i=>ms.length<2?170:30+i*280/(ms.length-1),y=n=>130-(n-lo)/(hi-lo)*110,p=v.map((n,i)=>x(i)+','+y(n)).join(' '),d=v[v.length-1]-v[0];
 return `<div class="sec">Money over time</div><div class="card"><div class="sm mute">All your accounts, at the end of each month (this month so far)</div><svg viewBox="0 0 340 160" width="100%" role="img" aria-label="Total balance by month"><line x1="10" x2="330" y1="${y(0)}" y2="${y(0)}" style="stroke:var(--line)"/><polyline points="${p}" fill="none" stroke-width="3" stroke-linejoin="round" style="stroke:var(--brand)"/>${v.map((n,i)=>`<circle cx="${x(i)}" cy="${y(n)}" r="4" style="fill:var(--brand)"/>${ms.length<7||i%2===(ms.length-1)%2?`<text x="${x(i)}" y="${y(n)-10}" text-anchor="middle" font-size="10" style="fill:var(--ink)">${n<0?'−':''}€${Math.round(Math.abs(n)/100).toLocaleString('en')}</text><text x="${x(i)}" y="152" text-anchor="middle" font-size="11" style="fill:var(--mute)">${new Date(ms[i]+'-01T12:00').toLocaleDateString('en',{month:'short'})}</text>`:''}`).join('')}</svg><div class="sm ${d<0?'neg':'pos'}">${d<0?'Down':'Up'} ${eur(d)} since ${new Date(ms[0]+'-01T12:00').toLocaleDateString('en',{month:'long'})}</div></div>`}
function sheet(){const _t=$('ttl'),_d=$('dt');if(_t)st.title=_t.value;if(_d&&_d.value)st.date=_d.value;const mine=ACC;if(!CAT[st.cat]||CAT[st.cat][3]!==st.kind)st.cat=Object.keys(CAT).find(k=>CAT[k][3]===st.kind);const A=cents(st.amt);
 const cats=Object.keys(CAT).filter(k=>CAT[k][3]===st.kind&&!CAT[k][4]);
 $('sheet').innerHTML=`${st.editId?'<h2 style="font-size:22px;margin-bottom:10px">Edit transaction</h2>':''}
 <div class="seg"><button data-k="exp" class="${st.kind==='exp'?'on':''}">Expense</button><button data-k="inc" class="${st.kind==='inc'?'on':''}">Income</button>${st.editId?'':'<button data-k="pay">Between us</button>'}</div>
 <div class="big"><span>€</span><input id="amt" inputmode="decimal" placeholder="0" value="${st.amt}" aria-label="Amount"></div>
 <div class="chips">${topCats(cats,[topOf(st.cat)],st.mc).map(k=>`<button class="chip ${topOf(st.cat)===k?'on':''}" data-c="${k}">${CAT[k][1]} ${CAT[k][0]}</button>`).join('')}${st.mc?'<button class="chip" data-newcat="1">+ New</button>':''}<button class="chip" data-mc="1">${st.mc?'Less':'More'}</button></div>
 ${kids(topOf(st.cat)).length?`<div class="sm mute" style="margin:-6px 0 8px">Inside ${CAT[topOf(st.cat)][0]}</div><div class="chips"><button class="chip ${st.cat===topOf(st.cat)?'on':''}" data-c="${topOf(st.cat)}">General</button>${kids(topOf(st.cat)).map(k=>`<button class="chip ${st.cat===k?'on':''}" data-c="${k}">${CAT[k][1]} ${CAT[k][0]}</button>`).join('')}<button class="chip" data-newcat="${topOf(st.cat)}">+ New</button></div>`:''}
 ${st.kind==='exp'?`<div class="seg"><button data-s="0" class="${!st.shared?'on':''}">Personal</button><button data-s="1" class="${st.shared?'on':''}">Shared with ${U.b}</button></div>`:''}
 <div class="f"><span>Description</span><input id="ttl" maxlength="40" placeholder="${CAT[st.cat][0]}" value="${(st.title||'').replace(/"/g,'&quot;')}"></div>
 <div class="f"><span>Date</span><input id="dt" type="date" value="${st.date}"></div>
 <div class="f"><span>${st.shared?(st.paid==='a'?'Paid from':'My share counts under'):'Account'}</span><select id="acct"><option value="">${st.shared?'Not picked':'No account'}</option>${mine.map(a=>`<option value="${a.id}" ${st.acct===a.id?'selected':''}>${a.n}</option>`).join('')}</select></div>
 ${st.shared&&st.kind==='exp'?`<div class="sm mute" style="margin:-4px 0 8px">Only you see your account. ${U.b} picks their own.</div><div class="f"><span>Who paid</span><select id="paid"><option value="a" ${st.paid==='a'?'selected':''}>${U.a}</option><option value="b" ${st.paid==='b'?'selected':''}>${U.b}</option></select></div>
 <div style="padding-top:4px">${splitUI(A)}
</div>`:''}
 ${st.editId?'':`<button class="f" data-rp="1" style="width:100%" aria-pressed="${!!st.rp}"><span>Repeats monthly</span><span class="chip ${st.rp?'on':''}">${st.rp?'Yes':'No'}</span></button>`}
 <button class="save" id="save">${st.editId?'Save changes':'Save '+(st.kind==='inc'?'income':'expense')}</button>${st.editId?`<button class="del" data-del="${st.editId}">Delete transaction</button>`:''}`}
function accSheet(){const e=st.ed,TY=['Bank','Savings','Cash','Spending','Debt'];
 $('sheet').innerHTML=`<div class="grab"></div><h2 style="font-size:22px;margin-bottom:6px">${e.id?'Edit account':'New account'}</h2>
 <div class="chips" style="margin-top:10px">${TY.map(x=>`<button class="chip ${e.t===x?'on':''}" data-t="${x}">${x}</button>`).join('')}</div>
 <div class="f"><span>Name</span><input id="an" value="${e.n.replace(/"/g,'&quot;')}" placeholder="e.g. Travel savings" maxlength="30"></div>
 <div class="f"><span>Starting balance (€)</span><span><input id="ao" inputmode="text" autocomplete="off" value="${e.open}" placeholder="0 or -250"></span></div>
 <div class="sm mute" style="margin:-4px 0 8px">Add a minus sign for debt, like -250.</div>
 ${e.id?`<div class="sm mute" style="margin:-4px 0 8px">Current balance ${eurS(bal(e.id))}. Changing the starting balance shifts it by the same amount.</div>`:''}
 <div class="sm mute" style="margin:12px 0 6px">Plan for this account</div><div class="seg">${[['none','None'],['goal','Savings goal'],['budget','Monthly budget']].map(([k,n])=>`<button data-gt="${k}" class="${e.gt===k?'on':''}">${n}</button>`).join('')}</div>${e.gt!=='none'?`<div class="f"><span>Amount (€)</span><span><input id="ag" inputmode="decimal" value="${e.ga}"></span></div>`:''}
 <button class="save" id="asave">Save account</button>${e.id?'<button class="del" id="adel">Delete account</button>':''}`}
function readAcc(){st.ed.n=$('an').value;st.ed.open=$('ao').value.trim();if($('ag'))st.ed.ga=$('ag').value.trim()}
function openAcc(id){const a=ACC.find(x=>x.id===id);st.ed=a?{id,n:a.n,open:String(a.open/100),vis:a.o,t:a.ty||'Bank',gt:a.gt||'none',ga:a.ga?String(a.ga/100):''}:{id:null,n:'',open:'',vis:'a',t:'Bank',gt:'none',ga:''};accSheet();$('sheet').classList.add('on');$('scrim').classList.add('on')}
function openTr(id){const m=ACC,t=id?T.find(x=>x.id===id):null;if(m.length<2){toast('Add a second account first');return}
 st.tr={id:id||null,from:t?t.from:m[0].id,to:t?t.to:(m[1]||m[0]).id,d:t?t.d:TODAY};
 const opt=s=>m.map(a=>`<option value="${a.id}" ${s===a.id?'selected':''}>${a.n} (${eurS(bal(a.id))})</option>`).join('');
 $('sheet').innerHTML=`<h2 style="font-size:22px;margin-bottom:6px">${id?'Edit transfer':'Transfer between my accounts'}</h2>
 <div class="big"><span>€</span><input id="tam" inputmode="decimal" placeholder="0" value="${t?(t.amt/100).toFixed(2):''}" aria-label="Amount"></div>
 <div class="f"><span>From</span><select id="tf">${opt(st.tr.from)}</select></div>
 <div class="f"><span>To</span><select id="tt">${opt(st.tr.to)}</select></div>
 <div class="f"><span>Date</span><input id="tdt" type="date" value="${st.tr.d}"></div>
 <div class="sm mute" style="margin-top:8px">Transfers move money. They don’t count as income or spending.</div>
 <button class="save" id="trsave">${id?'Save changes':'Save transfer'}</button>${id?`<button class="del" data-del="${id}">Delete transfer</button>`:''}`;
 showSheet()}
const ICONS=['🏠','🛒','🍽️','☕','🚌','🚗','✈️','🎉','💡','📺','💊','🏋️','🛍️','👕','🎁','🐾','📚','👶','💼','💻','💰','🔧'];
const COLS=['#4F5FE8','#E8873A','#2E9E78','#C250A5','#7A8594','#D4574B','#D9A62E','#2E9BC9','#8A5CD6','#5F9E3A'];
const PROT=['other','otherinc'];
const col=k=>CAT[k][2];
const topOf=k=>CAT[k][4]||k;
const kids=k=>Object.keys(CAT).filter(x=>CAT[x][4]===k);
function legRow(k,v,dr,tot){const dn=!dr&&kids(k).length,nm=dr&&k===dr?'General':CAT[k][0],p=tot?Math.round(v/tot*100)+'%':'';
 const inner=`<i style="background:${col(k)}"></i><span>${CAT[k][1]} ${nm}</span><small>${p}</small><em>${eur(v)}${dn?' ›':''}</em>`;
 return dn?`<button data-dr="${k}">${inner}</button>`:`<div>${inner}</div>`}
function chartBlock(by,dr){const cats=Object.entries(by).sort((a,b)=>b[1]-a[1]),tot=sum(cats.map(c=>c[1]));let acc=0;
 const grad=cats.map(([k,v])=>{const s=acc/tot*100;acc+=v;return `${col(k)} ${s}% ${acc/tot*100}%`}).join(',')||'var(--line) 0 100%';
 return `<div class="ring" style="background:conic-gradient(${grad})"><span>${eur(tot)}<small>spent</small></span></div><div class="leg">${cats.map(([k,v])=>legRow(k,v,dr,tot)).join('')||'<span class="mute" style="padding:11px 0">No spending yet</span>'}</div>`}
function openSettings(){$('sheet').innerHTML=`<h2 style="font-size:22px;margin-bottom:12px">Settings</h2>
 <div class="card" style="display:flex;align-items:center;gap:12px;margin-bottom:12px">${logo(44,10)}<div><b>NOZ</b><div class="sm mute">Money for two</div></div></div>
 <div class="card" style="margin-bottom:12px"><b>People</b><div class="sm mute" style="margin-bottom:6px">Names and colours show on both phones.</div>${pcard('a')}${pcard('b')}</div>
 <div class="card">
 <button class="acc" style="width:100%;text-align:left" data-export="1"><span><b>Export to Excel</b><div class="sm mute">Transactions, accounts, monthly totals and who owes whom</div></span><span class="mute">›</span></button>
 <button class="acc" style="width:100%;text-align:left" data-more="Categories"><span><b>Categories</b><div class="sm mute">Shared by both of you</div></span><span class="mute">›</span></button>
 <div class="acc"><b>Currency</b><span class="mute">Euro (€)</span></div></div>
 <p class="sm mute" style="margin-top:12px">The export includes your own accounts and everything shared. ${U.b}’s private accounts are never included. The Excel file is not encrypted, so keep it somewhere safe.</p>
 <div class="card" style="margin-top:12px" id="sp-box"><b>Shared passphrase</b><div class="sm mute" id="sp-t">Your partner needs it to set up a phone or a new login.</div><button class="chip" id="s-sp" style="margin-top:10px">Show</button></div>
 <button class="addacc" id="s-lock">Lock NOZ</button><button class="del" id="s-out">Sign out</button>`;showSheet()}
const loadXlsx=()=>window.XLSX?Promise.resolve():new Promise((ok,no)=>{const s=document.createElement('script');s.src='vendor/xlsx-0.18.5.js';s.onload=ok;s.onerror=()=>{s.remove();no()};document.head.appendChild(s)});
async function exportXlsx(){
 try{await loadXlsx()}catch(e){toast('The Excel part did not load. Check your connection.');return}
 const nm=id=>id?nmA(id):'',mine=()=>true,e=c=>Math.round(c)/100;
 const cn=k=>CAT[topOf(k)][0],sn=k=>k!==topOf(k)?CAT[k][0]:'';
 const tx=[['Date','Type','Description','Category','Subcategory','Account','Space','Paid by','Amount (€)',U.a+' share (€)',U.b+' share (€)']];
 T.slice().sort((a,b)=>a.d.localeCompare(b.d)).forEach(t=>{
  if(t.kind==='pay'){tx.push([t.d,'Payment between us',t.t+(t.note?' ('+t.note+')':''),'','',t.acct?nm(t.acct):'','Between us',U[t.from],(t.from==='a'?-1:1)*e(t.amt),'','']);return}
  if(t.kind==='tr'){if(mine(t.from))tx.push([t.d,'Transfer','Transfer','','',nm(t.from)+' to '+nm(t.to),'Personal','',e(t.amt),'','']);return}
  const g=t.kind==='inc'?1:-1,ty=t.kind==='inc'?'Income':'Expense';
  if(t.shared)tx.push([t.d,ty,t.t,cn(t.cat),sn(t.cat),nm(t.fund.a),'Shared',U[t.paid],g*e(t.amt),g*e(t.split.a),g*e(t.split.b)]);
  else{const o='a';tx.push([t.d,ty,t.t,cn(t.cat),sn(t.cat),nm(t.acct),o==='s'?'Shared account':'Personal','',g*e(t.amt),o==='a'?g*e(t.amt):'',''])}});
 const ac=[['Account','Type','Visibility','Starting balance (€)','Current balance (€)']];
 ACC.filter(a=>a.o!=='b').forEach(a=>ac.push([a.n,a.ty||'',a.o==='s'?'Shared':'Private',e(a.open),e(bal(a.id))]));
 const mo={};const add=(sp,t,v)=>{if(t.kind!=='exp')return;const k=t.d.slice(0,7)+'|'+sp+'|'+t.cat;mo[k]=(mo[k]||0)+v};
 view('me').forEach(t=>add('Mine',t,t.my));view('together').forEach(t=>add('Shared',t,t.my));
 const ms=[['Month','Space','Category','Subcategory','Spent (€)']];
 Object.keys(mo).sort().forEach(k=>{const[m,sp,c]=k.split('|');ms.push([m,sp,cn(c),sn(c),e(mo[k])])});
 const sh=T.filter(t=>t.shared&&t.kind==='exp'),pa=sum(sh.filter(t=>t.paid==='a').map(t=>t.amt)),pb=sum(sh.filter(t=>t.paid==='b').map(t=>t.amt)),n=net();
 const ow=[['Item','Amount (€)'],['Shared expenses paid by '+U.a,e(pa)],['Shared expenses paid by '+U.b,e(pb)],[U.a+'’s share of shared expenses',e(sum(sh.map(t=>t.split.a)))],[U.b+'’s share of shared expenses',e(sum(sh.map(t=>t.split.b)))],['Settlements recorded',e(sum(T.filter(t=>t.kind==='pay').map(t=>t.amt)))],[n===0?'All settled':(n>0?U.b+' owes '+U.a:U.a+' owes '+U.b),e(Math.abs(n))]];
 const ca=[['Category','Inside','Type']];
 Object.keys(CAT).forEach(k=>ca.push([CAT[k][0],CAT[k][4]?CAT[CAT[k][4]][0]:'',CAT[k][3]==='inc'?'Income':'Expense']));
 const wb=XLSX.utils.book_new();
 [['Transactions',tx,[12,10,22,16,16,22,14,10,12,14,14]],['Accounts',ac,[22,12,12,20,20]],['Monthly summary',ms,[10,10,18,18,12]],['Who owes whom',ow,[36,14]],['Categories',ca,[22,18,10]]].forEach(([nme,rows,w])=>{const ws=XLSX.utils.aoa_to_sheet(rows);ws['!cols']=w.map(x=>({wch:x}));XLSX.utils.book_append_sheet(wb,ws,nme)});
 const out=XLSX.write(wb,{bookType:'xlsx',type:'array'});
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([out],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));a.download='noz-export-'+TODAY+'.xlsx';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000);toast('Excel file saved to your downloads')}
function openPay(from,amt,settle,id){const t=id?T.find(x=>x.id===id):null;st.pay=t?{id,from:t.from,amt:(t.amt/100).toFixed(2),note:t.note||'',acct:t.acct||'',d:t.d,settle:false}:{from,amt:amt?(amt/100).toFixed(2):'',note:'',acct:'',d:TODAY,settle:!!settle};paySheet();showSheet()}
function readPay(){const p=st.pay;p.amt=$('pamt').value;p.note=$('pnote').value;p.acct=$('pacct').value;p.d=$('pdt').value||p.d}
function paySheet(){const p=st.pay,n=net(),mine=ACC.filter(a=>a.o==='a'),to=p.from==='a'?'b':'a';
 $('sheet').innerHTML=`<h2 style="font-size:22px">${p.id?'Edit payment':p.settle?'Settle up':'Send money between you'}</h2>
 <p class="sm mute" style="margin:2px 0 12px">${n===0?'You are all square right now.':(n>0?U.b+' owes '+U.a+' ':U.a+' owes '+U.b+' ')+eur(n)+' right now.'}</p>
 <div class="seg"><button data-pf="a" class="${p.from==='a'?'on':''}">${U.a} pays ${U.b}</button><button data-pf="b" class="${p.from==='b'?'on':''}">${U.b} pays ${U.a}</button></div>
 <div class="big"><span>€</span><input id="pamt" inputmode="decimal" placeholder="0" value="${p.amt}" aria-label="Amount"></div>
 <div class="f"><span>Date</span><input id="pdt" type="date" value="${p.d}"></div>
 <div class="f"><span>Note</span><input id="pnote" placeholder="Optional" maxlength="40" value="${p.note.replace(/"/g,'&quot;')}"></div>
 <div class="f"><span>Update my account</span><select id="pacct"><option value="">No, just record it</option>${mine.map(a=>`<option value="${a.id}" ${p.acct===a.id?'selected':''}>${a.n}</option>`).join('')}</select></div>
 <div class="sm mute" style="margin-top:8px">${p.from==='a'?'The amount comes out of':'The amount goes into'} the account you pick. The payment always counts toward who owes whom.</div>
 ${p.id?`<button class="save" id="psave">Save changes</button><button class="del" data-del="${p.id}">Delete payment</button>`:`<button class="hold" id="phold"><span>Hold to confirm</span></button>`}`}
function confirmPay(){readPay();const p=st.pay,A=cents(p.amt);
 if(!A){toast('Enter an amount like 12.50');return}
 act(async()=>{const id=p.id||uuid(),l=await linkOps(id,p.acct);
  await commit([{id,shared:true,rec:{type:'tx',by:ME,kind:'pay',from:p.from,amt:A,d:p.d,note:p.note.trim()}},...l.ups],l.dels);
  close();render();toast(p.id?'Changes saved':'Payment recorded')})}
function openEdit(id){const t=T.find(x=>x.id===id);if(!t)return;
 if(t.kind==='tr'){openTr(id);return}
 if(t.kind==='pay'){openPay(0,0,false,id);return}
 st.editId=id;st.kind=t.kind;st.cat=t.cat;st.amt=(t.amt/100).toFixed(2);st.title=t.t;st.date=t.d;st.shared=t.shared?1:0;st.inc={a:1,b:1};
 if(t.shared){st.acct=t.fund.a||'';st.paid=t.paid;if(Math.abs(t.split.a-t.split.b)<=1){st.sm='eq';st.pv=''}else{st.sm='amt';st.pv=(t.split.a/100).toFixed(2)}}else{st.acct=t.acct||'';st.paid='a';st.sm='eq';st.pv=''}
 $('sheet').innerHTML='';sheet();showSheet()}
let holdT=null;
function holdStart(){const h=$('phold');if(!h||holdT)return;h.classList.add('go');holdT=setTimeout(()=>{holdT=null;h.classList.remove('go');confirmPay()},900)}
function holdStop(){if(!holdT)return;clearTimeout(holdT);holdT=null;const h=$('phold');if(h)h.classList.remove('go');toast('Keep holding to confirm')}
document.addEventListener('pointerdown',e=>{if(e.target.closest&&e.target.closest('#phold'))holdStart()});
['pointerup','pointercancel'].forEach(n=>document.addEventListener(n,holdStop));
document.addEventListener('contextmenu',e=>{if(e.target.closest&&e.target.closest('#phold'))e.preventDefault()});
document.addEventListener('keydown',e=>{if((e.key==='Enter'||e.key===' ')&&e.target.id==='phold'&&!e.repeat){e.preventDefault();holdStart()}});
document.addEventListener('keyup',e=>{if((e.key==='Enter'||e.key===' ')&&e.target.id==='phold')holdStop()});
function showSheet(){$('sheet').classList.add('on');$('scrim').classList.add('on')}
function shares(A){const m=st.sm,i=st.inc,p=parseFloat(String(st.pv).replace(',','.'));let a;
 if(m==='eq')a=i.a&&!i.b?A:(!i.a&&i.b?0:Math.round(A/2));
 else if(m==='pct')a=Math.round(A*Math.min(100,Math.max(0,isNaN(p)?50:p))/100);
 else a=isNaN(p)?Math.round(A/2):Math.min(A,Math.max(0,Math.round(p*100)));
 return{a,b:A-a}}
function splitUI(A){const m=st.sm,s=shares(A),i=st.inc,nv=x=>String(Math.round(x*100)/100),pa=st.pv===''?50:(parseFloat(st.pv)||0);
 const row=k=>{
  if(m==='eq')return `<button class="srow" data-inc="${k}" aria-pressed="${i[k]?'true':'false'}"><span class="ck ${i[k]?'on':''}">✓</span><span>${U[k]}</span><em>${eur(s[k])}</em></button>`;
  const v=k==='a'?(m==='pct'?nv(pa):(st.pv===''?(s.a/100).toFixed(2):st.pv)):(m==='pct'?nv(100-pa):(s.b/100).toFixed(2));
  return `<div class="srow"><span>${U[k]}</span><span class="in"><input id="s${k}" inputmode="decimal" value="${v}" aria-label="${U[k]}">${m==='pct'?'%':'€'}</span>${m==='pct'?`<em id="sv${k}" style="min-width:70px;text-align:right">${eur(s[k])}</em>`:''}</div>`};
 const note=m==='eq'?(i.a&&i.b?'Split equally':'The full amount counts as '+(i.a?U.a:U.b)+'’s share'):'Edit one side and the other adjusts.';
 return `<div id="splitbox"><div class="seg" style="margin-bottom:4px">${[['eq','Equally'],['pct','Percent'],['amt','Amount']].map(([k,l])=>`<button data-sm="${k}" class="${m===k?'on':''}">${l}</button>`).join('')}</div>${row('a')}${row('b')}<div class="sm mute">${note}</div></div>`}
function splitInput(el){st.amt=$('amt').value;const A=cents(st.amt),n=parseFloat(el.value.replace(',','.'))||0,r=x=>String(Math.round(x*100)/100);
 if(el.id==='sa')st.pv=el.value.replace(',','.');else st.pv=st.sm==='pct'?r(100-n):r(A/100-n);
 const s=shares(A),o=$(el.id==='sa'?'sb':'sa');
 if(o)o.value=el.id==='sa'?(st.sm==='pct'?r(100-n):(s.b/100).toFixed(2)):st.pv;
 const ea=$('sva'),eb=$('svb');if(ea)ea.textContent=eur(s.a);if(eb)eb.textContent=eur(s.b)}
function openCats(k){k=k||'exp';st.ck=k;const ks=[];Object.keys(CAT).filter(x=>CAT[x][3]===k&&!CAT[x][4]).forEach(x=>{ks.push(x);kids(x).forEach(y=>ks.push(y))});
 $('sheet').innerHTML=`<div class="grab"></div><h2 style="font-size:22px">Categories</h2><p class="sm mute" style="margin:2px 0 12px">Shared by ${U.a} and ${U.b}. Changes show on both phones.</p>
 <div class="seg"><button data-ck="exp" class="${k==='exp'?'on':''}">Expenses</button><button data-ck="inc" class="${k==='inc'?'on':''}">Income</button></div>
 ${ks.map(x=>`<button class="acc" style="width:100%;text-align:left;${CAT[x][4]?'padding-left:30px':''}" data-ec="${x}"><span style="display:flex;align-items:center;gap:12px"><span class="ic" style="background:${col(x)}">${CAT[x][1]}</span><b>${CAT[x][0]}</b></span><span class="mute">›</span></button>`).join('')}
 <button class="addacc" data-nc="1">+ New category</button>`;showSheet()}
function openCatEd(key,kind,from,p){const c=key?CAT[key]:null;st.ce={key,n:c?c[0]:'',i:c?c[1]:ICONS[0],c:c?c[2]:COLS[Object.keys(CAT).length%COLS.length],k:c?c[3]:kind,p:c?(c[4]||''):(p||''),from};catEd()}
function catEd(){const e=st.ce;
 $('sheet').innerHTML=`<div class="grab"></div><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px"><button class="mute" data-cback="1">Back</button><b>${e.key?'Edit category':'New category'}</b><span style="width:40px"></span></div>
 <div class="f"><span>Name</span><input id="cn" value="${e.n.replace(/"/g,'&quot;')}" placeholder="e.g. Coffee" maxlength="24"></div>
 ${e.key&&kids(e.key).length?'':`<div class="f"><span>Inside</span><select id="cp"><option value="">None (main category)</option>${Object.keys(CAT).filter(x=>!CAT[x][4]&&CAT[x][3]===e.k&&x!==e.key).map(x=>`<option value="${x}" ${e.p===x?'selected':''}>${CAT[x][0]}</option>`).join('')}</select></div>`}
 <div class="sm mute" style="margin:12px 0 8px">Icon</div><div class="grid">${ICONS.map(x=>`<button class="pick ${e.i===x?'on':''}" data-ci="${x}">${x}</button>`).join('')}</div>
 <div class="sm mute" style="margin:12px 0 8px">Colour</div><div class="grid">${COLS.map(x=>`<button class="pick ${e.c===x?'on':''}" style="background:${x}" data-cc="${x}" aria-label="Colour ${x}"></button>`).join('')}</div>
 ${e.key&&!e.p?`<button class="addacc" data-sub="${e.key}">+ Add subcategory</button>`:''}
 <button class="save" id="csave">Save category</button>
 ${e.key&&!PROT.includes(e.key)?`<button class="del" id="cdel">Delete category</button>`:''}`;showSheet()}
function open(){if(st.tab==='cal'){addEv();return}st.editId=null;st.title='';st.date=st.tab==='cal'?st.cal.d:TODAY;st.kind='exp';st.shared=st.space==='together'?1:0;st.mc=0;st.acct=ACC.some(a=>a.id===st.lastAcct)?st.lastAcct:ACC.length?ACC[0].id:'';st.paid='a';st.sm='eq';st.pv='';st.inc={a:1,b:1};st.rp=0;$('sheet').innerHTML='';sheet();$('sheet').classList.add('on');$('scrim').classList.add('on');setTimeout(()=>{const i=$('amt');i&&i.focus()},260)}
function close(){$('sheet').classList.remove('on');$('scrim').classList.remove('on')}
let toastT;function toast(m,ms){const t=$('toast');t.textContent=m;t.classList.add('on');clearTimeout(toastT);toastT=setTimeout(()=>t.classList.remove('on'),ms||1800)}

const txRec=o=>({type:'tx',by:ME,...o});
function recRec(r,last,amt){const o={type:'rec',by:ME,t:r.t,cat:r.cat,kind:r.kind,amt,day:r.day,last,r:r.r};if(r.shared)o.paid=r.paid;else o.acct=r.acct||'';return{id:r.id,shared:!!r.shared,rec:o}}
function confirmRec(r,A,m){act(async()=>{if(r.last>=m){openRec();toast('Already added');return}const id=await fixedId('recurring|'+r.id+'|'+m),o={kind:r.kind,t:r.t,cat:r.cat,amt:A,d:dayIn(m,r.day)},sa=Math.round(A*r.r),l=r.shared?await linkOps(id,r.acct):{ups:[]};
  if(r.shared){o.paid=r.paid;o.split={a:sa,b:A-sa}}else o.acct=r.acct||'';
  let dup=false;try{await commit([{id,shared:!!r.shared,rec:txRec(o)},...l.ups],[],true)}catch(e){if(e.code!=='23505')throw e;dup=true}
  if(dup)await reload();else await commit([recRec(r,m,A)]);
  if(dup&&R.some(x=>x.id===r.id&&x.last<m))await commit([recRec(r,m,A)]);
  render();openRec();toast(dup?'Already added':'Added')})}
function saveTx(){const A=cents($('amt').value);if(!A){toast('Enter an amount like 12.50');return}
 const old=st.editId?T.find(x=>x.id===st.editId):null,shared=!!(st.shared&&st.kind==='exp'),acct=$('acct').value,flip=old&&!!old.shared!==shared,id=old&&!flip?old.id:uuid();
 const o={kind:st.kind,t:$('ttl').value.trim()||CAT[st.cat][0],cat:st.cat,amt:A,d:$('dt').value||st.date};
 if(shared){const s=shares(A);o.paid=st.paid;o.split=old&&old.shared&&old.amt===A&&st.sm==='eq'&&st.inc.a&&st.inc.b&&Math.abs(old.split.a-old.split.b)<=1?old.split:{a:s.a,b:s.b}}else o.acct=acct;
 act(async()=>{const ups=[{id,shared,rec:txRec(o)}],dels=[];
  if(shared){const l=await linkOps(id,acct);ups.push(...l.ups);dels.push(...l.dels)}
  if(flip){dels.push(old.id);const l=await linkId(old.id);if(ROWS.has(l))dels.push(l)}
  if(!old&&st.rp){const r={id:uuid(),t:o.t,cat:o.cat,kind:o.kind,day:o.d.slice(8),shared,paid:o.paid,r:shared?o.split.a/A:1,acct};ups.push(recRec(r,o.d.slice(0,7),A));if(shared)ups.push(...(await linkOps(r.id,acct)).ups)}
  await commit(ups,dels);if(!old&&acct){st.lastAcct=acct;ls.set('last',acct)}
  st.editId=null;st.amt='';st.sm='eq';st.pv='';st.inc={a:1,b:1};close();render();toast(old?'Changes saved':'Saved')})}
document.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;
 if(b.id==='g-retry'){afterLogin();return}if(b.id==='g-out'||b.id==='s-out'){signOut();return}if(b.id==='s-lock'){lock();return}if(b.id==='s-sp'&&KEYS){showSp(b);return}
 if(!KEYS||busy)return;
 if(b.dataset.sp){st.space=b.dataset.sp;st.drill=null;st.af='all';st.cf=[];st.cfs=[];st.gc=null;st.gs=null;render()}
 else if(b.dataset.cs){st.cs=st.cs?0:1;render()}
 else if(b.dataset.addev){addEv()}
 else if(b.dataset.edev){const e=EV.find(x=>x.id===b.dataset.edev);if(!e)return;st.ev={...e};evSheet();showSheet()}
 else if(b.id==='evsave'){readEv();const e=st.ev;if(!e.t.trim()){toast('Give the event a title');return}
  if(e.end&&!e.time){toast('Add a start time first');return}if(e.end&&e.end<=e.time){toast('End time must be after the start');return}
  act(async()=>{const o=EV.find(x=>x.id===e.id),flip=o&&!o.sh,id=o&&!flip?o.id:uuid();
   await commit([{id,shared:true,rec:{type:'ev',by:o&&o.o==='b'?ROWS.get(o.id).rec.by:ME,t:e.t.trim(),d:e.d,time:e.time,end:e.end,note:e.note.trim(),rep:e.rep,until:e.until}}],flip?[o.id]:[]);
   st.cal.d=e.d;st.cal.m=e.d.slice(0,7);close();render();toast(e.id?'Event saved':'Event added')})}
 else if(b.dataset.evdel){if(b.dataset.armed){act(async()=>{await commit([],[b.dataset.evdel]);close();render();toast('Event deleted')})}else{b.dataset.armed='1';const lb=b.textContent;b.textContent='Tap again to confirm delete';setTimeout(()=>{if(b.isConnected){delete b.dataset.armed;b.textContent=lb}},3000)}}
 else if(b.dataset.gr){const a=$('main').scrollTop,w=window.scrollY;st.gr=+b.dataset.gr;render();$('main').scrollTop=a;window.scrollTo(0,w)}
 else if(b.dataset.gc||b.dataset.gs){const a=$('main').scrollTop,w=window.scrollY;if(b.dataset.gc){st.gc=b.dataset.gc==='all'?null:b.dataset.gc;st.gs=null}else st.gs=b.dataset.gs==='all'?null:b.dataset.gs;render();$('main').scrollTop=a;window.scrollTo(0,w)}
 else if(b.dataset.af){st.af=b.dataset.af;render()}
 else if(b.dataset.filt){st.fo=st.fo?0:1;render()}
 else if(b.dataset.cf){const k=b.dataset.cf,i=st.cf.indexOf(k);i<0?st.cf.push(k):st.cf.splice(i,1);render()}
 else if(b.dataset.cfs){const k=b.dataset.cfs,i=st.cfs.indexOf(k);i<0?st.cfs.push(k):st.cfs.splice(i,1);render()}
 else if(b.dataset.cfa){st.cfs=st.cfs.filter(x=>topOf(x)!==b.dataset.cfa);render()}
 else if(b.dataset.cfx){st.cf=[];st.cfs=[];st.wp=null;st.ty='all';st.df=st.du='';render()}
 else if(b.dataset.cm){calMove(+b.dataset.cm)}
 else if(b.dataset.cd){st.cal.d=b.dataset.cd;render()}
 else if(b.dataset.pcol){const p=b.dataset.pcol.split('|');setCol(p[0],p[1])}
 else if(b.dataset.tab){st.tab=b.dataset.tab;render()}
 else if(b.id==='sx'){close()}
 else if(b.id==='fab'){st.amt='';open()}
 else if(b.id==='settle'||b.dataset.more==='Settle up'){const n=net();openPay(n<0||!n?'a':'b',Math.abs(n),!!n)}
 else if(b.dataset.mc){st.mc=st.mc?0:1;st.amt=$('amt').value;sheet()}
 else if(b.dataset.fm){st.fm=st.fm?0:1;render()}
 else if(b.dataset.pay){openPay('a',0,false)}
 else if(b.dataset.pf){readPay();st.pay.from=b.dataset.pf;paySheet()}
 else if(b.dataset.edit){openAcc(b.dataset.edit)}
 else if(b.dataset.addacc){openAcc(null)}
 else if(b.dataset.t){readAcc();st.ed.t=b.dataset.t;accSheet()}
 else if(b.dataset.edtx){openEdit(b.dataset.edtx)}
 else if(b.id==='psave'){confirmPay()}
 else if(b.dataset.del){if(b.dataset.armed){act(async()=>{const id=b.dataset.del,l=await linkId(id);await commit([],ROWS.has(l)?[id,l]:[id]);close();render();toast('Deleted')})}else{b.dataset.armed='1';b.textContent='Tap again to confirm delete';setTimeout(()=>{if(b.isConnected){delete b.dataset.armed;b.textContent='Delete'}},3000)}}
 else if(b.dataset.dr!==undefined){st.drill=b.dataset.dr||null;render()}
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
 else if(b.id==='csave'){const e=st.ce,n=$('cn').value.trim();if(!n){toast('Give the category a name');return}
  act(async()=>{const key=e.key||'c'+uuid().replace(/-/g,'');await saveCat(key,{n,i:e.i,c:e.c,k:e.k,p:e.p||''});render();
   if(e.from){st.cat=key;sheet()}else openCats(e.k);toast('Category saved')})}
 else if(b.id==='cdel'){if(!b.dataset.armed){b.dataset.armed='1';b.textContent='Tap again to confirm delete';setTimeout(()=>{delete b.dataset.armed;b.textContent='Delete category'},3000);return}
  const e=st.ce,fb=CAT[e.key][4]||(e.k==='inc'?'otherinc':'other'),gone=[e.key,...kids(e.key)];
  act(async()=>{await commit(await Promise.all(gone.map(async x=>({id:await fixedId('cat|'+x),shared:true,rec:{type:'cat',key:x,gone:1,to:fb}}))));render();openCats(e.k);toast('Deleted. Transactions moved to '+CAT[fb][0])})}
 else if(b.id==='trsave'){const A=cents($('tam').value),x=st.tr;
  if(!A){toast('Enter an amount like 12.50');return}
  if(x.from===x.to){toast('Pick two different accounts');return}
  const d=$('tdt').value||x.d;act(async()=>{await commit([{id:x.id||uuid(),shared:false,rec:{type:'tx',by:ME,kind:'tr',t:'Transfer',amt:A,from:x.from,to:x.to,d}}]);close();render();toast('Transfer saved')})}
 else if(b.id==='asave'){readAcc();const n=st.ed.n.trim();if(!n){toast('Give the account a name');return}
  const e=st.ed,o=centsS(e.open),g=e.gt==='none'?0:cents(e.ga);if(o===null){toast('Starting balance should look like 250 or -250');return}
  if(e.gt!=='none'&&!g){toast('Enter the plan amount');return}
  act(async()=>{await commit([{id:e.id||uuid(),shared:false,rec:{type:'acc',n,open:o,ty:e.t,gt:e.gt,ga:g}}]);close();render();toast('Account saved')})}
 else if(b.id==='adel'){const id=st.ed.id;if(T.some(t=>onAcc(t,id))||R.some(r=>r.acct===id)){toast('This account is used by transactions, so it can’t be deleted',3500);return}
  if(!b.dataset.armed){b.dataset.armed='1';b.textContent='Tap again to confirm delete';return}act(async()=>{await commit([],[id]);close();render();toast('Account deleted')})}
 else if(b.dataset.more==='Recurring'){openRec()}
 else if(b.dataset.rok){const r=R.find(x=>x.id===b.dataset.rok);if(!r)return;const A=cents($('ra'+r.id).value);if(!A){toast('Enter an amount like 12.50');return}confirmRec(r,A,b.dataset.rm)}
 else if(b.dataset.rstop){if(!b.dataset.armed){b.dataset.armed='1';b.textContent='Tap again to stop';return}const id=b.dataset.rstop;act(async()=>{const l=await linkId(id);await commit([],ROWS.has(l)?[id,l]:[id]);render();openRec()})}
 else if(b.dataset.rp){st.rp=st.rp?0:1;st.amt=$('amt').value;sheet()}
 else if(b.dataset.hm){const[y,m]=st.hm.split('-').map(Number),x=new Date(y,m-1+ +b.dataset.hm,15),k=x.getFullYear()+'-'+String(x.getMonth()+1).padStart(2,'0');if(k<=TODAY.slice(0,7)){st.hm=k;st.drill=null;render()}}
 else if(b.dataset.wp){st.wp=b.dataset.wp==='all'?null:b.dataset.wp;render()}
 else if(b.dataset.ty){st.ty=b.dataset.ty;render()}
 else if(b.dataset.gt){readAcc();st.ed.gt=b.dataset.gt;accSheet()}
 else if(b.dataset.export||b.dataset.more==='Export to Excel'){exportXlsx()}
 else if(b.dataset.more==='Accounts'){st.tab='accounts';render()}
 else if(b.dataset.more==='Settings'){openSettings()}
 else if(b.dataset.more==='Categories'){openCats('exp')}
 else if(b.dataset.more){toast(b.dataset.more+' · coming in the build')}
 else if(b.dataset.k==='pay'){openPay('a',0,false)}
 else if(b.dataset.k){st.kind=b.dataset.k;st.cat=Object.keys(CAT).find(x=>CAT[x][3]===b.dataset.k);if(st.kind==='inc')st.shared=0;st.amt=$('amt').value;sheet()}
 else if(b.dataset.c){st.amt=$('amt').value;st.cat=b.dataset.c;sheet()}
 else if(b.dataset.s){st.amt=$('amt').value;st.shared=+b.dataset.s;sheet()}
 else if(b.id==='save')saveTx();
});
document.addEventListener('input',e=>{if(e.target.id==='q'){st.q=e.target.value;const p=e.target.selectionStart;render();const i=$('q');i.focus();try{i.setSelectionRange(p,p)}catch(x){}return}if(e.target.id==='sa'||e.target.id==='sb')return splitInput(e.target);if(e.target.id==='amt'){st.amt=e.target.value;const bx=$('splitbox');if(bx)bx.outerHTML=splitUI(cents(st.amt))}});
document.addEventListener('change',e=>{if(e.target.id==='g-show'){['g-pp','g-pp2','g-ps','g-ps2'].forEach(i=>{if($(i))$(i).type=e.target.checked?'text':'password'});return}if(!KEYS)return;if(e.target.id==='hb'){st.hb=e.target.value;ls.set('hb',st.hb);render();return}if(e.target.id==='df'||e.target.id==='du'){st[e.target.id]=e.target.value;render();return}if(e.target.id==='evr'){readEv();if(st.ev.rep==='none')st.ev.until='';evSheet();return}if(e.target.id==='pn-a'||e.target.id==='pn-b'){const k=e.target.id.slice(3),n=e.target.value.trim();if(!n)e.target.value=U[k];else act(async()=>{await savePeople({[k]:{n}});render();toast('Name saved')});return}if(e.target.id==='acct')st.acct=e.target.value;if(e.target.id==='cp')st.ce.p=e.target.value;if(e.target.id==='tf')st.tr.from=e.target.value;if(e.target.id==='tt')st.tr.to=e.target.value;if(e.target.id==='paid'){st.paid=e.target.value;st.amt=$('amt').value;sheet()}});
(function(){const v=window.visualViewport;if(!v)return;const fit=()=>{const e=$('sheet');e.style.height=v.height+'px';e.style.top=v.offsetTop+'px'};v.addEventListener('resize',fit);v.addEventListener('scroll',fit);fit()})();
document.addEventListener('focusin',e=>{const t=e.target;if(t.closest&&t.closest('#sheet')&&/INPUT|SELECT/.test(t.tagName))setTimeout(()=>t.scrollIntoView({block:'center',behavior:'smooth'}),300)});
$('scrim').onclick=close;
// Android's Back button closes an open panel instead of leaving the app.
(function(){let pushed=false,mine=0;new MutationObserver(()=>{const on=$('sheet').classList.contains('on');
  if(on&&!pushed){pushed=true;history.pushState({sheet:1},'')}else if(!on&&pushed){pushed=false;mine++;history.back()}}).observe($('sheet'),{attributes:true,attributeFilter:['class']});
 window.addEventListener('popstate',()=>{if(mine){mine--;return}if(pushed){pushed=false;close()}})})();
boot();

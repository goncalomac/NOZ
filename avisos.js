/* Reminders for events. The server rings the phone (see server/), so they come even with NOZ closed.
   It gets the moment to ring and nothing about the event; the title is put in here, on the phone. */
const AV_KEY='BJUwXQnDlg32ByyvKk-bZYPPxAcz50KJsfhZ7UpbyxKtNCfSCeQh_fJPQmJXpSTbKGoYAvkN-D6IUqbbVfnkvEY';
const iso=x=>x.getFullYear()+'-'+pad(x.getMonth()+1)+'-'+pad(x.getDate());
const AV_MIN={0:'À hora do evento',5:'5 minutos antes',10:'10 minutos antes',15:'15 minutos antes',30:'30 minutos antes',60:'1 hora antes',120:'2 horas antes',1440:'1 dia antes',2880:'2 dias antes',10080:'1 semana antes'},AV_DAY={0:'No próprio dia',1:'Na véspera',2:'2 dias antes',7:'1 semana antes'},AV_U={1:'minutos',60:'horas',1440:'dias'},AV_MAX=86400;
const okTime=h=>/^([01]\d|2[0-3]):[0-5]\d$/.test(h||''),okNum=(v,max,or)=>Number.isInteger(v)&&v>=0&&v<=max?v:or;
// How the choice is kept in the event: av on or off, am minutes before, and for whole days ad days before at the time ah.
const avOf=c=>({av:c.av?1:0,am:okNum(c.am,AV_MAX,30),ad:okNum(c.ad,60,0),ah:okTime(c.ah)?c.ah:'09:00'});
// The moment to ring for the event that begins on day d. Whole days before keep the clock time, also when the hour changes.
function avTime(e,d){if(!e.time)return+new Date(dAdd(d,-e.ad)+'T'+e.ah);return e.am%1440?+new Date(d+'T'+e.time)-e.am*6e4:+new Date(dAdd(d,-e.am/1440)+'T'+e.time)}
// Every moment still to come: single events always; repeated ones for the next 60 days, and at least two.
function avList(e,now=Date.now()){if(!e.av)return[];if(e.rep==='none'){const t=avTime(e,e.d);return t>now?[{d:e.d,t}]:[]}
 const L=[],from=today(),end=dAdd(from,60);for(let i=0,d=e.d>from?e.d:from;i<1500&&(d<=end||L.length<2)&&!(e.until&&d>e.until);i++,d=dAdd(d,1))if(occ(e,d)){const t=avTime(e,d);if(t>now)L.push({d,t})}return L}
/* ---------- this phone ---------- */
const avCan=()=>'serviceWorker'in navigator&&'PushManager'in window&&'Notification'in window;
const avState=()=>!avCan()?'no':Notification.permission==='denied'?'denied':Notification.permission==='granted'&&ls.get('push')===ME?'on':'off';
const avU64=s=>unb64(s.replace(/-/g,'+').replace(/_/g,'/'));
async function avSub(fresh){const reg=await navigator.serviceWorker.ready;let s=await reg.pushManager.getSubscription();const k=s&&s.options&&s.options.applicationServerKey;
 if(s&&(fresh||k&&b64(new Uint8Array(k))!==b64(avU64(AV_KEY)))){await s.unsubscribe();s=null}
 if(!s)s=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:avU64(AV_KEY)});
 const j=s.toJSON();await req(g=>sb.from('push_subs').upsert({endpoint:j.endpoint,p256dh:j.keys.p256dh,auth:j.keys.auth}).select('endpoint').abortSignal(g));return s}
// Asks Android for permission. Must come straight from a tap.
async function avOn(){if(!avCan())return'no';const p=await Notification.requestPermission();if(p!=='granted')return p==='denied'?'denied':'off';
 await avSub(ls.get('push')!==ME);ls.set('push',ME);avSeen=ME;avSig='';await avSync().catch(e=>console.warn('avisos',e.message));return'on'}
async function avOff(){ls.del('push');const reg=await navigator.serviceWorker.getRegistration(),s=reg&&await reg.pushManager.getSubscription();if(!s)return;const e=s.endpoint;await s.unsubscribe().catch(()=>{});await req(g=>sb.from('push_subs').delete().eq('endpoint',e).abortSignal(g),4000).catch(()=>{})}
// The session ended: this phone stops ringing. Signing in again brings it back (see avCheck).
const avDrop=()=>{if(ls.get('push')&&avCan())navigator.serviceWorker.getRegistration().then(r=>r&&r.pushManager.getSubscription()).then(s=>s&&s.unsubscribe()).catch(()=>{});avSeen=''};
// Once each time the app opens: is this phone still on the server's list? Android or the server may have dropped it.
let avSeen='',avSig='';
async function avCheck(){if(avSeen===ME||avState()!=='on')return;const reg=await navigator.serviceWorker.ready,s=await reg.pushManager.getSubscription(),r=s?await req(g=>sb.from('push_subs').select('endpoint').eq('endpoint',s.endpoint).abortSignal(g)):[];if(!r.length)await avSub();avSeen=ME}
// What each reminder says stays on this phone, locked with a key of its own, so it can be shown with NOZ locked.
async function avKeep(L){let k=await dGet('avkey');if(!k){k=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);await dPut('avkey',k)}
 const iv=crypto.getRandomValues(new Uint8Array(12)),t=ls.get('avt')!=='0',m={};if(avState()==='on')L.forEach(x=>{m[x.id]={t:t?x.e.t:'',d:x.d,h:x.e.time}});
 await dPut('avisos',{iv,t,c:await crypto.subtle.encrypt({name:'AES-GCM',iv},k,te.encode(JSON.stringify(m)))})}
/* ---------- the server's list of moments ---------- */
async function avOther(){let o=ls.get('avp|'+ME);if(!o){o=await req(g=>sb.rpc('partner_id').abortSignal(g))||'';if(o)ls.set('avp|'+ME,o)}return o}
async function avWant(){const o=EV.some(e=>e.av&&e.who!=='a')?await avOther():'',L=[];for(const e of EV)if(e.av&&e.sh)for(const x of avList(e))for(const u of[e.who!=='b'?ME:'',e.who!=='a'?o:''])if(u)L.push({id:await fixedId('aviso|'+e.id+'|'+u+'|'+x.t),u,e,...x});return L}
async function avRows(){const out=[];for(let last=null;;){const d=await req(g=>{let q=sb.from('reminders').select('id,ev').is('sent',null).gt('at',new Date().toISOString()).order('id').limit(1000);if(last)q=q.gt('id',last);return q.abortSignal(g)});if(!d.length)return out;out.push(...d);last=d[d.length-1].id}}
// Puts the server's list in step with the calendar. Any phone can do it: both arrive at the same list.
// It never removes reminders of an event it does not know yet, such as one the other phone has just made.
async function avDo(){if(!KEYS||waiting().length||navigator.onLine===false)return false;await avCheck();const L=await avWant();await avKeep(L.filter(x=>x.u===ME));
 const sig=TODAY+'|'+await fixedId(L.map(x=>x.id).sort().join());if(avSig===sig)return true;
 const have=await avRows();if(!KEYS)return false;
 const held=new Set(OUT.flatMap(o=>o.rows.map(r=>r.id))),want=new Set(L.map(x=>x.id)),had=new Set(have.map(r=>r.id)),del=have.filter(r=>r.ev&&ROWS.has(r.ev)&&!want.has(r.id)).map(r=>r.id),add=L.filter(x=>!had.has(x.id)&&ROWS.has(x.e.id)&&!held.has(x.e.id)).map(x=>({id:x.id,user_id:x.u,ev:x.e.id,at:new Date(x.t).toISOString()}));
  for(let i=0;i<add.length;i+=300)await req(g=>sb.from('reminders').upsert(add.slice(i,i+300),{onConflict:'id',ignoreDuplicates:true}).abortSignal(g),20000);
 for(let i=0;i<del.length;i+=100)await req(g=>sb.from('reminders').delete().in('id',del.slice(i,i+100)).abortSignal(g),20000);
 avSig=sig;return true}
let avT=0,avQ=Promise.resolve();
const avSync=()=>{clearTimeout(avT);avT=0;return avQ=avQ.catch(()=>{}).then(avDo)};
const avSoon=()=>{clearTimeout(avT);avT=setTimeout(()=>avSync().catch(e=>console.warn('avisos',e.message)),700)};
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden'&&avT)avSync().catch(()=>{})});
/* ---------- in the event ---------- */
const avWhen=t=>{const x=new Date(t),d=iso(x),n=dDiff(TODAY,d);return(n===0?'hoje':n===1?'amanhã':x.toLocaleDateString('pt-PT',{weekday:'long',day:'numeric',month:'long',...(d.slice(0,4)===TODAY.slice(0,4)?{}:{year:'numeric'})}))+' às '+pad(x.getHours())+':'+pad(x.getMinutes())};
function avBox(e){const all=!e.time,own=e.avx,op=(o,v)=>Object.entries(o).map(([k,l])=>`<option value="${k}" ${!own&&+k===v?'selected':''}>${l}</option>`).join('')+`<option value="x" ${own?'selected':''}>Outro…</option>`,s=avState();let h='';
 if(e.av){const u=e.avu||60;h=all?`<div class="f"><span>Dia do aviso</span><select id="avd">${op(AV_DAY,e.ad)}</select></div>${own?`<div class="f"><span>Dias antes</span><input id="avn" type="number" inputmode="numeric" min="0" max="60" value="${e.ad}" aria-label="Dias antes"></div>`:''}<div class="f"><span>A que horas</span><input id="avh" type="time" value="${e.ah}" aria-label="Hora do aviso"></div>`
   :`<div class="f"><span>Quando</span><select id="avm">${op(AV_MIN,e.am)}</select></div>${own?`<div class="f evd"><span>Antes</span><input id="avn" type="number" inputmode="numeric" min="0" value="${+(e.am/u).toFixed(2)}" aria-label="Quanto tempo antes"><select id="avu" aria-label="Unidade">${Object.entries(AV_U).map(([k,l])=>`<option value="${k}" ${+k===u?'selected':''}>${l}</option>`).join('')}</select></div>`:''}`;
  const x=avList(e)[0];h+=`<div class="sm ${x?'mute':'neg'}" style="margin:6px 0 2px">${x?`${e.rep==='none'?'O aviso chega':'Avisa em todas as repetições. O próximo chega'} ${avWhen(x.t)}.`:'Esse momento já passou, por isso não há aviso.'} ${e.who==='ab'?'Recebem os dois.':'Só para '+U[e.who]+'.'}${e.who!=='a'?` ${U.b} precisa de ter as notificações ligadas no seu telemóvel.`:''}</div>`;
  if(e.who!=='b'&&s!=='on')h+=`<div class="card sm" style="margin-top:8px">${avSay[s]}${s==='off'?'<br><button type="button" class="chip" data-avgo="1" style="margin-top:8px">Ligar neste telemóvel</button>':''}</div>`}
 return`<div id="avbox"><button class="acc" type="button" style="width:100%;text-align:left;border-bottom:0" data-avt="1" role="switch" aria-checked="${!!e.av}"><span>Avisar</span><span class="tg ${e.av?'on':''}" style="flex:none"><i></i></span></button>${h}</div>`}
const avSay={off:'As notificações ainda não estão ligadas neste telemóvel.',denied:'O Android está a bloquear as notificações da NOZ. Mantém o dedo no ícone da NOZ, toca em <b>Informações da app</b>, <b>Notificações</b> e permite.',no:'Este navegador não consegue mostrar notificações. Usa a NOZ instalada pelo Chrome.'};
function avRead(e){const n=$('avn'),v=n?Math.max(0,parseFloat(n.value.replace(',','.'))||0):0;if($('avd')){const s=$('avd').value;if(s!=='x'){e.avx=0;e.ad=+s}else{if(e.avx&&n)e.ad=Math.min(60,Math.round(v));e.avx=1}if(okTime($('avh').value))e.ah=$('avh').value}
 if($('avm')){const s=$('avm').value;if(s!=='x'){e.avx=0;e.am=+s}else{if(e.avx&&n){e.avu=+$('avu').value;e.am=Math.min(AV_MAX,Math.round(v*e.avu))}else e.avu=avUnit(e.am);e.avx=1}}}
const avUnit=m=>m&&m%1440===0?1440:m&&m%60===0?60:1;
// Opening an event: a choice that is not in the list shows as "Outro".
const avInit=e=>{e.avx=e.time?!(e.am in AV_MIN):!(e.ad in AV_DAY);e.avu=avUnit(e.am);return e};
// Replacing a field that is being typed in makes it fire "change" again, hence the flag.
let avR=0;const avDraw=()=>{const b=$('avbox');if(!b||avR)return;avR=1;try{b.outerHTML=avBox(st.ev)}finally{avR=0}};
/* ---------- settings ---------- */
const avPage=()=>{const s=avState();return`<div class="card"><button class="acc" style="width:100%;text-align:left" data-avp="1" role="switch" aria-checked="${s==='on'}"><span><b>Avisos neste telemóvel</b><div class="sm mute">Para os eventos com aviso. Chegam mesmo com a NOZ fechada.</div></span><span class="tg ${s==='on'?'on':''}" style="flex:none"><i></i></span></button></div>
 ${s==='on'?`<div class="card" style="margin-top:12px"><b>Experimentar</b><div class="sm mute">Toca, fecha a NOZ e espera. Deve chegar em cerca de 1 minuto.</div><button class="chip" data-avtest="1" style="margin-top:10px">Enviar um teste</button></div>
 <div class="card" style="margin-top:12px"><button class="acc" style="width:100%;text-align:left" data-avtt="1" role="switch" aria-checked="${ls.get('avt')!=='0'}"><span><b>Mostrar o título</b><div class="sm mute">Aparece também com o telemóvel bloqueado. Desligado, diz só que tens um evento e a que horas.</div></span><span class="tg ${ls.get('avt')!=='0'?'on':''}" style="flex:none"><i></i></span></button></div>`:s==='off'?'':`<div class="card sm" style="margin-top:12px">${avSay[s]}</div>`}
 <div class="card sm" style="margin-top:12px"><b>Se não chegarem</b><div class="mute" style="margin-top:4px">Vê se o modo Não incomodar está ligado. Nas definições do Android, em Apps, abre a NOZ e o Chrome e permite as notificações. Em Bateria, escolhe Sem restrições.</div></div>
 <p class="sm mute" style="margin-top:12px">O servidor sabe a que horas avisar cada um. O título e a nota continuam encriptados.</p>`};
async function avTry(fn){try{const s=await fn();if(s==='denied')toast('O Android está a bloquear as notificações da NOZ',4000);else if(s==='off')toast('Sem autorização, não há avisos',3000);return s}catch(e){console.error(e);toast(e===OFF||isOff(e)?'Precisas de internet para ligar os avisos':'Não consegui ligar os avisos neste telemóvel',4000)}}
document.addEventListener('click',async e=>{const b=e.target.closest('button');if(!b||!KEYS||busy)return;const d=b.dataset;
 if(d.avt){readEv();const v=st.ev;v.av=v.av?0:1;avDraw();if(v.av&&v.who!=='b'&&avState()==='off'){await avTry(avOn);if(st.ev===v)avDraw()}}
 else if(d.avgo){readEv();await avTry(avOn);avDraw()}
 else if(d.avp){if(b.disabled)return;b.disabled=true;if(avState()==='on'){await avOff();toast('Avisos desligados neste telemóvel')}else if(await avTry(avOn)==='on')toast('Avisos ligados neste telemóvel');if(st.set==='avisos'&&b.isConnected)openSettings('avisos')}
 else if(d.avtt){ls.set('avt',ls.get('avt')==='0'?'':'0');openSettings('avisos');avSync().catch(()=>{})}
 else if(d.avtest){b.disabled=true;try{avSeen='';await avCheck();await req(g=>sb.from('reminders').insert({id:uuid(),user_id:ME}).abortSignal(g));toast('Teste pedido. Fecha a NOZ e espera.',4000)}catch(x){console.error(x);toast('Não consegui pedir o teste. '+nice(x),4000)}if(b.isConnected)b.disabled=false}});
document.addEventListener('change',e=>{if(st.ev&&$('avbox')&&['evh','evd','evu','avm','avd','avn','avu','avh'].includes(e.target.id)){const was=!!st.ev.time,v=st.ev;readEv();if(was!==!!v.time)avInit(v);avDraw()}});
// A tapped notification opens the calendar on that day.
function avGo(){const m=/^#dia=(\d{4}-\d\d-\d\d)?$/.exec(location.hash);if(m){st.go=m[1]||TODAY;history.replaceState(history.state,'',location.pathname+location.search)}if(!st.go||!KEYS)return;const d=st.go;st.go=null;close();st.tab='cal';st.space='me';st.cv='m';calGo(okDate(d)?d:TODAY);$('main').scrollTop=0}
if('serviceWorker'in navigator)navigator.serviceWorker.addEventListener('message',e=>{if(e.data&&'dia'in e.data){st.go=e.data.dia||TODAY;avGo()}});
window.avReady=1;

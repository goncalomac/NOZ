// Offline, "what changed", undo, passphrase change, months, links. Run with NOZ_DB=noz2 to run beside run.js.
const L=require('./lib');const S=__dirname+'/shots/';require('fs').mkdirSync(S,{recursive:true});
let ok=0,bad=0;const eq=(n,a,b)=>{const p=JSON.stringify(a)===JSON.stringify(b);p?ok++:bad++;console.log((p?'ok   ':'FAIL ')+n+(p?'':'  got '+JSON.stringify(a)+' want '+JSON.stringify(b)))};
const val=(p,x)=>p.evaluate(x),toast=(p,t)=>p.waitForFunction(t=>document.querySelector('#toast.on')?.textContent.includes(t),t),closed=p=>p.waitForFunction(()=>!document.querySelector('#sheet.on')&&!busy);
const SH='shared words for two';let PA='ana private words 1';const PR='rui private words 1';
const unlock=async(p,pp)=>{await p.waitForSelector('#f-unlock');for(const[k,v]of Object.entries({'g-pp':pp,'g-pp2':pp,'g-ps':SH,'g-ps2':SH}))if(await p.$('#'+k))await p.fill('#'+k,v);await p.click('#f-unlock .save');await p.waitForSelector('#app:not([hidden]) .hero');await p.waitForFunction(()=>!syncing)};
const login=async(p,e,w)=>{await p.waitForSelector('#f-login');await p.fill('#g-em',e);await p.fill('#g-pw',w);await p.click('#f-login .save')};
const exp=(p,o)=>p.evaluate(async o=>{const id=uuid();await commit([{id,shared:!!o.sh,rec:txRec({kind:'exp',cat:'food',d:TODAY,t:'X',amt:1000,...o})}]);render();return id},o);
const sync=p=>p.evaluate(async()=>{while(syncing)await new Promise(r=>setTimeout(r,20));await sync()});
(async()=>{await L.pool.query('delete from items');let env=await L.start();
try{
 const a=await L.phone(env,'ana',{serviceWorkers:'allow'});await login(a,'ana@example.com','test-ana');await unlock(a,PA);
 const r=await L.phone(env,'rui');await login(r,'rui@example.com','test-rui');await unlock(r,PR);
 eq('no popup the first time',await val(r,'document.querySelector("#pop").classList.contains("on")'),false);
 await a.evaluate(async()=>{await commit([{id:uuid(),rec:{type:'acc',n:'Banco',open:100000,ty:'Bank',gt:'none',ga:0}}]);render()});
 // 2. future entries
 const D=n=>val(a,`(()=>{const x=new Date();x.setDate(x.getDate()+${n});return x.getFullYear()+'-'+pad(x.getMonth()+1)+'-'+pad(x.getDate())})()`),fut=await D(40);
 await exp(a,{t:'Futuro',d:fut,acct:await val(a,'ACC[0].id')});eq('future expense not in balance',await val(a,'bal(ACC[0].id)'),100000);
 eq('future counts on its day',await val(a,`(()=>{const t=TODAY;TODAY='${fut}';const b=bal(ACC[0].id);TODAY=t;return b})()`),99000);
 // debt with goal 0, free names
 await a.evaluate(()=>openAcc(null));await a.fill('#an','Carro da Ana 🚗');await a.click('[data-t=Debt]');await a.fill('#ao','5000');await a.click('#asave');await toast(a,'sinal menos');await a.fill('#ao','-5000');await a.waitForTimeout(300);await a.screenshot({path:S+'30-acc.png'});eq('debt suggests goal 0',await a.inputValue('#ag'),'0');await a.click('#asave');await toast(a,'Conta guardada');await closed(a);
 const car="ACC.find(x=>x.n.startsWith('Carro'))",pr=()=>val(a,`(p=>[Math.round(p.pct*100),p.t,p.s].map(x=>String(x).replace(/\\s/g,' ')))(prog(${car}))`);eq('own name kept',await val(a,car+'.n'),'Carro da Ana 🚗');eq('debt starts empty',await pr(),['0','Faltam 5 000,00 €','Já pagaste 0,00 € de 5 000,00 €']);
 const car1=await val(a,car+'.id'),y=await D(-1);const tid=await a.evaluate(async([c,y])=>{const id=uuid();await commit([{id,rec:txRec({kind:'inc',cat:'otherinc',t:'Prestação',amt:125000,d:y,acct:c})}]);return id},[car1,y]);eq('part paid',await pr(),['25','Faltam 3 750,00 €','Já pagaste 1 250,00 € de 5 000,00 €']);
 await a.evaluate(()=>{st.space='me';st.tab='accounts';render()});await a.waitForTimeout(350);await a.screenshot({path:S+'31-accs.png'});await a.evaluate(()=>openAcc(ACC.find(x=>x.n.startsWith('Carro')).id));eq('goal 0 shown when editing',await a.inputValue('#ag'),'0');await a.click('[data-t=Debt]');eq('type can be removed',await a.$('.chip.on[data-t]'),null);await a.click('#asave');await toast(a,'Conta guardada');await closed(a);
 const t2=await a.evaluate(async([c,y])=>{const id=uuid();await commit([{id,rec:txRec({kind:'inc',cat:'otherinc',t:'Resto',amt:375000,d:TODAY,acct:c})}]);return id},[car1,y]);eq('all paid',(await pr()).slice(0,2),['100','Dívida paga']);
 await a.evaluate(()=>openAcc(ACC[0].id));await a.click('[data-gt=goal]');await a.fill('#ag','0');await a.click('#asave');await toast(a,'é para dívidas');await a.click('#sx');await closed(a);
 await a.evaluate(async ids=>{await commit([],ids);render()},[tid,t2,car1]);
 // 9. month by month
 await exp(a,{t:'MesPassado',d:await val(a,"addM(TODAY.slice(0,7),-1)+'-10'"),acct:await val(a,'ACC[0].id')});await exp(a,{t:'Hoje',acct:await val(a,'ACC[0].id')});
 await a.click('[data-tab=txs]');const names=()=>a.$$eval('#main .row .t b',x=>x.map(e=>e.firstChild.textContent));eq('this month only',await names(),['Hoje']);await a.screenshot({path:S+'20-mov.png'});await a.click('[data-tm="-1"]');eq('month before',await names(),['MesPassado']);
 while(await a.$('[data-tm="1"]:not([disabled])'))await a.click('[data-tm="1"]');eq('can go to scheduled',(await names()).includes('Futuro')&&/agendado/.test(await a.textContent('#main')),true);
 eq('no search box until asked',await a.$('#q'),null);await a.click('[data-so]');eq('search is focused',await val(a,'document.activeElement.id'),'q');await a.fill('#q','o');eq('search covers all months',(await names()).length,3);await a.waitForTimeout(200);await a.screenshot({path:S+'28-lupa.png'});await a.click('[data-so]');eq('closing clears the search',[await a.$('#q'),await val(a,'st.q')],[null,'']);
 // 1. link an account
 await exp(r,{t:'Taxi',sh:1,amt:4000,paid:'b',split:{a:2000,b:2000}});await exp(r,{t:'Pizza',sh:1,amt:3000,paid:'b',split:{a:1500,b:1500}});await exp(r,{t:'Oferta',sh:1,amt:500,paid:'b',split:{a:250,b:250}});await a.waitForFunction(()=>toLink().length===3);
 const b0=await val(a,'bal(ACC[0].id)');await a.click('[data-tab=home]');await a.screenshot({path:S+'21-home.png'});await a.click('.hero [data-tolink]');await a.waitForTimeout(350);await a.screenshot({path:S+'22-link.png'});
 const oid=await val(a,'T.find(t=>t.t==="Oferta").id');await a.selectOption(`[data-lk="${oid}"]`,'none');await toast(a,'Não conta');await a.waitForFunction(()=>!busy);await a.click('#lk-go');await toast(a,'Conta ligada');await closed(a);
 eq('linked: full amounts leave the balance, ignored one does not',[b0-await val(a,'bal(ACC[0].id)'),await val(a,'toLink().length')],[7000,0]);
 // 10. undo
 const n0=await val(a,'T.length'),bb=await val(a,'bal(ACC[0].id)');await a.evaluate(()=>openEdit(T.find(t=>t.t==='Taxi').id));await a.click('[data-del]');await a.click('[data-del]');await toast(a,'Movimento apagado');await r.waitForFunction(()=>!T.some(t=>t.t==='Taxi'));await a.waitForFunction(()=>!busy);await a.click('#undo');await toast(a,'Anulado');
 eq('undo restores entry and account',[await val(a,'T.length'),await val(a,'bal(ACC[0].id)')],[n0,bb]);await r.waitForFunction(()=>T.some(t=>t.t==='Taxi'));
 // 7. edit recurring
 await a.evaluate(async()=>{await commit([recRec({id:uuid(),t:'Renda',cat:'rent',kind:'exp',day:'01',shared:1,paid:'a',r:.5},TODAY.slice(0,7),90000)]);openRec()});await a.click('[data-redit]');await a.waitForTimeout(300);await a.screenshot({path:S+'23-rec.png'});await a.fill('#rx-a','950');await a.fill('#rx-d','31');await a.fill('#rx-r','60');await a.selectOption('#rx-k',{label:'Banco'});await a.click('#rx-s');await toast(a,'Alterações guardadas');await a.waitForFunction(()=>!busy);await a.click('#sx');
 await r.waitForFunction(()=>R[0]&&R[0].amt===95000);eq('recurring edited, other side swapped',await val(r,'[R[0].day,R[0].paid,Math.round(R[0].r*100),R[0].acct]'),['31','b',40,null]);eq('february is clamped',await val(a,"dayIn('2027-02','31')"),'2027-02-28');
 // 16. popup when opening
 await sync(r);if(await r.$('#pop.on'))await r.click('#popok');await r.evaluate(()=>{keysSave();return new Promise(k=>setTimeout(k,300))});await r.goto('about:blank');
 await exp(a,{t:'Cinema',sh:1,amt:1600,paid:'a',split:{a:800,b:800}});await exp(a,{t:'Segredo'});
 await a.evaluate(async()=>{await commit([{id:uuid(),shared:true,rec:{type:'ev',by:ME,who:'a',t:'Dentista',d:TODAY,time:'10:30',end:'',note:'',rep:'none',until:''}}]);const p=T.find(t=>t.t==='Pizza');await commit([{id:p.id,shared:true,rec:txRec({kind:'exp',t:'Pizza grande',cat:'food',amt:3500,d:p.d,paid:p.paid,split:{a:1750,b:1750}})}]);await commit([],[T.find(t=>t.t==='Oferta').id])});
 await r.goto(env.url);await r.waitForSelector('#pop.on');await r.waitForTimeout(250);await r.screenshot({path:S+'24-pop.png'});
 eq('popup lists added, changed, deleted; not private',(await r.$$eval('#pop .row',x=>x.map(e=>e.querySelector('b').textContent+':'+e.querySelector('.tag').textContent))).sort(),['Cinema:novo','Dentista:novo','Oferta:apagado','Pizza grande:mudou']);
 await r.goBack();await r.waitForFunction(()=>!document.querySelector('#pop.on'));eq('back closes popup',await val(r,'!!KEYS'),true);await r.waitForTimeout(200);await r.reload();await r.waitForSelector('.hero');await r.waitForFunction(()=>!syncing&&chan);await r.waitForTimeout(200);eq('shown once',await r.$('#pop.on'),null);
 eq('my own changes never pop up',(await sync(a),await a.$('#pop.on')),null);
 // 11. next events
 await a.evaluate(async()=>{const x=new Date();x.setDate(x.getDate()+3);await commit([{id:uuid(),shared:true,rec:{type:'ev',by:ME,who:'ab',t:'Jantar',d:x.getFullYear()+'-'+pad(x.getMonth()+1)+'-'+pad(x.getDate()),time:'20:00',end:'',note:'',rep:'weekly',until:''}}]);st.space='together'});await a.click('[data-tab=cal]');eq('next events listed',/Próximos eventos.*Jantar.*Jantar/s.test(await a.textContent('#main')),true);await a.screenshot({path:S+'25-cal.png',fullPage:true});
 // 4. offline
 await a.evaluate(()=>navigator.serviceWorker.ready.then(()=>{}));await a.evaluate(()=>{keysSave();return new Promise(k=>setTimeout(k,300))});const port=new URL(env.url).port;
 L.net.down=true;env.srv.closeAllConnections();await new Promise(k=>env.srv.close(k));
 await a.reload();await a.waitForSelector('.hero');eq('opens without internet, same numbers',await val(a,'bal(ACC[0].id)')<100000&&await val(a,'T.length')>4,true);await a.waitForFunction(()=>/Sem internet/.test(document.querySelector('.stat')?.textContent));
 await a.click('#fab');await a.fill('#amt','7');await a.fill('#ttl','SemRede');await a.click('#save');await toast(a,'Guardado');await closed(a);await exp(a,{t:'Partilhada offline',sh:1,paid:'a',split:{a:500,b:500}});await a.evaluate(()=>{const t=T.find(t=>t.t==='Hoje');return act(()=>commit([],[t.id]))});await a.screenshot({path:S+'26-offline.png'});
 eq('three wait',await val(a,'OUT.length'),3);eq('waiting data is encrypted',await val(a,'/SemRede|offline/.test(JSON.stringify(OUT))'),false);
 await a.reload();await a.waitForSelector('.hero');eq('still there after reopening',await val(a,"[OUT.length,T.some(t=>t.t==='SemRede'),T.some(t=>t.t==='Hoje')]"),[3,true,false]);
 L.net.down=false;env.srv.listen(+port);await sync(a);eq('sent when back',[await val(a,'OUT.length'),await val(a,"T.some(t=>t.t==='SemRede')"),await a.$('.stat')],[0,true,null]);await r.waitForFunction(()=>T.some(t=>t.t==='Partilhada offline'));eq('partner receives it',1,1);
 // expired session offline must not sign out
 // server refuses one change: kept, shown, others go on
 await a.evaluate(async()=>{OUT.push({rows:[{id:uuid(),owner:'99999999-9999-4999-8999-999999999999',shared:false,blob:'n1.a.b'}],dels:[],ins:false,at:new Date().toISOString()});await sync();});eq('refused change is reported',/recusada/.test(await a.textContent('.stat')),true);await a.click('[data-outbox]');await a.click('#ox-drop');await a.click('#ox-drop');await a.waitForFunction(()=>!OUT.length);
 await a.waitForFunction(()=>!syncing);
 // 6. change passphrase, with a second phone of the same person
 const a2=await L.phone(env,'ana2');await login(a2,'ana@example.com','test-ana');await unlock(a2,PA);if(await a2.$('#pop.on'))await a2.click('#popok');
 const tl=await val(a,'T.length'),NEW='uma frase nova bem longa';await a.evaluate(()=>openSettings('seguranca'));await a.click('#s-np');await a.waitForTimeout(300);await a.screenshot({path:S+'27-pass.png'});
 const ch=async(c,n,m)=>{await a.fill('#np-0',c);await a.fill('#np-1',n);await a.fill('#np-2',m||n);await a.click('#f-pass .save')};const pm=x=>a.waitForFunction(x=>document.querySelector('#pmsg').textContent.includes(x),x);
 await ch('errada errada 1',NEW);await pm('atual não está certa');await ch(PA,NEW,'outra');await pm('não são iguais');await ch(PA,SH);await pm('diferente da partilhada');L.net.down=true;await ch(PA,NEW);await pm('Precisas de internet');L.net.down=false;eq('refusals',1,1);
 await ch(PA,NEW);await toast(a,'Frase privada mudada');eq('nothing lost',[await val(a,'T.length'),await val(a,'BAD')],[tl,0]);
 await a2.waitForSelector('#f-unlock');eq('other phone asks for the new one',/mudada noutro/.test(await a2.textContent('#gmsg')),true);await a2.fill('#g-pp',PA);await a2.click('#f-unlock .save');await a2.waitForFunction(()=>/não está certa/.test(document.querySelector('#gmsg').textContent));await unlock(a2,NEW);eq('new one opens everything',[await val(a2,'T.length'),await val(a2,'BAD'),await val(a2,'ACC.length')],[tl,0,1]);
 await sync(r);eq('partner unaffected',[await val(r,'BAD'),await val(r,'!!KEYS')],[0,true]);
 // session ended elsewhere: back to sign-in, nothing deleted
 await a2.evaluate(()=>{sb.auth.signOut({scope:'local'})});await a2.waitForSelector('#f-login');eq('ended session goes to sign-in',/sessão terminou/.test(await a2.textContent('#gmsg')),true);
 // no access must not look like everything was deleted
 await L.pool.query("delete from members where email='rui@example.com'");await sync(r);await r.waitForSelector('#f-login');await L.pool.query("insert into members values('rui@example.com')");eq('removed member is sent to sign-in',1,1);
}catch(x){bad++;console.log('CRASH',x.stack.slice(0,700));for(const c of env.browser.contexts())for(const p of c.pages())console.log(await p.evaluate(()=>[document.querySelector('#toast')?.textContent,document.querySelector('#gmsg')?.textContent,typeof OUT!=='undefined'&&OUT.map(o=>o.err),typeof syncing!=='undefined'&&syncing]).catch(()=>0))}
const real=L.errs.filter(x=>!/fetch|AuthRetry|offline|ERR_/i.test(x));eq('no page errors',real,[]);console.log(ok,'passed',bad,'failed');await env.browser.close();env.srv.close();await L.pool.end()})();

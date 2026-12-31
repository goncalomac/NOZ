const L=require('./lib'),fs=require('fs');const S=__dirname+'/shots/';fs.mkdirSync(S,{recursive:true});
let ok=0,bad=0;const eq=(n,a,b)=>{const p=JSON.stringify(a)===JSON.stringify(b);p?ok++:bad++;console.log((p?'ok   ':'FAIL ')+n+(p?'':'  got '+JSON.stringify(a)+' want '+JSON.stringify(b)))};
const login=async(p,e,w)=>{await p.fill('#g-em',e);await p.fill('#g-pw',w);await p.click('#f-login .save')};
const PP={ana:'ana private words 1',rui:'rui private words 1',sh:'shared words for two'};
const app=p=>p.waitForSelector('#app:not([hidden]) .hero');
const toast=(p,t)=>p.waitForFunction(t=>document.querySelector('#toast.on')?.textContent.includes(t),t);
const val=(p,x)=>p.evaluate(x);
const closed=p=>p.waitForFunction(()=>!document.querySelector('#sheet.on'));
async function acct(p,n,o){await p.evaluate(()=>{st.space='me';st.tab='accounts';render()});await p.click('[data-addacc]');await p.fill('#an',n);await p.fill('#ao',o);await p.click('#asave');await toast(p,'Conta guardada');await closed(p)}
async function add(p,{amt,t,space='me',cat,paid,acct,sm,pv,kind,rep,date}){await p.evaluate(s=>{st.space=s;st.tab='home';render()},space);await p.click('#fab');if(kind)await p.click(`[data-k=${kind}]`);await p.fill('#amt',amt);
 if(cat){if(!await p.$(`#sheet [data-c=${cat}]`))await p.click('[data-mc]');await p.click(`#sheet [data-c=${cat}]`)}
 if(paid)await p.selectOption('#paid',paid);if(acct!==undefined)await p.selectOption('#acct',acct===''?'':{label:acct});if(sm){await p.click(`[data-sm=${sm}]`);await p.fill('#sa',pv)}
 if(rep)await p.click('[data-rp]');if(t)await p.fill('#ttl',t);if(date)await p.fill('#dt',date);await p.click('#save');await toast(p,'Guardado');await closed(p)}
const bal=(p,n)=>p.evaluate(n=>bal(ACC.find(a=>a.n===n).id),n);
(async()=>{await L.pool.query('delete from items');const env=await L.start();
 try{
 const a=await L.phone(env,'ana');
 await a.waitForSelector('#f-login');await a.screenshot({path:S+'1-login.png'});
 await login(a,'ana@example.com','nope');await a.waitForFunction(()=>/palavra-passe errados/.test(document.querySelector('#gmsg').textContent));eq('wrong password message',1,1);
 L.net.down=true;await login(a,'ana@example.com','test-ana');await a.waitForFunction(()=>/Sem ligação/.test(document.querySelector('#gmsg').textContent));eq('offline message',1,1);L.net.down=false;
 const e=await L.phone(env,'eve');await e.waitForSelector('#f-login');await login(e,'eve@example.com','test-eve');await e.waitForFunction(()=>/lista autorizada/.test(document.querySelector('#gmsg')?.textContent));eq('stranger refused',1,1);await e.context().close();
 await login(a,'Ana@example.com ','test-ana');await a.waitForSelector('#f-unlock');await a.screenshot({path:S+'2-create.png',fullPage:true});
 const un=async(p,o)=>{for(const k in o)await p.fill('#'+k,o[k]);await p.click('#f-unlock .save')};
 await un(a,{'g-pp':'short','g-pp2':'short','g-ps':PP.sh,'g-ps2':PP.sh});eq('short refused',/pelo menos 12/.test(await a.textContent('#gmsg')),true);
 await un(a,{'g-pp':PP.ana,'g-pp2':PP.ana,'g-ps':PP.ana,'g-ps2':PP.ana});eq('same refused',/duas frases diferentes/.test(await a.textContent('#gmsg')),true);
 await un(a,{'g-pp':PP.ana,'g-pp2':PP.ana,'g-ps':PP.sh,'g-ps2':PP.sh});await app(a);eq('ana in',await val(a,'U.a'),'Ana');await a.screenshot({path:S+'3-empty.png'});
 const r=await L.phone(env,'rui');await r.waitForSelector('#f-login');await login(r,'rui@example.com','test-rui');await r.waitForSelector('#f-unlock');
 eq('rui only enters the shared one',[!!await r.$('#g-pp2'),!!await r.$('#g-ps2')],[true,false]);
 await un(r,{'g-pp':PP.rui,'g-pp2':PP.rui,'g-ps':'not the right words'});await r.waitForFunction(()=>/frase partilhada não está certa/.test(document.querySelector('#gmsg').textContent));eq('wrong shared refused',1,1);
 await un(r,{'g-ps':PP.sh});await app(r);
 // money
 await acct(a,'Checking <b>&"x"','1000,50');const N='Checking ‹b›&”x”';eq('odd name shown safely',await val(a,'ACC[0].n'),N);await acct(a,'Savings','-20');
 await acct(r,'Bank','500');
 eq('open balances',[await bal(a,N),await bal(a,'Savings'),await bal(r,'Bank')],[100050,-2000,50000]);
 eq('partner has no private accounts',await val(r,'ACC.length'),1);
 await add(a,{amt:'10,01',t:'Dinner <img src=x onerror=alert(1)>',space:'together',cat:'food'});
 eq('payer pays all',await bal(a,N),100050-1001);
 await r.waitForFunction(()=>T.length===1);eq('live to rui, swapped',await val(r,'({p:T[0].paid,s:T[0].split,f:T[0].fund,n:net()})'),{p:'b',s:{a:500,b:501},f:{a:null,b:null},n:-500});
 eq('ana net',await val(a,'net()'),500);eq('rui bank untouched',await bal(r,'Bank'),50000);
 // rui logs one that Ana paid; Ana unaffected until picking
 await add(r,{amt:'40',t:'Taxi',space:'together',cat:'transport',paid:'b'});await a.waitForFunction(()=>T.length===2);
 eq('ana balance unchanged until picked',await bal(a,N),99049);
 await a.evaluate(()=>{st.tab='txs';st.space='me';render()});await a.click('button:has-text("Taxi")');await a.selectOption('#acct',{label:N});await a.click('#save');await toast(a,'Alterações guardadas');
 eq('ana picks: full amount',await bal(a,N),95049);await r.waitForTimeout(150);eq('rui still sees his view',await val(r,'(t=>[t.paid,t.split,t.fund.a===ACC[0].id])(T.find(t=>t.t==="Taxi"))'),['b',{a:2000,b:2000},true]);
 eq('net both',[await val(a,'net()'),await val(r,'net()')],[2500,-2500]);
 eq('ana spent only shares',await val(a,'sum(view("me").filter(t=>t.kind==="exp").map(t=>t.my))'),2501);
 // percent split, income, private expense
 await add(a,{amt:'33.33',t:'Trip',space:'together',cat:'travel',sm:'pct',pv:'70'});eq('70% split',await val(a,'T.find(t=>t.t==="Trip").split'),{a:2333,b:1000});
 await add(a,{amt:'2000',t:'Pay',kind:'inc',acct:N});await add(a,{amt:'5',t:'SecretCoffee',cat:'food',acct:'Savings'});
 eq('balances',[await bal(a,N),await bal(a,'Savings')],[95049-3333+200000,-2500]);
 await r.waitForFunction(()=>T.some(t=>t.t==='Trip'));eq('rui cannot see private',await val(r,'[...ROWS.values()].some(x=>/Secret|Checking|Savings/.test(JSON.stringify(x))||x.owner!==ME&&!x.shared)'),false);
 await a.click('#fab');await a.fill('#amt','12.345');await a.click('#save');await toast(a,'Escreve um valor');eq('bad amount refused',1,1);await a.click('#sx');await closed(a);await a.click('#fab');eq('left halfway: still there',await a.inputValue('#amt'),'12.345');await a.click('#dr-x');await a.click('#sx');
 // edit splits, flip shared->private
 await a.evaluate(()=>openEdit(T.find(t=>t.t==='Trip').id));await a.click('[data-s="0"]');await a.click('#save');await closed(a);
 await r.waitForFunction(()=>!T.some(t=>t.t==='Trip'));eq('made private: gone from partner',await val(a,'!!T.find(t=>t.t==="Trip").shared'),false);
 // settle: record only, then into an account
 await r.evaluate(()=>{st.tab='home';st.space='together';render()});await r.click('#settle');eq('settle prefilled',await r.inputValue('#pamt'),'25,00');
 const hold=async p=>{await p.waitForTimeout(400);const x=await(await p.$('#phold')).boundingBox();await p.mouse.move(x.x+50,x.y+20);await p.mouse.down();await p.waitForTimeout(1100);await p.mouse.up();await toast(p,'Pagamento registado')};
 await hold(r);await a.waitForFunction(()=>net()===0);eq('settled, balances unchanged',[await bal(r,'Bank'),await bal(a,N)],[50000,95049-3333+200000]);
 await a.evaluate(()=>openEdit(T.find(t=>t.kind==='pay').id));await a.selectOption('#pacct',{label:'Savings'});await a.click('#psave');await toast(a,'Alterações guardadas');eq('payment into account',await bal(a,'Savings'),0);
 // transfer
 await a.evaluate(()=>{st.space='me';st.tab='accounts';render()});await a.click('[data-tr]');await a.fill('#tam','100');await a.click('#trsave');await toast(a,'Transferência guardada');eq('transfer',[await bal(a,N),await bal(a,'Savings')],[281716,10000]);
 // recurring, on both phones
 const pm=await val(a,'addM(TODAY.slice(0,7),-2)');await add(a,{amt:'90.01',t:'Rent',space:'together',cat:'bills',rep:1,date:pm+'-31'>pm+'-28'?pm+'-28':pm});
 await r.waitForFunction(()=>due().length===1);await r.evaluate(()=>openRec());await r.screenshot({path:S+'6-rec.png'});
 await a.evaluate(()=>openRec());await Promise.all([r,a].map(p=>p.evaluate(()=>document.querySelector('[data-rok]').click())));
 await a.waitForTimeout(700);eq('confirmed on both phones once',[await val(a,'T.filter(t=>t.t==="Rent").length'),await val(r,'T.filter(t=>t.t==="Rent").length'),await val(a,'R[0].last'),await val(r,'R[0].last')],[2,2,await val(a,`addM('${pm}',1)`),await val(a,`addM('${pm}',1)`)]);
 await a.evaluate(m=>confirmRec(R[0],9001,m),await val(a,'R[0].last'));await toast(a,'Já foi adicionado');eq('stale confirm adds nothing',await val(a,'T.filter(t=>t.t==="Rent").length'),2);eq('recurring payer same',[await val(a,'T.filter(t=>t.t==="Rent").map(t=>t.paid).join()'),await val(r,'T.filter(t=>t.t==="Rent").map(t=>t.paid).join()')],['a,a','b,b']);await a.click('#sx');await r.click('#sx');
 // categories
 await a.evaluate(()=>openCats('exp'));await a.click('[data-nc]');await a.fill('#cn','Coffee');await a.selectOption('#cp','food');await a.click('#csave');await toast(a,'Categoria guardada');await a.click('#sx');
 await r.waitForFunction(()=>Object.values(CAT).some(c=>c[0]==='Coffee'));const ck=await val(r,'Object.keys(CAT).find(k=>CAT[k][0]==="Coffee")');await r.evaluate(()=>{st.space='me';st.tab='home';render()});await r.click('#fab');await r.fill('#amt','3');await r.click('#sheet [data-c=food]');await r.click(`#sheet [data-c=${ck}]`);await r.fill('#ttl','Latte');await r.click('#save');await closed(r);
 await a.evaluate(k=>openCatEd(k,null,false),ck);await a.click('#cdel');eq('offers the category above it',await a.inputValue('#cto'),'food');await a.click('#cdgo');await toast(a,'Categoria apagada');await a.click('#sx');await r.waitForFunction(()=>T.find(t=>t.t==='Latte').cat==='food');eq('deleted category falls back on partner phone',1,1);
 // names, events
 await a.evaluate(()=>openSettings('perfil'));await a.fill('#pn-b','Rui P');await a.press('#pn-b','Tab');await toast(a,'Nome guardado');await r.waitForFunction(()=>U.a==='Rui P'&&U.b==='Ana');eq('names swap',1,1);await a.click('[data-pcol="a|#D4574B"]');await r.waitForFunction(()=>st.pc.b==='#D4574B');await a.click('#sx');
 const ev=async(p,sp,t,h,who)=>{await p.click('[data-tab=cal]');await p.click(`[data-sp=${sp}]`);await p.click('[data-addev]');await p.fill('#evt',t);if(h)await p.fill('#evh',h);if(who)await p.click(`[data-evw=${who}]`);await p.click('#evsave');await toast(p,'Evento adicionado');await closed(p)};
 await ev(a,'me','Dentista','10:30');await ev(a,'together','Cinema','20:00');await r.waitForFunction(()=>EV.length===2);await ev(r,'me','Futebol','19:00');await ev(r,'partner','Consulta','15:00');await a.waitForFunction(()=>EV.length===4);
 const see=async(p,sp)=>{await p.click('[data-tab=cal]');await p.click(`[data-sp=${sp}]`);return p.$$eval('.evr .tt b',x=>x.map(e=>e.textContent))};
 eq('my tab: mine and ours',await see(a,'me'),['DentistaAna','ConsultaAna','Cinemaos dois']);await a.screenshot({path:S+'5a-cal.png'});eq('partner tab',await see(a,'partner'),['FutebolRui P','Cinemaos dois']);
 eq('same from the other phone',[await see(r,'me'),await see(r,'partner')],[['FutebolRui P','Cinemaos dois'],['DentistaAna','ConsultaAna','Cinemaos dois']]);
 eq('together: only busy for individual ones',await see(a,'together'),['OcupadoAna','OcupadoAna','OcupadoRui P','Cinemaos dois']);
 eq('together: red times are the individual ones',await a.$$eval('.evr .tm.neg b',x=>x.map(e=>[e.textContent,getComputedStyle(e).color])),[['10:30','rgb(212, 87, 75)'],['15:00','rgb(212, 87, 75)'],['19:00','rgb(212, 87, 75)']]);await a.waitForTimeout(300);await a.screenshot({path:S+'5-cal.png'});
 await see(r,'partner');await r.click('button.evr:has-text("Dentista")');await r.screenshot({path:S+'5b-event.png'});await r.click('[data-evw=ab]');await r.click('#evsave');await toast(r,'Evento guardado');await closed(r);await a.waitForFunction(()=>EV.find(e=>e.t==='Dentista').who==='ab');eq('change to both',(await see(a,'together'))[0],'Dentistaos dois');
 // budget
 await a.evaluate(()=>openAcc(ACC[0].id));await a.click('[data-gt=budget]');await a.fill('#ag','500');await a.click('#asave');await closed(a);
 // export
 await a.evaluate(()=>openSettings('dados'));const[d]=await Promise.all([a.waitForEvent('download'),a.click('#sheet [data-export]')]);const f=S+'x.xlsx';await d.saveAs(f);const X=require('./xlsx-0.18.5.js').read(fs.readFileSync(f));eq('excel',[X.SheetNames.length,Math.round(X.Sheets.Contas.D5.v*100)===await bal(a,N)],[9,true]);await a.click('#sx');
 await a.click('[data-tab=home]');await a.click('[data-sp=me]');await a.click('#fab');await a.fill('#amt','7');await a.click('#save');await toast(a,'Guardado');await closed(a);
 await a.waitForTimeout(400);await a.screenshot({path:S+'4-home.png',fullPage:false});await a.evaluate(()=>{document.querySelector('#main').scrollTop=1e5});await a.waitForTimeout(100);await a.screenshot({path:S+'4b-home.png'});
 await a.evaluate(()=>{st.tab='txs';render()});await a.screenshot({path:S+'7-activity.png'});
 // server only has ciphertext
 const rows=(await L.pool.query('select * from items')).rows;eq('stored data is unreadable',rows.every(x=>/^n1\.[\w+/=]+\.[\w+/=]+$/.test(x.blob)),true);eq('nothing readable or passphrase sent',/Dinner|Secret|Rent|passphrase|private words|shared words/.test(L.net.log.join()),false);
 eq('injected html did nothing',await a.$('#main img'),null);
 // reload: locked; keep: open
 const snap=await val(a,'JSON.stringify([ACC.map(x=>bal(x.id)),net(),T.length])');await a.reload();await a.waitForSelector('#f-unlock');eq('locked again after reload',!!await a.$('#g-pp2'),false);
 eq('only private asked',await a.$('#g-ps'),null);await a.screenshot({path:S+'8-unlock.png'});await un(a,{'g-pp':PP.rui});await a.waitForFunction(()=>/frase privada não está certa/.test(document.querySelector('#gmsg').textContent));await a.check('#g-keep');await un(a,{'g-pp':PP.ana});await app(a);
 L.net.maxRows=7;await a.reload();await app(a);eq('stays unlocked, paging, same numbers',await val(a,'JSON.stringify([ACC.map(x=>bal(x.id)),net(),T.length])'),snap);L.net.maxRows=1000;
 // someone set up before this change is asked for the shared one once, then never again
 await L.pool.query('delete from items where id=$1',[await val(r,'spId()')]);await r.evaluate(async()=>{clearTimeout(cacheT);await kv('data','readwrite',x=>x.clear());ls.del('me')});await r.reload();await r.waitForSelector('#f-unlock');eq('older setup asks both',[!!await r.$('#g-ps'),!!await r.$('#g-pp2')],[true,false]);
 await un(r,{'g-pp':PP.rui,'g-ps':PP.sh});await app(r);await r.evaluate(()=>openSettings('seguranca'));await r.click('#s-sp');eq('settings shows shared passphrase',await r.textContent('#sp-t'),PP.sh);await r.screenshot({path:S+'9-settings.png',fullPage:true});
 await r.click('#s-lock');await r.waitForSelector('#f-unlock');eq('then only private',await r.$('#g-ps'),null);await un(r,{'g-pp':PP.rui});await app(r);eq('shared data opens',await val(r,'BAD===0&&T.some(t=>t.shared)'),true);
 eq('partner gets no private keys record',await val(a,'[...ROWS.values()].filter(x=>x.rec.type==="sharedpass").length'),1);
 // delete
 const t0=await val(r,'T.length');await a.evaluate(()=>openEdit(T.find(t=>t.t.startsWith('Dinner')).id));await a.click('[data-del]');await a.click('[data-del]');await toast(a,'Movimento apagado');await r.waitForFunction(n=>T.length===n-1,t0);eq('delete reaches partner',1,1);
 // install and Back button
 const cdp=await a.context().newCDPSession(a);eq('installable',(await cdp.send('Page.getInstallabilityErrors')).installabilityErrors.map(x=>x.errorId).filter(x=>x!=='in-incognito'),[]);
 const man=await cdp.send('Page.getAppManifest');eq('manifest clean',[man.errors,JSON.parse(man.data).display],[[],'standalone']);
 for(let i=0;i<2;i++){await a.click('#fab');await a.waitForSelector('#sheet.on');await a.goBack();await closed(a);eq('back closes the panel, app stays',await val(a,'!!KEYS&&!document.querySelector("#app").hidden'),true)}
 await a.click('#fab');await a.click('#sx');await closed(a);await a.waitForTimeout(100);await a.click('#fab');await a.waitForTimeout(200);eq('panel reopens after closing',await val(a,'document.querySelector("#sheet").classList.contains("on")'),true);await a.click('#sx');await closed(a);
 await a.click('[data-tab=home]');eq('NOZ title, no logo',[await a.textContent('.top0'),await a.$('#app .logo')],['NOZ',null]);
 await a.evaluate(()=>openEdit(T.find(t=>t.shared).id));await a.waitForTimeout(400);await a.screenshot({path:S+'10-edit.png'});await a.click('#sx');await closed(a);
 // income per month
 await a.evaluate(()=>{st.space='me';st.tab='home';st.gr=6;render()});await a.click('[data-gk=inc]');const bars=()=>a.$$eval('svg[aria-label$="por mês"] rect',x=>x.filter(e=>+e.getAttribute('height')>0).length);
 eq('income chart',[await a.textContent('.sec'),await bars(),await a.$$eval('[data-gc]',x=>x.every(b=>b.dataset.gc==='all'||CAT[b.dataset.gc][3]==='inc'))],['Receitas por mês',1,true]);await a.evaluate(()=>document.querySelector('[data-gk]').scrollIntoView({block:'center'}));await a.screenshot({path:S+'12-inc.png'});
 await a.click('[data-gc=salary]');eq('income by category',await bars(),1);await a.click('[data-gk=exp]');eq('back to spending',[await a.textContent('.sec'),await val(a,'st.gc')],['Gastos por mês',null]);await a.click('[data-gk=inc]');await a.click('[data-sp=together]');eq('no private income in together',[await a.textContent('.sec'),await a.$('[data-gk]')],['Gastos por mês',null]);
 // every screen renders
 for(const p of[a,r])for(const s of['me','partner','together'])for(const t of['home','txs','cal','accounts','more'])await p.evaluate(([s,t])=>{st.space=s;st.tab=t;render()},[s,t]);
 await a.evaluate(()=>openSettings());await Promise.all([a.waitForNavigation(),a.click('#s-out')]);await a.waitForSelector('#f-login');eq('signed out, keys wiped',await val(a,'KEYS===null&&ROWS.size===0'),true);await a.reload();await a.waitForSelector('#f-login');
 }catch(x){bad++;console.log('CRASH',x.stack.slice(0,900));for(const c of env.browser.contexts())for(const p of c.pages())console.log(await p.evaluate(()=>[document.querySelector('#toast')?.textContent,document.querySelector('#gmsg')?.textContent]).catch(()=>0))}
 const real=L.errs.filter(x=>!/fetch|AuthRetry|invalid_cred/i.test(x));eq('no page errors',real,[]);console.log(ok,'passed',bad,'failed');await env.browser.close();env.srv.close();await L.pool.end()})();

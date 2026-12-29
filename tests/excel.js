// Excel file, restoring a copy, hidden values, settings pages. Run with NOZ_DB=noz3.
const L=require('./lib'),{execFileSync}=require('child_process'),fs=require('fs');const S=__dirname+'/shots/';fs.mkdirSync(S,{recursive:true});
let ok=0,bad=0;const eq=(n,a,b)=>{const p=JSON.stringify(a)===JSON.stringify(b);p?ok++:bad++;console.log((p?'ok   ':'FAIL ')+n+(p?'':'  got '+JSON.stringify(a)+' want '+JSON.stringify(b)))};
const val=(p,x)=>p.evaluate(x),toast=(p,t)=>p.waitForFunction(t=>document.querySelector('#toast.on')?.textContent.includes(t),t),closed=p=>p.waitForFunction(()=>!document.querySelector('#sheet.on')&&!busy);
const SH='shared words for two',PA='ana private words 1';
const unlock=async(p,pp)=>{await p.waitForSelector('#f-unlock');for(const[k,v]of Object.entries({'g-pp':pp,'g-pp2':pp,'g-ps':SH,'g-ps2':SH}))if(await p.$('#'+k))await p.fill('#'+k,v);await p.click('#f-unlock .save');await p.waitForSelector('#app:not([hidden]) .hero');await p.waitForFunction(()=>!syncing)};
const login=async(p,e,w)=>{await p.waitForSelector('#f-login');await p.fill('#g-em',e);await p.fill('#g-pw',w);await p.click('#f-login .save')};
const save=async(p,f)=>{await p.evaluate(()=>openSettings('dados'));const[d]=await Promise.all([p.waitForEvent('download'),p.click('#sheet [data-export]')]);await d.saveAs(S+f);await toast(p,'Excel guardado');await p.waitForFunction(()=>/Última cópia.*(de \d{4})/.test(document.querySelector('#sheet').textContent));return d.suggestedFilename()};
const pick=async(p,f)=>{await p.evaluate(()=>openSettings('dados'));await p.setInputFiles('#rb-f',f)};
const snap=p=>p.evaluate(()=>JSON.stringify([ACC.map(a=>[a.n,bal(a.id)]).sort(),T.map(t=>[t.kind,t.t,t.amt,t.d,t.paid,t.split,t.kind==='tr'?nmA(t.from)+nmA(t.to):t.from,t.acct?nmA(t.acct):0,t.fund&&t.fund.a?nmA(t.fund.a):0]).map(x=>JSON.stringify(x)).sort(),EV.map(e=>[e.t,e.d,e.who]).sort(),R.map(r=>[r.t,r.amt,r.paid,Math.round(r.r*100)]).sort(),net(),U,Object.keys(CAT).length]));
(async()=>{await L.pool.query("delete from items;delete from members where email='eve@example.com'");const env=await L.start();
try{
 const a=await L.phone(env,'ana'),r=await L.phone(env,'rui');await login(a,'ana@example.com','test-ana');await unlock(a,PA);await login(r,'rui@example.com','test-rui');await unlock(r,'rui private words 1');
 // 14 months of made-up life
 await a.evaluate(async()=>{const day=(m,d)=>dayIn(m,pad(d)),cur=TODAY.slice(0,7),B=uuid(),P=uuid(),C=uuid(),up=[];let q=7;const rnd=(x,y)=>{q=(q*16807)%2147483647;return x+q%(y-x)};
  await savePeople({a:{n:'Ana',c:''},b:{n:'Rui',c:''}});await saveCat('ginasio',{n:'Ginásio *novo*',i:'🏋️',c:'#8A5CD6',k:'exp',p:''});
  [[B,'Banco & "Cia" 🏦',120000,'Bank','none',0],[P,'=Férias',300000,'Savings','goal',800000],[C,'Carro',-900000,'Debt','goal',0]].forEach(([id,n,open,ty,gt,ga])=>up.push({id,rec:{type:'acc',n,open,ty,gt,ga}}));
  for(let i=13;i>=0;i--){const m=addM(cur,-i),tx=(o,sh)=>{const id=uuid();up.push({id,shared:!!sh,rec:txRec(o)});return id};
   tx({kind:'inc',t:'Salário',cat:'salary',amt:165000+rnd(0,9000),d:day(m,1),acct:B});if(i%4===0)tx({kind:'inc',t:'Site',cat:'freelance',amt:rnd(9000,60000),d:day(m,12),acct:B});
   tx({kind:'tr',t:'Transfer',amt:20000,from:B,to:P,d:day(m,2)});tx({kind:'tr',t:'Transfer',amt:25000,from:B,to:C,d:day(m,3)});
   for(let k=0;k<7;k++){const c=['food','food','transport','fun','health','shopping','ginasio'][k];tx({kind:'exp',t:'Compra '+k,cat:c,amt:rnd(700,9000),d:day(m,4+3*k),acct:B})}
   let A=rnd(60000,80001);let id=tx({kind:'exp',t:'Renda',cat:'rent',amt:A,d:day(m,1),paid:'a',split:{a:Math.round(A/2),b:A-Math.round(A/2)}},1);if(i>1)up.push({id:await linkId(id),rec:{type:'link',tx:id,acct:B}});
   if(i%3===0)tx({kind:'pay',t:'Pay',amt:rnd(9000,60000),from:'b',to:'a',note:'MB WAY',d:day(m,20)},1)}
  up.push({id:uuid(),rec:txRec({kind:'exp',t:'Seguro',cat:'bills',amt:45000,d:day(addM(cur,1),9),acct:B})});
  up.push({id:uuid(),shared:true,rec:{type:'ev',by:ME,who:'a',t:'Dentista',d:TODAY,time:'10:30',end:'11:00',note:'',rep:'none',until:''}},{id:uuid(),shared:true,rec:{type:'ev',by:ME,who:'ab',t:'Jantar',d:TODAY,time:'',end:'',note:'casa',rep:'weekly',until:day(addM(cur,3),1)}});
  up.push({id:uuid(),shared:true,rec:{type:'rec',by:ME,t:'Internet',cat:'internet',kind:'exp',amt:3500,day:'08',last:cur,r:.6,paid:'a'}});await commit(up);render()});
 await r.evaluate(async()=>{const up=[];for(let i=13;i>=0;i--){const A=8000+i*713;up.push({id:uuid(),shared:true,rec:txRec({kind:'exp',t:'Supermercado',cat:'food',amt:A,d:dayIn(addM(TODAY.slice(0,7),-i),'15'),paid:'a',split:{a:Math.round(A*.4),b:A-Math.round(A*.4)}})})}up.push({id:uuid(),shared:true,rec:txRec({kind:'pay',t:'Pay',amt:5000,from:'a',to:'b',d:TODAY,note:''})});await commit(up)});
 await a.waitForFunction(()=>T.filter(t=>t.t==='Supermercado').length===14);await a.waitForTimeout(100);
 // the file
 eq('file name',await save(a,'noz.xlsx'),'NOZ '+await val(a,'TODAY')+'.xlsx');await a.screenshot({path:S+'40-dados.png'});
 const chk=execFileSync('python3',['-I',__dirname+'/check_xlsx.py',S+'noz.xlsx',S],{encoding:'utf8'}).trim().split('\n').map(JSON.parse)[0];
 eq('sheets',chk.sheets,['Resumo','Por mês','Categorias','Movimentos','Contas','Nós os dois','Movimentos fixos','Calendário','Cópia NOZ']);eq('formulas give the same as the app',chk.wrong,[]);eq('has formulas and 4 charts',[chk.formulas>150||chk.formulas,chk.charts],[true,4]);
 eq('totals match the app',[chk.saldo,chk.deve],await val(a,'[ACC.reduce((s,x)=>s+bal(x.id),0),Math.abs(net())]'));
 eq('encrypted copy hides words',/Dentista|Salário|sharedpass/.test(chk.copy),false);
 // restore: nothing missing, then after losing and changing things
 const was=await snap(a);await pick(a,S+'noz.xlsx');await a.waitForSelector('text=Está tudo igual');await a.click('#sx');await closed(a);
 await a.evaluate(async()=>{const s=T.filter(t=>t.t==='Compra 0'||t.t==='Dentista'||t.t==='Renda').map(t=>t.id);await commit([],[...s,ACC.find(x=>x.n==='Carro').id,EV.find(e=>e.t==='Dentista').id]);const t=T.find(t=>t.t==='Salário');await commit([{id:t.id,rec:txRec({kind:'inc',t:'Mudado',cat:'salary',amt:1,d:t.d,acct:t.acct})}]);await commit([{id:uuid(),rec:txRec({kind:'exp',t:'Depois da cópia',cat:'food',amt:100,d:TODAY})}])});
 await pick(a,S+'noz.xlsx');await a.waitForSelector('#rb-miss');await a.waitForTimeout(300);await a.screenshot({path:S+'41-repor.png'});eq('says what is missing',/28 movimentos, 1 conta, 1 evento/.test(await a.textContent('#sheet'))&&/Estão diferentes1 movimento/.test(await a.textContent('#sheet')),true);
 await a.click('#rb-miss');await toast(a,'30 registos repostos');await closed(a);eq('changed one stays',await val(a,"T.filter(t=>t.t==='Mudado').length"),1);
 // same file after another program saved it again
 execFileSync('soffice',['--headless','--convert-to','xlsx:Calc MS Excel 2007 XML','--outdir',S+'re',S+'noz.xlsx'],{stdio:'ignore'});
 await pick(a,S+'re/noz.xlsx');await a.click('#rb-all');await toast(a,'1 registo reposto');await closed(a);eq('newer entry kept',await val(a,"T.some(t=>t.t==='Depois da cópia')"),true);
 await a.evaluate(async()=>{await commit([],[T.find(t=>t.t==='Depois da cópia').id])});eq('everything as before',await snap(a)===was,true);await r.waitForFunction(()=>T.filter(t=>t.t==='Renda').length===14);
 // wrong files
 fs.writeFileSync(S+'bad.xlsx','not a workbook');await pick(a,S+'bad.xlsx');await toast(a,'Não consegui ler');await a.click('#sx');await closed(a);
 // offline
 await a.evaluate(async()=>{await commit([],[EV.find(e=>e.t==='Dentista').id])});await pick(a,S+'noz.xlsx');await a.waitForSelector('#rb-miss');L.net.down=true;await a.click('#rb-miss');await toast(a,'Sem ligação');L.net.down=false;await a.waitForFunction(()=>!busy);await a.click('#rb-miss');await toast(a,'1 registo reposto');await closed(a);
 // partner's file never has my private data, and restores the shared part
 await save(r,'rui.xlsx');eq("partner's file has nothing private of mine",execFileSync('python3',['-I',__dirname+'/check_xlsx.py',S+'rui.xlsx',''],{encoding:'utf8'}).includes('Salário'),false);await r.click('#sx');await closed(r);
 // a new login for the same person, with everything lost
 await L.pool.query("insert into members values('eve@example.com')");await L.pool.query('delete from items');const e=await L.phone(env,'eve');await login(e,'eve@example.com','test-eve');await unlock(e,'eve private words 1');
 await save(e,'vazio.xlsx');const v=execFileSync('python3',['-I',__dirname+'/check_xlsx.py',S+'vazio.xlsx',S],{encoding:'utf8',stdio:['ignore','pipe','ignore']});eq('empty app also gives a good file',[JSON.parse(v).wrong,JSON.parse(v).sheets.length],[[],9]);
 await pick(e,S+'noz.xlsx');await e.waitForSelector('#f-rest');await e.fill('#rb-p','wrong words here');await e.click('#f-rest .save');await e.waitForFunction(()=>/não abre/.test(document.querySelector('#pmsg').textContent));await e.fill('#rb-p',PA);await e.click('#f-rest .save');await e.click('#rb-miss',{timeout:9000});await toast(e,'registos repostos');await closed(e);
 {const x=JSON.parse(was),y=JSON.parse(await snap(e));eq('new login gets everything back',y.map((v,i)=>JSON.stringify(v)===JSON.stringify(x[i])?0:Array.isArray(v)?[v.filter(k=>!x[i].some(z=>JSON.stringify(z)===JSON.stringify(k))).slice(0,2),x[i].filter(k=>!v.some(z=>JSON.stringify(z)===JSON.stringify(k))).slice(0,2)]:[v,x[i]]),[0,0,0,0,0,0,0])};await pick(e,S+'noz.xlsx');await e.waitForSelector('#f-rest');await e.fill('#rb-p',PA);await e.click('#f-rest .save');await e.waitForSelector('text=Está tudo igual');eq('second time nothing to do',1,1);
 // five years, 6,000 entries
 const big=await e.evaluate(async()=>{const o=T;T=Array.from({length:6000},(_,i)=>({...o[i%o.length],id:'x'+i,d:dayIn(addM(TODAY.slice(0,7),-(i%60)),'10')}));const t=performance.now(),f=await makeBook();T=o;return[Math.round(performance.now()-t),f.size]});console.log('     big file: '+big[0]+' ms, '+Math.round(big[1]/1024)+' KB');eq('big file is quick',big[0]<6000,true);
 // hidden values
 await a.goto('about:blank');await e.click('#sx');await closed(e);await e.evaluate(()=>{st.tab='home';render()});await e.click('[data-hide]');const digits=()=>e.evaluate(()=>/\d[\d\s]*,\d\d|\d\s€|mil/.test(document.querySelector('#main').textContent));const seen=[];
 for(const sp of['me','partner','together'])for(const t of['home','txs','accounts']){await e.evaluate(([s,t])=>{st.space=s;st.tab=t;render()},[sp,t]);if(await digits())seen.push(sp+' '+t)}eq('no amount on any screen',seen,[]);
 await e.evaluate(()=>{st.space='me';st.tab='home';render()});await e.screenshot({path:S+'42-hid.png'});await e.click('#fab');await e.fill('#amt','20');await e.click('[data-s="1"]');eq('amount being typed is visible',/10,00/.test(await e.textContent('#sheet')),true);await e.click('#sx');await closed(e);await e.click('[data-hide]');eq('shown again',await digits(),true);
 // settings pages and Back
 await e.click('[data-tab=more]');await e.screenshot({path:S+'43-mais.png'});await e.click('[data-more=Settings]');await e.waitForTimeout(300);await e.screenshot({path:S+'44-def.png'});
 for(const[k,n]of[['perfil','45'],['seguranca','46'],['sobre','47']]){await e.click(`[data-set=${k}]`);if(k==='sobre')await e.waitForFunction(()=>/mais recente/.test(document.querySelector('#ver-t').textContent));await e.waitForTimeout(150);await e.screenshot({path:S+n+'-'+k+'.png'});await e.goBack();await e.waitForSelector('[data-set=perfil]')}
 await e.click('[data-set=sobre]');await e.click('#s-back');await e.waitForSelector('[data-set=perfil]');await e.click('[data-set=sobre]');await e.click('#s-sync');await e.waitForFunction(()=>/Agora mesmo/.test(document.querySelector('#syn-t')?.textContent));await e.click('#sx');await closed(e);await e.waitForTimeout(200);await e.click('[data-more=Settings]');await e.goBack();await closed(e);eq('Back goes one step at a time, still in the app',await val(e,'!!KEYS'),true);
}catch(x){bad++;console.log('CRASH',x.stack.slice(0,900),x.stderr||'');for(const c of env.browser.contexts())for(const p of c.pages())console.log(await p.evaluate(()=>[document.querySelector('#toast')?.textContent,document.querySelector('#pmsg')?.textContent]).catch(()=>0))}
eq('no page errors',L.errs.filter(x=>!/fetch|offline|ERR_/i.test(x)),[]);console.log(ok,'passed',bad,'failed');await env.browser.close();env.srv.close();await L.pool.end()})();

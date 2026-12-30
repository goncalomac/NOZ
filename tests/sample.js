// Makes an Excel full of made-up data that any account can restore, then restores it to check. Ids are always the same, so it can be removed later.
// NOZ_DB=noz3 node tests/sample.js <output.xlsx>
const L=require('./lib'),fs=require('fs'),OUT=process.argv[2],PASS='dados de teste noz',SH='shared words for two';
let bad=0;const eq=(n,a,b)=>{const p=JSON.stringify(a)===JSON.stringify(b);if(!p)bad++;console.log((p?'ok   ':'FAIL ')+n+(p?'':'  got '+JSON.stringify(a)+' want '+JSON.stringify(b)))};
const enter=async(p,e,w,pp)=>{await p.waitForSelector('#f-login');await p.fill('#g-em',e);await p.fill('#g-pw',w);await p.click('#f-login .save');await p.waitForSelector('#f-unlock');for(const[k,v]of Object.entries({'g-pp':pp,'g-pp2':pp,'g-ps':SH,'g-ps2':SH}))if(await p.$('#'+k))await p.fill('#'+k,v);await p.click('#f-unlock .save');await p.waitForSelector('#app:not([hidden]) .hero');await p.waitForFunction(()=>!syncing)};
(async()=>{await L.pool.query("delete from items;insert into members values('eve@example.com') on conflict do nothing");const env=await L.start();
try{const e=await L.phone(env,'eve');await enter(e,'eve@example.com','test-eve',PASS);
 await e.evaluate(async()=>{myName='Eu';let n=0,q=11;const id=()=>fixedId('dados-de-teste|'+(++n)),rnd=(a,b)=>{q=(q*16807)%2147483647;return a+q%(b-a)},cur=TODAY.slice(0,7),up=[],F='🧪 ';
  const add=async(rec,shared)=>{const i=await id();up.push({id:i,shared:!!shared,rec});return i},tx=(o,sh)=>add(txRec({...o,t:F+o.t}),sh),day=(m,d)=>dayIn(m,pad(d));
  const acc=(n,open,ty,gt='none',ga=0)=>add({type:'acc',n:F+n,open,ty,gt,ga});
  const B=await acc('Banco',185000,'Bank'),P=await acc('Poupança férias',60000,'Savings','goal',300000),M=await acc('Carteira',4000,'Cash'),C=await acc('Cartão do dia a dia',25000,'Spending','budget',35000),D=await acc('Empréstimo carro',-640000,'Debt','goal',0);
  up.push({id:await fixedId('cat|testeginasio'),shared:true,rec:{type:'cat',key:'testeginasio',n:F+'Ginásio',i:'🏋️',c:'#8A5CD6',k:'exp',p:''}});
  const shared=async(t,cat,amt,d,paid,mine)=>{const a=Math.round(amt*mine),i=await tx({kind:'exp',t,cat,amt,d,paid,split:{a,b:amt-a}},1);if(paid==='a')up.push({id:await linkId(i),rec:{type:'link',tx:i,acct:B}})};
  for(let i=11;i>=0;i--){const m=addM(cur,-i),past=d=>i>0||day(m,d)<=TODAY;
   await tx({kind:'inc',t:'Salário',cat:'salary',amt:158000+rnd(0,6000),d:day(m,1),acct:B});if(i%3===0)await tx({kind:'inc',t:'Trabalho extra',cat:'freelance',amt:rnd(12000,45000),d:day(m,14),acct:B});
   await tx({kind:'tr',t:'Transfer',amt:15000,from:B,to:P,d:day(m,2)});await tx({kind:'tr',t:'Transfer',amt:22000,from:B,to:D,d:day(m,3)});await tx({kind:'tr',t:'Transfer',amt:15000,from:B,to:C,d:day(m,2)});if(i%2)await tx({kind:'tr',t:'Transfer',amt:5000,from:B,to:M,d:day(m,10)});
   for(const[t,c,lo,hi,d,k]of[['Café e pastel','eating',250,700,5,M],['Combustível','transport',3500,6500,8,C],['Ginásio','testeginasio',2990,2991,4,C],['Farmácia','health',600,2800,17,C],['Roupa','shopping',1900,7500,21,C]])await tx({kind:'exp',t,cat:c,amt:rnd(lo,hi),d:day(m,d),acct:k});
   if(i%4===1)await tx({kind:'exp',t:'Presente de anos',cat:'gifts',amt:rnd(1500,5000),d:day(m,19),acct:B});
   await shared('Renda','rent',70000,day(m,1),'a',.5);await shared('Supermercado','food',rnd(9000,18000),day(m,6),'a',.5);await shared('Supermercado','food',rnd(7000,16000),day(m,20),'b',.5);await shared('Luz','electricity',rnd(3800,8200),day(m,12),'b',.5);
   if(i%2===0)await shared('Jantar fora','eating',rnd(2800,6200),day(m,23),i%4?'a':'b',.5);if(i%3===1)await tx({kind:'pay',t:'Pay',amt:rnd(80000,95000),from:'b',to:'a',note:F+'MB WAY',d:day(m,26)},1)}
  await shared('Viagem a Sevilha','travel',48000,day(addM(cur,-4),18),'a',.6);
  await tx({kind:'exp',t:'Seguro do carro',cat:'transport',amt:32000,d:day(addM(cur,1),15),acct:B});
  await add({type:'rec',by:ME,t:F+'Streaming',cat:'fun',kind:'exp',amt:1299,day:'09',last:cur,r:1,acct:C});await add({type:'rec',by:ME,t:F+'Internet',cat:'internet',kind:'exp',amt:3500,day:'08',last:cur,r:.5,paid:'a'},1);
  const ev=(t,d,o={})=>add({type:'ev',by:ME,who:'ab',t:F+t,d:dAdd(TODAY,d),time:'',end:'',note:'',rep:'none',until:'',de:'',c:'',...o},1);
  await ev('Passagem de ano',1,{time:'21:00',c:'#C250A5',note:'Levar passas'});await ev('Dentista',5,{who:'a',time:'10:30',end:'11:15',c:'#2E9E78'});await ev('Ginásio',6,{who:'a',time:'18:30',end:'19:30',rep:'weekly',until:dAdd(TODAY,90)});await ev('Reunião',5,{who:'b',time:'09:00',end:'10:30'});await ev('Curso',7,{who:'b',time:'18:00',end:'20:00',rep:'weekly',until:dAdd(TODAY,60)});
  await ev('Férias na neve',16,{de:dAdd(TODAY,21),c:'#2E9BC9'});await ev('Jantar de anos',10,{time:'20:00',end:'23:00',c:'#D9A62E'});await ev('Cinema',3,{time:'21:15',end:'23:30'});await ev('Revisão do carro',12,{who:'a',time:'08:30',end:'09:30',c:'#8A5CD6'});await ev('Jantar com os pais',11,{time:'19:30',end:'22:00',rep:'monthly',until:dAdd(TODAY,300)});
  for(let i=0;i<up.length;i+=200)await commit(up.slice(i,i+200));render()});
 const state=p=>p.evaluate(()=>({contas:ACC.map(a=>[a.n,bal(a.id)]).sort(),mov:T.length,tr:T.filter(t=>t.kind==='tr').length,ev:EV.length,rec:R.length,net:net(),link:toLink().length,cat:CAT.testeginasio&&CAT.testeginasio[0]}));const want=await state(e);console.log(JSON.stringify(want));
 await e.evaluate(()=>openSettings('dados'));const[d]=await Promise.all([e.waitForEvent('download'),e.click('#sheet [data-export]')]);await d.saveAs(OUT);
 // somebody else, who already has things, restores it
 await L.pool.query("delete from items");const a=await L.phone(env,'ana');await enter(a,'ana@example.com','test-ana','ana private words 1');
 await a.evaluate(async()=>{await savePeople({a:{n:'Ana',c:''}});const k=uuid();await commit([{id:k,rec:{type:'acc',n:'Meu banco',open:5000,ty:'',gt:'none',ga:0}},{id:uuid(),rec:txRec({kind:'exp',t:'Meu café',cat:'eating',amt:100,d:TODAY,acct:k})}])});const ids0=await a.evaluate(()=>[...ROWS.keys()].sort());
 const open=async()=>{await a.evaluate(()=>openSettings('dados'));await a.setInputFiles('#rb-f',OUT);await a.waitForSelector('#f-rest');await a.fill('#rb-p',PASS);await a.click('#f-rest .save');await a.waitForSelector('#sheet .card')};
 await open();console.log(await a.$eval('#sheet .card',x=>x.innerText));eq('nothing of mine would change',/diferentes/.test(await a.textContent('#sheet')),false);await a.click('#rb-miss');await a.waitForFunction(()=>!document.querySelector('#sheet.on')&&!busy);
 const got=await state(a);eq('my account untouched',got.contas.find(x=>x[0]==='Meu banco')[1],4900);eq('everything arrived',{...got,contas:got.contas.filter(x=>x[0]!=='Meu banco'),mov:got.mov-1},want);eq('my name stays',await a.evaluate(()=>U.a),'Ana');
 // removing exactly these leaves what was there before
 await open();eq('second time nothing is missing',/Está tudo igual/.test(await a.textContent('#sheet')),true);await a.click('#sx');const gone=await a.evaluate(i=>[...ROWS.keys()].filter(k=>!i.includes(k)),ids0);console.log('rows added:',gone.length);
}catch(x){bad++;console.log('CRASH',x.stack.slice(0,700))}
eq('no page errors',L.errs,[]);await env.browser.close();env.srv.close();await L.pool.end();process.exit(bad?1:0)})();

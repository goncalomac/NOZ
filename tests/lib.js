const http=require('http'),fs=require('fs'),path=require('path'),{Pool}=require('pg'),{chromium}=require('playwright');
const pool=new Pool({host:'127.0.0.1',port:5544,user:'postgres',database:process.env.NOZ_DB||'postgres'});
const ROOT=path.join(__dirname,'..'),HOST='cwfqmdopuaefshunxupr.supabase.co';
const USERS={'ana@example.com':['11111111-1111-4111-8111-111111111111','test-ana'],'rui@example.com':['22222222-2222-4222-8222-222222222222','test-rui'],'eve@example.com':['33333333-3333-4333-8333-333333333333','test-eve']};
const socks=new Set();const b=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
const claims=t=>{try{return JSON.parse(Buffer.from(t.split('.')[1],'base64url'))}catch(e){return null}};
async function as(c,fn){const k=await pool.connect();try{await k.query('begin');await k.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify(c)]);await k.query('set local role authenticated');const r=await fn(k);await k.query('commit');return r}catch(e){await k.query('rollback');throw e}finally{k.release()}}
async function emit(type,row){for(const s of socks){if(!s.topic)continue;if(type!=='DELETE'){const v=await as(s.c,k=>k.query('select 1 from items where id=$1',[row.id]));if(!v.rowCount)continue}
 s.ws.send(JSON.stringify({topic:s.topic,event:'postgres_changes',ref:null,payload:{ids:[1],data:{schema:'public',table:'items',commit_timestamp:'',type,errors:null,columns:[{name:'id',type:'uuid'},{name:'owner',type:'uuid'},{name:'shared',type:'bool'},{name:'blob',type:'text'},{name:'created_at',type:'timestamptz'}],record:type==='DELETE'?{}:row,old_record:type==='DELETE'?{id:row.id}:{}}}}))}}
// The two small tables for reminders: just enough of the real server's language.
async function small(c,r,q,t){const w=[],a=[];for(const[k,v]of q){if(['select','order','limit','columns','on_conflict'].includes(k))continue;const m=/^(eq|gt|is|in)\.(.*)$/s.exec(v);if(m[1]==='is')w.push(k+' is null');else if(m[1]==='in'){a.push(m[2].slice(1,-1).split(',').map(x=>x.replace(/^"|"$/g,'')));w.push(k+'::text=any($'+a.length+')')}else{a.push(m[2]);w.push(k+(m[1]==='eq'?'=':'>')+'$'+a.length)}}
 const wh=w.length?' where '+w.join(' and '):'';if(r.method()==='GET')return[200,(await as(c,k=>k.query(`select ${q.get('select')} from ${t}${wh}${q.get('order')?' order by '+q.get('order').split('.')[0]:''} limit ${+q.get('limit')||1000}`,a))).rows];
 if(r.method()==='DELETE'){await as(c,k=>k.query(`delete from ${t}${wh}`,a));return[204]}
 const rows=[].concat(r.postDataJSON()),cols=Object.keys(rows[0]),pr=r.headers().prefer||'',key=t==='push_subs'?'endpoint':'id',cf=/merge-dup/.test(pr)?` on conflict(${key}) do update set ${cols.map(x=>x+'=excluded.'+x)}`:/ignore-dup/.test(pr)?` on conflict(${key}) do nothing`:'';
 const o=(await as(c,k=>k.query(`insert into ${t}(${cols}) select ${cols} from jsonb_populate_recordset(null::${t},$1::jsonb)${cf}${q.get('select')?' returning '+q.get('select'):''}`,[JSON.stringify(rows)]))).rows;return[201,/representation/.test(pr)?o:undefined]}
const net={down:false,maxRows:1000,log:[]};
async function api(route){const r=route.request(),u=new URL(r.url()),h={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*','access-control-expose-headers':'*'};
 const send=(s,j)=>route.fulfill({status:s,headers:h,contentType:'application/json',body:j===undefined?'':JSON.stringify(j)});
 if(net.down)return route.abort('internetdisconnected');if(r.method()==='OPTIONS')return send(200,{});
 net.log.push(r.method()+' '+u.pathname+' '+(r.postData()||''));
 if(u.pathname==='/auth/v1/token'){const d=r.postDataJSON(),e=USERS[d.email];if(!e||e[1]!==d.password)return send(400,{code:400,error_code:'invalid_credentials',msg:'Invalid login credentials'});
  const exp=Math.floor(Date.now()/1000)+3600,t=b({alg:'HS256',typ:'JWT'})+'.'+b({sub:e[0],email:d.email,role:'authenticated',exp})+'.x';return send(200,{access_token:t,refresh_token:'r',token_type:'bearer',expires_in:3600,expires_at:exp,user:{id:e[0],email:d.email,aud:'authenticated',app_metadata:{},user_metadata:{}}})}
 if(u.pathname==='/auth/v1/logout')return send(204);
 const c=claims((r.headers().authorization||'').slice(7));if(!c)return send(401,{message:'JWT missing'});
 try{if(u.pathname==='/rest/v1/rpc/partner_id')return send(200,(await as(c,k=>k.query('select partner_id() v'))).rows[0].v);const tb=/^\/rest\/v1\/(push_subs|reminders)$/.exec(u.pathname);if(tb)return send(...await small(c,r,u.searchParams,tb[1]));if(u.pathname==='/rest/v1/rpc/is_member')return send(200,(await as(c,k=>k.query('select is_member() v'))).rows[0].v);
  const q=u.searchParams;
  if(r.method()==='GET'){const gt=q.get('id');return send(200,(await as(c,k=>k.query('select id,owner,shared,blob,created_at from items where ($1::uuid is null or id>$1) order by id limit $2',[gt?gt.slice(3):null,Math.min(+q.get('limit'),net.maxRows)]))).rows)}
  if(r.method()==='POST'){const rows=[].concat(r.postDataJSON()),up=/merge-duplicates/.test(r.headers().prefer||'');const out=(await as(c,k=>k.query(`insert into items(id,owner,shared,blob) select id,owner,shared,blob from jsonb_to_recordset($1::jsonb) x(id uuid,owner uuid,shared boolean,blob text) ${up?'on conflict(id) do update set owner=excluded.owner,shared=excluded.shared,blob=excluded.blob':''} returning *`,[JSON.stringify(rows)]))).rows;
   for(const o of out)await emit('INSERT',o);return send(201,out.map(({blob,...x})=>x))}
  if(r.method()==='DELETE'){const ids=q.get('id').slice(4,-1).split(',');const o=(await as(c,k=>k.query('delete from items where id=any($1::uuid[]) returning id',[ids]))).rows;for(const x of o)await emit('DELETE',x);return send(204)}
 }catch(e){return send(e.code==='23505'?409:403,{code:e.code,message:e.message})}}
async function start(opt){const srv=http.createServer((q,s)=>{const f=path.join(ROOT,q.url==='/'?'index.html':q.url.split('?')[0]);fs.readFile(f,(e,d)=>{if(e){s.writeHead(404);return s.end()}s.writeHead(200,{'content-type':{'.html':'text/html','.js':'text/javascript','.css':'text/css','.woff2':'font/woff2','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml'}[path.extname(f)]||'text/plain'});s.end(d)})}).listen(0);await new Promise(r=>srv.on('listening',r));
 return{url:'http://localhost:'+srv.address().port+'/',browser:await chromium.launch(opt),srv}}
const errs=[];
async function phone(env,name,opt={}){const ctx=await env.browser.newContext({viewport:{width:393,height:852},isMobile:true,hasTouch:true,acceptDownloads:true,serviceWorkers:'block',...opt});
 await ctx.route(u=>u.host===HOST,api);
 await ctx.routeWebSocket(new RegExp(HOST),ws=>{const s={ws};socks.add(s);ws.onMessage(m=>{const o=JSON.parse(m);if(o.event==='phx_join'){s.topic=o.topic;s.c=claims(o.payload.access_token||'')||claims('x');ws.send(JSON.stringify({topic:o.topic,event:'phx_reply',ref:o.ref,payload:{status:'ok',response:{postgres_changes:[{id:1,event:'*',schema:'public',table:'items'}]}}}))}else if(o.event==='heartbeat')ws.send(JSON.stringify({topic:'phoenix',event:'phx_reply',ref:o.ref,payload:{status:'ok',response:{}}}))});ws.onClose(()=>socks.delete(s))});
 const p=await ctx.newPage();p.setDefaultTimeout(4000);p.on('pageerror',e=>errs.push(name+': '+e.message+(e.stack||'').split('\n')[1]));p.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource/.test(m.text()))errs.push(name+' console: '+m.text())});await p.goto(env.url);return p}
module.exports={pool,start,phone,errs,net,USERS};

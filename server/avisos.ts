// Supabase Edge Function "avisos": sends the reminders that are due. Called once a minute by the database clock (see avisos.sql).
// It knows when to ring and on which phones, never what the event is: the event goes along still locked with the couple's key.
import postgres from 'npm:postgres@3.4.7';

type Sub = { endpoint: string; user_id: string; p256dh: string; auth: string };
type Due = { id: string; user_id: string; ev: string | null; blob: string | null };
const te = new TextEncoder();
const u64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const b64u = (u: Uint8Array) => btoa(String.fromCharCode(...u)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const cat = (...a: Uint8Array[]) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length } return o };
const EC = { name: 'ECDH', namedCurve: 'P-256' }, SIG = { name: 'ECDSA', namedCurve: 'P-256' };
async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, n: number) {
  const k = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, k, n * 8));
}
// Web Push message encryption (RFC 8291): only the phone that made the subscription can open it.
async function lock(sub: Sub, text: string) {
  const ua = u64(sub.p256dh), kp = await crypto.subtle.generateKey(EC, true, ['deriveBits']) as CryptoKeyPair, me = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey)), salt = crypto.getRandomValues(new Uint8Array(16));
  const secret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: await crypto.subtle.importKey('raw', ua, EC, false, []) }, kp.privateKey, 256));
  const ikm = await hkdf(u64(sub.auth), secret, cat(te.encode('WebPush: info\0'), ua, me), 32);
  const key = await crypto.subtle.importKey('raw', await hkdf(salt, ikm, te.encode('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt']);
  const iv = await hkdf(salt, ikm, te.encode('Content-Encoding: nonce\0'), 12);
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, cat(te.encode(text), new Uint8Array([2]))));
  return cat(salt, new Uint8Array([0, 0, 16, 0, me.length]), me, body);
}
// The key that proves the messages come from this server. Made here the first time and kept in the database vault.
async function vapid(sql: postgres.Sql) {
  const find = async () => (await sql`select decrypted_secret s from vault.decrypted_secrets where name = 'noz_vapid'`)[0]?.s;
  let s = await find();
  if (!s) {
    const k = await crypto.subtle.generateKey(SIG, true, ['sign', 'verify']) as CryptoKeyPair;
    await sql`select vault.create_secret(${JSON.stringify(await crypto.subtle.exportKey('jwk', k.privateKey))}, 'noz_vapid')`;
    s = await find();
  }
  const j = JSON.parse(s), pub = b64u(cat(new Uint8Array([4]), u64(j.x), u64(j.y)));
  const key = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: j.x, y: j.y, d: j.d }, SIG, false, ['sign']), made = new Map<string, string>();
  return { pub, auth: async (endpoint: string) => {
    const aud = new URL(endpoint).origin; let t = made.get(aud);
    if (!t) {
      const h = [{ typ: 'JWT', alg: 'ES256' }, { aud, exp: Math.floor(Date.now() / 1000) + 43200, sub: 'https://goncalomac.github.io/NOZ/' }].map((x) => b64u(te.encode(JSON.stringify(x)))).join('.');
      t = h + '.' + b64u(new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, te.encode(h)))); made.set(aud, t);
    }
    return `vapid t=${t}, k=${pub}`;
  } };
}
async function push(sub: Sub, text: string, v: Awaited<ReturnType<typeof vapid>>): Promise<'ok' | 'gone' | 'later' | 'no'> {
  try {
    const r = await fetch(sub.endpoint, { method: 'POST', body: await lock(sub, text), signal: AbortSignal.timeout(10000), headers: { Authorization: await v.auth(sub.endpoint), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '21600', Urgency: 'high' } });
    await r.body?.cancel();
    if (r.ok) return 'ok';
    console.warn('push', r.status);
    return r.status === 404 || r.status === 410 ? 'gone' : r.status === 429 || r.status >= 500 ? 'later' : 'no';
  } catch (e) { console.warn('push', (e as Error).name); return 'later' }
}

Deno.serve(async (q) => {
  const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { prepare: false, max: 1, idle_timeout: 5, onnotice: () => {} });
  try {
    const pass = (await sql`select decrypted_secret s from vault.decrypted_secrets where name = 'noz_avisos'`)[0]?.s;
    if (!pass || q.headers.get('x-noz-key') !== pass) return new Response('no', { status: 401 });
    const v = await vapid(sql);
    // Marked as sent before sending, so two runs at the same time never ring twice.
    const due = await sql<Due[]>`with d as (update public.reminders set sent = now(), tries = tries + 1 where id in (select id from public.reminders where sent is null and at <= now() and at > now() - interval '6 hours' order by at limit 200 for update skip locked) returning id, user_id, ev) select d.*, i.blob from d left join public.items i on i.id = d.ev`;
    const subs = due.length ? await sql<Sub[]>`select endpoint, user_id, p256dh, auth from public.push_subs where user_id in ${sql([...new Set(due.map((d) => d.user_id))])}` : [];
    const gone = new Set<string>(), again: string[] = []; let sent = 0;
    await Promise.all(due.map(async (d) => {
      const text = JSON.stringify({ i: d.id, u: d.user_id, ...(d.ev ? { e: d.ev, ...(d.blob && d.blob.length < 2800 ? { b: d.blob } : {}) } : { test: 1 }) });
      const r = await Promise.all(subs.filter((s) => s.user_id === d.user_id).map(async (s) => { const x = await push(s, text, v); if (x === 'gone') gone.add(s.endpoint); return x }));
      sent += r.filter((x) => x === 'ok').length;
      if (r.includes('later') && !r.includes('ok')) again.push(d.id);
    }));
    if (gone.size) await sql`delete from public.push_subs where endpoint in ${sql([...gone])}`;
    if (again.length) await sql`update public.reminders set sent = null where tries < 6 and id in ${sql(again)}`;
    return Response.json({ due: due.length, sent, gone: gone.size, again: again.length, key: v.pub });
  } catch (e) { console.error(e); return new Response('error', { status: 500 }) } finally { await sql.end({ timeout: 2 }) }
});

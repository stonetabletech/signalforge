// A stand-in for Supabase, for testing SignalForge's cloud sync on your own computer
// without a Supabase project or Google: sign-in (two made-up users instead of Google),
// the parts of the database API and file storage that SignalForge uses, and the real
// database rules from supabase/migrations, in memory (everything is gone when it stops).
// No live updates: the app falls back to checking every 30 seconds.
//
//   npm run cloud:stand-in
//   (in apps/web) build with VITE_SUPABASE_URL=http://127.0.0.1:5198 and
//   VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_test, then npm run preview
//
// Test helpers: GET /__log (requests so far), GET /__sql?q=... (runs SQL as the database owner).
import http from 'node:http';
import { createDatabase } from '../tests/database.mjs';

const PORT = 5198;
const db = await createDatabase();


const USERS = {
  alice: { id: '11111111-1111-1111-1111-111111111111', email: 'alice@example.com', name: 'Alice Test' },
  bob: { id: '22222222-2222-2222-2222-222222222222', email: 'bob@example.com', name: 'Bob Test' },
};
for (const u of Object.values(USERS)) await db.query('insert into auth.users values ($1, $2)', [u.id, u.email]);

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
function token(u) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  return b64({ alg: 'HS256', typ: 'JWT' }) + '.' + b64({ sub: u.id, email: u.email, role: 'authenticated', aud: 'authenticated', exp, iat: exp - 3600, user_metadata: { full_name: u.name, email: u.email } }) + '.sig';
}
function claimsOf(req) {
  const h = req.headers.authorization ?? '';
  const t = h.replace(/^Bearer /, '');
  if (!t || t.split('.').length !== 3) return null;
  try {
    const c = JSON.parse(Buffer.from(t.split('.')[1], 'base64url').toString());
    if (c.role !== 'authenticated' || c.exp * 1000 < Date.now()) return null;
    return c;
  } catch { return null; }
}
function session(u) {
  const access_token = token(u);
  return { access_token, token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: `rt_${Object.keys(USERS).find((k) => USERS[k] === u)}_${Date.now()}`,
    user: { id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email, app_metadata: { provider: 'google' }, user_metadata: { full_name: u.name, email: u.email }, created_at: '2026-12-10T00:00:00Z' } };
}

let queue = Promise.resolve();
function asUser(claims, fn) {
  const run = queue.then(async () => {
    await db.exec('reset role');
    await db.query("select set_config('request.jwt.claims', $1, false)", [claims ? JSON.stringify(claims) : '']);
    await db.exec(claims ? 'set role authenticated' : 'set role anon');
    try { return await fn(); } finally { await db.exec('reset role'); }
  });
  queue = run.catch(() => undefined);
  return run;
}

const codes = new Map();
const files = new Map();
const log = [];
const read = (req) => new Promise((res) => { const c = []; req.on('data', (d) => c.push(d)); req.on('end', () => res(Buffer.concat(c))); });

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  const origin = req.headers.origin;
  const cors = origin ? { 'access-control-allow-origin': origin, 'access-control-allow-credentials': 'true', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,PATCH,PUT,DELETE,OPTIONS', 'access-control-expose-headers': 'content-range,x-supabase-api-version', vary: 'origin' } : {};
  const send = (status, body, headers = {}) => {
    const isBuf = Buffer.isBuffer(body);
    res.writeHead(status, { ...cors, ...(isBuf ? {} : { 'content-type': 'application/json' }), ...headers });
    res.end(isBuf ? body : body === undefined ? '' : JSON.stringify(body));
  };
  if (req.method === 'OPTIONS') return send(204);
  const p = url.pathname;
  const claims = claimsOf(req);
  log.push(`${req.method} ${p}${claims ? ' as ' + claims.email : ''}`);
  try {
    // ---------------- test helpers
    if (p === '/__log') return send(200, log.splice(0));
    if (p === '/__sql') return send(200, (await db.query(url.searchParams.get('q'))).rows);
    // ---------------- auth
    if (p === '/auth/v1/authorize') {
      const back = url.searchParams.get('redirect_to');
      const links = Object.keys(USERS).map((k) => `<p><a id="as-${k}" href="/auth/v1/__login?user=${k}&redirect_to=${encodeURIComponent(back)}">Sign in as ${USERS[k].name}</a></p>`).join('');
      res.writeHead(200, { 'content-type': 'text/html' });
      return res.end(`<!doctype html><title>Stand-in sign-in</title><h1>Stand-in Google sign-in (testing only)</h1>${links}<p><a id="cancel" href="${back}?error=access_denied&error_description=The+user+cancelled">Cancel</a></p>`);
    }
    if (p === '/auth/v1/__login') {
      const code = `code_${Math.random().toString(36).slice(2)}`;
      codes.set(code, USERS[url.searchParams.get('user')]);
      const back = new URL(url.searchParams.get('redirect_to'));
      back.searchParams.set('code', code);
      res.writeHead(302, { location: back.toString() });
      return res.end();
    }
    if (p === '/auth/v1/token') {
      const body = JSON.parse((await read(req)).toString() || '{}');
      if (url.searchParams.get('grant_type') === 'pkce') {
        const u = codes.get(body.auth_code);
        if (!u || !body.code_verifier) return send(400, { error: 'invalid_grant', error_description: 'bad code' });
        codes.delete(body.auth_code);
        return send(200, session(u));
      }
      if (url.searchParams.get('grant_type') === 'refresh_token') {
        const k = String(body.refresh_token ?? '').split('_')[1];
        return USERS[k] ? send(200, session(USERS[k])) : send(400, { error: 'invalid_grant' });
      }
      return send(400, { error: 'unsupported_grant_type' });
    }
    if (p === '/auth/v1/user') {
      const u = claims && Object.values(USERS).find((x) => x.id === claims.sub);
      return u ? send(200, session(u).user) : send(401, { message: 'invalid JWT' });
    }
    if (p === '/auth/v1/logout') return send(204);
    // ---------------- REST
    if (p.startsWith('/rest/v1/rpc/')) {
      const fn = p.slice(13);
      if (!/^[a-z_]+$/.test(fn)) return send(404, { message: 'no function' });
      const args = JSON.parse((await read(req)).toString() || '{}');
      const names = Object.keys(args);
      if (!names.every((n) => /^p_[a-z_]+$/.test(n))) return send(400, { message: 'bad args' });
      const vals = names.map((n) => (args[n] !== null && typeof args[n] === 'object' ? JSON.stringify(args[n]) : args[n]));
      try {
        const rows = await asUser(claims, () => db.query(`select public.${fn}(${names.map((n, i) => `${n} => $${i + 1}`).join(', ')}) as r`, vals));
        return send(200, rows.rows[0].r ?? null);
      } catch (e) {
        return send(/permission denied/.test(e.message) ? 401 : 400, { code: e.code ?? 'P0001', message: e.message, details: null, hint: null });
      }
    }
    if (p.startsWith('/rest/v1/')) {
      const table = p.slice(9);
      if (!/^[a-z_]+$/.test(table)) return send(404, {});
      const cols = (url.searchParams.get('select') ?? '*').split(',').filter((c) => /^[a-z_]+$/.test(c) || c === '*');
      const where = [];
      const vals = [];
      let order = '';
      let limit = '';
      for (const [k, v] of url.searchParams) {
        if (k === 'select') continue;
        if (k === 'order') { const [c, dir] = v.split('.'); if (/^[a-z_]+$/.test(c)) order = ` order by ${c} ${dir === 'desc' ? 'desc' : 'asc'}`; continue; }
        if (k === 'limit') { limit = ` limit ${parseInt(v, 10)}`; continue; }
        if (!/^[a-z_]+$/.test(k)) continue;
        const m = /^(eq|gt)\.(.*)$/.exec(v);
        if (!m) continue;
        vals.push(m[2]);
        where.push(`${k} ${m[1] === 'eq' ? '=' : '>'} $${vals.length}`);
      }
      try {
        const whereSql = where.length ? ' where ' + where.join(' and ') : '';
        if (req.method === 'HEAD' || /count=exact/.test(req.headers.prefer ?? '')) {
          const n = Number((await asUser(claims, () => db.query(`select count(*) as n from public.${table}${whereSql}`, vals))).rows[0].n);
          if (req.method === 'HEAD') { res.writeHead(200, { ...cors, 'content-range': `*/${n}` }); return res.end(); }
        }
        const rows = await asUser(claims, () => db.query(`select ${cols.join(',')} from public.${table}${whereSql}${order}${limit}`, vals));
        return send(200, rows.rows);
      } catch (e) {
        return send(/permission denied/.test(e.message) ? 401 : 400, { code: e.code, message: e.message });
      }
    }
    // ---------------- storage
    const sm = /^\/storage\/v1\/object\/([a-z]+)\/(.+)$/.exec(p);
    if (sm) {
      const [, bucket, path] = sm;
      const name = decodeURIComponent(path);
      if (req.method === 'POST' || req.method === 'PUT') {
        const body = await read(req);
        const type = req.headers['content-type'] ?? 'application/octet-stream';
        const b = (await db.query('select * from storage.buckets where id = $1', [bucket])).rows[0];
        if (!b) return send(400, { statusCode: '404', error: 'Bucket not found', message: 'Bucket not found' });
        if (b.allowed_mime_types && !b.allowed_mime_types.includes(type)) return send(400, { statusCode: '415', error: 'invalid_mime_type', message: `mime type ${type} is not supported` });
        if (body.length > Number(b.file_size_limit)) return send(400, { statusCode: '413', error: 'Payload too large', message: 'The object exceeded the maximum allowed size' });
        try {
          await asUser(claims, () => db.query('insert into storage.objects (bucket_id, name, owner) values ($1, $2, $3)', [bucket, name, claims?.sub ?? null]));
        } catch (e) {
          if (/duplicate|unique/.test(e.message)) return send(400, { statusCode: '409', error: 'Duplicate', message: 'The resource already exists' });
          return send(400, { statusCode: '403', error: 'Unauthorized', message: 'new row violates row-level security policy' });
        }
        files.set(`${bucket}/${name}`, { body, type });
        return send(200, { Key: `${bucket}/${name}`, Id: name });
      }
      if (req.method === 'GET') {
        const rows = await asUser(claims, () => db.query('select name from storage.objects where bucket_id = $1 and name = $2', [bucket, name])).catch(() => ({ rows: [] }));
        const f = files.get(`${bucket}/${name}`);
        if (!rows.rows.length || !f) return send(400, { statusCode: '404', error: 'not_found', message: 'Object not found' });
        return send(200, f.body, { 'content-type': f.type });
      }
    }
    return send(404, { message: `mock: no route ${req.method} ${p}` });
  } catch (e) {
    return send(500, { message: String(e?.stack ?? e) });
  }
}).listen(PORT, '127.0.0.1', () => console.log(`Stand-in Supabase on http://127.0.0.1:${PORT}`));

// The ChatGPT helper, tried against a pretend OpenAI that runs on this computer. Nothing here goes to the internet.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { chatgpt, serve, trouble } from '../helper.mjs';

const pair = generateKeyPairSync('rsa', { modulusLength: 2048 }), other = generateKeyPairSync('rsa', { modulusLength: 2048 }), b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (who, key = pair.privateKey, alg = 'RS256') => { const t = b64({ alg, kid: 'k1' }) + '.' + b64(who); return t + '.' + (alg === 'none' ? '' : sign('sha256', Buffer.from(t), key).toString('base64url')); };
const up = s => new Promise(r => s.listen(0, '127.0.0.1', () => r(s.address().port)));

async function world(t) { // a pretend OpenAI, a helper, and a page that uses it
  const o = { n: 0, log: [], clients: 0, answers: [], bend: {}, revoked: [] };
  const srv = http.createServer(async (req, res) => {
    let raw = ''; for await (const c of req) raw += c; const u = new URL(req.url, o.at), say = (b, s = 200) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(typeof b === 'string' ? b : JSON.stringify(b)); }, f = new URLSearchParams(raw); o.log.push({ path: u.pathname, headers: req.headers, raw, f });
    if (u.pathname === '/about') return say({ issuer: o.at, jwks_uri: o.at + '/keys', revocation_endpoint: o.at + '/revoke' }); if (u.pathname === '/keys') return say({ keys: [{ ...pair.publicKey.export({ format: 'jwk' }), kid: 'k1', use: 'sig' }] });
    if (u.pathname === '/revoke') { if (o.bend.revoke) return say('', o.bend.revoke); o.revoked.push(f.get('token')); res.writeHead(200); return res.end(); }
    if (u.pathname === '/token') {
      if (f.get('grant_type') === 'refresh_token') { if (o.bend.refresh) return say(o.bend.refresh[1], o.bend.refresh[0]); if (f.get('refresh_token') !== o.refresh) return say({ error: 'refresh_token_reused' }, 400); await new Promise(r => setTimeout(r, 30)); }
      else { const a = o.asked; if (f.get('code') !== 'good' || f.get('client_id') === 'dynamic_agent_client' || createHash('sha256').update(f.get('code_verifier')).digest('base64url') !== a.get('code_challenge') || f.get('redirect_uri') !== a.get('redirect_uri')) return say({ error: 'invalid_grant' }, 400); }
      o.n++; o.access = 'access-' + o.n; o.refresh = 'refresh-' + o.n; const now = Math.floor(Date.now() / 1000), w = { iss: o.at, aud: f.get('client_id'), sub: 'user-1', email: 'me@example.com', name: 'Me', nonce: o.asked.get('nonce'), iat: now, exp: now + 3600, ...o.bend.who };
      return say({ access_token: o.access, refresh_token: o.refresh, id_token: jwt(w, o.bend.key, o.bend.alg), token_type: 'Bearer', expires_in: o.bend.life ?? 3600, scope: o.bend.scope ?? o.asked.get('scope') });
    }
    if (req.headers.authorization !== 'Bearer ' + o.access) return say({ detail: 'bad token' }, 401);
    if (u.pathname === '/v1/models') return say({ models: [{ slug: 'big', display_name: 'Big', visibility: 'list' }, { slug: 'secret', display_name: 'Secret', visibility: 'hide' }, { slug: 'small', display_name: 'Small', visibility: 'list' }] });
    const a = o.answers.shift() || ['Hel', 'lo ✓']; if (a.status) return say(a.body, a.status); res.writeHead(200, { 'content-type': 'text/event-stream' }); const ev = e => res.write(`event: ${e.type}\r\ndata: ${JSON.stringify(e)}\r\n\r\n`);
    if (a.hang) { ev({ type: 'response.output_text.delta', delta: 'Wait' }); req.socket.on('close', () => o.dropped = true); return; } const whole = Buffer.from(a.filter(x => typeof x === 'string').map(d => `data: ${JSON.stringify({ type: 'response.output_text.delta', delta: d })}\n\n`).join('')); for (let i = 0; i < whole.length; i += 7) { res.write(whole.subarray(i, i + 7)); await new Promise(r => setImmediate(r)); }
    for (const e of a.filter(x => typeof x === 'object')) ev(e); if (!a.cut) ev({ type: 'response.completed', response: {} }); res.end();
  });
  o.at = 'http://127.0.0.1:' + await up(srv); const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-')), page = path.join(dir, 'page.html'); fs.writeFileSync(page, '<html><head></head>app</html>');
  const openai = { issuer: o.at, authorize: o.at + '/authorize', token: o.at + '/token', about: o.at + '/about', api: o.at + '/v1' }, make = () => chatgpt({ dir: path.join(dir, 'home'), openai, wait: () => Promise.resolve() }); let bot = make(); const mine = serve({ get key() { return bot.key; }, ...Object.fromEntries(['begin', 'address', 'finish', 'logout', 'models', 'ask', 'state'].map(k => [k, (...a) => bot[k](...a)])) }, { page }); const base = 'http://127.0.0.1:' + await up(mine);
  t.after(() => { srv.closeAllConnections(); srv.close(); mine.closeAllConnections(); mine.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const post = (what, body = {}, headers = {}) => fetch(`${base}/api/${what}`, { method: 'POST', headers: { 'x-atlas': bot.key, 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) }), api = async (...a) => (await post(...a)).json();
  const start = async how => { const { go } = await api('login', how); const r = await fetch(base + go, { redirect: 'manual' }); o.asked = new URL(r.headers.get('location')).searchParams; return o.asked; };
  const back = async (extra = {}) => { const q = new URLSearchParams({ code: 'good', state: o.asked.get('state'), scope: o.bend.scope ?? o.asked.get('scope'), ...(o.asked.get('client_id') === 'dynamic_agent_client' ? { client_id: 'oaiapp_' + ++o.clients } : {}), ...extra }), r = await fetch(`${base}/auth/callback?${q}`, { redirect: 'manual' }); assert.equal(r.headers.get('location'), '/auth/done'); return (await fetch(base + '/auth/done')).text(); };
  const login = async how => { await start(how); return back(); }, ask = async (messages = [{ role: 'user', content: 'Hi' }], more = {}) => (await (await post('ask', { model: 'big', instructions: 'Be kind', messages, ...more })).text()).trim().split('\n').map(l => JSON.parse(l));
  return { o, base, post, api, start, back, login, ask, again: () => bot = make(), file: path.join(dir, 'home', 'chatgpt.json'), saved: () => JSON.parse(fs.readFileSync(path.join(dir, 'home', 'chatgpt.json'), 'utf8')) };
}

test('helper: logs in the way OpenAI asks, and keeps the login private', async t => {
  const w = await world(t), q = await w.start(); for (const [k, v] of Object.entries({ client_id: 'dynamic_agent_client', agent_name_hint: 'Function atlas', response_type: 'code', redirect_uri: w.base + '/auth/callback', resource: 'https://api.openai.com/v1', code_challenge_method: 'S256', scope: 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct' })) assert.equal(q.get(k), v); assert.match(q.get('ext_agent_host_id'), /^urn:uuid:[0-9a-f-]{36}$/);
  assert.match(await w.back(), /ChatGPT is connected/); const s = await w.api('state'); assert.deepEqual([s.in, s.plan, s.email], [true, true, 'me@example.com']); assert.doesNotMatch(JSON.stringify(s), /access-|refresh-|eyJ/, 'no token reaches the page');
  if (process.platform !== 'win32') { assert.equal(fs.statSync(w.file).mode & 0o777, 0o600); assert.equal(fs.statSync(path.dirname(w.file)).mode & 0o777, 0o700); } w.again(); assert.equal((await w.api('state')).in, true, 'still logged in after a restart'); assert.deepEqual((await w.api('models')).models.map(m => m.id), ['big', 'small']);
});
test('helper: a question goes out as OpenAI wants it, and the answer comes back bit by bit', async t => {
  const w = await world(t); await w.login(); const talk = [{ role: 'user', content: 'One' }, { role: 'assistant', content: 'Two' }, { role: 'user', content: 'Three' }], a = await w.ask(talk); assert.ok(a.length > 2); assert.equal(a.filter(x => x.more).map(x => x.more).join(''), 'Hello ✓'); assert.deepEqual(a.at(-1), { done: true });
  const r = w.o.log.at(-1); assert.equal(r.path, '/v1/responses'); assert.deepEqual(JSON.parse(r.raw), { model: 'big', instructions: 'Be kind', input: talk, store: false, stream: true });
});
test('helper: a forged, foreign, old or replayed login is not used', async t => {
  const w = await world(t), bad = [[{ key: other.privateKey }, /signature is wrong/], [{ alg: 'none' }, /signature type/], [{ who: { aud: 'someone-else' } }, /another app/], [{ who: { iss: 'https://evil.example' } }, /somewhere else/], [{ who: { nonce: 'x' } }, /another attempt/], [{ who: { exp: 1000 } }, /out of date/]];
  for (const [bend, says] of bad) { w.o.bend = bend; assert.match(await w.login(), says); assert.equal((await w.api('state')).in, false); } w.o.bend = {};
  await w.start(); assert.match(await w.back({ state: 'made-up' }), /too old/); assert.match(await w.back({ code: 'wrong' }), /did not accept the login/); await w.start(); const once = w.o.asked.get('state'); await w.back(); assert.equal((await w.api('state')).in, true); assert.match(await w.back({ state: once }), /too old/, 'one login page works once');
});
test('helper: saying no, and saying no to using the plan', async t => {
  const w = await world(t); await w.start(); assert.match(await w.back({ error: 'access_denied' }), /you did not allow it/); assert.equal((await w.api('state')).in, false);
  w.o.bend = { scope: 'openid profile email' }; await w.login(); const s = await w.api('state'); assert.deepEqual([s.in, s.plan], [true, false]); const n = w.o.log.length; assert.equal((await w.ask())[0].error.kind, 'plan'); assert.equal(w.o.log.length, n, 'nothing was sent'); w.o.bend = {}; const q = await w.start({ consent: true }); assert.equal(q.get('prompt'), 'consent'); await w.back(); assert.equal((await w.api('state')).plan, true);
});
test('helper: the login is renewed once for many questions, and an ended one asks for a new login', async t => {
  const w = await world(t); w.o.bend = { life: 60 }; await w.login(); w.o.bend = {}; const all = await Promise.all([w.ask(), w.ask(), w.ask()]); for (const a of all) assert.deepEqual(a.at(-1), { done: true }); assert.equal(w.o.log.filter(l => l.f.get('grant_type') === 'refresh_token').length, 1); assert.equal(w.saved().accounts[0].tokens.refresh, 'refresh-2');
  w.o.access = 'changed'; assert.deepEqual((await w.ask()).at(-1), { done: true }, 'renewed after ChatGPT refused the old one'); w.o.access = 'changed'; w.o.bend = { refresh: [400, { error: 'invalid_grant' }] }; assert.equal((await w.ask())[0].error.kind, 'login'); const s = await w.api('state'); assert.deepEqual([s.in, s.before], [false, 'me@example.com']);
});
test('helper: a short outage does not log anyone out', async t => {
  const w = await world(t); await w.login(); w.o.answers = [{ status: 503, body: { error: { code: 'subscription_sharing_usage_unavailable' } } }]; assert.deepEqual((await w.ask()).at(-1), { done: true }); w.o.answers = Array(3).fill({ status: 503, body: 'down' }); assert.equal((await w.ask())[0].error.kind, 'busy'); w.o.access = 'x'; w.o.bend = { refresh: [502, 'down'] }; assert.equal((await w.ask())[0].error.kind, 'busy'); assert.equal((await w.api('state')).in, true);
});
test('helper: limits and refusals are said in plain words', async t => {
  const w = await world(t); await w.login(); const code = (status, c) => ({ status, body: { error: { code: c, message: 'raw words' } } }); w.o.answers = [code(429, 'subscription_sharing_usage_limit_exceeded')]; const a = (await w.ask())[0].error; assert.equal(a.kind, 'limit'); assert.match(a.text, /Usage limit reached/);
  w.o.answers = [Object.assign(['Half'], { cut: true, 1: { type: 'response.failed', response: { error: { code: 'subscription_sharing_usage_limit_exceeded' } } } })]; const b = await w.ask(); assert.equal(b.filter(x => x.more).map(x => x.more).join(''), 'Half'); assert.equal(b.at(-1).error.kind, 'limit'); w.o.answers = [Object.assign(['Half'], { cut: true })]; assert.match((await w.ask()).at(-1).error.text, /cut off/);
  assert.equal(trouble(403, { error: { code: 'subscription_sharing_user_not_eligible' } }).kind, 'plan'); assert.equal(trouble(400, { error: { code: 'subscription_sharing_unsupported_capability', param: 'model' } }).kind, 'model'); assert.equal(trouble(400, { error: { code: 'context_length_exceeded' } }).kind, 'long'); assert.match(trouble(418, { detail: 'teapot' }).message, /teapot/);
});
test('helper: logging out ends the login at OpenAI, forgets it here, and the same account comes back without a new registration', async t => {
  const w = await world(t); await w.login(); const r = await w.api('logout'); assert.deepEqual([r.ended, r.in, r.before], [true, false, 'me@example.com']); assert.deepEqual(w.o.revoked, ['refresh-1']); assert.doesNotMatch(fs.readFileSync(w.file, 'utf8'), /access-|refresh-|eyJ/); assert.equal((await w.ask())[0].error.kind, 'login');
  const q = await w.start(); assert.equal(q.get('client_id'), 'oaiapp_1'); assert.equal(q.get('agent_name_hint'), null); assert.equal(q.get('id_token_hint'), null); assert.equal(q.get('login_hint'), 'me@example.com'); await w.back(); assert.equal((await w.api('state')).in, true);
  w.o.bend = { revoke: 500 }; const l = await w.api('logout'); assert.deepEqual([l.ended, l.in], [false, false], 'says when OpenAI did not confirm'); w.o.bend = { who: { sub: 'user-2', email: 'you@example.com' } }; assert.match(await w.login(), /different ChatGPT account/); assert.match(await w.login({ fresh: true }), /is connected/); assert.equal((await w.api('state')).email, 'you@example.com');
});
test('helper: closing the page stops the question at ChatGPT too', async t => {
  const w = await world(t); await w.login(); w.o.answers = [{ hang: true }]; const c = new AbortController(), r = await fetch(w.base + '/api/ask', { method: 'POST', signal: c.signal, headers: { 'x-atlas': w.saved().key }, body: JSON.stringify({ model: 'big', messages: [{ role: 'user', content: 'x' }] }) }); await r.body.getReader().read(); c.abort(); for (let i = 0; i < 100 && !w.o.dropped; i++) await new Promise(k => setTimeout(k, 20)); assert.ok(w.o.dropped);
});
test('helper: other sites and other pages get nothing', async t => {
  const w = await world(t); await w.login(); const code = async (what, h) => (await w.post(what, {}, h)).status; assert.equal(await code('state', { 'x-atlas': 'guess' }), 403); assert.equal(await code('state', { origin: 'https://evil.example' }), 403); assert.equal(await code('state', { origin: 'null' }), 403); assert.equal((await fetch(w.base + '/api/state')).status, 403);
  const raw = (host, p) => new Promise(r => http.get({ host: '127.0.0.1', port: new URL(w.base).port, path: p, headers: { host } }, x => { x.resume(); r([x.statusCode, x.headers.location]); })), port = new URL(w.base).port; assert.equal((await raw('evil.example:' + port, '/'))[0], 403); assert.deepEqual(await raw('localhost:' + port, '/'), [302, w.base + '/']);
  const p = await fetch(w.base + '/'), txt = await p.text(); assert.match(txt, /<head>\n<meta name="atlas-helper"/); assert.ok(!txt.includes(w.saved().key), 'the page itself does not carry the key'); assert.equal(p.headers.get('access-control-allow-origin'), null); assert.match(p.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.equal((await fetch(w.base + '/auth/start?t=x', { redirect: 'manual' })).status, 400); assert.equal((await fetch(w.base + '/../helper.mjs')).status, 404); for (const b of [{ model: 'big' }, { model: 'big', messages: [{ role: 'system', content: 'x' }] }, { model: 'a b', messages: [{ role: 'user', content: 'x' }] }]) assert.equal((await w.api('ask', b)).error.kind, 'bad'); assert.equal((await w.api('ask', { model: 'big', messages: [{ role: 'user', content: 'x'.repeat(2.1e6) }] }).catch(() => ({ error: { kind: 'long' } }))).error.kind, 'long');
});

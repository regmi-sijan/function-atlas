// Function atlas with ChatGPT inside it. Start it with "Start Function atlas.command", or with: node helper.mjs
// It opens the app from this computer, logs in with OpenAI's own "Sign in with ChatGPT", and passes questions on to ChatGPT.
// It uses only what comes with Node.js, so there is nothing to install. The login is kept in your home folder, in
// .function-atlas/chatgpt.json. It never goes into this folder, into Git or into the page.
// OpenAI's rules for this: https://developers.openai.com/siwc/token-sharing-open-source
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createHash, createPublicKey, randomBytes, randomUUID, timingSafeEqual, verify } from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const OPENAI = { issuer: 'https://auth.openai.com', authorize: 'https://auth.openai.com/api/accounts/authorize', token: 'https://auth.openai.com/api/accounts/oauth/token', about: 'https://auth.openai.com/.well-known/openid-configuration', api: 'https://api.openai.com/v1' };
const API = 'https://api.openai.com/v1', USE_PLAN = 'chatgpt.tokens.use.direct', SCOPE = `openid profile email offline_access resource.invoke ${USE_PLAN}`, APP = 'Function atlas';
const PORTS = [47815, 47816, 47817, 47818, 47819], HERE = path.dirname(fileURLToPath(import.meta.url)), MINUTE = 60e3, MOST = 2e6; // MOST: bytes in one request from the page
const secret = (n = 32) => randomBytes(n).toString('base64url'), sleep = ms => new Promise(r => setTimeout(r, ms)), same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y); };
const html = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`), clip = s => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);
class Trouble extends Error { constructor(kind, text) { super(text); this.kind = kind; } } // kind: login, plan, limit, model, long, busy, bad

/* ---------- what is kept on this computer ---------- */
function keeper(dir) {
  const file = path.join(dir, 'chatgpt.json'); let d = {};
  const read = () => { try { d = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') try { fs.renameSync(file, file + '.broken'); } catch { /* start again */ } d = {}; } };
  // Written beside the old file and swapped in, so a crash never leaves half a file. Only this user can read it.
  const write = () => { fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); const next = `${file}.${process.pid}.tmp`; fs.writeFileSync(next, JSON.stringify(d, null, 1), { mode: 0o600 }); fs.renameSync(next, file); };
  read(); if (!d.key || !d.host || !Array.isArray(d.accounts)) { d = { key: d.key || secret(), host: d.host || 'urn:uuid:' + randomUUID(), accounts: Array.isArray(d.accounts) ? d.accounts : [], active: d.active || null }; write(); }
  return { get d() { return d; }, write, now: () => d.accounts.find(a => a.client_id === d.active) || null };
}

/* ---------- OpenAI's answers, in plain words ---------- */
const GONE = /^(invalid_grant|invalid_refresh_token|token_expired|refresh_token_expired|refresh_token_invalidated|refresh_token_reused)$/;
const codeOf = b => typeof b?.error === 'string' ? b.error : b?.error?.code || b?.code || '', saysOf = b => clip(b?.error_description || b?.error?.message || b?.message || (typeof b?.detail === 'string' ? b.detail : ''));
export function trouble(status, body) {
  const code = codeOf(body), says = saysOf(body), more = says ? ` It says: “${says}”` : '';
  if (code === 'subscription_sharing_usage_limit_exceeded') return new Trouble('limit', 'Usage limit reached. Review your plan or this app’s limit in ChatGPT settings. Your question was not answered, so you can try it again later.');
  if (/^(subscription_sharing_user_not_eligible|chatpass_v2_)/.test(code)) return new Trouble('plan', `ChatGPT does not let this account use its plan in other apps. The plan, the workspace or your region can be the reason.${more}`);
  if (code === 'subscription_sharing_unsupported_capability') return new Trouble('model', `ChatGPT did not accept something in this request${body?.error?.param ? ` (${clip(body.error.param)})` : ''}. Choose another model and try again.`);
  if (code === 'context_length_exceeded') return new Trouble('long', 'This chat is too long for the chosen model. Press “New chat” and ask again.');
  if (code === 'model_not_found') return new Trouble('model', 'Your account cannot use the chosen model. Choose another one.');
  if (status === 401) return new Trouble('login', 'ChatGPT did not accept this login. Log out, log in again, then ask once more.');
  if (status === 403) return new Trouble('plan', `ChatGPT refused this request.${more}`);
  if (status === 429) return new Trouble('busy', `ChatGPT is getting too many questions at once. Wait a minute and try again.${more}`);
  if (status >= 500 || /^(subscription_sharing_usage_unavailable|subscription_sharing_user_unavailable|server_error)$/.test(code)) return new Trouble('busy', 'ChatGPT is not available right now. Your login is fine. Try again in a minute.');
  return new Trouble('bad', `ChatGPT could not answer.${more || (code ? ` The error was ${clip(code)}.` : ` The error was number ${status}.`)}`);
}
const offline = () => new Trouble('busy', 'Could not reach ChatGPT. Check your internet connection and try again.');

/* ---------- logging in, staying logged in, logging out ---------- */
export function chatgpt({ dir, openai = OPENAI, wait = sleep }) {
  const keep = keeper(dir), pending = new Map(), running = new Set(); let about = null, refreshing = null, last = { n: 0, ok: true, text: '' };
  const mine = u => { const x = new URL(u), home = new URL(openai.issuer); return x.origin === home.origin || (x.protocol === 'https:' && /(^|\.)openai\.com$/.test(x.hostname)); }; // a login is only ever sent to OpenAI
  const send = async (url, options = {}) => { if (!mine(url)) throw new Trouble('bad', 'That address does not belong to OpenAI, so nothing was sent.'); try { return await fetch(url, { redirect: 'error', ...options, signal: options.signal || AbortSignal.timeout(30e3) }); } catch (e) { if (options.signal?.aborted) throw e; throw offline(); } };
  const form = (url, fields) => send(url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body: new URLSearchParams(fields).toString() }), json = async r => { const t = await r.text().catch(() => ''); try { return JSON.parse(t); } catch { return { detail: t.replace(/<[^>]*>/g, ' ') }; } };
  const details = async () => about ||= await (async () => { const r = await send(openai.about); if (!r.ok) throw offline(); return json(r); })();

  // The proof of who logged in must be signed by OpenAI, be meant for this app, be fresh, and belong to this very attempt.
  async function check(token, client, nonce) {
    const no = why => new Trouble('login', `The login could not be verified (${why}), so it was not used. Please try again.`), part = String(token || '').split('.'); if (part.length !== 3) throw no('it is incomplete');
    let head, who; try { [head, who] = part.slice(0, 2).map(p => JSON.parse(Buffer.from(p, 'base64url').toString())); } catch { throw no('it is unreadable'); }
    const kind = { RS256: 'RSA', PS256: 'RSA', ES256: 'EC' }[head.alg]; if (!kind) throw no('its signature type is unknown');
    const set = await json(await send((await details()).jwks_uri)), key = (set.keys || []).find(k => k.kid === head.kid && k.kty === kind); if (!key) throw no('its key is unknown');
    const pub = createPublicKey({ key, format: 'jwk' }), how = head.alg === 'ES256' ? { key: pub, dsaEncoding: 'ieee-p1363' } : head.alg === 'PS256' ? { key: pub, padding: 6, saltLength: 32 } : pub;
    if (!verify('sha256', Buffer.from(part[0] + '.' + part[1]), how, Buffer.from(part[2], 'base64url'))) throw no('its signature is wrong');
    if (String(who.iss).replace(/\/$/, '') !== openai.issuer) throw no('it is from somewhere else'); if (![].concat(who.aud).includes(client)) throw no('it is meant for another app');
    if (!(who.exp * 1000 > Date.now() - 5 * MINUTE)) throw no('it is out of date. Check the clock of this computer'); if (!same(who.nonce, nonce)) throw no('it belongs to another attempt'); if (!who.sub) throw no('it has no account'); return who;
  }
  const store = (a, t) => { // everything that belongs together is replaced together
    a.tokens = { access: t.access_token, refresh: t.refresh_token || a.tokens?.refresh, id: t.id_token || a.tokens?.id, until: Date.now() + (t.expires_in || 3600) * 1000, scope: t.scope ?? a.tokens?.scope ?? '' };
  };
  function begin(back, { fresh, consent } = {}) { // gives the ticket for one attempt
    for (const [k, p] of pending) if (Date.now() - p.at > 15 * MINUTE || pending.size > 5) pending.delete(k);
    const d = keep.d, a = fresh ? null : keep.now() || d.accounts.at(-1) || null, state = secret(), p = { at: Date.now(), ticket: secret(), nonce: secret(), code: secret(48), back, client: a?.client_id || null, sub: a?.sub };
    const q = { client_id: a ? a.client_id : 'dynamic_agent_client', ...(a ? {} : { agent_name_hint: APP }), ext_agent_host_id: d.host, response_type: 'code', redirect_uri: back, scope: SCOPE, resource: API, state, nonce: p.nonce, code_challenge_method: 'S256', code_challenge: createHash('sha256').update(p.code).digest('base64url') };
    if (a?.tokens?.id) q.id_token_hint = a.tokens.id; if (a?.email) q.login_hint = a.email; if (consent) q.prompt = 'consent'; p.url = `${openai.authorize}?${new URLSearchParams(q)}`; pending.set(state, p); return p.ticket;
  }
  const address = ticket => { for (const p of pending.values()) if (same(p.ticket, ticket) && Date.now() - p.at < 15 * MINUTE) return p.url; return null; };
  async function finish(q) { // OpenAI sends the person back here
    const p = pending.get(q.get('state')), done = (ok, text) => last = { n: last.n + 1, ok, text }; if (!p || Date.now() - p.at > 15 * MINUTE) return { ok: false, text: 'This login page is too old. Go back to Function atlas and press “Continue with ChatGPT” again.' };
    pending.delete(q.get('state'));
    try {
      if (q.get('error')) return done(false, q.get('error') === 'access_denied' ? 'ChatGPT was not connected, because you did not allow it.' : `ChatGPT did not finish the login. It says: “${clip(q.get('error_description') || q.get('error'))}”`);
      const given = q.get('client_id'), client = p.client || given; if (!client || client === 'dynamic_agent_client') throw new Trouble('login', 'ChatGPT did not finish connecting this app. Please try again.'); if (p.client && given && given !== p.client) throw new Trouble('login', 'The answer was for another login, so it was not used. Please try again.');
      const r = await form(openai.token, { grant_type: 'authorization_code', client_id: client, code: q.get('code') || '', code_verifier: p.code, redirect_uri: p.back, resource: API }), t = await json(r); if (!r.ok || !t.access_token) throw r.status >= 500 ? trouble(r.status, t) : new Trouble('login', `ChatGPT did not accept the login. Please try again.${saysOf(t) ? ` It says: “${saysOf(t)}”` : ''}`);
      const who = await check(t.id_token, client, p.nonce); if (p.sub && who.sub !== p.sub) throw new Trouble('login', 'That is a different ChatGPT account from last time. To switch, press “Use another account”.');
      const d = keep.d; for (const a of d.accounts) if (a.tokens && a.client_id !== client) { await revoke(a).catch(() => {}); a.tokens = null; }
      d.accounts = d.accounts.filter(a => a.client_id === client || a.sub !== who.sub); let a = d.accounts.find(x => x.client_id === client); if (!a) d.accounts.push(a = { client_id: client }); Object.assign(a, { sub: who.sub, email: who.email || '', name: who.name || '' }); t.scope ??= q.get('scope') ?? ''; store(a, t); d.active = client; keep.write();
      return done(true, planOn(a) ? 'You are logged in.' : 'You are logged in, but using your ChatGPT plan in this app was not allowed.');
    } catch (e) { return done(false, e instanceof Trouble ? e.message : 'The login did not work. Please try again.'); }
  }
  const planOn = a => (a?.tokens?.scope || '').split(/\s+/).includes(USE_PLAN);
  function renew(a) { // one at a time, because each renewal makes the one before it useless
    return refreshing ||= (async () => {
      const r = await form(openai.token, { grant_type: 'refresh_token', client_id: a.client_id, refresh_token: a.tokens.refresh, resource: API }), t = await json(r);
      if (r.ok && t.access_token) { store(a, t); keep.write(); return; }
      if (GONE.test(codeOf(t))) { a.tokens = null; keep.write(); throw new Trouble('login', 'Your ChatGPT login has ended. Log in again to carry on.'); } throw trouble(r.status, t);
    })().finally(() => refreshing = null);
  }
  async function pass(force) { // a working access token
    const a = keep.now(); if (!a?.tokens) throw new Trouble('login', 'You are not logged in to ChatGPT.'); if (!planOn(a)) throw new Trouble('plan', 'You have not allowed Function atlas to use your ChatGPT plan yet. Press “Account”, then “Allow plan use”.');
    if (force || a.tokens.until - Date.now() < 5 * MINUTE) { const used = a.tokens.access; try { await renew(a); } catch (e) { if (force || e.kind === 'login' || a.tokens?.until < Date.now() + 5e3) throw e; } if (!a.tokens) throw new Trouble('login', 'You are not logged in to ChatGPT.'); if (force && a.tokens.access === used) throw new Trouble('login', 'ChatGPT did not accept this login. Log out, then log in again.'); } return a.tokens.access;
  }
  async function revoke(a) { // tells OpenAI to end the login. True if it confirmed that
    for (let i = 0; i < 3; i++) { if (i) await wait(700 * i * i); try { const r = await form((await details()).revocation_endpoint, { token: a.tokens.refresh, token_type_hint: 'refresh_token', client_id: a.client_id }); if (r.status === 200) return true; if (r.status < 500) return false; } catch { /* try again */ } } return false;
  }
  async function logout() {
    for (const c of running) c.abort(); await refreshing?.catch(() => {}); const a = keep.now(); let ended = true; if (a?.tokens) { ended = await revoke(a); a.tokens = null; } keep.d.active = null; keep.write(); return { ended };
  }

  /* ---------- asking ---------- */
  async function call(where, options, signal) { // a stale login is renewed once, and a short outage is waited out
    let renewed = false; for (let i = 0; ; i++) {
      const r = await send(openai.api + where, { ...options, signal, headers: { ...options.headers, authorization: 'Bearer ' + await pass(false) } }); if (r.ok) return r; const b = await json(r);
      if (r.status === 401 && !renewed) { renewed = true; await pass(true); continue; } if (r.status === 503 && i < 2) { await wait(1000 * (i + 1)); if (signal?.aborted) throw new Trouble('stopped', 'Stopped.'); continue; } throw trouble(r.status, b);
    }
  }
  async function models() { const b = await json(await call('/models', { headers: { accept: 'application/json' } })), l = (b.models || b.data || []).filter(m => (m.slug || m.id) && (m.visibility ?? 'list') === 'list').map(m => ({ id: m.slug || m.id, name: m.display_name || m.slug || m.id })); if (!l.length) throw new Trouble('plan', 'ChatGPT lists no models for this account.'); return l; }
  async function ask({ model, instructions, messages }, tell, ctl) {
    let quiet; const awake = () => { clearTimeout(quiet); quiet = setTimeout(() => { ctl.slow = true; ctl.abort(); }, 4 * MINUTE); }; running.add(ctl); awake();
    try {
      const r = await call('/responses', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'text/event-stream' }, body: JSON.stringify({ model, instructions, input: messages, store: false, stream: true }) }, ctl.signal), text = new TextDecoder(); let rest = '', done = false;
      const event = block => { const data = block.split('\n').filter(l => l.startsWith('data:')).map(l => l.slice(5).trimStart()).join('\n'); if (!data || data === '[DONE]') return; let e; try { e = JSON.parse(data); } catch { return; }
        if (e.type === 'response.output_text.delta' || e.type === 'response.refusal.delta') tell({ more: e.delta || '' }); else if (e.type === 'response.completed') done = true; else if (e.type === 'response.failed') throw trouble(0, { error: e.response?.error }); else if (e.type === 'error') throw trouble(0, { error: e.error || { code: e.code, message: e.message } });
        else if (e.type === 'response.incomplete') throw new Trouble('long', 'ChatGPT stopped before the end of its answer. Ask it to carry on, or ask something shorter.'); };
      for await (const bit of r.body) { awake(); rest += text.decode(bit, { stream: true }).replace(/\r/g, ''); let at; while ((at = rest.indexOf('\n\n')) >= 0) { const block = rest.slice(0, at); rest = rest.slice(at + 2); event(block); } }
      event(rest); if (!done) throw new Trouble('busy', 'The answer was cut off on the way here. Try again.'); tell({ done: true });
    } catch (e) { if (e instanceof Trouble) throw e; throw ctl.slow ? new Trouble('busy', 'ChatGPT stopped answering. Try again.') : ctl.signal.aborted ? new Trouble('stopped', 'Stopped.') : new Trouble('busy', 'The connection to ChatGPT was lost. Try again.'); }
    finally { clearTimeout(quiet); running.delete(ctl); }
  }
  const state = () => { const a = keep.now(); return { in: !!a?.tokens, plan: planOn(a), email: a?.tokens ? a.email : '', before: a?.tokens ? '' : keep.d.accounts.at(-1)?.email || '', login: last }; };
  return { key: keep.d.key, begin, address, finish, logout, models, ask, state };
}

/* ---------- the small web server on this computer ---------- */
const SAFE = { 'cache-control': 'no-store', 'referrer-policy': 'same-origin', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'cross-origin-resource-policy': 'same-origin' };
const RULES = "default-src 'none'; script-src 'unsafe-inline' blob:; worker-src blob:; style-src 'unsafe-inline'; img-src 'self' data: blob:; media-src blob:; font-src data:; connect-src 'self' data: blob: https://api.github.com https://raw.githubusercontent.com https://api.anthropic.com https://api.openai.com; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const note = ({ ok, text }) => `<!DOCTYPE html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Function atlas</title><style>:root{color-scheme:light dark}body{font:17px/1.5 "Helvetica Neue",Helvetica,Arial,sans-serif;max-width:30em;margin:16vh auto;padding:0 24px}h1{font-size:23px}</style><h1>${ok ? 'ChatGPT is connected' : 'ChatGPT is not connected'}</h1><p>${html(text)}</p><p>You can close this window and go back to Function atlas.</p>${ok ? '<script>setTimeout(()=>close(),1200)</script>' : ''}</html>`;
export function serve(bot, { page = path.join(HERE, 'dist', 'function-atlas.html') } = {}) {
  const body = req => new Promise((ok, no) => { const l = []; let n = 0; req.on('data', c => { if ((n += c.length) > MOST) { no(new Trouble('long', 'This chat is too long to send. Press “New chat” and ask again.')); req.pause(); } else l.push(c); }); req.on('end', () => { try { ok(l.length ? JSON.parse(Buffer.concat(l).toString()) : {}); } catch { no(new Trouble('bad', 'The page sent something unreadable.')); } }); req.on('error', no); });
  const server = http.createServer(async (req, res) => {
    const port = server.address()?.port, self = `http://127.0.0.1:${port}`, give = (status, type, text, more = {}) => { res.writeHead(status, { ...SAFE, 'content-type': type + '; charset=utf-8', ...more }); res.end(text); }, data = (o, status = 200) => give(status, 'application/json', JSON.stringify(o));
    try {
      if (req.headers.host === `localhost:${port}` && req.method === 'GET') return give(302, 'text/plain', '', { location: self + '/' }); if (req.headers.host !== `127.0.0.1:${port}`) return give(403, 'text/plain', 'Not allowed'); // keeps other sites from posing as this one
      const u = new URL(req.url, self), at = `${req.method} ${u.pathname}`, from = req.headers['sec-fetch-site'];
      if (at === 'GET /') { let t; try { t = fs.readFileSync(page, 'utf8'); } catch { return give(500, 'text/plain', 'The file dist/function-atlas.html is missing. Run: npm run build'); } return give(200, 'text/html', t.replace('<head>', '<head>\n<meta name="atlas-helper" content="1">'), { 'content-security-policy': RULES }); }
      if (at === 'GET /hello') return data({ app: APP }); if (at === 'GET /favicon.ico') { res.writeHead(204, SAFE); return res.end(); }
      if (at === 'GET /auth/start') { const to = (!from || from === 'same-origin' || from === 'none') && bot.address(u.searchParams.get('t') || ''); return to ? give(302, 'text/plain', '', { location: to }) : give(400, 'text/html', note({ ok: false, text: 'This login page is too old. Go back to Function atlas and press “Continue with ChatGPT” again.' })); }
      if (at === 'GET /auth/callback') { const r = await bot.finish(u.searchParams); server.said = r; return give(303, 'text/plain', '', { location: '/auth/done' }); } // moves on at once, so the code does not stay in the address
      if (at === 'GET /auth/done') return give(200, 'text/html', note(server.said || bot.state().login), { 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; frame-ancestors 'none'" });
      if (!u.pathname.startsWith('/api/')) return give(404, 'text/plain', 'Not here'); if (req.method !== 'POST' || (req.headers.origin && req.headers.origin !== self) || !same(req.headers['x-atlas'] || '', bot.key)) return data({ error: { kind: 'key', text: 'Open Function atlas with “Start Function atlas”, so it can use your ChatGPT login.' } }, 403);
      const b = await body(req);
      if (at === 'POST /api/state') return data(bot.state()); if (at === 'POST /api/models') return data({ models: await bot.models() }); if (at === 'POST /api/logout') return data({ ...await bot.logout(), ...bot.state() });
      if (at === 'POST /api/login') return data({ go: '/auth/start?t=' + bot.begin(self + '/auth/callback', { fresh: !!b.fresh, consent: !!b.consent }), n: bot.state().login.n });
      if (at === 'POST /api/ask') {
        const m = b.messages, good = typeof b.model === 'string' && /^[\w.:/-]{1,100}$/.test(b.model) && Array.isArray(m) && m.length && m.length <= 400 && m.every(x => /^(user|assistant)$/.test(x?.role) && typeof x.content === 'string') && m.at(-1).role === 'user'; if (!good) throw new Trouble('bad', 'The page sent an incomplete question.');
        const ctl = new AbortController(); res.on('close', () => { if (!res.writableFinished) ctl.abort(); }); res.writeHead(200, { ...SAFE, 'content-type': 'application/x-ndjson; charset=utf-8' }); const tell = o => res.write(JSON.stringify(o) + '\n');
        try { await bot.ask({ model: b.model, instructions: String(b.instructions || ''), messages: m.map(({ role, content }) => ({ role, content })) }, tell, ctl); } catch (e) { tell({ error: { kind: e.kind || 'bad', text: e.kind ? e.message : 'Something went wrong. Try again.' } }); } return res.end();
      }
      return give(404, 'text/plain', 'Not here');
    } catch (e) { if (res.headersSent) return res.end(); data({ error: { kind: e.kind || 'bad', text: e.kind ? e.message : 'Something went wrong. Try again.' } }, e.kind ? 200 : 500); }
  });
  return server;
}

/* ---------- starting ---------- */
const listen = (server, port) => new Promise((ok, no) => { server.once('error', no); server.listen(port, '127.0.0.1', () => { server.off('error', no); ok(server.address().port); }); });
const show = url => { const [c, ...a] = process.platform === 'darwin' ? ['open', url] : process.platform === 'win32' ? ['cmd', '/c', 'start', '', url] : ['xdg-open', url]; try { spawn(c, a, { stdio: 'ignore', detached: true }).on('error', () => {}).unref(); } catch { /* the address is printed too */ } };
async function main() {
  const bot = chatgpt({ dir: path.join(os.homedir(), '.function-atlas') }), url = port => `http://127.0.0.1:${port}/#k=${bot.key}`, open = port => { if (!process.argv.includes('--no-open')) show(url(port)); };
  for (const p of PORTS) { const it = await fetch(`http://127.0.0.1:${p}/hello`, { signal: AbortSignal.timeout(800) }).then(r => r.json()).catch(() => null); if (it?.app === APP) { open(p); return console.log(`\nFunction atlas is already running, so I opened it again.\n${url(p)}\n`); } }
  const server = serve(bot); let port = 0; for (const p of [...PORTS, 0]) try { port = await listen(server, p); break; } catch (e) { if (e.code !== 'EADDRINUSE' && e.code !== 'EACCES') throw e; }
  open(port); console.log(`\nFunction atlas is open in your browser. If you do not see it, open this address:\n${url(port)}\n\nKeep this window open while you use it. To stop, close this window or press Control+C.\n`);
}
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch(e => { console.error('Function atlas could not start: ' + e.message); process.exit(1); });

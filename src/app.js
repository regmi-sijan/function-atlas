import { parseProject, langOf, LANGS } from './parse.js';
import { explain, label, plain } from './explain.js';
import { Atlas, ANGLES, COLORS, LOOKS, layout, setTheme } from './scene.js';
import { related, tie } from './related.js';
import { LIMITS } from './limits.js';
import { endsOf, chainEnds } from './order.js';
import { makeFilm, paintFrame, paintBar, clock, SIZE, SPEEDS, PAST } from './film.js';
import { record, canRecord } from './mp4.js';
import { PROVIDERS, CHATS, HOW, chatLink, connect, askKey, functionPrompt, projectPrompt, thread } from './ai.js';
import * as bot from './chatgpt.js';

const $ = id => document.getElementById(id), hosted = !!window.claude?.use;
const S = { P: null, name: '', files: [], sel: null, view: 'map', walk: null, conn: null, sample: null, scope: 'all', by: 'flow', rel: null, past: [], next: [], from: null, show: { start: false, end: false }, film: null, made: null, over: [], auto: true, hush: new Set(), chat: null, asked: false, win: null, gpt: null, models: [], model: '', waiting: null, talk: { open: false, whole: false, pairs: [], busy: null }, lens: { angle: 'best', mine: null, cam: 'follow', speed: 'normal' } };
const told = f => explain(S.P, f);
let atlas = null;

/* ---------- small helpers ---------- */
// el('p.note', {onclick}, child, 'text', …): everything from the loaded code goes in as text, never as markup.
function el(spec, props, ...kids) {
  const [tag, ...cls] = spec.split('.'), n = document.createElement(tag); if (cls.length) n.className = cls.join(' ');
  if (props && (typeof props !== 'object' || props.nodeType || Array.isArray(props))) { kids.unshift(props); props = null; }
  for (const k in props) k.startsWith('on') ? n.addEventListener(k.slice(2), props[k]) : k in n && !k.includes('-') ? n[k] = props[k] : n.setAttribute(k, props[k]);
  n.append(...kids.flat(9).filter(k => k !== null && k !== undefined && k !== false && k !== '' && k !== 0)); return n;
}
const link = (f, text) => el('button.fn', { type: 'button', onmouseenter: () => S.view !== 'read' && atlas?.peek(f), onmouseleave: () => S.view !== 'read' && atlas?.peek(null), onclick: e => { e.stopPropagation(); pick(f); }, title: `${f.qual} in ${f.file.path}` }, text || label(f));
const rich = s => s.split(/(\u0001[^\u0002]*\u0002|\u0003\d+\u0004)/).filter(Boolean).map(p => p[0] === '\u0001' ? el('code', p.slice(1, -1)) : p[0] === '\u0003' ? link(S.P.fns[+p.slice(1, -1)]) : p);
const many = (n, w) => `${n.toLocaleString()} ${w}${n === 1 ? '' : 's'}`;
const KIND = { function: 'function', method: 'method', constructor: 'constructor', destructor: 'destructor', script: 'main script', page: 'web page', stylesheet: 'stylesheet' };
const FROM = { docstring: 'In the author’s own words', comment: 'In the author’s own words', 'help text': 'In the author’s own words', 'page description': 'From the page’s own description', name: 'Worked out from its name, so check the steps below', role: '' };
const where = f => `${f.file.path}, ${f.kind === 'page' || f.kind === 'stylesheet' ? many(f.size, 'line') : f.size > 1 ? `lines ${f.line} to ${f.end}` : `line ${f.line}`}`;
const site = e => { const l = e.sites.map(s => s.line).filter((x, i, a) => a.indexOf(x) === i), loop = e.sites.some(s => s.loop), cond = e.sites.every(s => s.cond); return `${l.length > 1 ? 'lines' : 'line'} ${l.slice(0, 5).join(', ')}${l.length > 5 ? '…' : ''}` + (e.how === 'ref' ? ', handed over to run later' : e.how === 'runs' ? ', started as a program' : e.how === 'loads' ? ', loaded' : e.how === 'link' ? ', by a link' : '') + (loop ? ', in a loop' : '') + (cond ? ', only in some cases' : '') + (e.guess ? '. Likely match, by name only' : ''); };
const busy = (t, ms) => { $('busy').textContent = t || ''; $('busy').hidden = !t; clearTimeout(busy.t); if (ms) busy.t = setTimeout(() => $('busy').hidden = true, ms); };
const paint = () => new Promise(r => requestAnimationFrame(() => setTimeout(r)));

/* ---------- loading ---------- */
const SKIP = /(^|\/)(node_modules|\.git|\.svn|\.venv|venv|env|__pycache__|site-packages|\.ipynb_checkpoints|dist|build|\.next|target|\.idea|\.vscode|third_party|\.tox)(\/|$)/;
const mb = n => (n / 1e6 < 10 ? (n / 1e6).toFixed(1) : Math.round(n / 1e6)) + ' MB', num = n => n.toLocaleString();
async function loadFiles(list, name, over = []) { // list: [{path, text}] or [{path, file}]. over: limits already crossed on the way here
  const big = [], left = []; busy('Reading your code…'); await paint();
  let files = [];
  for (const f of list) {
    if (SKIP.test(f.path)) continue;
    const plainName = !/\.\w+$/.test(f.path) && (f.file?.size ?? 0) < 2e5;
    if (!langOf(f.path) && !plainName) continue;
    const size = f.file?.size ?? f.text.length; if (size > LIMITS.file) { big.push(`${f.path} (${mb(size)})`); continue; }
    const text = f.text ?? await f.file.text(); if (langOf(f.path, text)) files.push({ path: f.path, text });
  }
  if (!files.length) { busy(); $('load-msg').textContent = big.length ? `Nothing was opened. ${big.length === 1 ? `${big[0]} is` : `All ${big.length} code files are`} over the limit of ${mb(LIMITS.file)} for one file.` : list.length ? 'No code I can read was in there. See the list of languages above.' : 'There was nothing to open.'; if (!$('load').open) $('load').showModal(); return false; }
  const first = files[0].path.split('/')[0]; if (files.every(f => f.path.startsWith(first + '/'))) { files.forEach(f => f.path = f.path.slice(first.length + 1)); name ||= first; }
  const found = files.length; if (found > LIMITS.files) { left.push(...files.slice(LIMITS.files).map(f => f.path)); files = files.slice(0, LIMITS.files); }
  if (big.length) over.push({ title: `${many(big.length, 'file')} over ${mb(LIMITS.file)} left out`, text: 'Everything else was read. To include a file this large, split it into smaller ones.', list: big });
  if (left.length) over.push({ title: `Only ${num(LIMITS.files)} of ${num(found)} code files read`, text: 'To see the rest, open a smaller part of the project, such as one folder inside it.', list: left });
  busy(`Working out ${many(files.length, 'file')}…`); await paint();
  const P = parseProject(files); P.skipped.push(...big.map(path => ({ path, why: `over the limit of ${mb(LIMITS.file)}` })), ...(left.length ? [{ path: many(left.length, 'more file'), why: `past the limit of ${num(LIMITS.files)}` }] : []));
  if (!P.fns.length) { busy(); $('load-msg').textContent = 'I read the files, but there are no functions in them.'; if (!$('load').open) $('load').showModal(); return false; }
  Object.assign(S, { P, files, name: name || 'Your code', sel: null, walk: null, by: 'flow', rel: null, past: [], next: [], from: null, film: null, made: null, over, auto: true, hush: new Set() }); if (atlas) { atlas.hops = 0; atlas.route = null; } $('hops').value = '0'; ask(); arrange(); if (S.talk.open) drawTalk(); $('load-msg').textContent = ''; if ($('load').open) $('load').close();
  $('project').textContent = `${S.name}: ${many(P.fns.length, 'function')}`; S.scope = pickScope(); drawList(); scopes(); drawMap(); render(); busy(); return true;
}
const walkEntry = async (entry, base, out) => { if (SKIP.test(base + entry.name)) return; if (entry.isFile) out.push({ path: base + entry.name, file: await new Promise((r, j) => entry.file(r, j)) }); else { const rd = entry.createReader(); for (;;) { const b = await new Promise((r, j) => rd.readEntries(r, j)); if (!b.length) break; for (const x of b) await walkEntry(x, base + entry.name + '/', out); } } };
async function fromGitHub(q) {
  const m = /(?:github\.com\/)?([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:[/?#].*)?$/.exec(q.trim().replace(/^https?:\/\//, '')), say = t => $('load-msg').textContent = t; if (!m) return say('Type it as owner/name, for example regmi-sijan/CaloHistViewer.');
  busy('Asking GitHub for the list of files…'); say('');
  try {
    const r = await fetch(`https://api.github.com/repos/${m[1]}/${m[2]}/git/trees/HEAD?recursive=1`); if (!r.ok) throw new Error(r.status === 404 ? 'GitHub has no public repository with that name.' : r.status === 403 || r.status === 429 ? 'GitHub is limiting requests from your connection. Try again in an hour, or download the repository and open the folder.' : 'GitHub answered with error ' + r.status + '.');
    const tree = await r.json(), code = tree.tree.filter(t => t.type === 'blob' && langOf(t.path) && !SKIP.test(t.path)), huge = code.filter(t => t.size > LIMITS.file), all = code.filter(t => t.size <= LIMITS.file), want = all.slice(0, LIMITS.remote), missed = [], out = []; let i = 0; if (!want.length && huge.length) throw new Error(`Every code file in there is over the limit of ${mb(LIMITS.file)} for one file.`);
    await Promise.all(Array.from({ length: 8 }, async () => { while (i < want.length) { const t = want[i++]; busy(`Getting file ${i} of ${want.length}…`); try { const f = await fetch(`https://raw.githubusercontent.com/${m[1]}/${m[2]}/HEAD/${t.path.split('/').map(encodeURIComponent).join('/')}`); if (!f.ok) throw 0; out.push({ path: t.path, text: await f.text() }); } catch { missed.push(t.path); } } }));
    out.sort((a, b) => a.path < b.path ? -1 : 1); const over = [], whole = 'To read all of it, download the repository and open the folder.';
    if (all.length > want.length) over.push({ title: `Only ${num(want.length)} of ${num(all.length)} code files fetched from GitHub`, text: whole, list: all.slice(want.length).map(t => t.path) });
    if (huge.length) over.push({ title: `${many(huge.length, 'file')} over ${mb(LIMITS.file)} left out`, text: 'Everything else was read. To include a file this large, split it into smaller ones.', list: huge.map(t => `${t.path} (${mb(t.size)})`) });
    if (tree.truncated) over.push({ title: 'GitHub listed only part of this repository', text: 'It is too big for GitHub to list in one go, so some files are missing here. ' + whole });
    if (missed.length) over.push({ title: `${many(missed.length, 'file')} could not be fetched`, text: 'GitHub did not send them. Try again, or download the repository and open the folder.', list: missed });
    await loadFiles(out, m[2], over);
  } catch (e) { busy(); say(e instanceof TypeError ? 'Could not reach GitHub from here. Download the repository and open the folder instead.' : e.message); }
}

/* ---------- which functions the map shows ---------- */
const reach = f => { const seen = new Set([f]), q = [f]; while (q.length) for (const e of q.pop().out) if (!seen.has(e.to)) { seen.add(e.to); q.push(e.to); } return seen; };
const reachSize = f => { const P = S.P, seen = P.seen ||= new Uint32Array(P.fns.length), mark = P.mark = (P.mark || 0) + 1, q = [f]; let n = 1; seen[f.id] = mark; while (q.length) for (const e of q.pop().out) if (seen[e.to.id] !== mark) { seen[e.to.id] = mark; n++; q.push(e.to); } return n; };
const entries = () => S.P.starts ||= S.P.fns.filter(f => f.entry && f.out.length).map(f => [f, reachSize(f)]).sort((a, b) => a[0].isTest - b[0].isTest || b[1] - a[1]);
function pickScope() { const loose = S.P.fns.filter(f => f.loose).length, linked = S.P.fns.length - loose; return linked > LIMITS.map && entries().length ? 'f' + entries()[0][0].id : linked && loose > 14 ? 'linked' : 'all'; }
function scopes() {
  const loose = S.P.fns.filter(f => f.loose).length, opts = [el('option', { value: 'all' }, `Show everything (${S.P.fns.length})`)]; if (loose && loose < S.P.fns.length) opts.push(el('option', { value: 'linked' }, `Hide the ${loose} unconnected`));
  const g = el('optgroup', { label: 'Only what this one leads to' }, entries().slice(0, 60).map(([f, n]) => el('option', { value: 'f' + f.id }, `${label(f)} (${n})`)), entries().length > 60 && el('option', { disabled: true }, `… and ${num(entries().length - 60)} more. Find them with the search box`));
  if (/^f/.test(S.scope) && !entries().slice(0, 60).some(([f]) => 'f' + f.id === S.scope)) { const f = S.P.fns[+S.scope.slice(1)]; g.append(el('option', { value: S.scope }, `${label(f)} (${reachSize(f)})`)); }
  $('scope').replaceChildren(...opts, ...(g.children.length ? [g] : [])); $('scope').value = S.scope;
}
const shown = () => S.scope === 'all' ? S.P.fns : S.scope === 'linked' ? S.P.fns.filter(f => !f.loose) : [...reach(S.P.fns[+S.scope.slice(1)])];
function drawMap() { if (!atlas || S.view !== 'map') { S.stale = true; if (atlas && S.view === 'film') drawFilm(); return; } S.stale = false; atlas.resize(); atlas.flags = flags(); if (S.by === 'tie') { atlas.showRelated(S.rel, S.P.stage ||= layout(S.P.fns, S.P.edges).depth); if (S.sel) atlas.select(S.sel, { fly: false }); return; } atlas.show(shown(), S.P.edges); if (S.sel) atlas.select(S.sel, { via: S.via }); }

// Several functions can share a name, such as main. Then the class, the function around it or the file is said too.
const exact = f => { const same = (S.P.byLabel ||= Map.groupBy(S.P.fns, label)).get(label(f)); return same.length < 2 ? label(f) : f.qual !== label(f) && same.filter(x => x.qual === f.qual).length < 2 ? f.qual : `${label(f)} (${f.file.path.split('/').pop()})`; };
// Everything that can run first is a starting point, however many there are. Only what a framework or a test runner calls is kept apart.
const firsts = all => { const l = all.filter(f => !f.flags.override && !f.isTest); return l.length ? l : all; };
function bounds() {
  const list = shown(), on = new Set(list), root = /^f/.test(S.scope) ? S.P.fns[+S.scope.slice(1)] : null, all = root && !root.entry ? [root] : entries().map(e => e[0]).filter(f => on.has(f)), start = firsts(all);
  const last = new Map(); for (const s of start) for (const f of endsOf(s)) if (on.has(f)) last.set(f, [...(last.get(f) || []), s]); const end = [...last.keys()], first = new Set(start); return { start, late: all.filter(f => !first.has(f)), last, end, soft: chainEnds(list).filter(f => !last.has(f)) };
}
function flags() { const { start, end } = S.show; if (!start && !end) return null; const b = bounds(); return { start: new Set(start ? b.start : []), late: new Set(start ? b.late : []), end: new Set(end ? b.end : []), soft: new Set(end ? b.soft : []) }; }
function showBounds(which) { S.show[which] = !S.show[which]; press('show-' + which, S.show[which]); if (S.show[which] && S.sel) pick(null); atlas?.setFlags(flags()); if (S.show[which]) atlas?.fit(); render(); }
function boundsCard() {
  const b = bounds(); if (!b.start.length) return [el('p.where', { style: 'margin-top:12px' }, 'No start or end stands out here. Either nothing calls anything else, or every function is called by another one.')]; const { start, end } = S.show, dot = c => el('span.key', { style: `background:${COLORS[c]}` }), say = f => el('small', rich(told(f).purpose)), rest = (l, n) => l.length > n && el('p.where', `and ${l.length - n} more`);
  return [start && [el('h3', dot('entry'), 'Where it starts'), el('p.where', b.start.length === 1 ? 'Nothing else in the code calls it, so it runs first.' : `Nothing else in the code calls these ${b.start.length}, so all of them are starting points.`), b.start.length > 1 && el('p', el('button.btn', { onclick: () => playFrom(everything()) }, 'Play them all together')), el('ul.links', b.start.slice(0, 12).map(f => el('li', link(f, exact(f)), say(f), el('button.fn', { style: 'font-family:inherit', onclick: () => playFrom(f) }, 'Play from here')))), rest(b.start, 12),
    b.late.length > 0 && [el('p.where', { style: 'margin-top:12px' }, dot('faded'), 'Also not called by this code. A framework or a test runner may call them.'), el('ul', b.late.slice(0, 12).map(f => el('li', link(f)))), rest(b.late, 12)]],
  end && [el('h3', dot('end'), 'Where it ends'), el('p.where', b.end.length === 1 ? 'It finishes the work, going by the order the calls are written.' : `These ${b.end.length} finish the work, going by the order the calls are written.`), el('ul.links', b.end.slice(0, 12).map(f => { const from = b.last.get(f).filter(x => x !== f); return el('li', link(f, exact(f)), from.length > 0 && say(f), el('small', from.length ? ['When you run ', ...from.slice(0, 3).flatMap((x, i) => [i ? ', ' : '', link(x, exact(x))]), from.length > 3 && ` and ${from.length - 3} more`, '.'] : 'Starts and finishes the work itself.')); })), rest(b.end, 12),
    b.soft.length > 0 && [el('p.where', { style: 'margin-top:12px' }, dot('soft'), 'These use nothing further, so one chain of calls stops at each.'), el('ul', b.soft.slice(0, 14).map(f => el('li', link(f)))), rest(b.soft, 14)]]].flat(3).filter(Boolean);
}

// Names on the map keep clear of the buttons.
const clear = () => { const b = $('space').getBoundingClientRect(); return ['nav', 'low', 'side', 'mini', 'ask', 'from', 'say', 'reel', 'vid'].map(id => $(id).getBoundingClientRect()).filter(q => q.width).map(q => [q.left - b.left - 4, q.top - b.top - 4, q.right - b.left + 4, q.bottom - b.top + 4]); };

/* ---------- limits: whenever one is crossed, say what is missing and what to do about it ---------- */
function mapNote() {
  if (S.view !== 'map' || !S.auto || !/^f/.test(S.scope)) return null; const n = shown().length, all = S.P.fns.length; if (n >= all) return null;
  return { title: `The map shows ${num(n)} of ${num(all)} functions`, text: `Above ${num(LIMITS.map)} functions it opens with only what ${label(S.P.fns[+S.scope.slice(1)])} leads to, so it stays readable and quick.`, act: ['Show everything', () => { S.scope = 'all'; S.auto = false; if (S.view !== 'map') view('map'); scopes(); drawMap(); render(); }] };
}
function filmNote() {
  const reel = S.film?.reel; if (S.view !== 'film' || !reel) return null; const all = S.P.edges.length, most = num(LIMITS.arrows);
  if (reel.cut) { const total = reel.all ? all : [...new Set(reel.starts.flatMap(f => [...reach(f)]))].reduce((n, f) => n + f.out.length, 0); return { title: `This video shows ${num(reel.arrows)} of ${num(total)} arrows`, text: `${most} is the most one video can draw. To see the others, choose one starting point under “Start from”.` }; }
  return S.film.narrow ? { title: `This video starts from ${exact(reel.starts[0])} only`, text: `The project has ${num(all)} arrows. Above ${num(LIMITS.film)}, the video opens with one starting point.${all > LIMITS.arrows ? ` A video of everything stops at the first ${most}.` : ''}`, act: ['Play everything', () => playFrom(everything())] } : null;
}
const limitBox = n => n && el('div.limit', el('strong', n.title + '. '), n.text, n.act && el('div', el('button.btn', { onclick: n.act[1] }, n.act[0]))), crossed = () => [...S.over, mapNote(), filmNote()].filter(Boolean);
function tell() { // the strip under the top bar, and the button that brings it back
  if (!S.P) return; const l = crossed(), fresh = l.filter(n => !S.hush.has(n.title)); $('limits').hidden = !l.length; $('limits').textContent = many(l.length, 'limit') + ' reached'; $('notice').hidden = !fresh.length; if (!fresh.length) return;
  $('notice').replaceChildren(el('span', el('strong', S.over.some(n => fresh.includes(n)) ? 'Some code is missing here. ' : 'Not everything is shown. '), fresh.map(n => n.title).join('. ') + '.'), el('button.btn', { onclick: limitList }, 'Details'), el('button.btn', { onclick: () => { fresh.forEach(n => S.hush.add(n.title)); tell(); $('limits').focus(); } }, 'Close'));
}
function limitList() {
  $('limit-in').replaceChildren(...crossed().map(n => el('section', el('h3', n.title), el('p', n.text), n.act && el('button.btn', { onclick: () => { $('limit-box').close(); n.act[1](); } }, n.act[0]), n.list?.length > 0 && el('details', { open: n.list.length <= 8 }, el('summary', `Show ${n.list.length === 1 ? 'it' : `all ${num(n.list.length)}`}`), el('ul.names', n.list.slice(0, 500).map(x => el('li', x)), n.list.length > 500 && el('li', `and ${num(n.list.length - 500)} more`)))))); if (!$('limit-box').open) $('limit-box').showModal();
}

/* ---------- choosing a function ---------- */
const here = () => ({ sel: S.sel, by: S.by, origin: S.rel?.origin || null, scope: S.scope });
const same = (a, b) => a && b && a.sel === b.sel && a.by === b.by && a.origin === b.origin;
function remember() { const h = here(); if (!same(S.past[S.past.length - 1], h)) { S.past.push(h); if (S.past.length > 60) S.past.shift(); } S.next = []; }
function revisit(from, to) { let h; do h = from.pop(); while (h && same(h, here())); if (!h) return trail(); to.push(here()); S.walk = null; endRoute(); S.sel = h.sel; S.via = null; S.by = h.by; S.rel = h.by === 'tie' ? related(h.origin) : null; S.scope = h.scope; arrange(); scopes(); drawMap(); render(); }
function trail() { // the last few stops, newest last
  $('back').disabled = !S.past.length; $('next').disabled = !S.next.length; const stops = []; for (const h of S.past) if (h.sel && stops[stops.length - 1] !== h.sel && h.sel !== S.sel) stops.push(h.sel); const l = stops.slice(-3), now = S.sel;
  $('trail').replaceChildren(...l.flatMap(f => [el('button', { onclick: () => pick(f), onmouseenter: () => atlas?.peek(f), onmouseleave: () => atlas?.peek(null) }, label(f)), '›']).slice(0, now ? undefined : -1), now ? el('b', label(now)) : ''); $('hops').hidden = !now || S.by === 'tie'; if (now && S.by === 'flow') document.querySelector('.how').hidden = true;
}

/* ---------- a route between two functions ---------- */
function ask(f) { S.from = f || null; $('ask').hidden = !f; if (f) $('ask').replaceChildren(el('span', `From ${label(f)} to where? Click a block or use the search box.`), el('button', { onclick: () => ask() }, 'Cancel')); }
function endRoute() { if (atlas?.route) atlas.route = null; }
function route(a, b) {
  const go = next => { const via = new Map([[a, null]]), q = [a]; while (q.length) { const x = q.shift(); if (x === b) { const o = []; for (let y = b; y; y = via.get(y)?.prev) o.unshift({ f: y, via: via.get(y)?.e || null }); return o; } for (const [y, e] of next(x)) if (!via.has(y)) { via.set(y, { prev: x, e }); q.push(y); } } return null; }, out = x => x.out.map(e => [e.to, e]), back = x => x.in.map(e => [e.from, e]);
  const direct = go(out) || go(back), steps = direct || go(x => [...out(x), ...back(x)]); ask(); if (!steps) { S.sel = a; busy(`Nothing in the loaded code connects ${label(a)} and ${label(b)}.`, 5000); return render(); }
  if (S.by === 'tie') { S.by = 'flow'; S.rel = null; arrange(); } const on = new Set(shown()); if (atlas && (S.stale || atlas.rel || steps.some(x => !on.has(x.f)))) { if (steps.some(x => !on.has(x.f))) S.scope = 'all'; scopes(); S.sel = null; drawMap(); }
  if (atlas) atlas.route = { fns: steps.map(x => x.f), edges: steps.map(x => x.via).filter(Boolean) }; S.walk = { steps, i: 0, root: a, route: b, round: !direct }; stepTo(0); if (atlas) atlas.frame(atlas.lookFrom(), false, atlas.spots(atlas.route.fns), 26);
}
function pick(f, opt = {}) {
  if (S.view === 'film') return f && filmTo(f);
  if (S.from && f) { if (f !== S.from) route(S.from, f); return; } if (f !== S.sel) remember(); if (!opt.walk) endRoute();
  S.sel = f; S.via = opt.via || null; if (!opt.walk) S.walk = null;
  if (S.by === 'tie' && f && !S.rel.pos.has(f)) return centre(f);
  if (f && atlas && S.view === 'map' && !S.stale && !atlas.where?.has(f)) { S.scope = (S.auto = S.P.fns.length > LIMITS.map) ? 'f' + f.id : 'all'; scopes(); drawMap(); }
  else if (atlas && S.view === 'map' && !S.stale) atlas.select(f, { via: S.via });
  render();
}
// "Related" puts one function in the middle and the functions most tied to it around it.
function centre(f) { if (S.rel?.origin !== f || S.sel !== f) remember(); endRoute(); S.by = 'tie'; S.sel = f; S.walk = null; S.rel = related(f); arrange(); S.stale = true; S.view === 'map' ? drawMap() : 0; render(); }
function flow() { remember(); S.by = 'flow'; S.rel = null; arrange(); if (S.sel && !shown().includes(S.sel)) { S.scope = (S.auto = S.P.fns.length > LIMITS.map) ? 'f' + S.sel.id : 'all'; scopes(); } drawMap(); render(); }
function arrange() { $('by-flow').setAttribute('aria-pressed', S.by === 'flow'); $('by-tie').setAttribute('aria-pressed', S.by === 'tie'); $('scope').hidden = $('bounds').hidden = S.by === 'tie'; document.querySelector('.how').textContent = S.by === 'tie' ? 'Closer means more related. Bigger means used in more places. Darker means later in the work. Drag to turn it any way. Point at one to trace its path to the centre.' : 'Drag to turn it any way, even underneath. Right-drag to move, scroll to zoom. Click any block or name to go there. Each floor is a file, and work flows left to right.'; }
const reason = t => { const w = t.why.map(r => r.k === 'uses' ? `${label(r.a)} uses ${label(r.b)}` : r.k === 'usedBy' ? `both used by ${label(r.list[0])}${r.list.length > 1 ? ` and ${r.list.length - 1} more` : ''}` : r.k === 'share' ? `both use ${label(r.list[0])}${r.list.length > 1 ? ` and ${r.list.length - 1} more` : ''}` : r.k === 'class' ? `both part of ${r.name}` : 'in the same file').slice(0, 3); return w.length ? w.join('; ') : ''; };
function relatedCard() {
  const r = S.rel, o = r.origin, f = S.sel || o, t = told(f), pc = x => Math.max(1, Math.round(r.score.get(x) * 100)) + '%', steps = r.path(f);
  const why = x => reason(tie(o, x)) || `through ${label(r.path(x)[1])}`;
  return [el('p.where', { style: 'margin:0' }, f === o ? 'In the centre' : `${pc(f)} related to ${label(o)}`), el('h2', label(f)), el('p.where', where(f)), el('p', { style: 'font-size:17px' }, rich(t.purpose)),
    f !== o && el('p', el('strong', 'Why it is close: '), steps.length > 2 ? ['a chain of ties, ', steps.map((x, i) => [i ? ' to ' : '', link(x)]), '.'] : why(f) + '.'),
    el('div', { style: 'display:flex;flex-wrap:wrap;gap:8px;margin:14px 0' }, f !== o && el('button.btn.main', { onclick: () => centre(f) }, 'Put this in the centre'), el('button.btn', { onclick: () => view('read') }, 'Full explanation')),
    r.full && el('p.limit', `Only the ${r.fns.length} functions closest to ${label(o)} are shown. Others are related to it more loosely.`),
    r.fns.length < 2 && el('p', 'Nothing in the loaded code is tied to this function. Pick another one with the search box.'),
    r.fns.length > 1 && [el('h3', `Most related to ${label(o)}`), el('ul', r.fns.slice(1, 11).map(x => el('li', link(x), ` ${pc(x)}`, el('div.where', why(x)))))],
    r.base.length > 0 && [el('h3', 'What these build on'), el('ul', r.base.map(([x, n]) => el('li', link(x), el('span.where', ` used by ${n} of them`))))], r.built.length > 0 && [el('h3', 'What is built from these'), el('ul', r.built.map(([x, n]) => el('li', link(x), el('span.where', ` uses ${n} of them`))))]].flat().filter(Boolean);
}
function view(v) {
  if (S.film && v !== 'film') { S.film.playing = false; if (S.view === 'film' && atlas) S.film.place = [atlas.controls.target.clone(), atlas.controls.dist]; } S.view = v; if (v !== 'film' && atlas) press('flat', atlas.flat); $('map').hidden = v === 'read'; $('map').classList.toggle('film', v === 'film'); $('read').hidden = v !== 'read'; for (const k of ['map', 'film', 'read']) { $('tab-' + k).setAttribute('aria-selected', k === v); $('tab-' + k).tabIndex = k === v ? 0 : -1; }
  if (v === 'film') { S.stale = true; drawFilm(); }
  if (v === 'map' && atlas) { atlas.resize(); if (S.stale || (S.sel && !atlas.where?.has(S.sel))) { if (S.by === 'flow' && S.sel && !shown().includes(S.sel)) { S.scope = (S.auto = S.P.fns.length > LIMITS.map) ? 'f' + S.sel.id : 'all'; scopes(); } drawMap(); } else atlas.select(S.sel, { via: S.via }); }
  render();
}

/* ---------- walking through the workflow ---------- */
function startWalk(f) { if (S.by === 'tie') { S.sel = f; flow(); } const steps = [], seen = new Set(); let cut = false; const go = (x, via, d) => { if (seen.has(x)) return; if (steps.length >= LIMITS.walk) { cut = true; return; } seen.add(x); steps.push({ f: x, via, d }); [...x.out].filter(e => e.how !== 'link').sort((a, b) => a.order - b.order).forEach(e => go(e.to, e, d + 1)); }; go(f, null, 0); S.walk = { steps, i: 0, root: f, cut }; if (S.view !== 'map') view('map'); stepTo(0); }
function stepTo(i) { const w = S.walk; if (!w || i < 0 || i >= w.steps.length) { if (w) { clearInterval(w.timer); w.timer = 0; render(); } return; } w.i = i; pick(w.steps[i].f, { walk: true, via: w.steps[i].via }); }
function walkBox() {
  const w = S.walk; if (!w) return null; const s = w.steps[w.i], rev = s.via && s.via.to !== s.f, how = { runs: 'starts', loads: 'loads', ref: 'sets up', create: 'creates' };
  return el('div.walk', el('p', w.i ? [el('strong', `Step ${w.i + 1} of ${w.steps.length}. `), rev ? [link(s.via.to), ' is used by ', el('code', label(s.f)), ` (${site(s.via)}).`] : null, rev ? null : link(s.via.from), ...(rev ? [] : [ ` ${how[s.via.how] || 'runs'} `, el('code', label(s.f)), ` (${site(s.via)}).`])] : w.route ? [el('strong', `Route to ${label(w.route)}. `), w.steps.length === 2 ? 'They are directly connected.' : `${w.steps.length - 2 === 1 ? 'One function lies' : `${w.steps.length - 2} functions lie`} in between. ${w.round ? 'There is no single chain of calls between them, so this goes through functions they share. ' : ''}Press Next to follow it.`] : [el('strong', `Step 1 of ${w.steps.length}. `), 'The walk starts here. Press Next to follow the calls in the order they appear in the code.']), w.cut && el('p.limit', `This walk stops at ${num(LIMITS.walk)} steps, the most it takes. It leads to ${num(reachSize(w.root) - LIMITS.walk)} more functions. Walk from one of those to see further.`),
    el('div.row', el('button.btn', { id: 'w-back', disabled: !w.i, onclick: () => stepTo(w.i - 1) }, 'Back'), el('button.btn.main', { id: 'w-next', disabled: w.i >= w.steps.length - 1, onclick: () => stepTo(w.i + 1) }, 'Next'), el('button.btn', { id: 'w-play', onclick: () => { if (w.timer) { clearInterval(w.timer); w.timer = 0; render(); } else { w.timer = setInterval(() => S.walk === w ? stepTo(w.i + 1) : clearInterval(w.timer), 3200); stepTo(w.i + 1); } } }, w.timer ? 'Pause' : 'Play'), el('button.btn', { onclick: () => { clearInterval(w.timer); S.walk = null; S.via = null; endRoute(); atlas?.paint(); render(); } }, 'End')));
}

/* ---------- the video: the running order, played on the map ---------- */
const calm = matchMedia('(prefers-reduced-motion: reduce)'), words = { label: exact, purpose: f => plain(S.P, told(f).purpose).replace(/`/g, ''), get name() { return S.name; } }, PLAY = 'M7 4.5v15l12-7.5z', PAUSE = 'M6.5 5h4v14h-4zM13.5 5h4v14h-4z';
const allStarts = () => S.P.fns.some(f => f.entry && f.out.length) ? firsts(entries().map(e => e[0])) : [[...S.P.fns].sort((a, b) => b.out.length - a.out.length)[0]];
// What no start leads to: functions a framework or a test runner calls, and ones that only call each other. With these, every arrow on the map is in the video.
const leftOver = starts => { const got = new Set(), more = [], spread = f => { const q = [f]; got.add(f); while (q.length) for (const e of q.pop().out) if (!got.has(e.to)) { got.add(e.to); q.push(e.to); } }, take = f => { if (got.has(f)) return; more.push(f); spread(f); }; starts.forEach(f => got.has(f) || spread(f)); entries().forEach(e => take(e[0])); S.P.fns.filter(f => f.out.length).sort((a, b) => a.in.length - b.in.length).forEach(take); return more; };
const reelOf = (starts, all) => { const reel = makeFilm(starts, words, all ? leftOver(starts) : [], S.lens.speed); reel.all = all; return reel; }, everything = () => reelOf(allStarts(), true);
const usual = () => S.P.edges.length > LIMITS.film ? reelOf([firsts(entries().map(e => e[0]))[0] || allStarts()[0]], false) : everything(); // the whole project, unless that is too much to watch
function playFrom(what) { S.film = { reel: what.beats ? what : reelOf([].concat(what), false), t: 0, playing: !calm.matches, clock: performance.now(), i: null }; if (S.view !== 'film') view('film'); else { drawFilm(); render(); } $('space').focus({ preventScroll: true }); }
function drawFilm() { // put the video's own map on the stage
  if (!atlas) return; if (!S.film) { const reel = usual(); S.film = { reel, narrow: !reel.all, t: 0, playing: false, clock: 0, i: null }; }
  const m = S.film, on = m.reel.all ? null : m.reel.starts[0], list = entries().slice(0, 60).map(e => e[0]); if (on && !list.includes(on)) list.unshift(on); const starts = allStarts().length; $('f-start').replaceChildren(el('option', { value: 'all', selected: !on }, starts > 1 ? `Everything (${starts} starts)` : 'Everything'), ...list.map(f => el('option', { value: f.id, selected: f === on }, `${exact(f)}: ${reachSize(f)}`)));
  if (atlas.flat) { atlas.flat = atlas.controls.flat = false; press('flat', false); $('turn').disabled = false; } if (S.lens.cam === 'still' && !m.place) S.lens.cam = 'follow';
  atlas.resize(); atlas.showFilm(m.reel, S.P.edges); atlas.setAngle(S.lens.angle, S.lens.mine); atlas.filmAt(m.t); if (S.lens.cam === 'still') [atlas.controls.target, atlas.controls.dist] = [m.place[0].clone(), m.place[1]]; atlas.place(S.lens.cam, m.t); lensBar(); m.i = null; atlas.onFilm = filmFrame; filmFrame(performance.now()); atlas.draw();
}
function filmFrame(now) { // called before every picture. Says whether another one is needed
  const m = S.film; if (!m || S.view !== 'film') return false; const dt = Math.max(0, Math.min(0.1, (now - m.clock) / 1000)); m.clock = now; if (m.playing) { m.t += dt; if (m.t >= m.reel.total) { m.t = m.reel.total; m.playing = false; m.i = null; } }
  const i = atlas.filmAt(m.t); if (i !== m.i) { m.i = i; filmStep(); } filmBar(); return atlas.follow(dt * (m.playing ? SPEEDS[S.lens.speed].glide : 1.6), m.t, S.lens.cam) || m.playing;
}
function filmBar() { const { t, reel, playing } = S.film, at = t / reel.total * 100, late = reel.laterAt / reel.total * 100; $('f-seek').value = at * 10; $('f-seek').setAttribute('aria-valuetext', `${clock(t)} of ${clock(reel.total)}`); $('f-seek').style.setProperty('--track', `linear-gradient(90deg,#0082c3 ${at}%,transparent ${at}%),linear-gradient(90deg,var(--line) ${late}%,var(--rule) ${late}%)`); $('f-time').textContent = `${clock(t)} / ${clock(reel.total)}`; const b = $('f-play'), name = playing ? 'Pause' : 'Play'; if (b.getAttribute('aria-label') !== name) { b.setAttribute('aria-label', name); b.querySelector('path').setAttribute('d', playing ? PAUSE : PLAY); } const n = `${reel.count(t)} of ${reel.arrows} arrows`; if ($('f-count').textContent !== n) $('f-count').textContent = n; }
const said = l => l.map(p => p.code ? el('b', p.t) : p);
function filmStep() { // the words on the picture, and the place in the list
  const { reel, i } = S.film, w = reel.words(i); $('say').classList.toggle('many', w.rows.length > 1); $('say').replaceChildren(...[el('small', w.top), ...w.rows.map(r => el('p', said(r))), w.sub && el('span', w.sub), S.lens.speed === 'slow' && w.src && el('code.src', { title: w.src }, w.src)].filter(Boolean)); $('f-prev').disabled = i < 0; $('f-next').disabled = i >= reel.beats.length; talkAbout(); const box = $('order'); if (!box) return;
  for (const b of box.querySelectorAll('button')) { const k = +b.dataset.i; b.classList.toggle('ran', k < i); if (k === i) { b.setAttribute('aria-current', 'step'); const c = $('card'), y = b.getBoundingClientRect(), r = c.getBoundingClientRect(); if (y.top < r.top + 40 || y.bottom > r.bottom - 60) c.scrollTo({ top: c.scrollTop + y.top - r.top - r.height * 0.4, behavior: calm.matches ? 'auto' : 'smooth' }); } else b.removeAttribute('aria-current'); }
}
function filmCard() {
  const c = $('card'); if (!atlas || !S.film) return c.replaceChildren(el('p', 'This browser cannot draw 3D, so the video is off. The Explain tab has everything else.')); const { reel } = S.film, dot = (k, t) => el('li', el('span.key', { style: `background:${COLORS[k]}` }), t); c.scrollTop = 0;
  const line = s => el('span', { title: `${s.f.qual} in ${s.f.file.path}` }, el('code', exact(s.f)), s.kind !== 'start' && el('small', s.kind === 'end' ? ' finishes the work' : s.kind === 'outside' ? ' started by something else' : ` ${/^(again|tie)$/.test(s.kind) ? 'again, ' : ''}${PAST(s)} by ${s.from ? label(s.from) : ''}`)); let told = 0;
  const rows = reel.beats.map((b, i) => { const n = Math.max(...b.moves.map(s => reel.number.get(s.f))), fresh = n > told; if (fresh) told = n; return el('li', el('button', { type: 'button', 'data-i': i, onclick: () => filmGo(i) }, el('i', fresh ? String(n) : ''), el('span', b.moves.map(line)))); }), ends = reel.ends.slice(0, 3).map(exact).join(', ') + (reel.ends.length > 3 ? ` and ${reel.ends.length - 3} more` : '');
  c.replaceChildren(...[el('h2', 'Running order'), el('p.where', reel.many ? `${reel.starts.length} starting points begin together, because nothing in the code says which comes first. Lines under one number happen at the same moment. Each line draws one arrow. Ends: ${ends}.` : `${exact(reel.starts[0])} first, ${reel.ends.length === 1 && reel.ends[0] === reel.starts[0] ? 'and it finishes the work too' : ends + ' last'}. Each line draws one arrow. Click a line to jump to it.`), el('button.btn', { style: 'margin:0 0 10px', onclick: () => askAbout(...stepNow()) }, 'Ask AI about this step'), limitBox(filmNote()), el('ol', { id: 'order' }, rows.slice(0, reel.straight), reel.straight < rows.length && el('li', el('h3', 'Runs later'), el('p.where', 'Set up earlier, and run only when something triggers it, such as a click or a timer.')), rows.slice(reel.straight)), reel.cut && el('p.where', `Only the first ${reel.arrows} arrows are shown.`),
    el('h3', 'Colours'), el('ul', dot('entry', 'Where it starts'), dot('picked', 'Running now'), dot('from', 'Waiting for what it called'), dot('block', 'Has run'), dot('end', 'Where it ends')), el('p.where', 'The order comes from reading the code, not from running it. Loops and conditions are marked, not played out.')].flat().filter(Boolean));
  filmStep();
}
function filmGo(i) { const m = S.film; if (!m) return; m.t = m.reel.when(Math.max(-1, Math.min(m.reel.beats.length, i))); m.clock = performance.now(); atlas.draw(); }
function filmTo(f) { const i = S.film?.reel.beats.findIndex(b => b.moves.some(s => s.f === f)) ?? -1; i < 0 ? busy(`${label(f)} does not run when you start from ${S.film.reel.name}.`, 4500) : filmGo(i); }
function filmPlay(on = !S.film?.playing) { const m = S.film; if (!m || !atlas) return; if (on && m.i >= m.reel.beats.length) m.t = 0; m.playing = on; m.clock = performance.now(); atlas.draw(); }
// The angle and the camera are kept while the video plays, for the next video, and in the saved file. A dragged angle is remembered for next time too.
function lensBar() { const { angle, mine, cam } = S.lens; $('f-angle').replaceChildren(...Object.entries(ANGLES).map(([k, a]) => el('option', { value: k, selected: k === angle }, a.name)), el('option', { value: 'mine', selected: angle === 'mine', disabled: !mine }, mine ? 'My angle' : 'My angle (drag the map to set it)')); $('f-cam').value = cam; press('flat', S.view === 'film' ? angle === 'above' : !!atlas?.flat); for (const k in SPEEDS) press('f-' + k, k === S.lens.speed); saveBar(); }
function setAngle(kind) { S.lens.angle = kind; keep('angle', kind); atlas.setAngle(kind, S.lens.mine); lensBar(); film60(); }
function setSpeed(speed) { // keeps the place: the same arrow is on screen, only the pace changes
  const m = S.film; S.lens.speed = speed; keep('speed', speed); for (const k in SPEEDS) press('f-' + k, k === speed); if (!m) return; m.t = m.reel.setSpeed(speed, m.t); m.i = null; film60(); saveBar();
}
function setCam(cam) { if (S.lens.cam === cam) return; S.lens.cam = cam; if (cam !== 'still') keep('cam', cam); $('f-cam').value = cam; saveBar(); if (atlas) atlas.speed = [0, 0, 0, 0]; film60(); }
function film60() { if (S.film) S.film.clock = performance.now(); atlas?.draw(); }
function turned() { // the person turned the map: that is now the angle
  if (S.view !== 'film') return; const l = S.lens, was = l.angle; l.mine = atlas.controls.q.toArray(); l.angle = 'mine'; atlas.setAngle('mine', l.mine); if (was !== 'mine') lensBar(); clearTimeout(turned.t); turned.t = setTimeout(() => { keep('mine', JSON.stringify(l.mine)); keep('angle', 'mine'); }, 400);
}
// Saving. The panel says what will be recorded, and stays open beside the map so the angle can still be changed.
const seen = () => S.lens.angle === 'mine' ? 'your own angle' : ANGLES[S.lens.angle].name.toLowerCase();
function savePanel(open = $('vid').hidden) {
  if (open && !canRecord()) return busy('This browser cannot make video files. Open this page in Chrome or Edge.', 6000); $('vid').hidden = !open; $('f-save').setAttribute('aria-expanded', open); if (open) { saveBar(); $('v-go').focus(); } atlas?.draw();
}
function saveBar() { // what the file will be, with the choices made so far
  if ($('vid').hidden || !S.film) return; const { reel } = S.film, { speed, cam } = S.lens, hd = $('v-size').value === '1080'; $('v-what').textContent = `Everything from the first arrow to the last, ${clock(reel.total)} long at ${SPEEDS[speed].name} speed. View: ${seen()}, ${{ follow: 'following the work', whole: 'with the whole map in view', still: 'from where you put the camera' }[cam]}. At most about ${Math.max(1, Math.round(reel.total * SPEEDS[speed].rate * (hd ? 1 : 0.6) / 8e6))} MB.`; $('v-again').hidden = !S.made;
}
async function giveFile() { // gives the finished file to the person. It is kept, so it can be saved again without making it again
  const { film, filename } = S.made; if (hosted) { const d = await window.claude.use('downloads'); if (!d) throw new Error('Saving is not available in this view.'); await d.save({ filename, data: film }); return; }
  const a = el('a', { href: URL.createObjectURL(film), download: filename }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
async function saveFilm() { // draws the whole video again, out of sight and at full size, then packs it into a file
  const m = S.film; if (!m || !atlas) return; filmPlay(false);
  const { reel } = m, { cam, speed } = S.lens, [W, H] = SIZE, fps = 30, count = Math.ceil(reel.total * fps), pic = $('save-pic'), hd = $('v-size').value === '1080', key = $('v-key').checked, stop = $('save-stop'), title = `${S.name}: what runs first`; let off = false, view = null, last = ''; const began = performance.now();
  pic.width = hd ? 1920 : 1280; pic.height = hd ? 1080 : 720; const g = pic.getContext('2d'), k = pic.width / W;
  $('save-t').textContent = 'Making the video'; $('save-what').textContent = `${clock(reel.total)} long, ${pic.width} × ${pic.height}, seen from ${seen()}. It is made here in the browser and not uploaded.`; $('save-msg').textContent = 'Starting…'; $('save-bar').value = 0; stop.textContent = 'Cancel'; $('save').onclose = stop.onclick = () => { off = true; if ($('save').open) $('save').close(); }; $('save').showModal(); await paint();
  const host = el('div', { style: `position:fixed;left:-3000px;top:0;width:${W}px;height:${H}px;overflow:hidden`, 'aria-hidden': 'true' }); document.body.append(host);
  try {
    view = new Atlas(host, { onPick() {}, onHover() {}, onOpen() {}, onFile() {} }); view.renderer.setPixelRatio(k); view.look = atlas.look; view.resize(); view.avoid = () => [...(key ? [[0, 0, 620, 80]] : []), [100, H - 146, W - 100, H]]; view.showFilm(reel, S.P.edges); view.bestView = atlas.best(); view.setAngle(S.lens.angle, S.lens.mine); if (cam === 'still') { view.controls.target.copy(atlas.controls.target); view.controls.dist = atlas.controls.dist; } view.place(cam, 0);
    const film = await record({ canvas: pic, count, fps, rate: SPEEDS[speed].rate * (hd ? 1 : 0.6), stop: () => off, progress: p => { $('save-bar').value = p; const left = (performance.now() - began) / 1000 * (1 - p) / p; $('save-msg').textContent = `${Math.round(p * 100)}%` + (p > 0.03 ? `, about ${left < 60 ? Math.max(1, Math.round(left)) + ' seconds' : Math.ceil(left / 60) + ' minutes'} left` : ''); }, draw: i => {
      const t = Math.min(reel.total, i / fps), step = view.filmAt(t), moving = view.follow(1 / fps * SPEEDS[speed].glide, t, cam), now = `${step} ${view.moment.lit} ${reel.count(t)}`; g.setTransform(k, 0, 0, k, 0, 0);
      if (!moving && view.moment.lit && now === last) return paintBar(g, reel, t); // nothing has moved since the last picture, so only the time line needs drawing
      last = moving ? '' : now; view.controls.update(); view.render(); paintFrame(g, view, reel, t, title, key); } });
    if (!film) return; S.made = { film, filename: `${S.name}-${reel.name}-${speed}.mp4`.replace(/[^\w.]+/g, '-') }; await giveFile();
    $('save-t').textContent = 'Video saved'; $('save-bar').value = 1; $('save-msg').textContent = `${S.made.filename}, ${(film.size / 1e6).toFixed(1)} MB. Look in your downloads folder.`; stop.textContent = 'Close';
  } catch (e) { $('save-t').textContent = 'The video was not saved'; $('save-msg').textContent = (e?.message || 'Something went wrong while making it.') + (S.made ? ' It is finished, so you can use “Save last video” to try again.' : ''); stop.textContent = 'Close'; }
  finally { if (view) { view.clear(); view.renderer.dispose(); view.renderer.forceContextLoss(); } host.remove(); saveBar(); atlas.draw(); }
}

/* ---------- drawing the page ---------- */
function render() { tell(); trail(); const id = document.activeElement?.id; S.view === 'map' ? card() : S.view === 'film' ? filmCard() : page(); talkAbout(); if (/^w-/.test(id || '')) { const b = $(id); (b && !b.disabled ? b : $('w-back'))?.focus(); } }
const ends = (list, side) => list.map(e => el('li', link(side === 'to' ? e.to : e.from), el('span.where', ' ' + site(e))));
function card() {
  const f = S.sel, c = $('card'); c.scrollTop = 0; document.querySelector('.how').hidden = S.by === 'flow' && !!f && !!atlas;
  if (S.by === 'tie') return c.replaceChildren(...relatedCard());
  if (!f) { c.replaceChildren(el('h2', S.name), el('p', `${many(S.P.fns.length, 'function')} in ${many(S.P.files.length, 'file')}, with ${many(S.P.edges.length, 'connection')}.`), limitBox(mapNote()) || '', ...(S.show.start || S.show.end ? boundsCard() : startHere(6)), el('h3', 'On the map'), el('ul', el('li', el('span.key', { style: `background:${COLORS.entry}` }), 'Nothing else calls it, so work starts here'), el('li', el('span.key', { style: `background:${COLORS.block}` }), 'Called by something else'), el('li', 'Round blocks are whole scripts, pages and stylesheets. Taller blocks have more code.'))); return; }
  const t = told(f), out = [...f.out].sort((a, b) => a.order - b.order);
  c.replaceChildren(...[walkBox(), el('h2', label(f)), el('p.where', where(f)), el('p', { style: 'font-size:17px' }, rich(t.purpose)), t.short.length && el('p', rich(t.short.join(' '))),
    el('div', { style: 'display:flex;flex-wrap:wrap;gap:8px;margin:14px 0' }, el('button.btn.main', { onclick: () => view('read') }, 'Full explanation'), !S.walk && out.length > 0 && el('button.btn', { onclick: () => startWalk(f) }, 'Walk from here'), !S.walk && out.length > 0 && el('button.btn', { onclick: () => playFrom(f) }, 'Play as a video'), !S.walk && (out.length > 0 || f.in.length > 0) && el('button.btn', { onclick: () => ask(f) }, 'Find a route to…'), el('button.btn', { onclick: () => askAbout(f) }, 'Ask AI')),
    out.length && [el('h3', el('span.key', { style: `background:${COLORS.calls}` }), 'It uses'), el('ul', ends(out, 'to'))], f.in.length && [el('h3', el('span.key', { style: `background:${COLORS.from}` }), 'Used by'), el('ul', ends(f.in, 'from'))], !out.length && !f.in.length && el('p.where', 'Nothing in the loaded code is connected to it.')].flat().filter(Boolean));
}
function startHere(n) { const e = entries().slice(0, n); return e.length ? [el('h3', 'Start here'), el('ul.links', e.map(([f, k]) => el('li', link(f), el('small', rich(told(f).purpose)), el('small', `Leads to ${many(k - 1, 'other')}. `, el('button.fn', { onclick: () => startWalk(f) }, 'Walk through it')))))] : []; }
function stepList(steps) { return el('ol.steps', steps.map(s => el('li', el('div.step', { onclick: e => { if (!e.target.closest('.fn')) mark(s, e.currentTarget); } }, el('button', { type: 'button', 'aria-label': `Show line ${s.line} in the code` }, s.line), el('span', rich(s.text), s.note && el('span.said', `Author’s note: ${s.note}`))), s.kids?.length && stepList(s.kids)))); }
function mark(s, node) { document.querySelectorAll('.step.on').forEach(n => n.classList.remove('on')); node.classList.add('on'); const box = $('code'); if (!box) return; let first = null; for (const d of box.children) { const n = +d.dataset.n, on = n >= s.line && n <= s.end; d.classList.toggle('hit', on); if (on && !first) first = d; } if (first) box.scrollTo({ top: first.offsetTop - box.offsetTop - 60, behavior: 'smooth' }); }
function page() {
  const f = S.sel, p = $('page'); p.scrollTop = 0; const menu = el('button.btn', { id: 'menu', onclick: () => $('list').classList.add('show') }, 'All functions'); $('list').classList.remove('show');
  if (f?.row) f.row.show(); for (const b of $('list').querySelectorAll('button[data-f]')) { const on = f && +b.dataset.f === f.id; if (on) { b.setAttribute('aria-current', 'true'); b.closest('details').open = true; b.scrollIntoView({ block: 'nearest' }); } else b.removeAttribute('aria-current'); }
  if (!f) return p.replaceChildren(menu, ...overview());
  const t = told(f), src = f.file.src.split('\n').slice(f.line - 1, f.end), cut = src.length > LIMITS.lines;
  const sig = f.kind === 'function' || f.kind === 'method' || f.kind === 'constructor' ? `${f.name}(${f.params.map(q => (q.star || '') + q.name).join(', ')})${f.ret ? ' → ' + f.ret : ''}` : '';
  const main = el('article', el('h2', f.qual), el('p.where', `${LANGS[f.lang]} ${KIND[f.kind]} in ${where(f)}`), sig && el('p.sig', sig),
    el('p.purpose', rich(t.purpose)), FROM[t.from] && el('p.src', FROM[t.from] + '.'), t.more && el('details', el('summary', 'More from the author'), el('p', { style: 'margin-top:8px' }, t.more)),
    t.short.length && el('p', rich(t.short.join(' '))), el('div', { style: 'display:flex;flex-wrap:wrap;gap:8px;margin-top:14px' }, el('button.btn', { onclick: () => view('map') }, 'Show on the map'), f.out.length > 0 && el('button.btn', { onclick: () => startWalk(f) }, 'Walk from here')),
    t.inputs.length && [el('h3', 'What goes in'), el('dl', t.inputs.map(i => [el('dt', (i.star || '') + (i.name || 'unnamed'), el('span', [i.type && ` ${i.type}`, i.def !== undefined && `, normally ${i.def}`].filter(Boolean).join(''))), el('dd', i.about || (i.def !== undefined ? 'Optional.' : i.name ? '' : 'Received but not used.'))]))],
    t.steps.length ? [el('h3', f.kind === 'page' ? 'What is on it' : f.kind === 'stylesheet' ? 'What it styles' : 'Step by step'), stepList(t.steps)] : el('p.where', 'It has no steps of its own.'),
    t.facts.length && [el('h3', 'Worth knowing'), el('ul.facts', t.facts.map(x => el('li', rich(x.text), x.line && x.line > 0 ? el('span.where', ` (line ${x.line})`) : null, '.')))],
    f.out.length && [el('h3', 'It uses'), el('ul.links', [...f.out].sort((a, b) => a.order - b.order).map(e => el('li', link(e.to), el('small', rich(told(e.to).purpose)), el('small', site(e)))))], f.in.length && [el('h3', 'Used by'), el('ul.links', f.in.map(e => el('li', link(e.from), el('small', site(e)))))],
    aiBox(f));
  const code = el('div.code', { id: 'code', tabIndex: 0, role: 'region', 'aria-label': 'Source code' }, (cut ? src.slice(0, LIMITS.lines) : src).map((l, i) => el('div', { 'data-n': f.line + i }, l || ' ')), cut && el('div', { 'data-n': '' }, `… ${num(src.length - LIMITS.lines)} more lines. Only the first ${num(LIMITS.lines)} are shown here.`));
  p.replaceChildren(menu, el('div.cols', main, code));
}
function overview() {
  const P = S.P, langs = {}; P.files.forEach(f => langs[f.lang] = (langs[f.lang] || 0) + 1);
  const top = [...P.fns].filter(f => f.in.length > 1).sort((a, b) => b.in.length - a.in.length).slice(0, 6), big = [...P.fns].filter(f => !/^(script|page|stylesheet)$/.test(f.kind)).sort((a, b) => b.size - a.size).slice(0, 6);
  return [el('h2', S.name), el('p', { style: 'margin-top:8px' }, Object.entries(langs).sort((a, b) => b[1] - a[1]).map(([l, n]) => `${LANGS[l]} (${many(n, 'file')})`).join(', ')), el('div.nums', [[P.fns.length, 'functions, scripts and pages'], [P.edges.length, 'connections'], [P.files.length, 'files']].map(([n, w]) => el('div', el('b', n.toLocaleString()), w))),
    el('div', { style: 'display:flex;flex-wrap:wrap;gap:8px' }, el('button.btn', { onclick: saveReport }, 'Save all explanations as a file')), el('div', { style: 'max-width:760px' }, startHere(8), top.length > 0 && [el('h3', 'Used in the most places'), el('ul.links', top.map(f => el('li', link(f), el('small', `Used by ${many(f.in.length, 'other')}. `, rich(told(f).purpose)))))], big.length > 0 && [el('h3', 'Longest'), el('ul.links', big.map(f => el('li', link(f), el('small', many(f.size, 'line') + '. ', rich(told(f).purpose)))))],
      P.skipped.length > 0 && [el('h3', 'Not read'), el('ul.facts', P.skipped.slice(0, 20).map(x => el('li', `${x.path}: ${x.why}`)), P.skipped.length > 20 && el('li', `and ${num(P.skipped.length - 20)} more`))], aiBox(null))];
}
function drawList() {
  const by = Map.groupBy(S.P.fns, f => f.home);
  $('list').replaceChildren(el('button', { style: 'font-family:inherit;font-weight:600;padding-left:8px', onclick: () => pick(null) }, 'Overview'), ...S.P.files.map(file => { const fns = by.get(file); if (!fns) return ''; let last = null; const fill = () => [...fns].sort((a, b) => (b.kind === 'script') - (a.kind === 'script') || a.line - b.line).flatMap(f => { const c = f.parent ? last : f.cls?.name || null, h = c && c !== last ? [el('div.group', c)] : []; last = c; return [...h, el('button', { 'data-f': f.id, onclick: () => pick(f) }, (f.parent ? '› ' : '') + f.name)]; });
    const open = S.P.files.length < 12, d = el('details', { open }, el('summary', file.path)), show = () => { if (!d.full) { d.full = true; d.append(...fill()); } }; if (open) show(); else d.addEventListener('toggle', show); d.show = show; for (const f of fns) f.row = d; return d; })); // a closed file is filled in when it is opened
}

/* ---------- search ---------- */
let hits = [], at = 0;
function search() {
  const q = $('search').value.trim().toLowerCase(), box = $('hits'); if (!q || !S.P) { box.hidden = true; return; }
  const until = performance.now() + 250; let more = false; clearTimeout(search.t); // descriptions of a big project are worked out bit by bit, so typing never waits
  hits = S.P.fns.map(f => { const n = f.name.toLowerCase(), i = n.indexOf(q); if (i >= 0) return [f, i ? 1 : 0]; if (f.qual.toLowerCase().includes(q)) return [f, 2]; if (f.about === undefined) { if (performance.now() < until) f.about = plain(S.P, told(f).purpose).toLowerCase(); else more = true; } return [f, f.about?.includes(q) ? 3 : f.file.path.toLowerCase().includes(q) ? 4 : 9]; }).filter(h => h[1] < 9).sort((a, b) => a[1] - b[1] || a[0].name.length - b[0].name.length).map(h => h[0]); const total = hits.length; hits = hits.slice(0, 30); if (more) search.t = setTimeout(() => { const was = at; search(); at = Math.min(was, Math.max(0, hits.length - 1)); [...$('hits').children].forEach((n, i) => n.classList.toggle('on', i === at)); }, 30); at = 0;
  box.replaceChildren(...(hits.length ? hits.map((f, i) => el('button' + (i ? '' : '.on'), { type: 'button', onmousedown: e => { e.preventDefault(); choose(f); } }, el('code', f.qual), el('small', f.file.path))).concat(total > 30 ? el('p.where', { style: 'padding:8px 10px;margin:0' }, `Showing 30 of ${num(total)} matches. Type more letters to narrow it down.`) : []) : [el('p.where', { style: 'padding:8px 10px;margin:0' }, 'No function matches that.')])); box.hidden = false;
}
const choose = f => { $('hits').hidden = true; $('search').value = ''; $('search').blur(); pick(f); };

/* ---------- AI ---------- */
const mac = /Mac|iP/.test(navigator.platform), PASTE = mac ? '⌘V' : 'Ctrl+V';
// The person's own chat opens in a window beside this one, with the question copied and, if it is short, already filled in.
function beside(url) { const w = Math.round(Math.min(640, screen.availWidth * 0.42)), left = (screen.availLeft || 0) + screen.availWidth - w; S.win = window.open(url, 'atlas-chat', `popup=yes,width=${w},height=${screen.availHeight},left=${left},top=${screen.availTop || 0}`); try { if (S.win) S.win.opener = null; } catch { /* already on the other site */ } return S.win; }
function copyNow(text, near) { // done at once, because opening a window straight after would stop a slower copy
  const t = el('textarea', { value: text, style: 'position:fixed;opacity:0;left:0;top:0' }); near.append(t); t.select(); let ok = false; try { ok = document.execCommand('copy'); } catch { /* below */ } t.remove(); if (!ok) navigator.clipboard?.writeText(text).catch(() => {}); return ok || !!navigator.clipboard;
}
const showText = (out, t) => { const a = el('textarea', { value: t, readOnly: true, style: 'width:100%;min-height:160px' }); out.replaceChildren(el('p', 'Copy this text:'), a); a.select(); };
function aiBox(f, place = '') { // f: a function, or nothing for the whole project. place: where in the video this is about
  const holder = f || S.P, out = el('div.answer', { 'aria-live': 'polite' }), tell = el('div', { role: 'status' }), who = () => inside() || CHATS[S.chat]?.name; if (holder.ai) out.append(...markdown(holder.ai));
  const box = el('textarea.ask', { rows: 2, 'aria-label': 'Your question', placeholder: f ? 'Ask anything about it, or leave this empty for a full explanation' : 'Ask anything about the project, or leave this empty for an overview' }), make = () => f ? functionPrompt(S.P, f, told, box.value.trim(), place) : projectPrompt(S.P, S.name, told, box.value.trim());
  const name = () => { const w = who(); go.textContent = w && !(bot.helped && S.chat === 'chatgpt' && !inside()) ? `Ask ${w}` : 'Connect your AI'; again.hidden = inside() || !S.asked; };
  const go = el('button.btn.main', { onclick: e => {
    if (inside()) { openTalk(!f); const q = box.value; box.value = ''; return sendTalk(q, { f, place }); } if (!S.chat || (bot.helped && S.chat === 'chatgpt')) { aiSetup(); return $('ai').showModal(); } const t = make(), c = CHATS[S.chat], url = chatLink(S.chat, t), copied = copyNow(t, e.target.parentNode), win = beside(url); S.asked = true; name();
    tell.replaceChildren(el('div.limit', win ? [el('strong', `${c.name} opened beside this page. `), url === c.chat ? `Your question is copied, so press ${PASTE} in the chat and send it.` : `Your question should be waiting there. If the box is empty, press ${PASTE}, then send it.`] : [el('strong', 'Your browser stopped the window from opening. '), 'Your question is copied. ', el('a', { href: c.chat, target: '_blank', rel: 'noopener' }, `Open ${c.name}`), ` and press ${PASTE}.`])); if (!copied) showText(out, t); keepBox.hidden = false;
  } });
  const again = el('button.btn', { hidden: true, onclick: e => { const t = make(), c = CHATS[S.chat] || { name: 'your' }; copyNow(t, e.target.parentNode); if (S.win && !S.win.closed) S.win.focus(); tell.replaceChildren(el('div.limit', el('strong', 'Copied. '), `Go to the ${c.name} chat you already have open and press ${PASTE}, so it stays in one conversation.`)); keepBox.hidden = false; } }, 'Add to the same chat');
  const copy = el('button.btn', { onclick: async e => { const t = make(); if (copyNow(t, e.target.parentNode)) { copy.textContent = 'Copied'; setTimeout(() => copy.textContent = 'Copy only', 1800); keepBox.hidden = false; } else showText(out, t); } }, 'Copy only');
  const paste = el('textarea', { 'aria-label': 'The answer', placeholder: 'Paste the answer here', style: 'width:100%;min-height:80px' }), keepBox = el('details', { hidden: !holder.ai || !!inside() }, el('summary', holder.ai ? 'Change the saved answer' : 'Keep the answer here'), el('p.quiet', { style: 'margin:8px 0' }, `Copy the answer from the chat and paste it below. It stays with this ${f ? 'function' : 'project'} until you close the page, and goes into “Save all explanations as a file”.`), paste, el('div.row', el('button.btn', { onclick: () => { const t = paste.value.trim(); if (!t) return paste.focus(); holder.ai = t; paste.value = ''; keepBox.open = false; keepBox.firstChild.textContent = 'Change the saved answer'; out.replaceChildren(...markdown(t)); } }, 'Keep it')));
  name(); box.onkeydown = e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) go.click(); };
  return el('div.ai', el('h3', f ? `Ask AI about ${place ? 'this step' : 'this ' + KIND[f.kind]}` : 'Ask AI about the whole project'), el('p.quiet', { style: 'margin:0 0 10px' }, (inside() ? `${inside()} answers in the chat beside this page, where you can ask follow-up questions. ` : S.chat ? `Opens your own ${CHATS[S.chat].name} chat beside this page, with the question ready. No API key and no extra cost. ` : 'Uses your own Claude, ChatGPT or Gemini account. No API key and no extra cost. ') + (f ? 'Only this function’s code and a line about its neighbours are included.' : 'Only names, short descriptions and connections are included.')), box,
    f && f.to - f.from > LIMITS.askCode && el('p.limit', `This one is ${num(f.to - f.from)} characters long. Only the first ${num(LIMITS.askCode)} are given to the AI, so it cannot explain the rest.`), !f && S.P.fns.length > LIMITS.askList && el('p.limit', `This project has ${num(S.P.fns.length)} functions. Only the first ${num(LIMITS.askList)} are given to the AI.`), el('div.row', go, again, copy, !inside() && S.chat && el('button.btn', { onclick: () => { aiSetup(); $('ai').showModal(); } }, 'Switch AI')), tell, keepBox, holder.ai && inside() && el('h3', { style: 'margin-top:20px;font-size:16px' }, 'Kept answer'), out, holder.ai && inside() && el('button.btn', { onclick: e => { holder.ai = ''; e.target.previousSibling.replaceChildren(); e.target.remove(); } }, 'Remove it'));
}
function askAbout(f, place) { // the same box in a window of its own, for the map and the video
  if (S.film?.playing) filmPlay(false); if (inside()) return openTalk(!f); $('ask-in').replaceChildren(aiBox(f, place), f && el('p.where', { style: 'margin-top:12px' }, `${exact(f)} in ${where(f)}`)); $('ask-box').showModal(); $('ask-in').querySelector('.ask').focus();
}
const stepNow = () => { // the function the video is on, and one sentence about that moment
  const m = S.film, r = m.reel, b = r.beats[m.i], l = !(m.i >= 0) ? r.starts : b ? b.moves.map(x => x.f) : r.ends, x = b?.moves[0], f = l[0] || r.starts[0], rest = l.slice(1, 6).map(exact), kind = b ? x.kind : !(m.i >= 0) ? 'start' : 'end';
  const also = rest.length ? ` These do so at the same moment: ${rest.join(', ')}${l.length > 6 ? ` and ${l.length - 6} more` : ''}.` : '';
  if (x?.from) { const g = x.from; return [f, `At this point in the program, line ${x.call.line} of ${g.file.path}${g.kind === 'script' ? '' : `, inside ${g.qual},`} ${kind === 'later' || kind === 'tie' ? 'sets it up to run later' : 'calls it'}: ${(g.file.src.split('\n')[x.call.line - 1] || '').trim().slice(0, 300)}`]; }
  return [f, (kind === 'end' ? 'This is where the program ends.' : kind === 'outside' ? 'Nothing in this code calls it. Something outside starts it, such as a framework or a test runner.' : 'This is where the program starts.') + also];
};
function markdown(t) { // a small, safe subset: headings, lists, bold, code
  const out = []; let list = null, m; const inline = s => s.split(/(`[^`]+`|\*\*[^*]+\*\*)/).filter(Boolean).map(p => p[0] === '`' && p.length > 1 ? el('code', p.slice(1, -1)) : p.startsWith('**') && p.length > 4 ? el('strong', p.slice(2, -2)) : p);
  const lines = t.split('\n'); for (let i = 0; i < lines.length; i++) { const l = lines[i]; if (/^\s*```/.test(l)) { const b = []; while (++i < lines.length && !/^\s*```/.test(lines[i])) b.push(lines[i]); out.push(el('pre', el('code', b.join('\n')))); list = null; } else if ((m = /^#{1,6}\s+(.*)/.exec(l))) { out.push(el('h4', inline(m[1]))); list = null; } else if ((m = /^\s*(?:([-*•])|(\d+)[.)])\s+(.*)/.exec(l))) { const k = m[1] ? 'ul' : 'ol'; if (!list || list.localName !== k) out.push(list = el(k, k === 'ol' ? { start: +m[2] } : null)); list.append(el('li', inline(m[3]))); } else if (l.trim()) { out.push(el('p', inline(l))); list = null; } }
  return out;
}
/* ---------- the chat inside this page ---------- */
// An AI whose answers appear here, if there is one: Claude in a hosted copy, an API key, or ChatGPT through the helper.
const USAGE = 'https://chatgpt.com/settings/usage', usage = text => el('a', { href: USAGE, target: '_blank', rel: 'noopener' }, text || 'Manage usage');
const engine = () => S.sample ? { name: 'Claude', ask: async (l, on, signal) => (await S.sample([{ ...l[0], content: HOW + '\n\n' + l[0].content }, ...l.slice(1)], { onText: ({ text }) => on(text), signal, cache: false })).text }
  : S.conn ? { name: PROVIDERS[S.conn.id].name, ask: (l, on, signal) => askKey(S.conn, l, signal) }
  : S.chat === 'chatgpt' && S.gpt?.in ? { name: 'ChatGPT', plan: true, ask: async (l, on, signal) => { if (!S.model) await gptModels(); return bot.ask({ model: S.model, instructions: HOW, messages: l }, on, signal); } } : null;
const inside = () => engine()?.name || '';
const subject = whole => { if (whole) return { f: null, place: '' }; if (S.view === 'film' && S.film) { const [f, place] = stepNow(); return { f, place }; } return { f: S.sel, place: '' }; }; // what the next question is about: whatever is on the screen
const nameOf = ({ f, place }) => f ? place ? `this step: ${exact(f)}` : exact(f) : 'the whole project';
function talkAbout() { // keeps "About" in step with the map, the video and the reading page
  if (!S.talk.open || !S.P) return; const now = subject(), [a, b] = $('t-about').options; a.textContent = now.f ? nameOf(now) : 'Nothing chosen'; a.disabled = a.hidden = !now.f; b.selected = S.talk.whole || !now.f; a.selected = !b.selected;
  const on = subject(b.selected), ideas = $('t-ideas'); if (ideas) ideas.replaceChildren(...(on.f ? [['', 'Explain it fully'], ['Which mistakes or edge cases should I watch out for here?'], [on.place ? 'Why does this happen at this point in the program?' : 'How does it fit into the rest of the program?']] : [['', 'Explain the project'], ['Which functions should I read first, and in what order?'], ['What does this project need in order to run?']]).map(([q, t]) => el('button.btn', { type: 'button', onclick: () => sendTalk(q) }, t || q)));
}
function openTalk(whole) { const T = S.talk; if (whole !== undefined) T.whole = whole; const was = T.open; T.open = true; $('talk').hidden = false; $('stage').classList.add('talking'); if (!was) drawTalk(); talkAbout(); talkBar(); $('t-box').focus({ preventScroll: true }); if (engine()?.plan && !S.models.length) gptModels().catch(() => {}); }
function closeTalk() { S.talk.open = false; $('talk').hidden = true; $('stage').classList.remove('talking'); $('ai-open').focus(); }
function newTalk() { S.talk.busy?.abort(); Object.assign(S.talk, { pairs: [], busy: null }); drawTalk(); talkAbout(); talkBar(); $('t-box').focus(); }
function talkBar() { // the parts around the conversation
  const e = engine(), on = !!S.talk.busy; $('t-t').textContent = e?.name || 'Chat'; $('t-go').textContent = on ? 'Stop' : 'Send'; $('t-go').classList.toggle('main', !on); $('t-new').disabled = $('t-save').disabled = !S.talk.pairs.length;
  const l = e?.plan ? S.models : [], m = $('t-model'); m.hidden = l.length < 2; m.replaceChildren(...l.map(x => el('option', { value: x.id, selected: x.id === S.model }, x.name))); $('t-foot').replaceChildren(...(e?.plan ? ['Using ChatGPT plan. ', usage()] : []));
}
function drawTalk() { const T = S.talk; $('t-list').replaceChildren(...(T.pairs.length ? T.pairs.map(turn) : [el('p.quiet', 'Ask about what you are looking at. The chat remembers what was said, so you can ask follow-up questions, and it moves along when you choose another function.'), el('div', { id: 't-ideas' })])); }
const low = () => { const l = $('t-list'); return l.scrollHeight - l.scrollTop - l.clientHeight < 90; }, toEnd = () => { const l = $('t-list'); l.scrollTop = l.scrollHeight; };
function turn(p) { // one question and its answer
  const body = el('div.answer'), acts = el('div.acts'), what = p.f ? p.who : 'the project', here = () => p.P === S.P; // here: the project it is about is still open
  p.show = () => {
    const last = S.talk.pairs.at(-1) === p, retry = last && el('button.btn', { type: 'button', onclick: () => S.talk.busy || runTalk(p) }, 'Try again');
    body.replaceChildren(...[p.left > 0 && el('p.limit', `This chat is long, so its first ${many(p.left, 'question')} ${p.left === 1 ? 'was' : 'were'} not sent along. Press “New chat” for a fresh start.`), ...(here() ? linked(markdown(p.a)) : markdown(p.a)), p.wait && !p.a && el('p.quiet', `${inside() || 'It'} is reading…`),
      p.bad && el('div.limit', { role: 'alert' }, p.bad.text, el('div.acts', p.bad.kind === 'limit' && el('a.btn', { href: USAGE, target: '_blank', rel: 'noopener' }, 'Manage usage'), /^(login|plan)$/.test(p.bad.kind) && el('button.btn', { type: 'button', onclick: () => { aiSetup(); $('ai').showModal(); } }, 'Account'), retry))].flat().filter(Boolean));
    acts.replaceChildren(...(p.a && !p.wait ? [el('button.fn', { type: 'button', onclick: e => { copyNow(p.a, e.target.parentNode); e.target.textContent = 'Copied'; } }, 'Copy'), here() && el('button.fn', { type: 'button', disabled: !!p.kept, onclick: () => { keepAnswer(p); p.show(); } }, p.kept ? `Kept with ${what}` : `Keep with ${what}`)].filter(Boolean) : []));
  }; p.show();
  return el('div.turn', el('div.me', el('small', `About ${p.name}`), el('div', p.q || (p.f ? 'Explain it fully' : 'Explain the project'))), p.notes.map(t => el('p.limit', t)), body, acts);
}
function linked(nodes) { // names of functions in an answer lead to them
  const by = S.P.byName ||= (() => { const m = new Map(), put = (k, f) => m.set(k, m.has(k) && m.get(k) !== f ? null : f); for (const f of S.P.fns) for (const k of new Set([f.name, f.qual, label(f)])) put(k, f); return m; })();
  for (const n of nodes) for (const c of n.localName === 'pre' ? [] : n.querySelectorAll('code')) { const f = by.get(c.textContent.replace(/\(.*\)$/s, '').trim()); if (f) c.replaceWith(el('button.fn', { type: 'button', title: `${f.qual} in ${f.file.path}`, onclick: () => S.view === 'film' ? filmTo(f) : pick(f) }, c.textContent)); } return nodes;
}
function keepAnswer(p) { // shows it under Explain, and puts it in the saved file
  const h = p.about, part = p.q ? `### ${p.q.replace(/\s+/g, ' ')}\n\n${p.a}` : p.a; h.ai = p.q && h.ai ? `${h.ai}\n\n${part}` : part; p.kept = true; if (S.view === 'read') { const y = $('page').scrollTop; page(); $('page').scrollTop = y; }
}
function sendTalk(q, on = subject($('t-about').value === 'all')) {
  const T = S.talk; if (T.busy || !S.P) return; if (!engine()) { aiSetup(); return $('ai').showModal(); } if (S.film?.playing) filmPlay(false); const { f, place } = on; q = q.trim();
  const p = { q, f, place, P: S.P, who: f ? exact(f) : '', about: f || S.P, name: nameOf(on), a: '', left: 0, full: f ? functionPrompt(S.P, f, told, q, place) : projectPrompt(S.P, S.name, told, q), notes: [f && f.to - f.from > LIMITS.askCode && `Only the first ${num(LIMITS.askCode)} of ${num(f.to - f.from)} characters of this one were sent, so the answer cannot cover the rest.`, !f && S.P.fns.length > LIMITS.askList && `Only the first ${num(LIMITS.askList)} of ${num(S.P.fns.length)} functions were sent.`].filter(Boolean) };
  if (!T.pairs.length) $('t-list').replaceChildren(); T.pairs.at(-1)?.bad && T.pairs.at(-1).show(); T.pairs.push(p); $('t-list').append(turn(p)); $('t-box').value = ''; for (const x of T.pairs.slice(-2, -1)) x.show(); toEnd(); return runTalk(p);
}
async function runTalk(p) {
  const T = S.talk, e = engine(), ctl = T.busy = new AbortController(), { messages, left } = thread(T.pairs); if (!e) { T.busy = null; aiSetup(); return $('ai').showModal(); } Object.assign(p, { a: '', bad: null, wait: true, kept: false, left }); p.show(); talkBar(); $('t-say').textContent = `${e.name} is reading`; toEnd(); let due = 0;
  const draw = () => { const down = low(); p.show(); if (down) toEnd(); }, on = text => { if (T.busy !== ctl) return; p.a = text; due ||= requestAnimationFrame(() => { due = 0; if (p.wait) draw(); }); };
  try { p.a = await e.ask(messages, on, ctl.signal); if (!p.q) keepAnswer(p); }
  catch (x) {
    const stopped = ctl.signal.aborted || x?.kind === 'stopped'; p.bad = { kind: stopped ? 'stopped' : x?.kind || '', text: stopped ? 'You stopped this answer.' : x?.code === 'rate_limited' ? 'Claude is busy or your limit is reached. Try again later.' : x?.code === 'not_granted' ? 'Permission to ask Claude was not given, so nothing was sent.' : x?.message || 'The answer did not come through. Try again.' };
    if (p.bad.kind === 'login') { S.gpt = await bot.state().catch(() => S.gpt); aiLabel(); }
  }
  p.wait = false; if (T.busy === ctl) { T.busy = null; draw(); talkBar(); $('t-say').textContent = p.bad ? 'No answer' : 'The answer is ready'; }
}
function saveTalk() { giveText(S.name.replace(/[^\w.-]+/g, '-') + '-chat.md', [`# Chat about ${S.name}`, '', ...S.talk.pairs.flatMap(p => [`## ${p.q ? p.q.replace(/\s+/g, ' ') : 'Explain it fully'}`, '', `*About ${p.name}*`, '', p.a || '(no answer)', ''])].join('\n')); }

/* ---------- ChatGPT through the helper ---------- */
async function gptModels() { S.models = await bot.models(); const was = keep('gpt-model'); S.model = (S.models.find(m => m.id === was) || S.models[0]).id; talkBar(); }
async function gptLogin(how) { // the window has to open at once, or the browser stops it
  const w = beside(''), mine = S.waiting = {}, redo = t => { if ($('ai').open) aiSetup(t); else aiLabel(); }; let n;
  try { const r = await bot.login(how); n = r.n; const to = new URL(r.go, location.href).href; if (w) w.location.replace(to); redo(w ? [el('strong', 'Log in to ChatGPT in the window that opened. '), 'Then come back here. If that page shows an error, close it and press “Use another account”.'] : [el('strong', 'Your browser stopped the window from opening. '), el('a', { href: to, target: '_blank', rel: 'noopener' }, 'Log in to ChatGPT'), ' and then come back here.']); }
  catch (e) { w?.close(); S.waiting = null; return redo([el('strong', 'ChatGPT was not connected. '), e.message]); }
  for (const until = Date.now() + 15 * 60e3; S.waiting === mine && Date.now() < until;) {
    await new Promise(r => setTimeout(r, 1000)); const g = await bot.state().catch(() => null); if (!g || g.login.n === n || S.waiting !== mine) continue; S.waiting = null; S.gpt = g; if (!g.login.ok) return redo([el('strong', 'ChatGPT was not connected. '), g.login.text]);
    try { w?.close(); } catch { /* the person closes it */ } S.chat = 'chatgpt'; keep('chat', 'chatgpt'); S.conn = null; S.models = []; S.model = ''; let bad = g.plan ? '' : g.login.text; if (g.plan) await gptModels().catch(e => bad = e.message); if ($('ask-box').open) $('ask-box').close();
    redo(bad ? [el('strong', 'You are logged in. '), bad] : [el('strong', 'You’re using your ChatGPT plan. '), 'Questions you ask here use the allowance in your plan. ', usage()]); if (S.view === 'read' && S.P) { const y = $('page').scrollTop; page(); $('page').scrollTop = y; }
  }
}
async function gptLogout() {
  S.waiting = null; S.talk.busy?.abort(); let note; try { const r = await bot.logout(); S.gpt = r; note = r.ended ? [el('strong', 'You are logged out of ChatGPT. '), 'The chat on this page was cleared.'] : [el('strong', 'You are logged out here, but OpenAI did not confirm it. '), 'To be sure, open ChatGPT, then Settings, Security and login, Sign in with ChatGPT, and disconnect Function atlas.']; } catch (e) { return aiSetup([el('strong', 'You are still logged in. '), e.message]); }
  S.models = []; S.model = ''; S.chat = null; keep('chat', ''); Object.assign(S.talk, { pairs: [], busy: null }); if (S.talk.open) closeTalk(); aiSetup(note); if (S.view === 'read' && S.P) { const y = $('page').scrollTop; page(); $('page').scrollTop = y; }
}

/* ---------- choosing an AI ---------- */
const aiLabel = () => { $('ai-open').textContent = inside() || S.chat ? `AI: ${inside() || CHATS[S.chat].name}` : 'AI'; };
function aiSetup(note) {
  aiLabel(); const box = $('ai-in'), redo = note => { aiSetup(note); if (S.view === 'read') { const y = $('page').scrollTop; page(); $('page').scrollTop = y; } };
  const chatNow = () => el('div.row', { style: 'margin-top:12px' }, el('button.btn.main', { onclick: () => { $('ai').close(); openTalk(); } }, 'Open chat'));
  if (S.sample) return box.replaceChildren(el('p', el('strong', 'Claude is ready. '), 'This page can ask Claude through the account you are signed in with, so there is no key to enter. The first time, you are asked to allow it.'), chatNow());
  const use = id => { S.chat = id; keep('chat', id || ''); }, row = ([id, c]) => { const on = S.chat === id && !S.conn; return el('li' + (on ? '.on' : ''), el('span', el('strong', c.name), el('small', on ? 'In use' : c.by)), el('span.acts', on ? [el('button.btn', { onclick: () => beside(c.chat) || blocked(c.chat, c) }, 'Open chat'), el('button.btn', { onclick: () => { const w = beside(c.logout); use(null); S.asked = false; redo(w ? [el('strong', `Finish logging out of ${c.name}. `), c.out] : [el('strong', 'Your browser stopped the window from opening. '), el('a', { href: c.logout, target: '_blank', rel: 'noopener' }, `Open ${c.name}`), ' to log out there.']); } }, 'Log out')] : el('button.btn.main', { onclick: () => { const w = beside(c.login); use(id); S.conn = null; redo(w ? [el('strong', `Log in to ${c.name} in the window that opened. `), 'If you are logged in already, you are all set. Then ask about any function, step or project.'] : [el('strong', 'Your browser stopped the window from opening. '), el('a', { href: c.login, target: '_blank', rel: 'noopener' }, `Open ${c.name}`), ' to log in there.']); } }, 'Log in and use'))); };
  const blocked = (href, c) => redo([el('strong', 'Your browser stopped the window from opening. '), el('a', { href, target: '_blank', rel: 'noopener' }, `Open ${c.name}`), '.']);
  const g = S.gpt, live = S.chat === 'chatgpt' && !S.conn, mineRow = () => g?.in ? el('li' + (live ? '.on' : ''), el('span', el('strong', 'ChatGPT'), el('small', `${g.email || 'Logged in'}. Answers inside this app`)), el('span.acts', g.plan ? el('button.btn', { onclick: () => { use('chatgpt'); S.conn = null; aiLabel(); $('ai').close(); if ($('ask-box').open) $('ask-box').close(); openTalk(); } }, 'Open chat') : el('button.btn.main', { onclick: () => gptLogin({ consent: true }) }, 'Allow plan use'), el('button.btn', { onclick: gptLogout }, 'Log out')))
    : el('li', el('span', el('strong', 'ChatGPT'), el('small', g?.before ? `Last used with ${g.before}` : 'Answers inside this app')), el('span.acts', el('button.btn.main', { onclick: () => gptLogin({}) }, 'Continue with ChatGPT'), g?.before && el('button.btn', { onclick: () => gptLogin({ fresh: true }) }, 'Use another account')));
  const chats = [el('p.quiet', 'Use the account you already have. No API key and no extra cost. You log in on the company’s own page, so this app never sees your password. ' + (bot.helped ? 'ChatGPT answers inside this app, using your plan (Go, Plus, Pro or Business). Claude and Gemini open in a window beside it. ' : 'It also cannot tell whether you are logged in, or read your chats. ') + 'Questions count toward your account’s normal limits.'), note && el('div.limit', { role: 'status' }, note), el('ul.chats', [bot.helped && mineRow(), ...Object.entries(CHATS).filter(e => !bot.helped || e[0] !== 'chatgpt').map(row)]),
    !bot.helped && !hosted && el('p.quiet', el('strong', 'Want ChatGPT inside this app? '), 'Close this page and double-click “Start Function atlas” in the app’s folder. If it is running already, ', el('a', { href: 'http://127.0.0.1:47815/', style: 'color:var(--link)' }, 'go to it'), '.')];
  if (hosted) return box.replaceChildren(...chats.filter(Boolean));
  if (S.conn) { const p = PROVIDERS[S.conn.id]; return box.replaceChildren(el('p', el('strong', `Connected to ${p.name} with an API key. `), 'Answers appear inside this app. The key is kept only until you close this page.'), chatNow(), el('label', { style: 'display:block;margin-top:14px' }, 'Model', el('select', { id: 'ai-model', onchange: e => S.conn.model = e.target.value }, S.conn.list.map(m => el('option', { value: m.id, selected: m.id === S.conn.model }, m.name)))), el('div.row', { style: 'margin-top:12px' }, el('button.btn', { onclick: () => { S.conn = null; redo(); } }, 'Disconnect'))); }
  const who = el('select', { id: 'ai-who', 'aria-label': 'Company', onchange: () => hint() }, Object.entries(PROVIDERS).map(([k, p]) => el('option', { value: k }, p.name))), key = el('input', { id: 'ai-key', type: 'password', autocomplete: 'off', 'aria-label': 'API key' }), msg = el('p.bad', { role: 'alert' }), get = el('a', { target: '_blank', rel: 'noopener', style: 'color:var(--link)' }), btn = el('button.btn.main', 'Connect');
  const hint = () => { const p = PROVIDERS[who.value]; key.placeholder = p.keyHint; get.href = p.keys; get.textContent = `Get a ${p.name} API key`; }; hint();
  box.replaceChildren(...chats.filter(Boolean), el('details', { style: 'margin-top:18px' }, el('summary', 'Use an API key instead'), el('p.quiet', { style: 'margin-top:8px' }, 'Answers then appear inside this app. An API key is billed separately from a Claude or ChatGPT subscription. It is kept in memory only, and sent only to the company you choose. ', get, '.'), el('form', { onsubmit: async e => { e.preventDefault(); if (!key.value.trim()) return; btn.disabled = true; msg.textContent = ''; try { S.conn = await connect(who.value, key.value.trim()); redo(); } catch (x) { msg.textContent = x.message; btn.disabled = false; } } }, el('div.row', el('div', { style: 'flex:1 1 130px' }, who), el('div', { style: 'flex:2 1 240px' }, key), btn), msg)));
}

/* ---------- saving ---------- */
async function saveReport() {
  const o = [`# ${S.name}: what every function does`, '', `Made with Function atlas. ${many(S.P.fns.length, 'function')}, ${many(S.P.edges.length, 'connection')}.`, ''], put = (s, d) => s.forEach(x => { o.push(`${'  '.repeat(d)}- (line ${x.line}) ${plain(S.P, x.text)}${x.note ? ` *Author’s note: ${x.note}*` : ''}`); x.kids && put(x.kids, d + 1); });
  if (S.P.ai) o.push('## AI explanation of the whole project', '', S.P.ai, '');
  const by = Map.groupBy(S.P.fns, f => f.home); for (const file of S.P.files) { const fns = by.get(file); if (!fns) continue; o.push(`## ${file.path}`, ''); for (const f of fns) { const t = told(f); o.push(`### ${f.qual}`, '', `${plain(S.P, t.purpose)}${t.from === 'name' ? ' (worked out from its name)' : ''}`, '', plain(S.P, t.short.join(' ')), ''); put(t.steps, 0); if (t.facts.length) o.push('', 'Worth knowing: ' + t.facts.map(x => plain(S.P, x.text)).join('; ') + '.'); if (f.out.length) o.push('', 'Uses: ' + f.out.map(e => '`' + e.to.qual + '`').join(', ') + '.'); if (f.in.length) o.push('', 'Used by: ' + f.in.map(e => '`' + e.from.qual + '`').join(', ') + '.'); if (f.ai) o.push('', '**AI explanation**', '', f.ai); o.push(''); } }
  return giveText(S.name.replace(/[^\w.-]+/g, '-') + '-explained.md', o.join('\n'));
}
async function giveText(filename, data) {
  if (hosted) { const d = await window.claude.use('downloads'); if (!d) return busy('Saving is not available in this view.', 4000); try { await d.save({ filename, data }); } catch { busy('The file was not saved.', 4000); } return; }
  const a = el('a', { href: URL.createObjectURL(new Blob([data], { type: 'text/markdown' })), download: filename }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/* ---------- start ---------- */
const EX = JSON.parse($('examples-data').textContent);
$('examples').append(...EX.map(x => el('button.btn', { type: 'button', onclick: () => loadFiles(x.files.map(f => ({ ...f })), x.name) }, x.name)));
$('paste-lang').append(...[['pasted.py', 'Python'], ['pasted.C', 'C++ or ROOT'], ['Pasted.java', 'Java'], ['pasted.js', 'JavaScript'], ['pasted.html', 'HTML'], ['pasted.css', 'CSS'], ['pasted.sh', 'Shell'], ['pasted.m', 'MATLAB']].map(([v, t]) => el('option', { value: v }, t)));
if (hosted) $('gh').hidden = true;
for (const v of ['map', 'film', 'read']) $('tab-' + v).onclick = () => view(v); document.querySelector('.tabs').onkeydown = e => { if (/^Arrow(Left|Right)$/.test(e.key)) { const l = ['map', 'film', 'read']; view(l[(l.indexOf(S.view) + (e.key === 'ArrowRight' ? 1 : 2)) % 3]); $('tab-' + S.view).focus(); } };
$('limits').onclick = limitList; $('open').onclick = () => $('load').showModal(); $('ai-open').onclick = () => { if (S.talk.open) return closeTalk(); if (inside()) return openTalk(); aiSetup(); $('ai').showModal(); }; document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => b.closest('dialog').close());
$('pick-dir').onclick = () => $('dir').click(); $('pick-files').onclick = () => $('files').click(); for (const id of ['dir', 'files']) $(id).onchange = e => { const l = [...e.target.files].map(f => ({ path: f.webkitRelativePath || f.name, file: f })); e.target.value = ''; loadFiles(l); };
$('gh-form').onsubmit = e => { e.preventDefault(); fromGitHub($('gh-name').value); }; $('paste-go').onclick = () => $('paste').value.trim() ? loadFiles([{ path: $('paste-lang').value, text: $('paste').value }], 'Pasted code') : ($('load-msg').textContent = 'Paste some code first.');
let deep = 0; addEventListener('dragenter', e => { if ([...e.dataTransfer?.types || []].includes('Files')) { deep++; document.body.classList.add('over'); } }); addEventListener('dragleave', () => { if (--deep <= 0) { deep = 0; document.body.classList.remove('over'); } }); addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', async e => { e.preventDefault(); deep = 0; document.body.classList.remove('over'); const items = [...e.dataTransfer.items].map(i => i.webkitGetAsEntry?.()).filter(Boolean), out = []; if (items.length) for (const i of items) await walkEntry(i, '', out); else for (const f of e.dataTransfer.files) out.push({ path: f.name, file: f }); if (out.length) loadFiles(out); });
$('search').oninput = search; $('search').onfocus = search; $('search').onblur = () => setTimeout(() => $('hits').hidden = true, 120); $('search').onkeydown = e => { if (e.key === 'Escape') { $('search').value = ''; $('hits').hidden = true; } if (e.key === 'Enter' && hits[at] && $('search').value) choose(hits[at]); if (/^Arrow(Up|Down)$/.test(e.key) && hits.length) { e.preventDefault(); at = (at + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % hits.length; [...$('hits').children].forEach((n, i) => { n.classList.toggle('on', i === at); if (i === at) n.scrollIntoView({ block: 'nearest' }); }); } };
$('scope').onchange = e => { S.scope = e.target.value; S.auto = false; if (S.sel && !shown().includes(S.sel)) S.sel = null; S.walk = null; drawMap(); render(); };
const keep = (k, v) => { try { if (v === undefined) return localStorage.getItem('atlas-' + k); localStorage.setItem('atlas-' + k, v); } catch { return null; } };
const look = v => { if (!LOOKS[v]) v = 'glass'; $('look').value = v; atlas?.setLook(v); }, hand = () => { if (!atlas) return; const move = atlas.controls.drag !== 'move'; atlas.setDrag(move ? 'move' : 'turn'); press('turn', move); keep('drag', move ? 'move' : 'turn'); };
$('look').append(...Object.entries(LOOKS).map(([k, l]) => el('option', { value: k }, l.name + ' look'))); $('look').onchange = e => { look(e.target.value); keep('look', e.target.value); };
const press = (id, on) => $(id).setAttribute('aria-pressed', on);
const home = () => { if (S.view === 'film') return setCam('whole'); if (S.walk) clearInterval(S.walk.timer); S.walk = null; ask(); pick(S.by === 'tie' ? S.rel.origin : null); atlas?.fit(); }, flat = () => { if (!atlas) return; if (S.view === 'film') return setAngle(S.lens.angle === 'above' ? 'best' : 'above'); atlas.setFlat(!atlas.flat); press('flat', atlas.flat); $('turn').disabled = atlas.flat; }, big = () => { const on = $('map').classList.toggle('wide'); press('big', on); $('big').setAttribute('aria-label', on ? 'Show the details again' : 'Bigger map'); }, help = on => { $('help').hidden = !on; $('what').setAttribute('aria-expanded', on); };
$('fit').onclick = home; $('flat').onclick = flat; $('big').onclick = big; $('turn').onclick = hand; $('what').onclick = () => help($('help').hidden); $('closer').onclick = () => atlas?.zoom(0.7); $('farther').onclick = () => atlas?.zoom(1.43);
$('back').onclick = () => revisit(S.past, S.next); $('next').onclick = () => revisit(S.next, S.past); $('hops').onchange = e => { if (!atlas) return; atlas.hops = +e.target.value; atlas.paint(); if (S.sel) atlas.frameSel(); };
$('by-flow').onclick = () => S.by === 'tie' && flow(); $('by-tie').onclick = () => S.by === 'flow' && centre(S.sel || [...S.P.fns].filter(f => f.kind !== 'script').sort((a, b) => (b.in.length && b.out.length ? b.in.length + b.out.length : 0) - (a.in.length && a.out.length ? a.in.length + a.out.length : 0))[0] || S.P.fns[0]);
$('show-start').onclick = () => showBounds('start'); $('show-end').onclick = () => showBounds('end');
$('f-play').onclick = () => filmPlay(); $('f-prev').onclick = () => filmGo(S.film.i - 1); $('f-next').onclick = () => filmGo(S.film.i + 1); $('f-angle').onchange = e => setAngle(e.target.value); $('f-cam').onchange = e => setCam(e.target.value); $('f-save').onclick = () => savePanel(); $('v-go').onclick = saveFilm; $('v-close').onclick = () => { savePanel(false); $('f-save').focus(); }; $('v-size').onchange = saveBar; $('v-again').onclick = () => giveFile().catch(e => busy(e?.message || 'The file was not saved.', 5000)); for (const k in SPEEDS) { $('f-' + k).onclick = () => setSpeed(k); $('f-' + k).title = `${SPEEDS[k].name}: ${SPEEDS[k].about} (${Object.keys(SPEEDS).indexOf(k) + 1})`; } $('f-start').onchange = e => playFrom(e.target.value === 'all' ? everything() : S.P.fns[+e.target.value]);
$('f-seek').oninput = e => { const m = S.film; m.t = e.target.value / 1000 * m.reel.total; m.clock = performance.now(); atlas.draw(); };
addEventListener('keydown', e => { if (e.key === '/' && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && !document.querySelector('dialog[open]')) { e.preventDefault(); $('search').focus(); } });
$('space').onkeydown = e => {
  if (e.target !== $('space') || !S.P) return; const k = e.key;
  if (S.view === 'film' && S.film && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) { const act = { ' ': () => filmPlay(), k: () => filmPlay(), ArrowLeft: () => filmGo(S.film.i - 1), ArrowRight: () => filmGo(S.film.i + 1), Home: () => filmGo(-1), End: () => filmGo(S.film.reel.beats.length), 1: () => setSpeed('slow'), 2: () => setSpeed('normal'), 3: () => setSpeed('fast'), f: () => setCam('follow'), c: () => { const l = [...Object.keys(ANGLES), ...(S.lens.mine ? ['mine'] : [])]; setAngle(l[(l.indexOf(S.lens.angle) + 1) % l.length]); } }[k]; if (act) { e.preventDefault(); return act(); } if (k === 'Escape' && !$('vid').hidden) return savePanel(false); if (/^(b|Backspace|Arrow.*|Enter|p)$/.test(k)) return; } if (k === '+' || k === '=') return atlas?.zoom(0.8); if (k === '-') return atlas?.zoom(1.25); if (k === 'Escape') { if (S.from) return ask(); if (!$('help').hidden) return help(false); return pick(null); } if (e.ctrlKey || e.metaKey || e.altKey) return; const slide = { w: [0, 1], s: [0, -1], a: [-1, 0], d: [1, 0] }[k.toLowerCase()]; if (slide) return atlas?.shift(...slide); const act = { b: () => $('back').click(), Backspace: () => $('back').click(), h: home, v: flat, t: hand, l: () => atlas?.level(), q: () => atlas?.turn(0, 0, 0.26), e: () => atlas?.turn(0, 0, -0.26), g: () => { const k = Object.keys(LOOKS), v = k[(k.indexOf($('look').value) + 1) % k.length]; look(v); keep('look', v); }, m: big, '?': () => help($('help').hidden), 1: () => S.by === 'flow' && showBounds('start'), 2: () => S.by === 'flow' && showBounds('end'), p: () => { if (S.sel?.out.length) return playFrom(S.sel); const reel = usual(); playFrom(reel); S.film.narrow = !reel.all; render(); } }[k]; if (act) { e.preventDefault(); return act(); } if (k === 'Enter' && S.sel) return view('read'); if (!/^Arrow/.test(k)) return; e.preventDefault(); if (e.shiftKey) return atlas?.turn(...{ ArrowLeft: [-0.26, 0], ArrowRight: [0.26, 0], ArrowUp: [0, -0.26], ArrowDown: [0, 0.26] }[k]);
  if (S.by === 'tie') { const l = S.rel.fns, i = l.indexOf(S.sel) + (/Right|Down/.test(k) ? 1 : -1); return void (l[i] && pick(l[i])); }
  const on = new Set(shown()); if (!S.sel) return pick(entries().find(([f]) => on.has(f))?.[0] || shown()[0]);
  if (S.walk && /Left|Right/.test(k)) return stepTo(S.walk.i + (k === 'ArrowRight' ? 1 : -1));
  if (k === 'ArrowRight') { const n = [...S.sel.out].sort((a, b) => a.order - b.order).find(x => on.has(x.to)); if (n) pick(n.to, { via: n }); } else if (k === 'ArrowLeft') { const n = S.sel.in.find(x => on.has(x.from)); if (n) pick(n.from); }
  else { const p = atlas?.plan.pos, a = p?.get(S.sel); if (!a) return; const col = [...on].filter(f => Math.abs(p.get(f).x - a.x) < 1).sort((x, y) => p.get(y).y - p.get(x).y || p.get(x).z - p.get(y).z), i = col.indexOf(S.sel) + (k === 'ArrowDown' ? 1 : -1); if (col[i]) pick(col[i]); }
};
const dark = matchMedia('(prefers-color-scheme: dark)'), theme = () => document.documentElement.dataset.theme || (dark.matches ? 'dark' : 'light'); let now = theme(); setTheme(now);
const recolour = () => { if (theme() === now) return; setTheme(now = theme()); if (!atlas || !S.P) return; if (S.view === 'read') { S.stale = true; return; } const v = atlas.view(); drawMap(); atlas.restore(v); render(); };
dark.addEventListener('change', recolour); new MutationObserver(recolour).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
try {
  atlas = new Atlas($('space'), { mini: $('mini'), onOpen: f => { if (S.view === 'film') S.sel = f; else if (S.sel !== f) pick(f); view('read'); }, onFile: file => { if (S.view === 'film') return filmPlay(); if (S.sel) pick(null); atlas.frameFile(file); }, onPick: f => { $('tip').hidden = true; if (S.view === 'film') return f ? filmTo(f) : filmPlay(); if (S.walk && !S.from) { clearInterval(S.walk.timer); S.walk = null; } pick(f || (S.by === 'tie' ? S.rel.origin : null)); }, onHover: (f, e) => { const t = $('tip'); if (!f) { t.hidden = true; return; } if (t.f !== f) { t.f = f; t.replaceChildren(el('b', f.qual), el('span', plain(S.P, told(f).purpose))); } t.hidden = false; const b = $('space').getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top; t.style.left = Math.min(x + 16, b.width - t.offsetWidth - 8) + 'px'; t.style.top = (y + 20 + t.offsetHeight > b.height ? y - t.offsetHeight - 14 : y + 20) + 'px'; } });
} catch { document.querySelector('.how').textContent = 'This browser cannot draw 3D, so the map is off. The Explain tab has everything else.'; for (const id of ['nav', 'low', 'side', 'mini', 'from', 'reel', 'say']) $(id).hidden = true; }
$('t-form').onsubmit = e => { e.preventDefault(); if (S.talk.busy) return S.talk.busy.abort(); const q = $('t-box').value; if (q.trim()) sendTalk(q); else $('t-box').focus(); }; $('t-box').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (!S.talk.busy) $('t-form').requestSubmit(); } };
$('talk').onkeydown = e => { e.stopPropagation(); if (e.key === 'Escape') closeTalk(); }; $('t-close').onclick = closeTalk; $('t-new').onclick = newTalk; $('t-save').onclick = saveTalk; $('t-acc').onclick = () => { aiSetup(); $('ai').showModal(); }; $('t-about').onchange = e => { S.talk.whole = e.target.value === 'all'; talkAbout(); }; $('t-model').onchange = e => { S.model = e.target.value; keep('gpt-model', S.model); };
if (CHATS[keep('chat')]) S.chat = keep('chat'); aiLabel();
if (bot.helped) bot.state().then(g => { S.gpt = g; if (g.in && !S.chat) S.chat = 'chatgpt'; aiLabel(); if ($('ai').open) aiSetup(); if (S.view === 'read' && S.P) { const y = $('page').scrollTop; page(); $('page').scrollTop = y; } }).catch(e => busy(e.message, 9000));
if (atlas) { atlas.avoid = clear; atlas.onTake = atlas.controls.took = () => { if (S.view === 'film') setCam('still'); }; atlas.controls.turned = turned; atlas.onLevel = () => setAngle('best');
  const l = S.lens, a = keep('angle'); try { l.mine = JSON.parse(keep('mine')); } catch { l.mine = null; } if (!Array.isArray(l.mine) || l.mine.length !== 4 || !l.mine.every(Number.isFinite)) l.mine = null; if (ANGLES[a] || (a === 'mine' && l.mine)) l.angle = a; if (keep('cam') === 'whole' || calm.matches) l.cam = 'whole'; if (SPEEDS[keep('speed')]) l.speed = keep('speed');
  look(keep('look')); if (keep('drag') === 'move') hand(); }
window.functionAtlas = { S, centre, flow, get atlas() { return atlas; }, pick, view, startWalk, playFrom, saveFilm, loadFiles };
if (hosted) { window.claude.use('sample').then(s => { S.sample = s; aiLabel(); if ($('ai').open) aiSetup(); if (S.view === 'read' && S.P) { const y = $('page').scrollTop; page(); $('page').scrollTop = y; } }).catch(() => {}); }
const boot = async d => { const ok = d?.files?.length && await loadFiles(d.files, d.name); if (!ok) await loadFiles(EX[0].files.map(f => ({ ...f })), EX[0].name); if (ok) { S.sel = S.P.fns.find(f => f.file.path + f.qual === d.sel) || null; } view(d?.view || 'map'); };
const hot = window.claude?.hot; hot?.snapshot?.(() => ({ files: S.files.reduce((n, f) => n + f.text.length, 0) < 1.5e6 ? S.files : null, name: S.name, view: S.view, sel: S.sel ? S.sel.file.path + S.sel.qual : null })); hot?.ready ? hot.ready(boot) : boot(hot?.data);

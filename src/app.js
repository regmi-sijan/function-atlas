import { parseProject, langOf, LANGS } from './parse.js';
import { explain, label, plain } from './explain.js';
import { Atlas, COLORS, LOOKS, layout, setTheme } from './scene.js';
import { related, tie } from './related.js';
import { PROVIDERS, connect, askKey, functionPrompt, projectPrompt } from './ai.js';

const $ = id => document.getElementById(id), hosted = !!window.claude?.use;
const S = { P: null, name: '', files: [], sel: null, view: 'map', walk: null, conn: null, sample: null, scope: 'all', by: 'flow', rel: null, past: [], next: [], from: null };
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
const link = (f, text) => el('button.fn', { type: 'button', onmouseenter: () => S.view === 'map' && atlas?.peek(f), onmouseleave: () => S.view === 'map' && atlas?.peek(null), onclick: e => { e.stopPropagation(); pick(f); }, title: `${f.qual} in ${f.file.path}` }, text || label(f));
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
const MAX = 1.5e6;
async function loadFiles(list, name) { // list: [{path, text}] or [{path, file}]
  const left = []; busy('Reading your code…'); await paint();
  let files = [];
  for (const f of list) {
    if (SKIP.test(f.path)) continue;
    const plainName = !/\.\w+$/.test(f.path) && (f.file?.size ?? 0) < 2e5;
    if (!langOf(f.path) && !plainName) continue;
    if ((f.file?.size ?? f.text.length) > MAX) { left.push(f.path); continue; }
    const text = f.text ?? await f.file.text(); if (langOf(f.path, text)) files.push({ path: f.path, text });
  }
  if (!files.length) { busy(); $('load-msg').textContent = list.length ? 'No code I can read was in there. See the list of languages above.' : 'There was nothing to open.'; if (!$('load').open) $('load').showModal(); return false; }
  const first = files[0].path.split('/')[0]; if (files.every(f => f.path.startsWith(first + '/'))) { files.forEach(f => f.path = f.path.slice(first.length + 1)); name ||= first; }
  if (files.length > 2500) { left.push(`${files.length - 2500} more files`); files = files.slice(0, 2500); }
  busy(`Working out ${many(files.length, 'file')}…`); await paint();
  const P = parseProject(files); P.skipped.push(...left.map(path => ({ path, why: 'too large' })));
  if (!P.fns.length) { busy(); $('load-msg').textContent = 'I read the files, but there are no functions in them.'; if (!$('load').open) $('load').showModal(); return false; }
  Object.assign(S, { P, files, name: name || 'Your code', sel: null, walk: null, by: 'flow', rel: null, past: [], next: [], from: null }); if (atlas) { atlas.hops = 0; atlas.route = null; } $('hops').value = '0'; ask(); arrange(); $('load-msg').textContent = ''; if ($('load').open) $('load').close();
  $('project').textContent = `${S.name}: ${many(P.fns.length, 'function')}`; S.scope = pickScope(); drawList(); scopes(); drawMap(); render(); busy(); return true;
}
const walkEntry = async (entry, base, out) => { if (SKIP.test(base + entry.name)) return; if (entry.isFile) out.push({ path: base + entry.name, file: await new Promise((r, j) => entry.file(r, j)) }); else { const rd = entry.createReader(); for (;;) { const b = await new Promise((r, j) => rd.readEntries(r, j)); if (!b.length) break; for (const x of b) await walkEntry(x, base + entry.name + '/', out); } } };
async function fromGitHub(q) {
  const m = /(?:github\.com\/)?([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:[/?#].*)?$/.exec(q.trim().replace(/^https?:\/\//, '')), say = t => $('load-msg').textContent = t; if (!m) return say('Type it as owner/name, for example regmi-sijan/CaloHistViewer.');
  busy('Asking GitHub for the list of files…'); say('');
  try {
    const r = await fetch(`https://api.github.com/repos/${m[1]}/${m[2]}/git/trees/HEAD?recursive=1`); if (!r.ok) throw new Error(r.status === 404 ? 'GitHub has no public repository with that name.' : r.status === 403 || r.status === 429 ? 'GitHub is limiting requests from your connection. Try again in an hour, or download the repository and open the folder.' : 'GitHub answered with error ' + r.status + '.');
    const all = (await r.json()).tree.filter(t => t.type === 'blob' && t.size < MAX && langOf(t.path) && !SKIP.test(t.path)), want = all.slice(0, 400), out = []; let i = 0, failed = 0;
    await Promise.all(Array.from({ length: 8 }, async () => { while (i < want.length) { const t = want[i++]; busy(`Getting file ${i} of ${want.length}…`); try { const f = await fetch(`https://raw.githubusercontent.com/${m[1]}/${m[2]}/HEAD/${t.path.split('/').map(encodeURIComponent).join('/')}`); if (!f.ok) throw 0; out.push({ path: t.path, text: await f.text() }); } catch { failed++; } } }));
    out.sort((a, b) => a.path < b.path ? -1 : 1); if (await loadFiles(out, m[2]) && (failed || all.length > want.length)) busy(`${failed ? many(failed, 'file') + ' could not be fetched. ' : ''}${all.length > want.length ? `Only the first ${want.length} of ${all.length} code files were read.` : ''}`, 9000);
  } catch (e) { busy(); say(e instanceof TypeError ? 'Could not reach GitHub from here. Download the repository and open the folder instead.' : e.message); }
}

/* ---------- which functions the map shows ---------- */
const reach = f => { const seen = new Set([f]), q = [f]; while (q.length) for (const e of q.pop().out) if (!seen.has(e.to)) { seen.add(e.to); q.push(e.to); } return seen; };
const entries = () => S.P.starts ||= S.P.fns.filter(f => f.entry && f.out.length).map(f => [f, reach(f).size]).sort((a, b) => a[0].isTest - b[0].isTest || b[1] - a[1]);
function pickScope() { const loose = S.P.fns.filter(f => f.loose).length, linked = S.P.fns.length - loose; return linked > 420 && entries().length ? 'f' + entries()[0][0].id : linked && loose > 14 ? 'linked' : 'all'; }
function scopes() {
  const loose = S.P.fns.filter(f => f.loose).length, opts = [el('option', { value: 'all' }, `Show everything (${S.P.fns.length})`)]; if (loose && loose < S.P.fns.length) opts.push(el('option', { value: 'linked' }, `Hide the ${loose} unconnected`));
  const g = el('optgroup', { label: 'Only what this one leads to' }, entries().slice(0, 60).map(([f, n]) => el('option', { value: 'f' + f.id }, `${label(f)} (${n})`)));
  if (/^f/.test(S.scope) && !entries().slice(0, 60).some(([f]) => 'f' + f.id === S.scope)) { const f = S.P.fns[+S.scope.slice(1)]; g.append(el('option', { value: S.scope }, `${label(f)} (${reach(f).size})`)); }
  $('scope').replaceChildren(...opts, ...(g.children.length ? [g] : [])); $('scope').value = S.scope;
}
const shown = () => S.scope === 'all' ? S.P.fns : S.scope === 'linked' ? S.P.fns.filter(f => !f.loose) : [...reach(S.P.fns[+S.scope.slice(1)])];
function drawMap() { if (!atlas || S.view !== 'map') { S.stale = true; return; } S.stale = false; atlas.resize(); if (S.by === 'tie') { atlas.showRelated(S.rel, S.P.stage ||= layout(S.P.fns, S.P.edges).depth); if (S.sel) atlas.select(S.sel, { fly: false }); return; } atlas.show(shown(), S.P.edges); if (S.sel) atlas.select(S.sel, { via: S.via }); }

// Names on the map keep clear of the buttons.
const clear = () => { const b = $('space').getBoundingClientRect(); return ['nav', 'low', 'side', 'mini', 'ask'].map(id => $(id).getBoundingClientRect()).filter(q => q.width).map(q => [q.left - b.left - 4, q.top - b.top - 4, q.right - b.left + 4, q.bottom - b.top + 4]); };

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
  if (S.from && f) { if (f !== S.from) route(S.from, f); return; } if (f !== S.sel) remember(); if (!opt.walk) endRoute();
  S.sel = f; S.via = opt.via || null; if (!opt.walk) S.walk = null;
  if (S.by === 'tie' && f && !S.rel.pos.has(f)) return centre(f);
  if (f && atlas && S.view === 'map' && !S.stale && !atlas.where?.has(f)) { S.scope = S.P.fns.length > 420 ? 'f' + f.id : 'all'; scopes(); drawMap(); }
  else if (atlas && S.view === 'map' && !S.stale) atlas.select(f, { via: S.via });
  render();
}
// "Related" puts one function in the middle and the functions most tied to it around it.
function centre(f) { if (S.rel?.origin !== f || S.sel !== f) remember(); endRoute(); S.by = 'tie'; S.sel = f; S.walk = null; S.rel = related(f); arrange(); S.stale = true; S.view === 'map' ? drawMap() : 0; render(); }
function flow() { remember(); S.by = 'flow'; S.rel = null; arrange(); if (S.sel && !shown().includes(S.sel)) { S.scope = S.P.fns.length > 420 ? 'f' + S.sel.id : 'all'; scopes(); } drawMap(); render(); }
function arrange() { $('by-flow').setAttribute('aria-pressed', S.by === 'flow'); $('by-tie').setAttribute('aria-pressed', S.by === 'tie'); $('scope').hidden = S.by === 'tie'; document.querySelector('.how').textContent = S.by === 'tie' ? 'Closer means more related. Bigger means used in more places. Darker means later in the work. Drag to turn it any way. Point at one to trace its path to the centre.' : 'Drag to turn it any way, even underneath. Right-drag to move, scroll to zoom. Click any block or name to go there. Each floor is a file, and work flows left to right.'; }
const reason = t => { const w = t.why.map(r => r.k === 'uses' ? `${label(r.a)} uses ${label(r.b)}` : r.k === 'usedBy' ? `both used by ${label(r.list[0])}${r.list.length > 1 ? ` and ${r.list.length - 1} more` : ''}` : r.k === 'share' ? `both use ${label(r.list[0])}${r.list.length > 1 ? ` and ${r.list.length - 1} more` : ''}` : r.k === 'class' ? `both part of ${r.name}` : 'in the same file').slice(0, 3); return w.length ? w.join('; ') : ''; };
function relatedCard() {
  const r = S.rel, o = r.origin, f = S.sel || o, t = told(f), pc = x => Math.max(1, Math.round(r.score.get(x) * 100)) + '%', steps = r.path(f);
  const why = x => reason(tie(o, x)) || `through ${label(r.path(x)[1])}`;
  return [el('p.where', { style: 'margin:0' }, f === o ? 'In the centre' : `${pc(f)} related to ${label(o)}`), el('h2', label(f)), el('p.where', where(f)), el('p', { style: 'font-size:17px' }, rich(t.purpose)),
    f !== o && el('p', el('strong', 'Why it is close: '), steps.length > 2 ? ['a chain of ties, ', steps.map((x, i) => [i ? ' to ' : '', link(x)]), '.'] : why(f) + '.'),
    el('div', { style: 'display:flex;flex-wrap:wrap;gap:8px;margin:14px 0' }, f !== o && el('button.btn.main', { onclick: () => centre(f) }, 'Put this in the centre'), el('button.btn', { onclick: () => view('read') }, 'Full explanation')),
    r.fns.length < 2 && el('p', 'Nothing in the loaded code is tied to this function. Pick another one with the search box.'),
    r.fns.length > 1 && [el('h3', `Most related to ${label(o)}`), el('ul', r.fns.slice(1, 11).map(x => el('li', link(x), ` ${pc(x)}`, el('div.where', why(x)))))],
    r.base.length > 0 && [el('h3', 'What these build on'), el('ul', r.base.map(([x, n]) => el('li', link(x), el('span.where', ` used by ${n} of them`))))], r.built.length > 0 && [el('h3', 'What is built from these'), el('ul', r.built.map(([x, n]) => el('li', link(x), el('span.where', ` uses ${n} of them`))))]].flat().filter(Boolean);
}
function view(v) {
  S.view = v; $('map').hidden = v !== 'map'; $('read').hidden = v !== 'read'; for (const k of ['map', 'read']) { $('tab-' + k).setAttribute('aria-selected', k === v); $('tab-' + k).tabIndex = k === v ? 0 : -1; }
  if (v === 'map' && atlas) { atlas.resize(); if (S.stale || (S.sel && !atlas.where?.has(S.sel))) { if (S.by === 'flow' && S.sel && !shown().includes(S.sel)) { S.scope = S.P.fns.length > 420 ? 'f' + S.sel.id : 'all'; scopes(); } drawMap(); } else atlas.select(S.sel, { via: S.via }); }
  render();
}

/* ---------- walking through the workflow ---------- */
function startWalk(f) { if (S.by === 'tie') { S.sel = f; flow(); } const steps = [], seen = new Set(); const go = (x, via, d) => { if (seen.has(x) || steps.length >= 300) return; seen.add(x); steps.push({ f: x, via, d }); [...x.out].filter(e => e.how !== 'link').sort((a, b) => a.order - b.order).forEach(e => go(e.to, e, d + 1)); }; go(f, null, 0); S.walk = { steps, i: 0, root: f }; if (S.view !== 'map') view('map'); stepTo(0); }
function stepTo(i) { const w = S.walk; if (!w || i < 0 || i >= w.steps.length) { if (w) { clearInterval(w.timer); w.timer = 0; render(); } return; } w.i = i; pick(w.steps[i].f, { walk: true, via: w.steps[i].via }); }
function walkBox() {
  const w = S.walk; if (!w) return null; const s = w.steps[w.i], rev = s.via && s.via.to !== s.f, how = { runs: 'starts', loads: 'loads', ref: 'sets up', create: 'creates' };
  return el('div.walk', el('p', w.i ? [el('strong', `Step ${w.i + 1} of ${w.steps.length}. `), rev ? [link(s.via.to), ' is used by ', el('code', label(s.f)), ` (${site(s.via)}).`] : null, rev ? null : link(s.via.from), ...(rev ? [] : [ ` ${how[s.via.how] || 'runs'} `, el('code', label(s.f)), ` (${site(s.via)}).`])] : w.route ? [el('strong', `Route to ${label(w.route)}. `), w.steps.length === 2 ? 'They are directly connected.' : `${w.steps.length - 2 === 1 ? 'One function lies' : `${w.steps.length - 2} functions lie`} in between. ${w.round ? 'There is no single chain of calls between them, so this goes through functions they share. ' : ''}Press Next to follow it.`] : [el('strong', `Step 1 of ${w.steps.length}. `), 'The walk starts here. Press Next to follow the calls in the order they appear in the code.']),
    el('div.row', el('button.btn', { id: 'w-back', disabled: !w.i, onclick: () => stepTo(w.i - 1) }, 'Back'), el('button.btn.main', { id: 'w-next', disabled: w.i >= w.steps.length - 1, onclick: () => stepTo(w.i + 1) }, 'Next'), el('button.btn', { id: 'w-play', onclick: () => { if (w.timer) { clearInterval(w.timer); w.timer = 0; render(); } else { w.timer = setInterval(() => S.walk === w ? stepTo(w.i + 1) : clearInterval(w.timer), 3200); stepTo(w.i + 1); } } }, w.timer ? 'Pause' : 'Play'), el('button.btn', { onclick: () => { clearInterval(w.timer); S.walk = null; S.via = null; endRoute(); atlas?.paint(); render(); } }, 'End')));
}

/* ---------- drawing the page ---------- */
function render() { trail(); const id = document.activeElement?.id; S.view === 'map' ? card() : page(); if (/^w-/.test(id || '')) { const b = $(id); (b && !b.disabled ? b : $('w-back'))?.focus(); } }
const ends = (list, side) => list.map(e => el('li', link(side === 'to' ? e.to : e.from), el('span.where', ' ' + site(e))));
function card() {
  const f = S.sel, c = $('card'); c.scrollTop = 0; document.querySelector('.how').hidden = S.by === 'flow' && !!f && !!atlas;
  if (S.by === 'tie') return c.replaceChildren(...relatedCard());
  if (!f) { c.replaceChildren(el('h2', S.name), el('p', `${many(S.P.fns.length, 'function')} in ${many(S.P.files.length, 'file')}, with ${many(S.P.edges.length, 'connection')}.`), ...startHere(6), el('h3', 'On the map'), el('ul', el('li', el('span.key', { style: `background:${COLORS.entry}` }), 'Nothing else calls it, so work starts here'), el('li', el('span.key', { style: `background:${COLORS.block}` }), 'Called by something else'), el('li', 'Round blocks are whole scripts, pages and stylesheets. Taller blocks have more code.'))); return; }
  const t = told(f), out = [...f.out].sort((a, b) => a.order - b.order);
  c.replaceChildren(...[walkBox(), el('h2', label(f)), el('p.where', where(f)), el('p', { style: 'font-size:17px' }, rich(t.purpose)), t.short.length && el('p', rich(t.short.join(' '))),
    el('div', { style: 'display:flex;flex-wrap:wrap;gap:8px;margin:14px 0' }, el('button.btn.main', { onclick: () => view('read') }, 'Full explanation'), !S.walk && out.length > 0 && el('button.btn', { onclick: () => startWalk(f) }, 'Walk from here'), !S.walk && (out.length > 0 || f.in.length > 0) && el('button.btn', { onclick: () => ask(f) }, 'Find a route to…')),
    out.length && [el('h3', el('span.key', { style: `background:${COLORS.calls}` }), 'It uses'), el('ul', ends(out, 'to'))], f.in.length && [el('h3', el('span.key', { style: `background:${COLORS.from}` }), 'Used by'), el('ul', ends(f.in, 'from'))], !out.length && !f.in.length && el('p.where', 'Nothing in the loaded code is connected to it.')].flat().filter(Boolean));
}
function startHere(n) { const e = entries().slice(0, n); return e.length ? [el('h3', 'Start here'), el('ul.links', e.map(([f, k]) => el('li', link(f), el('small', rich(told(f).purpose)), el('small', `Leads to ${many(k - 1, 'other')}. `, el('button.fn', { onclick: () => startWalk(f) }, 'Walk through it')))))] : []; }
function stepList(steps) { return el('ol.steps', steps.map(s => el('li', el('div.step', { onclick: e => { if (!e.target.closest('.fn')) mark(s, e.currentTarget); } }, el('button', { type: 'button', 'aria-label': `Show line ${s.line} in the code` }, s.line), el('span', rich(s.text), s.note && el('span.said', `Author’s note: ${s.note}`))), s.kids?.length && stepList(s.kids)))); }
function mark(s, node) { document.querySelectorAll('.step.on').forEach(n => n.classList.remove('on')); node.classList.add('on'); const box = $('code'); if (!box) return; let first = null; for (const d of box.children) { const n = +d.dataset.n, on = n >= s.line && n <= s.end; d.classList.toggle('hit', on); if (on && !first) first = d; } if (first) box.scrollTo({ top: first.offsetTop - box.offsetTop - 60, behavior: 'smooth' }); }
function page() {
  const f = S.sel, p = $('page'); p.scrollTop = 0; const menu = el('button.btn', { id: 'menu', onclick: () => $('list').classList.add('show') }, 'All functions'); $('list').classList.remove('show');
  for (const b of $('list').querySelectorAll('button[data-f]')) { const on = f && +b.dataset.f === f.id; if (on) { b.setAttribute('aria-current', 'true'); b.closest('details').open = true; b.scrollIntoView({ block: 'nearest' }); } else b.removeAttribute('aria-current'); }
  if (!f) return p.replaceChildren(menu, ...overview());
  const t = told(f), src = f.file.src.split('\n').slice(f.line - 1, f.end), cut = src.length > 1500;
  const sig = f.kind === 'function' || f.kind === 'method' || f.kind === 'constructor' ? `${f.name}(${f.params.map(q => (q.star || '') + q.name).join(', ')})${f.ret ? ' → ' + f.ret : ''}` : '';
  const main = el('article', el('h2', f.qual), el('p.where', `${LANGS[f.lang]} ${KIND[f.kind]} in ${where(f)}`), sig && el('p.sig', sig),
    el('p.purpose', rich(t.purpose)), FROM[t.from] && el('p.src', FROM[t.from] + '.'), t.more && el('details', el('summary', 'More from the author'), el('p', { style: 'margin-top:8px' }, t.more)),
    t.short.length && el('p', rich(t.short.join(' '))), el('div', { style: 'display:flex;flex-wrap:wrap;gap:8px;margin-top:14px' }, el('button.btn', { onclick: () => view('map') }, 'Show on the map'), f.out.length > 0 && el('button.btn', { onclick: () => startWalk(f) }, 'Walk from here')),
    t.inputs.length && [el('h3', 'What goes in'), el('dl', t.inputs.map(i => [el('dt', (i.star || '') + (i.name || 'unnamed'), el('span', [i.type && ` ${i.type}`, i.def !== undefined && `, normally ${i.def}`].filter(Boolean).join(''))), el('dd', i.about || (i.def !== undefined ? 'Optional.' : i.name ? '' : 'Received but not used.'))]))],
    t.steps.length ? [el('h3', f.kind === 'page' ? 'What is on it' : f.kind === 'stylesheet' ? 'What it styles' : 'Step by step'), stepList(t.steps)] : el('p.where', 'It has no steps of its own.'),
    t.facts.length && [el('h3', 'Worth knowing'), el('ul.facts', t.facts.map(x => el('li', rich(x.text), x.line && x.line > 0 ? el('span.where', ` (line ${x.line})`) : null, '.')))],
    f.out.length && [el('h3', 'It uses'), el('ul.links', [...f.out].sort((a, b) => a.order - b.order).map(e => el('li', link(e.to), el('small', rich(told(e.to).purpose)), el('small', site(e)))))], f.in.length && [el('h3', 'Used by'), el('ul.links', f.in.map(e => el('li', link(e.from), el('small', site(e)))))],
    aiBox(f));
  const code = el('div.code', { id: 'code', tabIndex: 0, role: 'region', 'aria-label': 'Source code' }, (cut ? src.slice(0, 1500) : src).map((l, i) => el('div', { 'data-n': f.line + i }, l || ' ')), cut && el('div', { 'data-n': '' }, `… ${src.length - 1500} more lines`));
  p.replaceChildren(menu, el('div.cols', main, code));
}
function overview() {
  const P = S.P, langs = {}; P.files.forEach(f => langs[f.lang] = (langs[f.lang] || 0) + 1);
  const top = [...P.fns].filter(f => f.in.length > 1).sort((a, b) => b.in.length - a.in.length).slice(0, 6), big = [...P.fns].filter(f => !/^(script|page|stylesheet)$/.test(f.kind)).sort((a, b) => b.size - a.size).slice(0, 6);
  return [el('h2', S.name), el('p', { style: 'margin-top:8px' }, Object.entries(langs).sort((a, b) => b[1] - a[1]).map(([l, n]) => `${LANGS[l]} (${many(n, 'file')})`).join(', ')), el('div.nums', [[P.fns.length, 'functions, scripts and pages'], [P.edges.length, 'connections'], [P.files.length, 'files']].map(([n, w]) => el('div', el('b', n.toLocaleString()), w))),
    el('div', { style: 'display:flex;flex-wrap:wrap;gap:8px' }, el('button.btn', { onclick: saveReport }, 'Save all explanations as a file')), el('div', { style: 'max-width:760px' }, startHere(8), top.length > 0 && [el('h3', 'Used in the most places'), el('ul.links', top.map(f => el('li', link(f), el('small', `Used by ${many(f.in.length, 'other')}. `, rich(told(f).purpose)))))], big.length > 0 && [el('h3', 'Longest'), el('ul.links', big.map(f => el('li', link(f), el('small', many(f.size, 'line') + '. ', rich(told(f).purpose)))))],
      P.skipped.length > 0 && [el('h3', 'Not read'), el('ul.facts', P.skipped.slice(0, 20).map(x => el('li', `${x.path}: ${x.why}`)))], aiBox(null))];
}
function drawList() {
  $('list').replaceChildren(el('button', { style: 'font-family:inherit;font-weight:600;padding-left:8px', onclick: () => pick(null) }, 'Overview'), ...S.P.files.map(file => { const fns = S.P.fns.filter(f => f.home === file); if (!fns.length) return ''; let last = null; return el('details', { open: S.P.files.length < 12 }, el('summary', file.path), fns.sort((a, b) => (b.kind === 'script') - (a.kind === 'script') || a.line - b.line).flatMap(f => { const c = f.parent ? last : f.cls?.name || null, h = c && c !== last ? [el('div.group', c)] : []; last = c; return [...h, el('button', { 'data-f': f.id, onclick: () => pick(f) }, (f.parent ? '› ' : '') + f.name)]; })); }));
}

/* ---------- search ---------- */
let hits = [], at = 0;
function search() {
  const q = $('search').value.trim().toLowerCase(), box = $('hits'); if (!q || !S.P) { box.hidden = true; return; }
  hits = S.P.fns.map(f => { const n = f.name.toLowerCase(), a = f.qual.toLowerCase(), i = n.indexOf(q); return [f, i === 0 ? 0 : i > 0 ? 1 : a.includes(q) ? 2 : plain(S.P, told(f).purpose).toLowerCase().includes(q) ? 3 : f.file.path.toLowerCase().includes(q) ? 4 : 9]; }).filter(h => h[1] < 9).sort((a, b) => a[1] - b[1] || a[0].name.length - b[0].name.length).slice(0, 30).map(h => h[0]); at = 0;
  box.replaceChildren(...(hits.length ? hits.map((f, i) => el('button' + (i ? '' : '.on'), { type: 'button', onmousedown: e => { e.preventDefault(); choose(f); } }, el('code', f.qual), el('small', f.file.path))) : [el('p.where', { style: 'padding:8px 10px;margin:0' }, 'No function matches that.')])); box.hidden = false;
}
const choose = f => { $('hits').hidden = true; $('search').value = ''; $('search').blur(); pick(f); };

/* ---------- AI ---------- */
const ready = () => S.sample || S.conn;
function aiBox(f) {
  const who = S.sample ? 'Claude' : S.conn ? PROVIDERS[S.conn.id].name : '', holder = f || S.P, out = el('div.answer', { 'aria-live': 'polite' }); if (holder.ai) out.append(...markdown(holder.ai));
  const make = () => f ? functionPrompt(S.P, f, told) : projectPrompt(S.P, S.name, told);
  const go = el('button.btn.main', { onclick: async () => {
    if (!ready()) return $('ai').showModal(); go.disabled = true; go.textContent = `${who} is reading…`; out.replaceChildren();
    try { holder.ai = S.sample ? (await S.sample(make(), { onText: ({ text }) => out.replaceChildren(...markdown(text)) })).text : await askKey(S.conn, make()); out.replaceChildren(...markdown(holder.ai)); }
    catch (e) { out.replaceChildren(el('p.bad', e?.code === 'rate_limited' ? 'Claude is busy or your limit is reached. Try again later.' : e?.code === 'not_granted' ? 'Permission to ask Claude was not given, so nothing was sent.' : e?.message || 'The explanation did not come through. Try again.')); }
    go.disabled = false; go.textContent = holder.ai ? 'Ask again' : `Explain with ${who}`;
  } }, ready() ? (holder.ai ? 'Ask again' : `Explain with ${who}`) : 'Set up AI');
  const copy = el('button.btn', { onclick: async () => { const t = make(); try { await navigator.clipboard.writeText(t); copy.textContent = 'Copied. Paste it into your chat'; } catch { const a = el('textarea', { value: t, readOnly: true, style: 'width:100%;min-height:160px' }); out.replaceChildren(el('p', 'Copy this text:'), a); a.select(); } } }, 'Copy as a question');
  return el('div.ai', el('h3', f ? 'Want a deeper explanation?' : 'Want the whole project explained?'), el('p.quiet', { style: 'margin:0' }, 'Optional. “Copy as a question” puts the code and its context on your clipboard, ready for your own Claude or ChatGPT chat.' + (f ? '' : ' Only names, short descriptions and connections are included.')), el('div.row', go, copy), out);
}
function markdown(t) { // a small, safe subset: headings, lists, bold, code
  const out = []; let list = null, m; const inline = s => s.split(/(`[^`]+`|\*\*[^*]+\*\*)/).filter(Boolean).map(p => p[0] === '`' && p.length > 1 ? el('code', p.slice(1, -1)) : p.startsWith('**') && p.length > 4 ? el('strong', p.slice(2, -2)) : p);
  const lines = t.split('\n'); for (let i = 0; i < lines.length; i++) { const l = lines[i]; if (/^\s*```/.test(l)) { const b = []; while (++i < lines.length && !/^\s*```/.test(lines[i])) b.push(lines[i]); out.push(el('pre', el('code', b.join('\n')))); list = null; } else if ((m = /^#{1,6}\s+(.*)/.exec(l))) { out.push(el('h4', inline(m[1]))); list = null; } else if ((m = /^\s*(?:([-*•])|(\d+)[.)])\s+(.*)/.exec(l))) { const k = m[1] ? 'ul' : 'ol'; if (!list || list.localName !== k) out.push(list = el(k, k === 'ol' ? { start: +m[2] } : null)); list.append(el('li', inline(m[3]))); } else if (l.trim()) { out.push(el('p', inline(l))); list = null; } }
  return out;
}
function aiSetup() {
  const box = $('ai-in'), redo = () => { aiSetup(); if (S.view === 'read') { const y = $('page').scrollTop; page(); $('page').scrollTop = y; } };
  if (S.sample) return box.replaceChildren(el('p', el('strong', 'Claude is ready. '), 'This page can ask Claude through the account you are signed in with, so there is no key to enter. The first time, you are asked to allow it.'), el('p.quiet', 'For ChatGPT, use “Copy as a question” under any explanation and paste it into your chat.'));
  if (hosted) return box.replaceChildren(el('p', 'Claude is not available in this view. You can still use “Copy as a question” under any explanation and paste it into your own Claude or ChatGPT chat.'));
  if (S.conn) { const p = PROVIDERS[S.conn.id]; return box.replaceChildren(el('p', el('strong', `Connected to ${p.name}. `), 'The key is kept only until you close this page.'), el('label', 'Model', el('select', { id: 'ai-model', onchange: e => S.conn.model = e.target.value }, S.conn.list.map(m => el('option', { value: m.id, selected: m.id === S.conn.model }, m.name)))), el('div.row', { style: 'margin-top:12px' }, el('button.btn', { onclick: () => { S.conn = null; redo(); } }, 'Disconnect'))); }
  const who = el('select', { id: 'ai-who', onchange: () => hint() }, Object.entries(PROVIDERS).map(([k, p]) => el('option', { value: k }, p.name))), key = el('input', { id: 'ai-key', type: 'password', autocomplete: 'off', 'aria-label': 'API key' }), msg = el('p.bad', { role: 'alert' }), get = el('a', { target: '_blank', rel: 'noopener', style: 'color:var(--link)' }), btn = el('button.btn.main', 'Connect');
  const hint = () => { const p = PROVIDERS[who.value]; key.placeholder = p.keyHint; get.href = p.keys; get.textContent = `Get a ${p.name} API key`; }; hint();
  box.replaceChildren(el('h3', 'With your chat account'), el('p.quiet', 'Press “Copy as a question” under any explanation, then paste it into Claude or ChatGPT. No key needed.'), el('h3', 'Inside this app'), el('form', { onsubmit: async e => { e.preventDefault(); if (!key.value.trim()) return; btn.disabled = true; msg.textContent = ''; try { S.conn = await connect(who.value, key.value.trim()); redo(); } catch (x) { msg.textContent = x.message; btn.disabled = false; } } }, el('div.row', el('div', { style: 'flex:1 1 130px' }, who), el('div', { style: 'flex:2 1 240px' }, key), btn), msg), el('p.quiet', 'This needs an API key, which is billed separately from a Claude or ChatGPT subscription. The key is kept in memory only, and sent only to the company you choose. ', get, '.'));
}

/* ---------- saving ---------- */
async function saveReport() {
  const o = [`# ${S.name}: what every function does`, '', `Made with Function atlas. ${many(S.P.fns.length, 'function')}, ${many(S.P.edges.length, 'connection')}.`, ''], put = (s, d) => s.forEach(x => { o.push(`${'  '.repeat(d)}- (line ${x.line}) ${plain(S.P, x.text)}${x.note ? ` *Author’s note: ${x.note}*` : ''}`); x.kids && put(x.kids, d + 1); });
  for (const file of S.P.files) { const fns = S.P.fns.filter(f => f.home === file); if (!fns.length) continue; o.push(`## ${file.path}`, ''); for (const f of fns) { const t = told(f); o.push(`### ${f.qual}`, '', `${plain(S.P, t.purpose)}${t.from === 'name' ? ' (worked out from its name)' : ''}`, '', plain(S.P, t.short.join(' ')), ''); put(t.steps, 0); if (t.facts.length) o.push('', 'Worth knowing: ' + t.facts.map(x => plain(S.P, x.text)).join('; ') + '.'); if (f.out.length) o.push('', 'Uses: ' + f.out.map(e => '`' + e.to.qual + '`').join(', ') + '.'); if (f.in.length) o.push('', 'Used by: ' + f.in.map(e => '`' + e.from.qual + '`').join(', ') + '.'); if (f.ai) o.push('', '**AI explanation**', '', f.ai); o.push(''); } }
  const data = o.join('\n'), filename = S.name.replace(/[^\w.-]+/g, '-') + '-explained.md';
  if (hosted) { const d = await window.claude.use('downloads'); if (!d) return busy('Saving is not available in this view.', 4000); try { await d.save({ filename, data }); } catch { busy('The file was not saved.', 4000); } return; }
  const a = el('a', { href: URL.createObjectURL(new Blob([data], { type: 'text/markdown' })), download: filename }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/* ---------- start ---------- */
const EX = JSON.parse($('examples-data').textContent);
$('examples').append(...EX.map(x => el('button.btn', { type: 'button', onclick: () => loadFiles(x.files.map(f => ({ ...f })), x.name) }, x.name)));
$('paste-lang').append(...[['pasted.py', 'Python'], ['pasted.C', 'C++ or ROOT'], ['Pasted.java', 'Java'], ['pasted.js', 'JavaScript'], ['pasted.html', 'HTML'], ['pasted.css', 'CSS'], ['pasted.sh', 'Shell'], ['pasted.m', 'MATLAB']].map(([v, t]) => el('option', { value: v }, t)));
if (hosted) $('gh').hidden = true;
$('tab-map').onclick = () => view('map'); $('tab-read').onclick = () => view('read'); document.querySelector('.tabs').onkeydown = e => { if (/^Arrow(Left|Right)$/.test(e.key)) { view(S.view === 'map' ? 'read' : 'map'); $('tab-' + S.view).focus(); } };
$('open').onclick = () => $('load').showModal(); $('ai-open').onclick = () => { aiSetup(); $('ai').showModal(); }; document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => b.closest('dialog').close());
$('pick-dir').onclick = () => $('dir').click(); $('pick-files').onclick = () => $('files').click(); for (const id of ['dir', 'files']) $(id).onchange = e => { const l = [...e.target.files].map(f => ({ path: f.webkitRelativePath || f.name, file: f })); e.target.value = ''; loadFiles(l); };
$('gh-form').onsubmit = e => { e.preventDefault(); fromGitHub($('gh-name').value); }; $('paste-go').onclick = () => $('paste').value.trim() ? loadFiles([{ path: $('paste-lang').value, text: $('paste').value }], 'Pasted code') : ($('load-msg').textContent = 'Paste some code first.');
let deep = 0; addEventListener('dragenter', e => { if ([...e.dataTransfer?.types || []].includes('Files')) { deep++; document.body.classList.add('over'); } }); addEventListener('dragleave', () => { if (--deep <= 0) { deep = 0; document.body.classList.remove('over'); } }); addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', async e => { e.preventDefault(); deep = 0; document.body.classList.remove('over'); const items = [...e.dataTransfer.items].map(i => i.webkitGetAsEntry?.()).filter(Boolean), out = []; if (items.length) for (const i of items) await walkEntry(i, '', out); else for (const f of e.dataTransfer.files) out.push({ path: f.name, file: f }); if (out.length) loadFiles(out); });
$('search').oninput = search; $('search').onfocus = search; $('search').onblur = () => setTimeout(() => $('hits').hidden = true, 120); $('search').onkeydown = e => { if (e.key === 'Escape') { $('search').value = ''; $('hits').hidden = true; } if (e.key === 'Enter' && hits[at] && $('search').value) choose(hits[at]); if (/^Arrow(Up|Down)$/.test(e.key) && hits.length) { e.preventDefault(); at = (at + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % hits.length; [...$('hits').children].forEach((n, i) => { n.classList.toggle('on', i === at); if (i === at) n.scrollIntoView({ block: 'nearest' }); }); } };
$('scope').onchange = e => { S.scope = e.target.value; if (S.sel && !shown().includes(S.sel)) S.sel = null; S.walk = null; drawMap(); render(); };
const keep = (k, v) => { try { if (v === undefined) return localStorage.getItem('atlas-' + k); localStorage.setItem('atlas-' + k, v); } catch { return null; } };
const look = v => { if (!LOOKS[v]) v = 'glass'; $('look').value = v; atlas?.setLook(v); }, hand = () => { if (!atlas) return; const move = atlas.controls.drag !== 'move'; atlas.setDrag(move ? 'move' : 'turn'); press('turn', move); keep('drag', move ? 'move' : 'turn'); };
$('look').append(...Object.entries(LOOKS).map(([k, l]) => el('option', { value: k }, l.name + ' look'))); $('look').onchange = e => { look(e.target.value); keep('look', e.target.value); };
const press = (id, on) => $(id).setAttribute('aria-pressed', on);
const home = () => { if (S.walk) clearInterval(S.walk.timer); S.walk = null; ask(); pick(S.by === 'tie' ? S.rel.origin : null); atlas?.fit(); }, flat = () => { if (!atlas) return; atlas.setFlat(!atlas.flat); press('flat', atlas.flat); $('turn').disabled = atlas.flat; }, big = () => { const on = $('map').classList.toggle('wide'); press('big', on); $('big').setAttribute('aria-label', on ? 'Show the details again' : 'Bigger map'); }, help = on => { $('help').hidden = !on; $('what').setAttribute('aria-expanded', on); };
$('fit').onclick = home; $('flat').onclick = flat; $('big').onclick = big; $('turn').onclick = hand; $('what').onclick = () => help($('help').hidden); $('closer').onclick = () => atlas?.zoom(0.7); $('farther').onclick = () => atlas?.zoom(1.43);
$('back').onclick = () => revisit(S.past, S.next); $('next').onclick = () => revisit(S.next, S.past); $('hops').onchange = e => { if (!atlas) return; atlas.hops = +e.target.value; atlas.paint(); if (S.sel) atlas.frameSel(); };
$('by-flow').onclick = () => S.by === 'tie' && flow(); $('by-tie').onclick = () => S.by === 'flow' && centre(S.sel || [...S.P.fns].filter(f => f.kind !== 'script').sort((a, b) => (b.in.length && b.out.length ? b.in.length + b.out.length : 0) - (a.in.length && a.out.length ? a.in.length + a.out.length : 0))[0] || S.P.fns[0]);
addEventListener('keydown', e => { if (e.key === '/' && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && !document.querySelector('dialog[open]')) { e.preventDefault(); $('search').focus(); } });
$('space').onkeydown = e => {
  if (e.target !== $('space') || !S.P) return; const k = e.key; if (k === '+' || k === '=') return atlas?.zoom(0.8); if (k === '-') return atlas?.zoom(1.25); if (k === 'Escape') { if (S.from) return ask(); if (!$('help').hidden) return help(false); return pick(null); } if (e.ctrlKey || e.metaKey || e.altKey) return; const slide = { w: [0, 1], s: [0, -1], a: [-1, 0], d: [1, 0] }[k.toLowerCase()]; if (slide) return atlas?.shift(...slide); const act = { b: () => $('back').click(), Backspace: () => $('back').click(), h: home, v: flat, t: hand, l: () => atlas?.level(), q: () => atlas?.turn(0, 0, 0.26), e: () => atlas?.turn(0, 0, -0.26), g: () => { const k = Object.keys(LOOKS), v = k[(k.indexOf($('look').value) + 1) % k.length]; look(v); keep('look', v); }, m: big, '?': () => help($('help').hidden) }[k]; if (act) { e.preventDefault(); return act(); } if (k === 'Enter' && S.sel) return view('read'); if (!/^Arrow/.test(k)) return; e.preventDefault(); if (e.shiftKey) return atlas?.turn(...{ ArrowLeft: [-0.26, 0], ArrowRight: [0.26, 0], ArrowUp: [0, -0.26], ArrowDown: [0, 0.26] }[k]);
  if (S.by === 'tie') { const l = S.rel.fns, i = l.indexOf(S.sel) + (/Right|Down/.test(k) ? 1 : -1); return void (l[i] && pick(l[i])); }
  const on = new Set(shown()); if (!S.sel) return pick(entries().find(([f]) => on.has(f))?.[0] || shown()[0]);
  if (S.walk && /Left|Right/.test(k)) return stepTo(S.walk.i + (k === 'ArrowRight' ? 1 : -1));
  if (k === 'ArrowRight') { const n = [...S.sel.out].sort((a, b) => a.order - b.order).find(x => on.has(x.to)); if (n) pick(n.to, { via: n }); } else if (k === 'ArrowLeft') { const n = S.sel.in.find(x => on.has(x.from)); if (n) pick(n.from); }
  else { const p = atlas?.plan.pos, a = p?.get(S.sel); if (!a) return; const col = [...on].filter(f => Math.abs(p.get(f).x - a.x) < 1).sort((x, y) => p.get(y).y - p.get(x).y || p.get(x).z - p.get(y).z), i = col.indexOf(S.sel) + (k === 'ArrowDown' ? 1 : -1); if (col[i]) pick(col[i]); }
};
const dark = matchMedia('(prefers-color-scheme: dark)'), theme = () => document.documentElement.dataset.theme || (dark.matches ? 'dark' : 'light'); let now = theme(); setTheme(now);
const recolour = () => { if (theme() === now) return; setTheme(now = theme()); if (!atlas || !S.P) return; if (S.view !== 'map') { S.stale = true; return; } const v = atlas.view(); drawMap(); atlas.restore(v); render(); };
dark.addEventListener('change', recolour); new MutationObserver(recolour).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
try {
  atlas = new Atlas($('space'), { mini: $('mini'), onOpen: f => { if (S.sel !== f) pick(f); view('read'); }, onFile: file => { if (S.sel) pick(null); atlas.frameFile(file); }, onPick: f => { $('tip').hidden = true; if (S.walk && !S.from) { clearInterval(S.walk.timer); S.walk = null; } pick(f || (S.by === 'tie' ? S.rel.origin : null)); }, onHover: (f, e) => { const t = $('tip'); if (!f) { t.hidden = true; return; } if (t.f !== f) { t.f = f; t.replaceChildren(el('b', f.qual), el('span', plain(S.P, told(f).purpose))); } t.hidden = false; const b = $('space').getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top; t.style.left = Math.min(x + 16, b.width - t.offsetWidth - 8) + 'px'; t.style.top = (y + 20 + t.offsetHeight > b.height ? y - t.offsetHeight - 14 : y + 20) + 'px'; } });
} catch { document.querySelector('.how').textContent = 'This browser cannot draw 3D, so the map is off. The Explain tab has everything else.'; for (const id of ['nav', 'low', 'side', 'mini']) $(id).hidden = true; }
if (atlas) { atlas.avoid = clear; look(keep('look')); if (keep('drag') === 'move') hand(); }
window.functionAtlas = { S, centre, flow, get atlas() { return atlas; }, pick, view, startWalk, loadFiles };
if (hosted) { window.claude.use('sample').then(s => { S.sample = s; if ($('ai').open) aiSetup(); if (S.view === 'read' && S.P) { const y = $('page').scrollTop; page(); $('page').scrollTop = y; } }).catch(() => {}); }
const boot = async d => { const ok = d?.files?.length && await loadFiles(d.files, d.name); if (!ok) await loadFiles(EX[0].files.map(f => ({ ...f })), EX[0].name); if (ok) { S.sel = S.P.fns.find(f => f.file.path + f.qual === d.sel) || null; } view(d?.view || 'map'); };
const hot = window.claude?.hot; hot?.snapshot?.(() => ({ files: S.files.reduce((n, f) => n + f.text.length, 0) < 1.5e6 ? S.files : null, name: S.name, view: S.view, sel: S.sel ? S.sel.file.path + S.sel.qual : null })); hot?.ready ? hot.ready(boot) : boot(hot?.data);

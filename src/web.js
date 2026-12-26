// HTML pages and CSS stylesheets. Neither has functions, so each page and each
// stylesheet becomes one box whose steps say what is on it.
import { parser as htmlParser } from '@lezer/html';
import { parser as cssParser } from '@lezer/css';
import { bare, kids, kid, addFn, lineAt, cleanComment, parseDoc } from './common.js';
import { parseJs, extractJs, jsScript } from './jsjava.js';

const C = s => '\u0001' + String(s).replace(/\s+/g, ' ').trim() + '\u0002';
const some = (a, n = 4) => a.slice(0, n).map(C).join(', ') + (a.length > n ? ` and ${a.length - n} more` : '');
const say = (text, n, body) => ({ k: 'say', text, body, from: n.from, to: n.to });

/* ---------- CSS ---------- */
const PROP = [
  [/^display$/, v => ({ none: 'hides it', flex: 'lines its contents up in a flexible row or column', 'inline-flex': 'lines its contents up in a flexible row', grid: 'arranges its contents in a grid', block: 'gives it its own line', 'inline-block': 'keeps it in the line of text as a box' })[v]],
  [/^position$/, v => ({ absolute: 'places it at an exact spot inside its container', fixed: 'pins it to the screen', sticky: 'makes it stick while scrolling', relative: null })[v]],
  [/^(flex|justify|align|place|order|gap|row-gap|column-gap|grid)/, () => 'controls how items are spaced and aligned'],
  [/^(margin|padding)/, () => 'sets the space around or inside it'],
  [/^(width|height|min-|max-|aspect-ratio|inset|top|left|right|bottom)/, () => 'sets its size or position'],
  [/^(background)/, () => 'sets its background'], [/^(color|fill|stroke)$/, () => 'sets its colour'],
  [/^(font|line-height|letter-spacing|text-|word|white-space|hyphens)/, () => 'styles its text'],
  [/^border-radius/, () => 'rounds its corners'], [/^(border|outline)/, () => 'draws a border or outline'],
  [/^(box-shadow|filter|backdrop-filter)/, () => 'adds a shadow or visual effect'], [/^(transition|animation)/, () => 'animates it'],
  [/^transform/, () => 'moves, scales or rotates it'], [/^opacity$/, v => +v === 0 ? 'makes it invisible' : 'sets how see-through it is'],
  [/^overflow/, () => 'controls what happens to content that does not fit'], [/^cursor$/, () => 'changes the mouse pointer'], [/^z-index$/, () => 'sets what it sits in front of'],
];
const listAnd = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
export function cssSteps(src, tree, base = 0) {
  const T = n => src.slice(n.from, n.to), at = n => ({ from: n.from + base, to: n.to + base });
  const media = q => { const w = /max-width:\s*([\d.]+\w+)/.exec(q), m = /min-width:\s*([\d.]+\w+)/.exec(q); if (/prefers-color-scheme:\s*dark/.test(q)) return 'When the visitor uses dark mode'; if (/prefers-reduced-motion/.test(q)) return 'When the visitor prefers less motion'; if (/print/.test(q)) return 'When the page is printed'; return w && m ? `On screens between ${C(m[1])} and ${C(w[1])} wide` : w ? `On screens up to ${C(w[1])} wide` : m ? `On screens at least ${C(m[1])} wide` : `When ${C(q)} applies`; };
  const walk = n => kids(n).flatMap(r => {
    if (r.name === 'RuleSet') {
      const b = kid(r, 'Block'), sel = src.slice(r.from, b ? b.from : r.to), what = [], vars = [];
      for (const d of kids(b)) if (d.name === 'Declaration') {
        const p = T(d.firstChild), v = src.slice(d.firstChild.to, d.to).replace(/^\s*:\s*|\s*(!important)?\s*;?\s*$/g, '');
        if (p.startsWith('--')) { vars.push(p); continue; }
        const hit = PROP.find(([re]) => re.test(p)), t = hit ? hit[1](v) : null; if (t && !what.includes(t)) what.push(t); else if (!hit && !what.includes('sets ' + C(p))) what.push('sets ' + C(p));
      }
      const nested = walk(b).filter(s => s.nested !== 0), state = /:hover/.test(sel) ? ' when the mouse is over it' : /:focus/.test(sel) ? ' when it is selected with the keyboard' : /::(before|after)/.test(sel) ? ' (an extra decorative piece)' : '';
      const t = vars.length && !what.length ? `Defines reusable values: ${some(vars, 6)}.` : `${C(sel)}${state}: ${what.length ? listAnd(what.slice(0, 5)) : 'no visible change'}${what.length > 5 ? ', and more' : ''}${vars.length ? `; also defines ${some(vars)}` : ''}.`;
      return [{ k: 'say', text: t, body: nested.length ? nested : null, ...at(r) }];
    }
    if (r.name === 'MediaStatement' || r.name === 'SupportsStatement' || (r.name === 'AtRule' && kid(r, 'Block'))) { const b = kid(r, 'Block'), q = src.slice(r.from, b.from).replace(/^@[\w-]+/, '').trim(); return [{ k: 'say', text: (r.name === 'MediaStatement' ? media(q) : r.name === 'SupportsStatement' ? `If the browser supports ${C(q)}` : `Inside ${C(src.slice(r.from, b.from))}`) + ':', body: walk(b), ...at(r) }]; }
    if (r.name === 'KeyframesStatement') return [{ k: 'say', text: `Defines an animation called ${C(T(kid(r, 'KeyframeName') || r))}.`, ...at(r) }];
    if (r.name === 'ImportStatement') return [{ k: 'say', text: `Pulls in another stylesheet: ${C(T(r).replace(/^@import\s*|;$/g, ''))}.`, ...at(r) }];
    if (/^At|FontFace/.test(r.name)) return [{ k: 'say', text: `Declares ${C(T(r).slice(0, 60))}.`, ...at(r) }];
    return [];
  });
  return walk(tree.topNode);
}
export function extractCss(P, f) {
  f.tree = cssParser.parse(f.src); f.notes = [];
  f.tree.iterate({ enter(n) { if (n.name === 'Comment') f.notes.push({ from: n.from, to: n.to }); } });
  const fn = addFn(P, f, { name: f.path.split('/').pop(), kind: 'stylesheet', from: 0, to: f.src.length, head: 0, ir: cssSteps(f.src, f.tree), doc: null, docNode: -1, docFrom: 'comment' });
  fn.qual = fn.name; f.script = fn; fn.pending = []; fn.stats = { rules: 0 };
  f.tree.iterate({ enter(n) { if (n.name === 'RuleSet') fn.stats.rules++; if (n.name === 'ImportStatement') { const m = /["']([^"']+)["']|url\(([^)"']+)/.exec(f.src.slice(n.from, n.to)); if (m) fn.pending.push({ url: m[1] || m[2], from: n.from, to: n.to, how: 'loads' }); } } });
}

/* ---------- HTML ---------- */
export function extractHtml(P, f) {
  const src = f.src, T = n => src.slice(n.from, n.to), tree = f.tree = htmlParser.parse(src);
  f.notes = []; const pending = [], steps = [], js = [], inlineEv = [], count = {}, heads = [], links = [], forms = [], media = {}; let title = '', desc = '', lang = '';
  tree.iterate({ enter(r) {
    if (r.name === 'Comment') f.notes.push({ from: r.from, to: r.to });
    if (r.name !== 'Element') return;
    const n = r.node, tag = n.firstChild, name = T(kid(tag, 'TagName') || tag).toLowerCase(), a = {}, aAt = {};
    for (const x of kids(tag)) if (x.name === 'Attribute') { const k = T(x.firstChild).toLowerCase(), v = kid(x, 'AttributeValue', 'UnquotedAttributeValue'); a[k] = v ? T(v).replace(/^["']|["']$/g, '') : ''; aAt[k] = v || x; }
    count[name] = (count[name] || 0) + 1;
    const inner = () => src.slice(tag.to, n.lastChild.name === 'CloseTag' ? n.lastChild.from : n.to), plain = s => s.replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&[a-z#0-9]+;/gi, ' ').replace(/\s+/g, ' ').trim();
    if (name === 'title') title ||= plain(inner()); if (name === 'html') lang = a.lang; if (name === 'meta' && a.name === 'description') desc = a.content;
    if (name === 'link' && /stylesheet/.test(a.rel || '')) { pending.push({ url: a.href, from: n.from, to: n.to, how: 'loads' }); steps.push(say(`Loads the stylesheet ${C(a.href)}.`, n)); }
    if (name === 'script' && a.src) { pending.push({ url: a.src, from: n.from, to: n.to, how: 'loads' }); steps.push(say(`Loads the script ${C(a.src)}.`, n)); }
    else if (name === 'script' && !/json|template|importmap/.test(a.type || '')) { const s = kid(n, 'ScriptText'); if (s && T(s).trim()) { js.push([s.from, s.to]); steps.push({ ...say('Runs its own JavaScript, written inside the page.', n), inlineJs: true }); } }
    if (name === 'style') { const s = kid(n, 'StyleText'); if (s) steps.push(say('Has its own styles, written inside the page:', n, cssSteps(T(s), cssParser.parse(T(s)), s.from))); }
    if (/^h[1-3]$/.test(name)) { const t = plain(inner()); if (t) heads.push([+name[1], t, n]); }
    if (name === 'a' && a.href) { links.push(a.href); pending.push({ url: a.href, from: n.from, to: n.to, how: 'link' }); }
    if (name === 'form') forms.push([a, n, [...src.slice(n.from, n.to).matchAll(/<(?:input|select|textarea)\b[^>]*?\bname=["']?([\w-]+)/gi)].map(m => m[1])]);
    if (name === 'iframe' && a.src) pending.push({ url: a.src, from: n.from, to: n.to, how: 'loads' });
    if (/^(img|video|audio|canvas|svg|table|button|input|select|textarea)$/.test(name)) media[name] = (media[name] || 0) + 1;
    for (const k in a) if (/^on[a-z]+$/.test(k)) for (const m of a[k].matchAll(/([A-Za-z_$][\w$]*)\s*\(/g)) inlineEv.push({ ev: k.slice(2), name: m[1], tag: name, from: aAt[k].from, to: aAt[k].to });
  } });
  const top = [];
  const body0 = { from: 0, to: 0 };
  if (title) top.push(say(`Is titled ${C(title)}.`, { from: Math.max(0, src.search(/<title/i)), to: Math.max(0, src.search(/<\/title/i)) }));
  top.push(...steps);
  const tree2 = []; for (const [lv, t, n] of heads) { const s = say(lv === 1 ? `Main heading: ${C(t)}` : `Section: ${C(t)}`, n); const host = lv === 3 && tree2.length ? tree2[tree2.length - 1] : null; host ? (host.body ||= []).push(s) : tree2.push(s); }
  top.push(...tree2);
  for (const [a, n, fields] of forms) top.push(say(`Has a form${fields.length ? ` asking for ${some(fields, 6)}` : ''}${a.action ? `, sent to ${C(a.action)}` : ''}.`, n));
  for (const e of inlineEv) top.push(say(`When the ${e.tag} gets a ${C(e.ev)} event, runs ${C(e.name)}.`, e));
  const names = { img: 'image', video: 'video', audio: 'audio clip', canvas: 'drawing area', svg: 'vector drawing', table: 'table', button: 'button', input: 'input box', select: 'drop-down', textarea: 'text box' };
  const parts = Object.entries(media).map(([k, v]) => v + ' ' + names[k] + (v > 1 ? (/box$/.test(names[k]) ? 'es' : 's') : '')); if (parts.length) top.push(say(`Contains ${listAnd(parts)}.`, body0));
  const out = links.filter(h => /^https?:/.test(h)), inn = [...new Set(links.filter(h => !/^(https?:|mailto:|tel:|#|javascript:)/.test(h)))];
  if (inn.length) top.push(say(`Links to other pages or files here: ${some(inn, 6)}.`, body0)); if (out.length) top.push(say(`Links out to ${out.length} place${out.length > 1 ? 's' : ''} on the web.`, body0));
  const fn = addFn(P, f, { name: f.path.split('/').pop(), kind: 'page', from: 0, to: src.length, head: 0, ir: top, doc: desc ? parseDoc(desc) : null, docFrom: 'page description', docNode: -1 });
  fn.qual = fn.name; fn.pageTitle = title; f.script = fn; fn.pending = pending; fn.events = inlineEv;
  if (js.length) { // keep offsets: blank out everything that is not script
    let s = '', at = 0; for (const [a, b] of js) { s += src.slice(at, a).replace(/[^\n]/g, ' ') + src.slice(a, b); at = b; } s += src.slice(at).replace(/[^\n]/g, ' ');
    const g = { path: f.path, lang: 'js', src, lines: f.lines, top: bare(), imports: bare(), stars: [], types: bare(), assigns: bare(), host: f, id: f.id, span: [js[0][0], js[js.length - 1][1]] };
    g.tree = parseJs(s, 'x.js'); f.sub = g; extractJs(P, g);
  }
}

export function linkWeb(P, fn, add, ensure) {
  const byPath = P.pathMap, base = fn.file.path.split('/').slice(0, -1);
  const find = u => { if (!u || /^([a-z]+:|\/\/|#)/i.test(u)) return null; const a = u[0] === '/' ? [] : [...base]; for (const s of u.split(/[?#]/)[0].split('/')) s === '..' ? a.pop() : s && s !== '.' && a.push(s); const k = a.join('/'); return byPath.get(k) || byPath.get((k ? k + '/' : '') + 'index.html') || null; };
  for (const p of fn.pending || []) { const t = find(p.url); if (t && t !== fn.file) { const s = ensure(t); if (s) add(p, { fn: s }, p.how, { loop: false, cond: false }); } }
  const g = fn.file.sub; if (g?.script) add({ from: g.script.from, to: g.script.to }, { fn: g.script }, 'loads', { loop: false, cond: false });
  for (const e of fn.events || []) { const t = g?.top[e.name] || P.jsTop?.[e.name]?.[0]; if (t && !t.isClass) add(e, { fn: t }, 'ref', { loop: false, cond: false }); }
}
export { jsScript };

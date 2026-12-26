// Turns the step list of a function into plain English. No AI is involved, so
// everything said here can be traced to a line of the code.
import { stepsOf } from './lower.js';
import { lookup, KIND_FACT, VERBS } from './knowledge.js';
import { cleanComment, isComment, lineAt } from './common.js';

// Markers the page turns into code snippets and links: C = code, F = a function in this project.
export const C = (s, n = 70) => { s = String(s ?? '').replace(/[\u0001-\u0004]/g, '').replace(/\s+/g, ' ').trim(); return s ? '\u0001' + (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s) + '\u0002' : ''; };
export const F = fn => '\u0003' + fn.id + '\u0004';
const cap = s => s.replace(/^[a-z]/, c => c.toUpperCase());
const and = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
export const label = f => f.cls && f.kind === 'constructor' ? f.cls.name : f.cls && f.name === 'main' ? f.qual : f.name;
export const plain = (P, s) => s.replace(/\u0003(\d+)\u0004/g, (_, i) => '`' + label(P.fns[i]) + '`').replace(/\u0001/g, '`').replace(/\u0002/g, '`');

function notesOf(f) {
  if (f.host && !f.notes) f.notes = [];
  if (!f.notes) { f.notes = []; f.tree?.iterate({ enter(n) { if (isComment(n)) f.notes.push({ from: n.from, to: n.to }); } }); }
  return f.notes;
}

export function explain(P, fn) {
  if (fn.told) return fn.told;
  const f = fn.file, src = f.src, notes = notesOf(f), used = new Set();
  const kinds = new Map(), state = new Set(), raises = [], returns = [], libs = new Set();
  const line = p => lineAt(f, p);
  if (fn.kind === 'script') for (const g of P.fns) if (g.file === f && g !== fn) { let top = g.from; for (let i = notes.length - 1; i >= 0; i--) { const n = notes[i]; if (n.from >= g.from && n.to <= g.to) used.add(n); else if (n.to <= top && !/\n[ \t]*\n/.test(src.slice(n.to, top)) && !src.slice(n.to, top).trim()) { used.add(n); top = n.from; } } }

  const callOf = e => fn.callAt.get(e.from + ':' + e.to);
  const known = e => { const c = callOf(e); const ext = c ? c.ext : null; const cal = e.k === 'new' ? 'new ' + e.name : e.on ? e.callee : e.callee || ''; return (ext && lookup(fn.lang, ext)) || (c?.fn || c?.cls ? null : lookup(fn.lang, cal.replace(/->/g, '.')) || (e.on && lookup(fn.lang, '.' + e.name))); };
  const mark = (kind, e) => { if (KIND_FACT[kind]) kinds.set(kind, kinds.get(kind) || line(e.from)); };
  const inside = (from, to, except) => { const s = new Set(); for (const c of fn.calls) if (c.fn && c.at >= from && c.end <= to && !/^(link|loads)$/.test(c.how) && c !== except) s.add(c.how === 'ref' ? null : c.fn); s.delete(null); return [...s]; };

  // "reads the table `x.csv`": a verb phrase for a call
  const phrase = e => {
    if (e.k === 'stream') return e.out ? (/cerr/.test(e.target) ? (mark('print', e), 'prints an error message') : /cout|G4cout|clog/i.test(e.target) ? (mark('print', e), 'prints ' + (e.bits.filter(b => !/endl|^["'](\\\\.|\s)*["']$/.test(b)).slice(0, 3).map(b => C(b, 34)).join(', ') || 'a blank line')) : `writes ${e.bits.filter(b => !/endl|^["']\\?.{0,2}["']$/.test(b)).slice(0, 3).map(b => C(b, 30)).join(', ') || 'text'} to ${C(e.target)}`) : `reads ${and(e.bits.map(b => C(b, 30)))} from ${C(e.target)}`;
    if (e.k === 'pipe') return e.parts.map((p, i) => phrase(p)).join(', then ');
    if (e.k === 'cmd') return command(e);
    if (e.k === 'sub') return 'runs ' + C(e.text);
    const c = callOf(e), extra = inside(e.from, e.to, c).filter(x => x !== c?.fn);
    const tail = extra.length ? `, using ${and(extra.slice(0, 3).map(F))}` : '';
    if (c?.how === 'create' && c.cls) return (c.fn ? `creates a ${F(c.fn)}` : `creates a ${C(c.cls.name)}`) + tail;
    const given = (e.args || []).map(a => (a.kw ? a.kw + '=' : '') + a.text).join(', ');
    if (c?.fn) return `runs ${F(c.fn)}` + (given && given.length < 90 ? ' with ' + C(given, 60) : '') + (c.fn === fn ? ' again (it calls itself)' : '') + (extra.length && given.length >= 90 ? tail : '');
    const k = known(e);
    if (k) {
      let s = k.say; const a0 = e.args?.find(a => !a.kw), mode = /(^|\.)open$/.test(e.callee) && fn.lang === 'py' ? e.args[1]?.text || e.args.find(a => a.kw === 'mode')?.text || '' : null;
      let kind = k.kind; if (mode !== null && k.kind === 'file') { kind = /[wax]/.test(mode) ? 'write' : 'read'; if (/[wax]/.test(mode)) s = 'opens the file $0 for writing'; }
      mark(kind, e);
      if (kind === 'print' && a0 && a0.k !== 'name' && s === 'prints a message') return 'prints ' + C(a0.text, 60) + tail;
      s = s.replace(/\$0/g, a0 && !/^(lambda)$/.test(a0.k) ? C(a0.text, 40) : 'it').replace(/\$on/g, e.on ? (e.on.length > 40 ? 'it' : C(e.on, 40)) : 'it').replace(/ (the \w+(?: \w+)?|a new) it\b/, (m, a) => ' ' + a.replace('the', 'a'));
      return s + tail;
    }
    if (e.k === 'new') return `creates a ${C(e.name)}` + tail;
    if (e.on && !/^(self|this|super\(\)|cls)$/.test(e.on)) return `calls ${C(e.name)} on ${C(e.on, 40)}` + tail;
    return `calls ${C(e.callee)}` + (c?.ext || !c ? '' : '') + tail;
  };
  const command = e => {
    if (!e.words.length) return e.redirs?.length ? `empties or creates ${C(e.redirs[0].target)}` : 'does nothing';
    const c = callOf(e), run = fn.calls.find(x => x.how === 'runs' && x.at >= e.from && x.at <= e.to), w0 = e.words[0], a = e.words.slice(1).find(w => !/^-/.test(w));
    const out = (e.redirs || []).filter(r => />/.test(r.v) && r.target && r.target !== '/dev/null').map(r => `, saving the output to ${C(r.target)}`).join('');
    if (out) mark('write', e);
    if (c?.fn) return `runs ${F(c.fn)}${e.words.length > 1 ? ' with ' + C(e.words.slice(1).join(' '), 50) : ''}${out}`;
    if (run) { mark('process', e); return `starts ${F(run.fn)}${/^(root|matlab|python3?|java|node|bash|sh|octave)$/.test(w0) ? ' with ' + C(w0) : ''}${out}`; }
    const k = lookup('sh', w0);
    if (k) { mark(k.kind, e); if (/^(echo|printf)$/.test(w0)) return `prints ${C(e.words.slice(1).join(' ').replace(/^-\w+\s+/, ''), 60)}${out}`; return k.say.replace(/\$0/, a ? C(a) : 'it') + (/\$0/.test(k.say) || !a ? '' : ': ' + C(e.words.join(' '), 60)) + out; }
    mark('process', e); return `runs the command ${C(e.words.join(' '), 60)}${out}`;
  };

  // a condition in words
  const TEST = { '-f': 'the file $ exists', '-e': '$ exists', '-d': 'the folder $ exists', '-s': 'the file $ is not empty', '-z': '$ is empty', '-n': '$ is not empty', '-x': '$ can be run', '-r': '$ can be read', '-w': '$ can be written', '-L': '$ is a link' };
  const NOTTEST = { '-f': 'the file $ does not exist', '-e': '$ does not exist', '-d': 'the folder $ does not exist', '-s': 'the file $ is missing or empty', '-z': '$ is not empty', '-n': '$ is empty', '-x': '$ cannot be run' };
  const OPS = { '==': 'equals', '===': 'equals', '!=': 'is not', '!==': 'is not', '<': 'is less than', '>': 'is more than', '<=': 'is at most', '>=': 'is at least', in: 'is in', 'not in': 'is not in', is: 'is', 'is not': 'is not', instanceof: 'is a' };
  const SHOP = { '-eq': 'equals', '-ne': 'is not', '-lt': 'is less than', '-gt': 'is more than', '-le': 'is at most', '-ge': 'is at least', '=': 'equals', '==': 'equals', '!=': 'is not', '=~': 'matches' };
  const cond = (e, d = 0) => {
    if (!e) return 'the check passes';
    const calls = d ? [] : inside(e.from, e.to), via = s => s;
    if (e.k === 'prev') return e.text;
    if (e.k === 'cmd' && e.words[0] === 'command' && e.words[1] === '-v') return `the program ${C(e.words[2])} is installed`;
    if (e.k === 'not' && /^(cmd|pipe)$/.test(e.a?.k)) { const w = e.a.words || [], t = w.length === 4 && /^\[/.test(w[0]) && NOTTEST[w[1]]; return w[0] === 'command' ? `the program ${C(w[2])} is not installed` : t ? t.replace('$', C(w[2])) : /^\[/.test(w[0] || '') ? `it is not the case that ${cond(e.a, d + 1)}` : `this fails: ${phrase(e.a)}`; }
    if (e.k === 'cmd' && /^\[\[?$/.test(e.words[0])) {
      let w = e.words.slice(1).filter(x => !/^\]\]?$/.test(x)), neg = w[0] === '!'; if (neg) w = w.slice(1);
      if (!w.some(x => /^(&&|\|\||-a|-o)$/.test(x))) { const t = (neg ? NOTTEST : TEST)[w[0]]; if (t && w.length === 2) return t.replace('$', C(w[1])); if (w.length === 3 && SHOP[w[1]]) return `${C(w[0])} ${neg ? 'does not satisfy: ' : ''}${SHOP[w[1]]} ${C(w[2])}`; }
      return C(w.join(' '));
    }
    if (e.k === 'cmd' || e.k === 'pipe') return e.words?.[0]?.startsWith('((') ? C(e.words[0].slice(2, -2)) : `this works: ${phrase(e)}`;
    if (e.k === 'not') { const a = e.a; const p = a?.k === 'call' && known(a); if (a?.k === 'call') { const cc = callOf(a); if (cc?.fn) return `${F(cc.fn)} says no`; if (p && /^checks (whether|that) /.test(p.say)) return neg(phrase(a)); return `${C(a.text)} is false`; } return a?.k === 'name' ? `${C(a.text)} is empty, zero or missing` : `it is not the case that ${cond(a, d + 1)}`; }
    if (e.k === 'logic' && d < 3) { const a = cond(e.a, d + 1), b = cond(e.b, d + 1); if (a.length + b.length < 190) return via(`${a}${e.op === 'and' ? ' and ' : ' or '}${b}`); return C(e.text, 110); }
    if (e.k === 'cmp') {
      if (e.a?.k === 'cmp') return C(e.text, 90);
      if (e.b.k === 'null') return /not|!/.test(e.op) ? `${C(e.a.text)} has a value` : `${C(e.a.text)} has no value`;
      if (e.b.k === 'num' && e.a.k === 'call' && /^(len|size|numel|length)$/.test(e.a.name) ) { const w = e.a.on && !e.a.args.length ? e.a.on : e.a.args[0]?.text; if (e.b.text === '0' && /^(==|===)$/.test(e.op)) return `${C(w)} is empty`; if (e.b.text === '0' && /^(>|!=)$/.test(e.op)) return `${C(w)} is not empty`; return `the number of items in ${C(w)} ${OPS[e.op]} ${C(e.b.text)}`; }
      return `${C(e.a.text, 60)} ${OPS[e.op] || e.op} ${C(e.b.text, 60)}`;
    }
    if (e.k === 'call') { const c = callOf(e), k = known(e); if (c?.fn) return `${F(c.fn)} says yes`; if (k && /^checks (whether|that) /.test(k.say)) return phrase(e).replace(/^checks (whether|that) /, ''); if (/^isinstance$/.test(e.callee)) return `${C(e.args[0]?.text)} is a ${C(e.args[1]?.text)}`; return `${C(e.text)} is true`; }
    if (e.k === 'name') return `${C(e.text)} is set or true`;
    if (e.k === 'bool') return /true/i.test(e.text) ? 'always' : 'never';
    return C(e.text, 110) + (calls.length ? ` (uses ${and(calls.map(F))})` : '');
  };
  const neg = s => s.replace(/^checks (whether|that) /, '').replace(/ exists$/, ' does not exist').replace(/ is empty$/, ' is not empty').replace(/ opened properly$/, ' did not open properly').replace(/ contains /, ' does not contain ').replace(/^there is more/, 'there is no more');

  // what a value is, after "Sets x to …"
  const value = e => {
    if (e.k === 'list') return e.empty ? (/^\{/.test(e.text) && fn.lang !== 'cpp' && fn.lang !== 'm' ? 'an empty dictionary' : 'an empty list') : e.items > 3 ? `a list of ${e.items} items` : C(e.text);
    if (e.k === 'dict') return e.empty ? 'an empty dictionary' : e.text.length < 60 ? C(e.text) : 'a set of named values';
    if (e.k === 'null') return 'nothing yet'; if (e.k === 'lambda') return 'a small function'; if (e.k === 'words') return C(e.text);
    return C(e.text);
  };
  const isCall = e => e && /^(call|new|cmd|pipe|sub|stream)$/.test(e.k);
  const assignText = (s, v) => {
    const t = and(s.targets.slice(0, 5).map(x => C(x, 40))) + (s.targets.length > 5 ? ' and more' : '');
    if (!v) return `Prepares ${t}.`;
    if (s.op && !/^(=|:=)$/.test(s.op)) { const w = { '+=': isCall(v) || v.k !== 'num' ? `Adds ${C(v.text)} to ${t}` : `Increases ${t} by ${C(v.text)}`, '-=': `Reduces ${t} by ${C(v.text)}`, '*=': `Multiplies ${t} by ${C(v.text)}`, '/=': `Divides ${t} by ${C(v.text)}`, '&=': `Narrows ${t} down with ${C(v.text)}`, '|=': `Combines ${t} with ${C(v.text)}` }[s.op]; const u = inside(v.from, v.to); return (w || `Updates ${t} with ${C(v.text)}`) + (u.length ? `, using ${and(u.map(F))}` : '') + '.'; }
    if (v.k === 'comp') return `Builds ${v.dict ? 'a dictionary' : 'a list'}, ${t}: ${C(v.item)} for each ${C(v.each)} in ${C(v.over.text, 50)}${v.when ? `, only when ${cond(v.when, 1)}` : ''}.` + uses(v);
    if (v.k === 'cond') return `Sets ${t} to ${value(v.a)} if ${cond(v.cond, 1)}, otherwise to ${value(v.b)}.` + uses(v);
    if (v.k === 'sub') return `Runs ${v.inner?.[0] ? C(v.text) : 'a command'} and keeps the output as ${t}.`;
    if (isCall(v)) { const p = phrase(v); return `${cap(p)}${/^creates|^makes|^opens|^prepares|^starts/.test(p) ? `, called ${t}` : ` and keeps the result as ${t}`}.`; }
    if (v.k === 'math' || v.k === 'cmp' || v.k === 'logic' || v.k === 'not' || v.k === 'other') return `Works out ${t} as ${C(v.text, 90)}.` + uses(v);
    if (v.k === 'assign') return `Sets ${t} with ${C(v.text)}.`;
    return `Sets ${t} to ${value(v)}.` + uses(v);
  };
  const uses = v => { const u = inside(v.from, v.to); return u.length ? ` Uses ${and(u.slice(0, 4).map(F))}.` : ''; };
  const SIMPLE = /^(num|str|bool|null|name)$/;
  const simple = s => s.k === 'set' && s.op === '=' && s.value && (SIMPLE.test(s.value.k) || ((s.value.k === 'list' || s.value.k === 'dict') && s.value.empty)) && !inside(s.from, s.to).length;

  const track = s => { if (s.k === 'set' || s.k === 'bump') for (const t of s.targets || [s.target]) { const m = /^(?:self|this|cls)(?:\.|->)([\w$]+)/.exec(t.replace(/\s/g, '')); if (m) state.add(m[1]); else if (fn.cls && fn.lang !== 'py' && /^\w+$/.test(t) && fn.cls.attrs[t] !== undefined && !fn.locals.has(t)) state.add(t); else if (fn.kind !== 'script' && fn.lang === 'cpp' && /^m_\w+$/.test(t)) state.add(t); } };
  const note = (from, to) => { // the author's own comment that belongs to a step
    const out = []; for (const n of notes) { if (n.from >= to) break; if (n.from < from || used.has(n)) continue; used.add(n); const t = cleanComment(src.slice(n.from, n.to)); if (/[A-Za-z]{2,}/.test(t) && !/^(noqa|type:|pylint|eslint|%%|=+|-+$)/.test(t)) out.push(t.replace(/\s+/g, ' ')); } return out.join(' '); };

  const walk = (list, start, depth = 0) => {
    const out = []; let at = start;
    for (let i = 0; i < list.length; i++) {
      const s = list[i]; track(s);
      const lead = note(at, s.from), step = { line: line(s.from), end: line(Math.max(s.from, s.to - 1)), text: '', kids: null, note: lead };
      const trail = () => { const nl = src.indexOf('\n', s.to), t = note(s.to, nl < 0 ? src.length : nl); if (t) step.note = (step.note ? step.note + ' ' : '') + t; };
      const inner = (b, from) => walk(b, from, depth + 1);
      const v = s.value;
      if (simple(s) && simple(list[i + 1] || {})) { // merge a run of plain settings
        const run = [s]; while (simple(list[i + 1] || {})) { const n = list[i + 1]; if (note.peek?.(n)) break; const between = src.slice(run[run.length - 1].to, n.from); if (/\n\s*\n/.test(between) || /\n\s*(#|\/\/|%|\/\*)/.test(between)) break; run.push(n); track(n); i++; }
        if (run.length > 1) { const L = run[run.length - 1]; step.end = line(L.to - 1); step.text = `Sets starting values: ${run.slice(0, 6).map(r => C(src.slice(r.from, r.to).replace(/[;,]\s*$/, ''), 50)).join(', ')}${run.length > 6 ? ` and ${run.length - 6} more` : ''}.`; at = L.to; const nl = src.indexOf('\n', L.to), t = note(s.from, nl < 0 ? src.length : nl); if (t && t.length < 200) step.note = step.note ? step.note + ' ' + t : t; out.push(step); continue; }
      }
      switch (s.k) {
        case 'set': step.text = assignText(s, v); if (s.export) step.text = step.text.replace(/\.$/, ', for other programs to use too.'); break;
        case 'declare': if (s.object && s.value && callOf(s.value)?.cls) step.text = `${cap(phrase(s.value))}, called ${C(s.name)}.`; else if (list[i + 1]?.k === 'declare' && !s.object) { const g = [s]; while (list[i + 1]?.k === 'declare' && g.length < 12) g.push(list[++i]); step.text = `Makes room for ${and(g.slice(0, 6).map(x => C(x.name)))}${g.length > 6 ? ` and ${g.length - 6} more` : ''}.`; at = g[g.length - 1].to; } else step.text = `Makes room for ${C(s.name)}${s.type ? `, a ${C(s.type)}` : ''}.`; break;
        case 'bump': step.text = `${s.up ? 'Adds one to' : 'Takes one from'} ${C(s.target)}.`; break;
        case 'do': {
          if (!v) continue;
          if (isCall(v)) step.text = cap(phrase(v)) + (s.background ? ', in the background' : '') + '.';
          else if (v.k === 'comp' || v.k === 'lambda') step.text = 'Runs ' + C(v.text) + '.';
          else if (v.k === 'logic') step.text = `If ${cond(v.a)}, then ${isCall(v.b) ? phrase(v.b) : 'does ' + C(v.b.text)}.`;
          else if (v.k === 'cond') step.text = `If ${cond(v.cond)}, ${isCall(v.a) ? phrase(v.a) : 'uses ' + C(v.a.text)}; otherwise ${isCall(v.b) ? phrase(v.b) : 'uses ' + C(v.b.text)}.`;
          else if (fn.lang === 'm') step.text = `Works out ${C(v.text)} and shows it.`;
          else { const u = inside(v.from, v.to); step.text = `Evaluates ${C(v.text, 80)}` + (u.length ? `, which uses ${and(u.map(F))}` : '') + '.'; }
          if (/^exits?|ends the program/.test(step.text)) raises.push('');
          break;
        }
        case 'if': {
          if (s.main) { step.text = 'When this file is run directly:'; step.kids = inner(s.then, s.cond.to); break; }
          const guard = s.then.length === 1 && !s.else && /^(return|raise|next|break|exit)$/.test(s.then[0].k);
          if (guard) { const g = s.then[0]; note(s.from, g.from); const w = one(g); step.text = `If ${cond(s.cond)}, ${w.charAt(0).toLowerCase() + w.slice(1)}`; break; }
          step.text = `If ${cond(s.cond)}:`; step.end = line(Math.max(s.from, (s.then[s.then.length - 1]?.to ?? s.from + 1) - 1)); step.kids = inner(s.then, s.cond?.to || s.from);
          if (!step.kids.length) step.kids = [{ line: step.line, end: step.line, text: 'Does nothing.' }];
          out.push(step); at = s.to;
          let e = s.else;
          while (e) {
            if (e.length === 1 && e[0].k === 'if' && !e[0].main) { const g = e[0], n = note(g.from, g.cond?.from || g.from); out.push({ line: line(g.from), end: line(Math.max(g.from, (g.then[g.then.length - 1]?.to ?? g.from + 1) - 1)), text: `Otherwise, if ${cond(g.cond)}:`, kids: inner(g.then, g.cond?.to || g.from), note: n, alt: true }); e = g.else; }
            else { if (e.length) out.push({ line: line(e[0].from), end: line(e[e.length - 1].to - 1), text: 'Otherwise:', kids: inner(e, e[0].from), alt: true }); e = null; }
          }
          continue;
        }
        case 'each': {
          const o = s.over, ov = o?.k === 'call' ? (/^range$/.test(o.callee) ? null : o) : o; let h;
          if (!ov && o) { const a = o.args.map(x => x.text); h = `Counts ${C(s.vars)} ${a.length > 1 ? `from ${C(a[0])} up to (not including) ${C(a[1])}${a[2] ? ` in steps of ${C(a[2])}` : ''}` : `from 0 up to (not including) ${C(a[0])}`} and each time:`; }
          else if (o?.k === 'call' && o.callee === 'enumerate') h = `Goes through ${C(o.args[0]?.text)} one by one, keeping count (${C(s.vars)}):`;
          else if (o?.k === 'call' && o.callee === 'zip') h = `Goes through ${and(o.args.map(x => C(x.text)))} side by side (${C(s.vars)}):`;
          else if (o && callOf(o)?.fn) h = `For each ${C(s.vars)} that ${F(callOf(o).fn)} gives back:`;
          else if (fn.lang === 'm' && /^[^:]+:[^:]+(:[^:]+)?$/.test(o?.text || '')) { const r = o.text.split(':'); h = `Counts ${C(s.vars)} from ${C(r[0])} to ${C(r[r.length - 1])}${r.length > 2 ? ` in steps of ${C(r[1])}` : ''} and each time:`; }
          else h = `For each ${C(s.vars)} ${s.keys ? 'key in' : 'in'} ${o?.plain ? o.text : C(o?.text)}:`;
          step.text = h + (s.parallel ? ' (in parallel)' : ''); step.kids = inner(s.body, o?.to > s.from ? o.to : s.from); break;
        }
        case 'count': { const m = /^\s*(?:[\w:]+\s+)?(\w+)\s*=\s*([^;]+);\s*\1\s*(<=?|>=?|!=)\s*([^;]+);\s*(.*)$/.exec(s.head); step.text = m ? `Counts ${C(m[1])} from ${C(m[2])} ${/</.test(m[3]) || m[3] === '!=' ? 'up' : 'down'} to ${m[3].length === 1 || m[3] === '!=' ? '(not including) ' : ''}${C(m[4])}${/\+=|-=/.test(m[5]) ? `, in steps of ${C(m[5].split(/[+-]=/)[1])}` : ''} and each time:` : /^\s*;\s*;\s*$/.test(s.head) ? 'Repeats until told to stop:' : `Repeats (${C(s.head)}):`; step.kids = inner(s.body, s.from); break; }
        case 'while': { const always = s.cond?.k === 'bool' && /true/i.test(s.cond.text) || /^(1|:|true)$/.test(s.cond?.text || ''); const rd = s.cond?.k === 'cmd' && s.cond.words[0] === 'read'; step.text = always ? 'Repeats until told to stop:' : rd ? `Reads the input line by line, as ${C(s.cond.words.filter(w => !/^(read|-\w+)$/.test(w)).join(' ') || 'REPLY')}, and for each line:` : s.after ? `Does this at least once, and repeats while ${cond(s.cond)}:` : `${s.until ? 'Keeps going until' : 'Keeps going while'} ${cond(s.cond)}:`; step.kids = inner(s.body, s.cond?.to > s.from && !s.after ? s.cond.to : s.from); break; }
        case 'with': { const w = s.items.map(x => { const p = x.value && isCall(x.value) ? phrase(x.value) : x.value ? 'uses ' + C(x.value.text) : ''; return p + (x.as ? ` as ${C(x.as)}` : ''); }); step.text = `${cap(and(w))}, and cleans up afterwards:`; step.kids = inner(s.body, s.items[0]?.value?.to || s.from); break; }
        case 'try': {
          step.text = 'Tries this, in case something goes wrong:'; step.kids = inner(s.body, s.from); out.push(step);
          for (const c of s.catches) out.push({ line: line(c.from), end: line(c.from), text: `If ${c.what && !/^(Exception|\.\.\.|e|BaseException)$/.test(c.what) ? 'there is a ' + C(c.what) + ' error' : 'it fails'}${c.body.length ? ':' : ', carries on without stopping.'}`, kids: c.body.length ? inner(c.body, c.from) : null, alt: true });
          if (s.ok?.length) out.push({ line: line(s.ok[0].from), end: line(s.ok[0].from), text: 'If nothing went wrong:', kids: inner(s.ok, s.ok[0].from), alt: true });
          if (s.fin?.length) out.push({ line: line(s.fin[0].from), end: line(s.fin[0].from), text: 'Either way, at the end:', kids: inner(s.fin, s.fin[0].from), alt: true });
          at = s.to; continue;
        }
        case 'switch': step.text = `Chooses what to do based on ${C(s.on)}:`; step.kids = s.cases.map(c => ({ line: line(c.from), end: line(c.from), text: `${c.isDefault && /^(default|otherwise|\*|_|)$/.test(c.label.trim()) ? 'For anything else' : `If it is ${C(c.label)}`}:`, kids: inner(c.body, c.from) })); break;
        case 'block': if (s.flat || !s.label) { out.push(...walk(s.body, s.from, depth)); at = s.to; continue; } step.text = s.label + ':'; step.kids = inner(s.body, s.from); break;
        case 'say': step.text = s.text; if (s.body?.length) step.kids = inner(s.body, s.from); break;
        case 'def': { const d = fn.inner[s.name] || fn.file.top[s.name]; if (fn.kind === 'script') continue; step.text = s.isClass ? `Defines a class, ${C(s.name)}, for use here.` : `Defines a helper, ${d && !d.isClass ? F(d) : C(s.name)}, to use later.`; break; }
        default: step.text = one(s);
      }
      if (s.piped?.length) step.note = [step.note, 'Fed by: ' + s.piped.map(p => p.text).join(' | ')].filter(Boolean).join(' ');
      trail(); at = Math.max(at, s.to); if (step.text) out.push(step);
    }
    return out;
  };
  const one = s => { // steps that are always a single sentence
    const v = s.value;
    switch (s.k) {
      case 'return': { if (!v) return 'Stops here.'; returns.push(v); if (v.k === 'comp') return `Returns a list: ${C(v.item)} for each ${C(v.each)} in ${C(v.over.text, 50)}${v.when ? `, only when ${cond(v.when, 1)}` : ''}.` + uses(v); if (v.parts) return `Returns ${and(v.parts.slice(0, 6).map(p => C(p, 36)))}${v.parts.length > 6 ? ' and more' : ''}.` + uses(v); if (isCall(v)) { const c = callOf(v), k = known(v); return c?.fn || k ? `${cap(phrase(v))} and returns the result.` : `Returns the result of ${C(v.text)}.` + uses(v); } if (v.k === 'cond') return `Returns ${value(v.a)} if ${cond(v.cond, 1)}, otherwise ${value(v.b)}.`; if (v.k === 'null') return 'Returns nothing.'; if (fn.lang === 'sh') return v.text === '0' ? 'Stops here and reports success.' : `Stops here and reports the code ${C(v.text)}.`; if (/^JSX/.test(v.text) || /^\(?\s*</.test(v.text)) return 'Returns what should appear on the page.' + uses(v); return `Returns ${v.k === 'name' || v.k === 'math' ? C(v.text, 90) : value(v)}.` + uses(v); }
      case 'exit': mark('exit', s); return `Ends the script${v ? (v.text === '0' ? ', reporting success' : ` with the code ${C(v.text)}`) : ''}.`;
      case 'raise': { const t = v ? v.k === 'call' || v.k === 'new' ? v.name : v.text : ''; if (v) raises.push(t); const msg = v?.args?.[0]?.text; return v ? `Stops with an error${t ? ` (${C(t)})` : ''}${msg ? `: ${C(msg, 80)}` : ''}.` : 'Passes the error on.'; }
      case 'yield': return `Hands back ${v ? C(v.text) : 'control'}, then carries on from here next time.`;
      case 'assert': return `Checks that ${cond(s.cond)}, and stops with an error if not.`;
      case 'break': return 'Leaves the loop.'; case 'next': return 'Skips to the next one.';
      case 'delete': return s.free ? `Frees the memory used by ${C(s.text)}.` : `Deletes ${C(s.text)}.`;
      case 'raw': return `Runs ${C(s.text)}.`;
      default: return '';
    }
  };

  const ir = stepsOf(fn), first = fn.ir ? 0 : fn.body.from;
  const steps = walk(ir, fn.kind === 'script' || fn.ir ? (ir[0]?.from ?? 0) : first);
  for (const c of fn.calls) if (c.ext && !/^[.]|^new /.test(c.ext) && /[./]/.test(c.ext) && fn.lang !== 'sh') { const l = c.ext.replace(/^@/, '').split(/[./]/)[0]; if (fn.lang === 'py' || fn.lang === 'js') { const imp = Object.values(fn.file.imports).some(i => i.mod.replace(/^@/, '').split(/[./]/)[0] === l); if (imp) libs.add(l); } }

  /* ---------- purpose ---------- */
  const words = fn.name.replace(/\.\w+$/, '').replace(/^_+|_+$/g, '').replace(/([a-z]{2})([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').split(/[_\s\-.]+/).filter(Boolean);
  const low = words.map(w => /^[A-Z][a-z]+$/.test(w) ? w.toLowerCase() : w);
  const guess = () => {
    const w = low[0] || '', rest = low.slice(1).join(' '), owner = fn.cls ? C(fn.cls.name) : '';
    if (fn.kind === 'constructor') return `Sets up a new ${owner}${fn.cls?.doc ? ': ' + firstSentence(fn.cls.doc).replace(/\.$/, '') : ''}.`;
    if (fn.kind === 'destructor') return `Cleans up when a ${owner} is no longer needed.`;
    if (fn.kind === 'page') return `The web page ${fn.pageTitle ? C(fn.pageTitle) : C(fn.name)}.`;
    if (fn.kind === 'stylesheet') return `Controls how pages look: ${fn.stats.rules} style rule${fn.stats.rules === 1 ? '' : 's'}.`;
    if (fn.kind === 'script') return fn.file.host ? 'The code that runs when this page loads.' : `The code that runs when ${C(fn.name)} is ${fn.lang === 'js' ? 'loaded' : 'run'}.`;
    if (fn.name === 'main') return 'The starting point of the program.';
    if (/^(is|has|can|should)$/.test(w) && rest) return `Checks ${w === 'is' ? 'whether it is' : w === 'has' ? 'whether it has' : w === 'can' ? 'whether it can' : 'whether it should'} ${rest}.`;
    if (w === 'on' && rest) return `Responds to this event: ${rest}.`;
    if (w === 'handle' && rest) return `Handles ${rest}.`;
    if (/^(to|as)$/.test(w) && rest) return `Converts to ${rest}.`; if (w === 'from' && rest) return `Creates it from ${rest}.`;
    if (/^__\w+__$/.test(fn.name)) return ({ __repr__: 'Gives a text description of the object.', __str__: 'Gives the object as text.', __len__: 'Says how many items the object holds.', __getitem__: 'Gets one item from the object.', __call__: 'Lets the object be used like a function.', __enter__: 'Runs at the start of a with block.', __exit__: 'Runs at the end of a with block.', __iter__: 'Lets the object be looped over.' })[fn.name] || `A special Python method, ${C(fn.name)}.`;
    if (VERBS[w]) return `${VERBS[w]} ${rest || (fn.cls ? `something (part of ${owner})` : 'something')}.`;
    return low.length > 1 ? `Deals with “${low.join(' ')}”.` : `There is no description of ${C(fn.name)} in the code, and its name alone does not say much. The steps below show what it does.`;
  };
  const firstSentence = s => { const p = s.split(/\n\s*\n/)[0].replace(/\s+/g, ' ').trim(), m = /^.{12,}?[.!?](?=\s+[A-Z(]|$)/.exec(p); return m ? m[0] : p.length > 260 ? p.slice(0, 257) + '…' : p; };
  let purpose, from, more = '';
  if (fn.doc?.text) { purpose = firstSentence(fn.doc.text); more = fn.doc.text.replace(/\s+/g, ' ').trim().slice(purpose.length).trim(); from = fn.docFrom; if (!/[.!?…:]$/.test(purpose)) purpose += '.'; purpose = cap(purpose); }
  else { purpose = guess(); from = /^(constructor|destructor|script|page|stylesheet)$/.test(fn.kind) || fn.name === 'main' ? 'role' : 'name'; }

  /* ---------- in short ---------- */
  const calls = []; for (const c of fn.calls) if (c.fn && c.fn !== fn && !/^(ref|link|loads)$/.test(c.how) && !calls.includes(c.fn)) calls.push(c.fn);
  const short = [];
  if (fn.kind === 'function' || fn.kind === 'method' || fn.kind === 'constructor' || fn.kind === 'script') {
    if (calls.length) short.push(calls.length === 1 ? `It relies on ${F(calls[0])}.` : `It runs ${and(calls.slice(0, 5).map(F))}${calls.length > 5 ? ` and ${calls.length - 5} more` : ''}${calls.every(g => fn.calls.some(c => c.fn === g && !c.cond)) ? ', in that order' : ', depending on the case'}.`);
    const acts = [...kinds.keys()].filter(k => /^(read|write|plot|fit|net|process|gui|page|ml|geometry|random)$/.test(k)).map(k => KIND_FACT[k].charAt(0).toLowerCase() + KIND_FACT[k].slice(1)); if (acts.length) short.push(`It ${and(acts)}.`);
    const rv = returns.filter(v => v.k !== 'null'), none = returns.length > rv.length ? ', or nothing in some cases' : '';
    if (fn.doc?.returns) short.push(`It returns ${fn.doc.returns.replace(/\.$/, '').replace(/^[A-Z](?=[a-z])/, c => c.toLowerCase())}.`);
    else if (fn.lang === 'm' && fn.ret) short.push(`It gives back ${and(fn.ret.split(/[\s,]+/).filter(Boolean).map(x => C(x)))}.`);
    else if (rv.length && fn.kind !== 'script' && fn.lang !== 'sh') { const u = [...new Set(rv.map(v => v.text.replace(/\s+/g, ' ')))]; short.push(u.length === 1 ? `It returns ${C(u[0], 60)}${none}.` : `It returns one of ${u.length} results, depending on the case${none}.`); }
    else if (fn.kind !== 'script' && !fn.flags.virtual && fn.kind !== 'constructor') short.push(state.size ? 'It returns nothing; it changes the object instead.' : 'It returns nothing.');
  }

  /* ---------- facts ---------- */
  const facts = [...kinds].filter(([k]) => k !== 'wait').map(([k, l]) => ({ text: KIND_FACT[k], line: l }));
  if (state.size) facts.push({ text: `Changes the object’s own values: ${[...state].slice(0, 8).map(s => C(s)).join(', ')}${state.size > 8 ? ` and ${state.size - 8} more` : ''}` });
  const errs = [...new Set(raises.filter(Boolean))]; if (errs.length) facts.push({ text: `Can stop with an error: ${errs.map(s => C(s)).join(', ')}` });
  if (libs.size) facts.push({ text: `Uses the ${libs.size > 1 ? 'libraries' : 'library'} ${and([...libs].map(s => C(s)))}` });
  if (fn.flags.recursive) facts.push({ text: 'Calls itself' });
  if (fn.flags.async) facts.push({ text: 'Runs without blocking other work (async)' });
  if (fn.flags.property) facts.push({ text: 'Used like a value, not called with brackets (a property)' });
  if (fn.flags.override) facts.push({ text: fn.in.length ? 'Replaces a method of its parent class' : 'Replaces a method of its parent class, so the framework probably calls it' });
  if (fn.loose && !fn.flags.override) facts.push({ text: fn.isTest ? 'A test, so the test runner calls it' : 'Nothing in the loaded code calls it' });
  const inputs = fn.params.filter((p, i) => !(i === 0 && fn.self && p.name === fn.self)).map(p => ({ ...p, about: fn.doc?.params?.[p.name] || '' }));
  return fn.told = { purpose, from, more, short, steps, inputs, facts };
}

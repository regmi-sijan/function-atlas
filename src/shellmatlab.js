// Shell script and MATLAB readers. There is no ready-made grammar small enough to
// ship, so both are read by hand straight into the same step list the explainer uses.
import { bare, cleanComment, parseDoc, addFn, lineAt } from './common.js';

const X = (k, text, from, to, extra) => ({ k, text, from, to, ...extra });

/* ================= shell ================= */
function lexShell(s) {
  const out = [], notes = []; let i = 0; const n = s.length; const heredocs = [];
  const skipQuoted = q => { i++; while (i < n && s[i] !== q) { if (q === '"' && s[i] === '\\') i++; else if (q === '"' && s[i] === '$' && s[i + 1] === '(') { nested(); continue; } i++; } i++; };
  const nested = () => { // $( … ) or ${ … }
    const open = s[i + 1], close = open === '(' ? ')' : '}'; let d = 0; i++;
    while (i < n) { const c = s[i]; if (c === '\\') { i += 2; continue; } if (c === "'" && close === ')') { skipQuoted("'"); continue; } if (c === '"') { skipQuoted('"'); continue; } if (c === open) d++; else if (c === close && --d === 0) { i++; return; } i++; }
  };
  while (i < n) {
    const c = s[i];
    if (c === '\\' && s[i + 1] === '\n') { i += 2; continue; }
    if (c === ' ' || c === '\t') { i++; continue; }
    if (c === '\n') {
      out.push({ t: 'op', v: '\n', from: i, to: ++i });
      while (heredocs.length) { const tag = heredocs.shift(), re = new RegExp('^\\t*' + tag.replace(/\W/g, '\\$&') + '[ \\t]*$', 'm'), m = re.exec(s.slice(i)); i = m ? i + m.index + m[0].length : n; }
      continue;
    }
    if (c === '#') { const a = i; while (i < n && s[i] !== '\n') i++; notes.push({ from: a, to: i }); continue; }
    let m;
    if ((m = /^(\d?>>?&?\d?-?|&>>?|<<<|<<-?|<)/.exec(s.slice(i, i + 6))) && !/^\d$/.test(m[0])) {
      const from = i, v = m[0]; i += v.length; while (s[i] === ' ' || s[i] === '\t') i++;
      if (/&\d|&-/.test(v)) { out.push({ t: 'redir', v, target: '', from, to: i }); continue; }
      const a = i; while (i < n && !/[\s;|&()<>]/.test(s[i])) { if (/["']/.test(s[i])) skipQuoted(s[i]); else if (s[i] === '$' && /[({]/.test(s[i + 1])) nested(); else i++; }
      const target = s.slice(a, i); if (/^<<-?$/.test(v)) heredocs.push(target.replace(/["'\\]/g, ''));
      out.push({ t: 'redir', v, target, from, to: i }); continue;
    }
    if ((m = /^(;;&?|&&|\|\||[;|&()])/.exec(s.slice(i, i + 3)))) {
      if (m[0] === '(' && s[i + 1] === '(') { const a = i; let d = 0; do { if (s[i] === '(') d++; if (s[i] === ')') d--; i++; } while (d && i < n); out.push({ t: 'word', v: s.slice(a, i), from: a, to: i }); continue; }
      out.push({ t: 'op', v: m[0], from: i, to: i += m[0].length }); continue;
    }
    const a = i;
    while (i < n && !/[\s;|&()<>]/.test(s[i])) {
      if (s[i] === '\\') i += 2; else if (/["'`]/.test(s[i])) skipQuoted(s[i]); else if (s[i] === '$' && /[({]/.test(s[i + 1])) nested();
      else if (s[i] === '=' && s[i + 1] === '(') { i++; let d = 0; do { if (s[i] === '(') d++; if (s[i] === ')') d--; i++; } while (d && i < n); } else i++;
    }
    if (i === a) i++;
    out.push({ t: 'word', v: s.slice(a, i), from: a, to: i });
  }
  return { toks: out, notes };
}

export function extractShell(P, f) {
  const before = P.fns.length;
  const { toks, notes } = lexShell(f.src); let p = 0;
  f.notes = notes;
  const peek = () => toks[p], isW = v => peek()?.t === 'word' && peek().v === v, isOp = v => peek()?.t === 'op' && peek().v === v;
  const skipNl = () => { while (isOp('\n') || isOp(';')) p++; };
  const fns = [];
  const list = stops => { // statements until one of the closing words
    const out = [];
    for (;;) {
      skipNl(); const t = peek(); if (!t) break;
      if (t.t === 'word' && stops.includes(t.v)) break;
      if (t.t === 'op' && (stops.includes(t.v) || t.v === ')')) break;
      const at = p, st = andOr(stops); if (st) out.push(...st); if (p === at) p++;
    }
    return out;
  };
  const andOr = stops => {
    const first = pipeline(stops); if (!first) return null; const out = [first];
    let into = out;
    while (isOp('&&') || isOp('||')) {
      const op = toks[p++].v; while (isOp('\n')) p++; const nx = pipeline(stops); if (!nx) break;
      const c = { k: 'if', cond: X('prev', op === '&&' ? 'that worked' : 'that failed', nx.from, nx.from), then: [nx], else: null, from: nx.from, to: nx.to };
      into.push(c); if (op === '&&') into = c.then;
    }
    if (isOp('&')) { p++; out[0].background = true; }
    return out;
  };
  const cmdText = c => f.src.slice(c.from, c.to).replace(/\\\n\s*/g, ' ');
  const pipeline = stops => {
    if (isW('!')) { const a = toks[p++].from, s = pipeline(stops); return s?.value ? { ...s, from: a, value: X('not', f.src.slice(a, s.to), a, s.to, { a: s.value }) } : s; }
    const first = command(stops); if (!first) return null;
    if (!isOp('|')) return first;
    const parts = [first.value || first];
    while (isOp('|')) { p++; while (isOp('\n')) p++; const c = command(stops); if (c) parts.push(c.k === 'do' ? c.value : c); }
    const last = parts[parts.length - 1];
    if (parts.every(x => x.k === 'cmd')) return { k: 'do', value: X('pipe', '', first.from, last.to, { parts }), from: first.from, to: last.to };
    const blk = parts.find(x => x.k !== 'cmd'); return blk ? { ...blk, from: first.from, piped: parts.filter(x => x.k === 'cmd') } : first;
  };
  const eat = (...v) => { skipNl(); if (peek() && (peek().t === 'word' || peek().t === 'op') && v.includes(peek().v)) return toks[p++]; return null; };
  const joined = (s, rest) => { let e = s.value; for (const r of rest) { const b = joined(r.then[0], r.then.slice(1)); if (e && b) e = X('logic', '', e.from, b.to, { op: r.cond.text === 'that worked' ? 'and' : 'or', a: e, b }); } return e; };
  const condOf = stmts => {
    let i = stmts.length - 1; while (i > 0 && stmts[i].cond?.k === 'prev') i--;
    if (i < stmts.length - 1 && stmts[i]?.value) { const e = joined(stmts[i], stmts.slice(i + 1)); if (e?.k === 'logic') return { ...e, text: f.src.slice(e.from, e.to) }; }
    const v = stmts[stmts.length - 1]?.value; return v ? { ...v, first: stmts.length > 1 ? stmts : null } : X('other', '', 0, 0); };
  const command = stops => {
    const t = peek(); if (!t) return null; const from = t.from;
    const end = o => { while (peek()?.t === 'redir') { (o.redirs ||= []).push(toks[p++]); } return { ...o, from, to: toks[p - 1]?.to ?? from }; };
    if (t.t === 'op' && t.v === '(') { p++; const b = list([')']); eat(')'); return end({ k: 'block', label: 'In a separate sub-shell', body: b }); }
    if (t.t === 'redir') { p++; return end({ k: 'do', value: X('cmd', '', from, t.to, { words: [], redirs: [t] }) }); }
    if (t.t !== 'word') return null;
    if (t.v === 'if') {
      p++; const cond = condOf(list(['then'])); eat('then'); const then = list(['elif', 'else', 'fi']); const o = { k: 'if', cond, then, else: null };
      let cur = o; while (isW('elif')) { const a = toks[p++].from; const c2 = condOf(list(['then'])); eat('then'); const n = { k: 'if', cond: c2, then: list(['elif', 'else', 'fi']), else: null, from: a, to: toks[p - 1].to }; cur.else = [n]; cur = n; }
      if (eat('else')) cur.else = list(['fi']); eat('fi'); return end(o);
    }
    if (t.v === 'for' || t.v === 'select') {
      p++; const v = toks[p++]; let over = [];
      if (v?.v.startsWith('((')) { eat('do'); const body = list(['done']); eat('done'); return end({ k: 'count', head: v.v.slice(2, -2), body }); }
      if (eat('in')) while (peek()?.t === 'word') over.push(toks[p++]);
      eat('do'); const body = list(['done']); eat('done');
      return end({ k: 'each', vars: v?.v || '', over: over.length ? X('words', f.src.slice(over[0].from, over[over.length - 1].to), over[0].from, over[over.length - 1].to) : X('words', 'every argument given', t.from, t.from, { plain: true }), body });
    }
    if (t.v === 'while' || t.v === 'until') { p++; const cond = condOf(list(['do'])); eat('do'); const body = list(['done']); eat('done'); return end({ k: 'while', until: t.v === 'until', cond, body }); }
    if (t.v === 'case') {
      p++; const on = toks[p++]?.v || ''; eat('in'); const cases = []; skipNl();
      while (peek() && !isW('esac')) { if (isOp('(')) p++; const a = p; while (peek() && !isOp(')')) p++; const label = f.src.slice(toks[a].from, toks[Math.max(a, p - 1)].to); p++; cases.push({ label, isDefault: label.trim() === '*', from: toks[a].from, body: list([';;', ';;&', 'esac']) }); if (isOp(';;') || isOp(';;&')) p++; skipNl(); }
      eat('esac'); return end({ k: 'switch', on, cases });
    }
    if (t.v === '{') { p++; const b = list(['}']); eat('}'); return end({ k: 'block', label: 'As one group', body: b }); }
    const fnForm = t.v === 'function' ? 1 : toks[p + 1]?.v === '(' && toks[p + 2]?.v === ')' && /^[\w:.+-]+$/.test(t.v) ? 0 : -1;
    if (fnForm >= 0) {
      p += fnForm; const name = toks[p++].v.replace(/\(\)$/, ''); if (isOp('(')) p += 2; while (isOp('\n')) p++;
      let body = []; if (isW('{')) { p++; body = list(['}']); eat('}'); } else if (isOp('(')) { p++; body = list([')']); eat(')'); }
      fns.push({ name, from, to: toks[p - 1].to, body }); return end({ k: 'def', name, hoisted: true });
    }
    const words = [], redirs = [];
    if (t.v === '[[') { while (peek() && !isW(']]')) words.push(toks[p++]); if (peek()) words.push(toks[p++]); }
    else while (peek() && peek().t !== 'op') { const w = toks[p++]; (w.t === 'redir' ? redirs : words).push(w); }
    const to = toks[p - 1].to;
    const lead = []; while (words.length && /^[A-Za-z_]\w*(\[[^\]]*\])?\+?=/.test(words[0].v)) lead.push(words.shift());
    if (!words.length && lead.length) {
      const sets = lead.map(w => { const m = /^([^=+]+)(\+?=)([\s\S]*)$/.exec(w.v), a = w.from + m[1].length + m[2].length; return { k: 'set', targets: [m[1]], op: m[2], value: shValue(m[3], a, w.to), from: w.from, to: w.to }; });
      return sets.length === 1 ? sets[0] : { k: 'block', label: '', flat: true, body: sets, from, to };
    }
    const name = words[0]?.v;
    if (/^(local|export|readonly|declare|typeset)$/.test(name)) {
      const vs = words.slice(1).filter(w => /^[A-Za-z_]\w*=/.test(w.v));
      if (vs.length) { const sets = vs.map(w => { const e = w.v.indexOf('='); return { k: 'set', targets: [w.v.slice(0, e)], op: '=', export: name === 'export', value: shValue(w.v.slice(e + 1), w.from + e + 1, w.to), from: w.from, to: w.to }; }); return sets.length === 1 ? { ...sets[0], from } : { k: 'block', label: '', flat: true, body: sets, from, to }; }
    }
    if (name === 'return' || name === 'exit') return { k: name === 'exit' ? 'exit' : 'return', value: words[1] ? X('num', words[1].v, words[1].from, words[1].to) : null, from, to };
    if (name === 'break') return { k: 'break', from, to }; if (name === 'continue') return { k: 'next', from, to };
    return { k: 'do', value: X('cmd', cmdText({ from, to }), from, to, { words: words.map(w => w.v), wordAt: words.map(w => w.from), redirs, env: lead.map(w => w.v) }), from, to };
  };
  const shValue = (v, from, to) => /^["']?\$\((?!\()|^["']?`/.test(v) ? X('sub', v.replace(/^["']?(\$\(|`)|(\)|`)["']?$/g, ''), from, to, { inner: subCmd(v, from) }) : /^\(/.test(v) ? X('list', v, from, to) : /^-?\d+$/.test(v) ? X('num', v, from, to) : X('str', v, from, to);
  const subCmd = (v, from) => { const m = /^["']?(\$\(|`)\s*/.exec(v), body = v.slice(m[0].length).replace(/(\)|`)["']?$/, ''), at = from + m[0].length; return lexShell(body).toks.filter(t => t.t !== 'redir').reduce((a, t) => { if (t.t === 'op') { a.push(null); return a; } if (!a.length || a[a.length - 1] === null) { a.pop(); a.push([]); a.push({ last: 1 }); a.pop(); } a[a.length - 1].push({ v: t.v, from: at + t.from }); return a; }, []).filter(Boolean); };

  const top = list([]);
  const docAbove = from => { const ls = f.src.slice(0, from).split('\n'); ls.pop(); const o = []; while (ls.length && /^\s*#(?!!)/.test(ls[ls.length - 1])) o.unshift(ls.pop()); const t = cleanComment(o.join('\n')); return /\w+\W+\w+/.test(t) ? t : ''; };
  for (const d of fns) {
    const src = f.src.slice(d.from, d.to), names = {}; for (const m of src.matchAll(/(\w+)=["']?\$\{?(\d)\b/g)) names[m[2]] ||= m[1];
    const count = Math.max(0, ...[...src.matchAll(/\$\{?(\d)\b/g)].map(m => +m[1]).filter(Boolean));
    const fn = addFn(P, f, { name: d.name, kind: 'function', from: d.from, to: d.to, head: d.from, ir: d.body, params: Array.from({ length: count }, (_, i) => ({ name: '$' + (i + 1), type: names[i + 1] ? 'used as ' + names[i + 1] : '' })), doc: parseDoc(docAbove(d.from)), docFrom: 'comment', docNode: -1 });
    f.top[d.name] = fn;
  }
  const real = top.filter(s => s.k !== 'def');
  if (real.length) {
    const head = /^(?:#!.*\n)?\s*((?:#.*\n)+)/.exec(f.src), t = head ? cleanComment(head[1]) : '';
    const fn = addFn(P, f, { name: f.path.split('/').pop(), kind: 'script', from: 0, to: f.src.length, head: 0, ir: real, doc: /\w+\W+\w+/.test(t) ? parseDoc(t) : null, docFrom: 'comment', docNode: -1 });
    fn.qual = fn.name; f.script = fn;
  }
  // which commands are run, in order
  for (const fn of P.fns.slice(before)) {
    fn.pending = []; fn.words = [];
    const cmd = (c, st) => { if (!c) return; if (c.k === 'logic') { cmd(c.a, st); cmd(c.b, st); return; } if (c.k === 'not') return cmd(c.a, st); if (c.k === 'pipe') return c.parts.forEach(q => cmd(q, st)); if (c.k === 'sub') return c.inner.forEach(ws => { fn.pending.push({ name: ws[0].v, from: ws[0].from, to: c.to, key: c, ...st }); ws.forEach(w => fn.words.push({ v: w.v, from: w.from, ...st })); }); if (c.k !== 'cmd' || !c.words.length) return; fn.pending.push({ name: c.words[0], from: c.from, to: c.to, ...st }); c.words.forEach((w, i) => fn.words.push({ v: w, prev: c.words[i - 1], first: c.words[0], from: c.wordAt[i], ...st })); };
    const go = (ss, st) => ss?.forEach(s => {
      const own = s.background ? { ...st, bg: true } : st; cmd(s.value, own); s.piped?.forEach(c => cmd(c, own)); // bg: started with &, so what follows does not wait for it
      if (s.cond) { cmd(s.cond, st); if (s.cond.first) go(s.cond.first.slice(0, -1), st); }
      go(s.then, { ...st, cond: true }); go(s.else, { ...st, cond: true }); s.cases?.forEach(c => go(c.body, { ...st, cond: true }));
      go(s.body, { ...st, loop: st.loop || /^(each|count|while)$/.test(s.k) });
    });
    go(fn.ir, { loop: false, cond: false });
  }
}

/* ================= MATLAB ================= */
const OPEN = /^(if|for|parfor|while|switch|try|function|classdef|methods|properties|events|enumeration|spmd|arguments)\b/;
function lexMatlab(s) { // logical statements, comments removed
  const st = [], notes = []; let i = 0, n = s.length, from = -1, buf = '', d = 0; const map = [];
  let at = [];
  const push = end => { const t = buf.trimEnd(), lead = t.length - t.trimStart().length; if (t.trim()) st.push({ text: t.trim(), from: at[lead], to: at[t.length - 1] + 1, at: at.slice(lead), quiet: end === ';' }); buf = ''; at = []; };
  const put = c => { buf += c; at.push(i); };
  while (i < n) {
    const c = s[i], lineStart = i === 0 || s[i - 1] === '\n';
    if (lineStart && /^[ \t]*%\{[ \t]*\r?$/m.test(s.slice(i, s.indexOf('\n', i) < 0 ? n : s.indexOf('\n', i)))) { const m = /^[ \t]*%\}[ \t]*$/m.exec(s.slice(i)), e = m ? i + m.index + m[0].length : n; notes.push({ from: i, to: e }); i = e; continue; }
    if (c === '%' || (c === '#' && !buf.trim())) { const a = i; while (i < n && s[i] !== '\n') i++; notes.push({ from: a, to: i }); continue; }
    if (c === '.' && s.startsWith('...', i)) { while (i < n && s[i] !== '\n') i++; i++; buf += ' '; at.push(i); continue; }
    if (c === '"' || (c === "'" && !/[\w)\]}'.]/.test(s[i - 1] || ' ')) || (c === "'" && /\s/.test(s[i - 1] || '') && d > 0 && /\[|\{/.test(buf))) {
      put(c); i++; while (i < n && s[i] !== '\n') { if (s[i] === c) { if (s[i + 1] === c) { put(c); i++; put(c); i++; continue; } break; } put(s[i]); i++; } if (s[i] === c) { put(c); i++; } continue;
    }
    if (/[([{]/.test(c)) d++; if (/[)\]}]/.test(c)) d = Math.max(0, d - 1);
    if (c === '\n' && d && /[[{]/.test(buf)) { put(';'); i++; continue; }
    if (c === '\n') { push('\n'); d = 0; i++; continue; }
    if ((c === ';' || c === ',') && !d) { push(c); i++; continue; }
    if (from < 0) from = i; put(c); i++;
  }
  push('\n');
  return { st, notes };
}
const splitTop = (s, sep = ',') => { const o = []; let d = 0, q = '', b = ''; for (const c of s) { if (q) { b += c; if (c === q) q = ''; continue; } if (c === '"' || (c === "'" && !/[\w)\]}']$/.test(b))) { q = c; b += c; continue; } if (/[([{]/.test(c)) d++; if (/[)\]}]/.test(c)) d--; if (c === sep && !d) { o.push(b.trim()); b = ''; } else b += c; } if (b.trim()) o.push(b.trim()); return o; };
const blankStr = s => s.replace(/"[^"]*"|(?<![\w)\]}'.])'[^']*'/g, m => m[0] + ' '.repeat(Math.max(0, m.length - 2)) + m[0]);

export function mlExpr(t, from) {
  t = t.trim(); const to = from + t.length; let m;
  if (!t) return null;
  if (/^-?[\d.]+(e[-+]?\d+)?$/i.test(t)) return X('num', t, from, to);
  if (/^(true|false)$/.test(t)) return X('bool', t, from, to);
  if (/^(['"]).*\1$/.test(t) && !/^(['"]).*\1.*\1$/.test(t.replace(/''|""/g, ''))) return X('str', t, from, to);
  if (/^@\s*\(/.test(t)) return X('lambda', t, from, to);
  { const b = blankStr(t); let d = 0; const at = {}; for (let i = 0; i < b.length; i++) { if (/[([{]/.test(b[i])) d++; else if (/[)\]}]/.test(b[i])) d--; else if (!d) { const two = b.slice(i, i + 2); if (two === '||' || two === '&&') { at[two] ??= i; i++; } else if (/^(==|~=|<=|>=)$/.test(two)) { at.c ??= [i, two]; i++; } else if (/[<>]/.test(b[i])) at.c ??= [i, b[i]]; } }
    const cutAt = (i, n) => { const r = t.slice(i + n), l = r.length - r.trimStart().length; return [mlExpr(t.slice(0, i), from), mlExpr(r, from + i + n + l)]; };
    for (const op of ['||', '&&']) if (at[op] !== undefined) { const [a, z] = cutAt(at[op], 2); if (a && z) return X('logic', t, from, to, { op: op === '&&' ? 'and' : 'or', a, b: z }); }
    if (at.c) { const [a, z] = cutAt(at.c[0], at.c[1].length); if (a && z) return X('cmp', t, from, to, { op: at.c[1] === '~=' ? '!=' : at.c[1], a, b: z }); } }
  if (/^~\s*[\w(]/.test(t)) return X('not', t, from, to, { a: mlExpr(t.slice(1), from + 1) });
  if (/^\[.*\]$/s.test(t)) return X('list', t, from, to); if (/^\{.*\}$/s.test(t)) return X('list', t, from, to, { cell: true });
  if ((m = /^([A-Za-z]\w*(?:\.\w+)*)\s*\(/.exec(t))) { let d = 0, q = '', i = m[0].length - 1; const b = blankStr(t); for (; i < b.length; i++) { if (b[i] === '(') d++; else if (b[i] === ')' && !--d) break; } if (i === t.length - 1) return X('call', t, from, to, { callee: m[1], name: m[1].split('.').pop(), args: splitTop(t.slice(m[0].length, -1)).map(a => mlExpr(a, from)) }); }
  if (/^[A-Za-z]\w*(\.\w+)*$/.test(t)) return X('name', t, from, to);
  return X('other', t, from, to);
}

export function extractMatlab(P, f) {
  const before = P.fns.length;
  const { st, notes } = lexMatlab(f.src); let p = 0; f.notes = notes;
  const opens = st.filter(s => OPEN.test(s.text) && !/^(properties|methods|events|arguments|enumeration)\s*[=(.]?\s*[=.]/.test(s.text)).length, ends = st.filter(s => /^end\b/.test(s.text)).length, fnEnds = opens <= ends;
  const cut = (s, a) => { const t = s.text.slice(a), l = t.length - t.trimStart().length; return mlExpr(t, s.at[a + l] ?? s.from); };
  let fns = [], cls = null;
  const block = stops => { const o = []; while (p < st.length) { const w = /^\w+/.exec(st[p].text)?.[0]; if (stops.includes(w) || (w === 'function' && !fnEnds)) break; const at = p, s = stmt(); if (s) o.push(s); if (p === at) p++; } return o; };
  const stmt = () => {
    const s = st[p++], t = s.text, w = /^\w+/.exec(t)?.[0], from = s.from; let m;
    const end = o => { let to = st[p - 1].to; if (/^end\b/.test(st[p]?.text || '')) to = st[p++].to; return { ...o, from, to }; };
    if (w === 'function') { func(s); return null; }
    if (w === 'classdef') { classdef(s); return null; }
    if (w === 'if') { const o = { k: 'if', cond: cut(s, 2), then: block(['elseif', 'else', 'end']), else: null }; let cur = o; while (/^elseif\b/.test(st[p]?.text || '')) { const e = st[p++], n = { k: 'if', cond: cut(e, 6), then: block(['elseif', 'else', 'end']), else: null, from: e.from, to: st[p - 1].to }; cur.else = [n]; cur = n; } if (/^else\b/.test(st[p]?.text || '')) { p++; cur.else = block(['end']); } return end(o); }
    if (w === 'for' || w === 'parfor') { m = /^(?:par)?for\s*\(?\s*([\w.~]+)\s*=\s*([\s\S]*)$/.exec(t); let over = m?.[2] || ''; if (/^(par)?for\s*\(/.test(t)) over = over.replace(/(,\s*\w+)?\)$/, ''); const e = mlExpr(over, s.at[t.indexOf(over)] ?? from); return end({ k: 'each', vars: m?.[1] || '', over: e, parallel: w === 'parfor', body: block(['end']) }); }
    if (w === 'while') return end({ k: 'while', cond: cut(s, 5), body: block(['end']) });
    if (w === 'switch') { const on = t.slice(6).trim(), cases = []; while (p < st.length && !/^end\b/.test(st[p].text)) { const c = st[p++], d = /^otherwise/.test(c.text); if (!/^(case|otherwise)\b/.test(c.text)) continue; cases.push({ label: c.text.replace(/^case\s*/, ''), isDefault: d, from: c.from, body: block(['case', 'otherwise', 'end']) }); } return end({ k: 'switch', on, cases }); }
    if (w === 'try') { const body = block(['catch', 'end']), catches = []; if (/^catch\b/.test(st[p]?.text || '')) { const c = st[p++]; catches.push({ what: '', from: c.from, body: block(['end']) }); } return end({ k: 'try', body, catches, fin: null }); }
    if (w === 'spmd' || w === 'arguments') { const b = block(['end']); return end(w === 'spmd' ? { k: 'block', label: 'On every parallel worker', body: b } : { k: 'say', text: 'Checks the inputs against their declared types and sets defaults.' }); }
    const base = { from, to: s.to };
    if (w === 'return' && t === 'return') return { k: 'return', value: null, ...base }; if (t === 'break') return { k: 'break', ...base }; if (t === 'continue') return { k: 'next', ...base };
    if (w === 'global' || w === 'persistent') return { k: 'say', text: (w === 'global' ? 'Uses shared (global) values: ' : 'Keeps values between calls: ') + '\u0001' + t.replace(/^\w+\s*/, '').split(/\s+/).join(', ') + '\u0002', ...base };
    if (t[0] === '!') return { k: 'do', value: X('call', t, from, s.to, { callee: 'system', name: 'system', args: [X('str', t.slice(1), from, s.to)] }), ...base };
    const b = blankStr(t); let d = 0, eq = -1; for (let i = 0; i < b.length; i++) { if (/[([{]/.test(b[i])) d++; if (/[)\]}]/.test(b[i])) d--; if (b[i] === '=' && !d && b[i + 1] !== '=' && !/[=<>~!]/.test(b[i - 1] || '')) { eq = i; break; } }
    if (eq > 0) { const l = t.slice(0, eq).trim(); return { k: 'set', targets: /^\[/.test(l) ? splitTop(l.slice(1, -1).replace(/\s+(?=[\w~])/g, ',').replace(/,,+/g, ',')).filter(x => x !== '~') : [l], op: '=', value: cut(s, eq + 1), ...base }; }
    if ((m = /^([A-Za-z]\w*)\s+(?![-+*/=<>~&|(]\s|\()(.+)$/.exec(t))) return { k: 'do', value: X('call', t, from, s.to, { callee: m[1], name: m[1], args: m[2].split(/\s+/).map(a => X('str', a, from, from)) }), ...base };
    const v = mlExpr(t, from); if (v.k === 'name') return { k: 'do', value: X('call', t, from, s.to, { callee: t, name: t.split('.').pop(), args: [] }), ...base };
    return { k: 'do', value: v, show: !s.quiet, ...base };
  };
  const docBelow = s => { const e = f.src.indexOf('\n', s.to), ls = f.src.slice(e + 1).split('\n'), o = []; if (e < 0) return ''; for (const l of ls) { if (/^\s*%(?!%)/.test(l)) o.push(l.replace(/^\s*%+\s?/, '')); else if (!l.trim() && !o.length) continue; else break; } return o.join('\n').trim(); };
  const docAbove = from => { const ls = f.src.slice(0, from).split('\n'); ls.pop(); const o = []; while (ls.length && /^\s*%(?!%)/.test(ls[ls.length - 1])) o.unshift(ls.pop().replace(/^\s*%+\s?/, '')); return o.join('\n').trim(); };
  const func = s => {
    const m = /^function\s+(?:(\[[^\]]*\]|[\w.]+)\s*=\s*)?([\w.]+)\s*(?:\(([\s\S]*)\))?/.exec(s.text); if (!m) return;
    const mine = { s, name: m[2], ret: (m[1] || '').replace(/[[\]]/g, '').trim(), params: splitTop(m[3] || '').map(a => ({ name: a, type: '' })), cls }; fns.push(mine);
    const keep = cls; cls = null; mine.body = block(fnEnds ? ['end'] : []); cls = keep;
    mine.to = st[p - 1].to; if (fnEnds && /^end\b/.test(st[p]?.text || '')) mine.to = st[p++].to;
  };
  const classdef = s => {
    const m = /^classdef\s*(?:\([^)]*\))?\s*(\w+)\s*(?:<\s*(.*))?$/.exec(s.text); if (!m) return;
    const c = { isClass: true, name: m[1], file: f, methods: bare(), attrs: bare(), bases: (m[2] || '').split('&').map(x => x.trim()).filter(Boolean), doc: docBelow(s), line: lineAt(f, s.from), from: s.from }; P.classes.push(c); f.top[c.name] = c; f.cls = c;
    while (p < st.length && !/^end\b/.test(st[p].text)) {
      const b = st[p++], w = /^\w+/.exec(b.text)?.[0];
      if (w === 'methods') { cls = c; while (p < st.length && !/^end\b/.test(st[p].text)) { const g = st[p++]; if (/^function\b/.test(g.text)) func(g); } p++; cls = null; }
      else if (OPEN.test(b.text)) { while (p < st.length && !/^end\b/.test(st[p].text)) p++; p++; }
    }
    p++;
  };
  const top = block([]);
  let first = true;
  for (const d of fns) {
    const help = docBelow(d.s) || docAbove(d.s.from);
    const doc = parseDoc(help.replace(new RegExp('^' + d.name + '\\s+(?=[A-Z])', 'i'), ''));
    const fn = addFn(P, f, { name: d.name, cls: d.cls || null, kind: d.cls ? (d.cls.name === d.name ? 'constructor' : 'method') : 'function', from: d.s.from, to: d.to, head: d.s.from, ir: d.body, params: d.params, ret: d.ret, doc, docFrom: 'help text', docNode: -1 });
    if (d.cls) (d.cls.methods[d.name] ||= []).push(fn); else { f.top[d.name] = fn; if (first && !top.length) f.primary = fn; first = false; }
    d.params.forEach(q => fn.locals.add(q.name)); d.ret.split(/[\s,]+/).filter(Boolean).forEach(v => fn.locals.add(v));
  }
  if (top.length) { const lead = /^\s*((?:%.*\n)+)/.exec(f.src); const fn = addFn(P, f, { name: f.path.split('/').pop(), kind: 'script', from: 0, to: f.src.length, head: 0, ir: top, doc: lead ? parseDoc(lead[1].replace(/^%+\s?/gm, '')) : null, docFrom: 'comment', docNode: -1 }); fn.qual = fn.name; f.script = fn; }
  for (const fn of P.fns.slice(before)) {
    fn.pending = [];
    const go = (ss, st0) => ss?.forEach(s => {
      if (s.k === 'set') s.targets.forEach(t => fn.locals.add(t.replace(/[.({].*/s, ''))); if (s.k === 'each') fn.locals.add(s.vars);
      const heads = [s.value, s.cond, s.over].filter(Boolean), st1 = { loop: st0.loop, cond: st0.cond };
      for (const e of heads) { const b = blankStr(f.src.slice(e.from, Math.max(e.to, e.from + e.text.length))); for (const m of b.matchAll(/(@)?([A-Za-z]\w*(?:\.\w+)*)\s*(\()?/g)) { if (!m[1] && !m[3] && !(e.k === 'call' && m.index === 0) && !(e.k === 'name')) continue; if (m[1] && !m[2]) continue; fn.pending.push({ name: m[2], from: e.from + m.index + (m[1] ? 1 : 0), to: e.from + m.index + m[0].length, ref: !!m[1], bare: !m[3] && !m[1], whole: m.index === 0 && e.k === 'call' ? e : null, ...st1 }); } }
      go(s.then, { ...st1, cond: true }); go(s.else, { ...st1, cond: true }); s.cases?.forEach(c => go(c.body, { ...st1, cond: true })); s.catches?.forEach(c => go(c.body, { ...st1, cond: true }));
      go(s.body, { ...st1, loop: st1.loop || /^(each|while|count)$/.test(s.k) });
    });
    go(fn.ir, { loop: false, cond: false });
  }
}

export function linkPending(P, fn, add) {
  if (fn.lang === 'sh') {
    const sourced = new Set();
    const names = P.shNames ||= new Map(P.fns.filter(x => x.lang === 'sh' && x.kind === 'function').reverse().map(x => [x.name, x])); // the first of each name
    for (const c of fn.pending) { const t = fn.file.top[c.name] || names.get(c.name); add(c, t ? { fn: t, guess: t.file !== fn.file && !sourced.has(t.file) && false } : { ext: c.name }, 'call', c); }
    return;
  }
  P.mlFiles ||= Object.fromEntries(P.files.filter(f => f.lang === 'm').map(f => [f.path.split('/').pop().replace(/\.m$/i, ''), f]));
  const inst = c => c && P.classes.find(k => k.name === c && k.file.lang === 'm');
  for (const c of fn.pending) {
    const parts = c.name.split('.'), last = parts[parts.length - 1];
    let r = null;
    if (parts.length === 1) {
      if (fn.locals.has(c.name)) continue;
      const t = fn.file.top[c.name], g = P.mlFiles[c.name];
      if (t?.isClass || g?.cls) { const k = t?.isClass ? t : g.cls; r = { cls: k, fn0: k.methods[k.name]?.[0] }; }
      else if (t || g) r = { fn: t || g.primary || g.script || null };
      else if (fn.cls?.methods[c.name]) r = { fn: fn.cls.methods[c.name][0] };
      else r = { ext: c.name };
    } else {
      const me = fn.cls?.methods[last], k = (P.mlClasses ||= P.classes.filter(k => k.file.lang === 'm')).filter(k => k.methods[last]);
      r = me && fn.params[0]?.name === parts[0] ? { fn: me[0] } : k.length === 1 ? { fn: k[0].methods[last][0], guess: true } : { ext: '.' + last };
    }
    if (r.fn === null) r = { ext: c.name };
    add(c.whole ? { from: c.whole.from, to: c.whole.to } : c, r, c.ref ? 'ref' : 'call', c);
  }
}

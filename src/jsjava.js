// JavaScript / TypeScript and Java readers.
import { parser as jsParser } from '@lezer/javascript';
import { parser as javaParser } from '@lezer/java';
import { bare, kids, kid, commentBefore, parseDoc, lineAt, addFn, COMMON } from './common.js';

export const parseJs = (src, path) => jsParser.configure({ dialect: /\.tsx$/i.test(path) ? 'ts jsx' : /\.[mc]?ts$/i.test(path) ? 'ts' : 'jsx' }).parse(src);
export const parseJava = src => javaParser.parse(src);

const FN = /^(ArrowFunction|FunctionExpression)$/;
const unwrap = n => { while (n && /^(ParenthesizedExpression|AwaitExpression|InstantiationExpression)$/.test(n.name)) n = kids(n).find(c => !/^(\(|\)|await)$/.test(c.name)); return n; };

/* ---------- JavaScript ---------- */
export function extractJs(P, f) {
  const T = n => n ? f.src.slice(n.from, n.to) : '';
  f.exports = bare(); P.jsTop ||= bare();
  const params = pl => {
    const out = []; let cur = null, spread = false;
    for (const x of kids(pl)) {
      if (/^[(),]$/.test(x.name)) { cur = null; spread = false; }
      else if (x.name === 'Spread') spread = true;
      else if (x.name === 'Equals') { if (cur) cur.eq = true; }
      else if (x.name === 'TypeAnnotation') { if (cur) cur.type = T(x).replace(/^:\s*/, ''); }
      else if (cur?.eq) cur.def = T(x);
      else if (/^(VariableDefinition|ObjectPattern|ArrayPattern)$/.test(x.name)) out.push(cur = { name: T(x).replace(/\s+/g, ' '), star: spread ? '...' : '', type: '' });
    }
    return out;
  };
  const names = n => { const out = []; n && n.cursor().iterate(c => { if (c.name === 'VariableDefinition') out.push(T(c)); if (/^(Block|ArrowFunction|FunctionExpression)$/.test(c.name)) return false; }); return out; };
  const make = (n, name, outer, ctx, extra = {}) => {
    const fn = addFn(P, f, {
      name, kind: 'function', cls: ctx.cls || null, parent: ctx.scope === f || ctx.cls ? null : ctx.scope, from: outer.from, to: outer.to, head: n.from,
      body: kid(n, 'Block') || n.lastChild, params: params(kid(n, 'ParamList')), ret: T(kids(n).find(x => x.name === 'TypeAnnotation')).replace(/^:\s*/, ''),
      doc: parseDoc(commentBefore(outer, f.src)), docFrom: 'comment', docNode: -1, types: bare(), ...extra,
    });
    if (!fn.params.length && n.name === 'ArrowFunction' && n.firstChild?.name === 'VariableDefinition') fn.params = [{ name: T(n.firstChild), type: '' }];
    fn.flags.async = !!kid(n, 'async');
    names(kid(n, 'ParamList')).forEach(v => fn.locals.add(v)); fn.params.forEach(p => { fn.locals.add(p.name); if (p.type) fn.types[p.name] = { ts: p.type }; });
    if (ctx.cls) (ctx.cls.methods[name] ||= []).push(fn); else if (ctx.scope === f) f.top[name] = fn; else ctx.scope.inner[name] = fn;
    walk(fn.body, { scope: fn });
    return fn;
  };
  const newClass = (name, n, ctx, extra) => { const c = { isClass: true, js: true, name, file: f, methods: bare(), attrs: bare(), bases: [], from: n.from, line: lineAt(f, n.from), doc: '', ...extra }; P.classes.push(c); (ctx.scope === f ? f.top : ctx.scope.inner)[name] = c; return c; };
  const classDef = (n, name, outer, ctx) => {
    const ext = kid(n, 'extends'), c = newClass(name, outer, ctx, { bases: ext ? [T(ext.nextSibling)] : [], doc: commentBefore(outer, f.src) });
    for (const m of kids(kid(n, 'ClassBody'))) {
      const id = kid(m, 'PropertyDefinition', 'PrivatePropertyDefinition'); if (!id) continue;
      if (m.name === 'MethodDeclaration' && kid(m, 'Block')) { const fn = make(m, T(id), m, { scope: ctx.scope, cls: c }, { kind: T(id) === 'constructor' ? 'constructor' : 'method' }); fn.flags.property = !!kid(m, 'get'); }
      else if (m.name === 'PropertyDeclaration') { const v = kid(m, 'Equals') && m.lastChild.name === ';' ? m.lastChild.prevSibling : m.lastChild; if (FN.test(v?.name)) make(v, T(id), m, { scope: ctx.scope, cls: c }, { kind: 'method' }); else c.attrs[T(id)] = { rhs: v, ts: T(kid(m, 'TypeAnnotation')) }; }
    }
    return c;
  };
  const object = (n, name, ctx) => { // an object literal holding functions behaves like a small module
    const ps = kids(n).filter(x => x.name === 'Property' && kid(x, 'PropertyDefinition'));
    const isFn = p => kid(p, 'Block') || FN.test(p.lastChild.name);
    if (!ps.some(isFn)) return null;
    const c = newClass(name, n, ctx, { object: true });
    for (const p of ps) if (isFn(p)) make(kid(p, 'Block') ? p : p.lastChild, T(kid(p, 'PropertyDefinition')), p, { scope: ctx.scope, cls: c }, { kind: 'method' });
    return c;
  };
  const fnOwner = n => { for (let p = n; p; p = p.parent) if (/^(ExportDeclaration|VariableDeclaration|ExpressionStatement)$/.test(p.name)) { const q = p.parent?.name === 'ExportDeclaration' ? p.parent : p; return q; } return n; };
  const walk = (n, ctx) => {
    for (const c of kids(n)) {
      switch (c.name) {
        case 'ImportDeclaration': importDecl(c); break;
        case 'ExportDeclaration': exportDecl(c, ctx); break;
        case 'FunctionDeclaration': { const id = kid(c, 'VariableDefinition'); if (id && kid(c, 'Block')) { ctx.scope.locals?.delete(T(id)); make(c, T(id), n.name === 'ExportDeclaration' ? n : c, ctx); } break; }
        case 'ClassDeclaration': { const id = kid(c, 'VariableDefinition'); classDef(c, id ? T(id) : 'default', n.name === 'ExportDeclaration' ? n : c, ctx); break; }
        case 'VariableDeclaration': {
          const cs = kids(c).filter(x => !/Comment$/.test(x.name));
          cs.forEach((x, i) => {
            if (/Pattern$/.test(x.name)) {
              const rhs = unwrap(cs[i + 1]?.name === 'Equals' ? cs[i + 2] : null), mod = rhs && requires(rhs);
              if (mod) names(x).forEach(v => f.imports[v] = { mod, sym: v }); else names(x).forEach(v => ctx.scope.locals?.add(v));
            }
            if (x.name !== 'VariableDefinition') return;
            const name = T(x); let j = i + 1, ts = ''; if (cs[j]?.name === 'TypeAnnotation') ts = T(cs[j++]);
            const rhs = unwrap(cs[j]?.name === 'Equals' ? cs[j + 1] : null);
            if (rhs && FN.test(rhs.name)) return void make(rhs, name, cs.filter(y => y.name === 'Equals').length > 1 ? { ...{ from: x.from, to: rhs.to }, prevSibling: null } : fnOwner(c), ctx);
            if (rhs?.name === 'ClassExpression') return void classDef(rhs, name, c, ctx);
            if (rhs?.name === 'ObjectExpression' && object(rhs, name, ctx)) return;
            const mod = rhs && requires(rhs); if (mod) { f.imports[name] = { mod }; return; }
            ctx.scope.locals?.add(name); (ctx.scope === f ? f.types : ctx.scope.types)[name] ||= { rhs, ts };
            if (rhs) walk(rhs, ctx);
          });
          break;
        }
        case 'AssignmentExpression': assign(c, ctx); break;
        case 'ForOfSpec': case 'ForInSpec': names(c).forEach(v => ctx.scope.locals?.add(v)); break;
        case 'ArrowFunction': case 'FunctionExpression': if (ctx.scope !== f) names(kid(c, 'ParamList') || (c.firstChild?.name === 'VariableDefinition' ? c : null)).forEach(v => ctx.scope.locals.add(v)); walk(kid(c, 'Block') || c.lastChild, ctx); break;
        default: if (c.firstChild && !/Type|Pattern|^JSXText/.test(c.name)) walk(c, ctx);
      }
    }
  };
  const assign = (c, ctx) => {
    const l = c.firstChild, r = unwrap(c.lastChild), path = T(l).replace(/\s/g, '').split('.'), last = path[path.length - 1];
    if (/^(module\.)?exports$/.test(T(l))) {
      if (r.name === 'ObjectExpression') { const o = object(r, 'exports', ctx); if (o) for (const m in o.methods) f.exports[m] = o.methods[m][0]; kids(r).forEach(p => { const id = kid(p, 'PropertyDefinition'); if (id && !f.exports[T(id)]) f.exports[T(id)] = { ref: T(p.lastChild) }; }); }
      else if (FN.test(r.name)) f.exports.default = make(r, T(kid(r, 'VariableDefinition')) || 'exports', c.parent, ctx);
      else f.exports.default = { ref: T(r) };
      return;
    }
    if (l.name === 'MemberExpression' && FN.test(r.name) && /^[\w$#]+$/.test(last)) {
      if (path[0] === 'this' && ctx.scope.cls) { make(r, last, c.parent, { scope: ctx.scope, cls: ctx.scope.cls }, { kind: 'method' }); return; }
      if (path[path.length - 2] === 'prototype') { const nm = path[path.length - 3], k = f.top[nm]?.isClass ? f.top[nm] : (f.protos ||= bare())[nm] ||= { isClass: true, js: true, name: nm, file: f, methods: bare(), attrs: bare(), bases: [], doc: '' }; make(r, last, c.parent, { scope: f, cls: k }, { kind: 'method' }); return; }
      if (/^(exports|module)$/.test(path[0])) { f.exports[last] = make(r, last, c.parent, ctx); return; }
      if (/^on[a-z]+$/.test(last)) { walk(r, ctx); return; } // el.onclick = function… is part of the code around it
      const k = f.top[path[0]]; make(r, last, c.parent, k?.isClass ? { scope: f, cls: k } : ctx, { label: path.join('.') }); return;
    }
    if (l.name === 'MemberExpression' && path.length === 2 && path[0] === 'this' && ctx.scope.cls) ctx.scope.cls.attrs[last] ||= { rhs: r, fn: ctx.scope };
    walk(c, ctx);
  };
  const requires = n => n.name === 'CallExpression' && T(n.firstChild) === 'require' ? T(kid(n.lastChild, 'String')).slice(1, -1) : n.name === 'MemberExpression' && n.firstChild.name === 'CallExpression' ? requires(n.firstChild) : '';
  const importDecl = n => {
    const mod = T(kid(n, 'String')).slice(1, -1), cs = kids(n); f.isModule = true;
    cs.forEach((x, i) => {
      if (x.name === 'VariableDefinition') f.imports[T(x)] = cs[i - 1]?.name === 'as' ? { mod } : { mod, sym: 'default' };
      if (x.name === 'ImportGroup') { let sym = ''; for (const y of kids(x)) { if (y.name === 'VariableName') sym = T(y); else if (y.name === 'VariableDefinition') { f.imports[T(y)] = { mod, sym: sym || T(y) }; sym = ''; } else if (y.name === ',') sym = ''; } }
    });
  };
  const exportDecl = (n, ctx) => {
    f.isModule = true; const before = P.fns.length, isDef = !!kid(n, 'default');
    const v = isDef ? unwrap(kids(n).find(x => FN.test(x.name) || x.name === 'VariableName' || x.name === 'ClassExpression' || x.name === 'CallExpression')) : null;
    if (v && FN.test(v.name)) f.exports.default = make(v, T(kid(v, 'VariableDefinition')) || 'default export', n, ctx);
    else if (v?.name === 'VariableName') f.exports.default = { ref: T(v) };
    else { walk(n, ctx); if (isDef) f.exports.default = P.fns[before]?.cls || P.fns[before] || null; }
    const g = kid(n, 'ExportGroup'), from = kid(n, 'String'); if (g) { let a = ''; for (const y of [...kids(g), { name: ',' }]) { if (/^Variable|^default$/.test(y.name)) { if (!a) a = T(y); else { f.exports[T(y)] = { ref: a }; a = ''; } } else if (y.name === ',' && a) { f.exports[a] = { ref: a }; if (from) f.imports[a] = { mod: T(from).slice(1, -1), sym: a }; a = ''; } } }
  };
  walk(f.tree.topNode, { scope: f });
  if (!f.isModule) for (const k in f.top) (P.jsTop[k] ||= []).push(f.top[k]);

  const active = kids(f.tree.topNode).some(c => /^(If|For|While|Do|Try|Expression)Statement$/.test(c.name) && !/^\s*(['"]use strict|module\.exports|exports\.)/.test(T(c)) && !(c.firstChild?.name === 'AssignmentExpression' && FN.test(c.firstChild.lastChild.name) && !/\.on\w+\s*=/.test(T(c).slice(0, 80))) || (c.name === 'VariableDeclaration' && kids(c).some(x => /^(Call|New|Await)Expression$/.test(x.name) && !requires(x))));
  if (active) jsScript(P, f);
}
export function jsScript(P, f) {
  if (f.script) return f.script;
  const first = kids(f.tree.topNode)[0], base = f.path.split('/').pop();
  const fn = addFn(P, f, { name: f.host ? base + ' script' : base, kind: 'script', from: f.host ? f.span[0] : 0, to: f.host ? f.span[1] : f.src.length, head: 0, body: f.tree.topNode, types: f.types, docNode: -1, docFrom: 'comment', doc: null });
  if (first && /Comment$/.test(first.name) && !f.host) { const t = f.src.slice(first.from, first.to); if (/^\/\*\*|^\/\//.test(t)) fn.doc = parseDoc(commentBefore({ from: first.to, prevSibling: first }, f.src)); }
  fn.qual = fn.name; return f.script = fn;
}

export function jsResolver(P) {
  const byPath = new Map(P.files.filter(f => f.lang === 'js' && !f.host).map(f => [f.path, f]));
  const join = (from, rel) => { const a = from.split('/').slice(0, -1); for (const s of rel.split('/')) s === '..' ? a.pop() : s !== '.' && s && a.push(s); return a.join('/'); };
  const find = (mod, f) => { if (!/^[./]/.test(mod)) return null; const p = join(f.path, mod), b = p.replace(/\.[mc]?jsx?$/, ''); for (const q of [p, ...['.js', '.ts', '.jsx', '.tsx', '.mjs', '.cjs', '/index.js', '/index.ts', '/index.tsx'].map(e => b + e)]) if (byPath.has(q)) return byPath.get(q); return null; };
  const exported = (m, sym, d) => { const e = m.exports[sym]; if (e?.ref) return top(m, e.ref, d + 1); return e || m.top[sym] || null; };
  const top = (f, name, d = 0) => {
    if (d > 5) return null;
    if (f.top[name]) return f.top[name];
    const im = f.imports[name];
    if (im) { const m = find(im.mod, f); if (!m) return { ext: im.sym && im.sym !== 'default' ? im.mod + '.' + im.sym : im.mod }; return im.sym ? exported(m, im.sym, d) : { mod: m }; }
    const g = f.isModule ? null : P.jsTop[name]; return g?.length ? g[0] : null;
  };
  const byName = (name, fn) => { for (let s = fn; s; s = s.parent) { if (s.inner[name]) return s.inner[name]; if (s.kind !== 'script' && s.locals.has(name)) return { local: true, s }; } return top(fn.file, name); };
  const T = (fn, n) => fn.file.src.slice(n.from, n.to);
  const method = (c, name, d = 0) => { if (!c || d > 8) return null; if (c.methods[name]) return c.methods[name][0]; const k = c.file.protos?.[c.name]; if (k && k !== c && k.methods[name]) return k.methods[name][0]; for (const b of c.bases) { const r = top(c.file, b); if (r?.isClass) { const m = method(r, name, d + 1); if (m) return m; } } return null; };
  const ownerCls = fn => { for (let s = fn; s; s = s.parent) if (s.cls) return s.cls; return null; };
  let depth = 0;
  const fromType = (t, fn) => { if (!t) return null; for (const w of (t.ts || '').match(/[A-Za-z_$][\w$]*/g) || []) { const r = top(fn.file, w); if (r?.isClass) return r; } return t.rhs ? typeOf(t.rhs, t.fn || fn) : null; };
  const typeOf = (n, fn) => {
    n = unwrap(n); if (!n || depth > 10) return null; depth++;
    try {
      if (n.name === 'this') return ownerCls(fn);
      if (n.name === 'NewExpression') { const r = target(kids(n)[1], fn); return r?.cls || null; }
      if (n.name === 'VariableName') { const v = T(fn, n); for (let s = fn; s; s = s.parent) if (s.types?.[v]) return fromType(s.types[v], s); const r = byName(v, fn); return r?.isClass ? r : fromType(fn.file.types[v], fn); }
      if (n.name === 'MemberExpression') { const b = typeOf(n.firstChild, fn); return b ? fromType(b.attrs[T(fn, n.lastChild)], fn) : null; }
      return null;
    } finally { depth--; }
  };
  const target = (n, fn) => {
    n = unwrap(n); if (!n) return null;
    if (n.name === 'super') { const c = ownerCls(fn), b = c && top(c.file, c.bases[0]); return b?.isClass ? { cls: b } : { ext: 'super' }; }
    if (n.name === 'VariableName') { const r = byName(T(fn, n), fn); return !r ? { ext: T(fn, n) } : r.isClass ? { cls: r } : r.ext || r.mod || r.local ? r : { fn: r }; }
    if (n.name === 'MemberExpression' && /PropertyName$/.test(n.lastChild.name)) {
      const v = T(fn, n.lastChild), b = unwrap(n.firstChild);
      if (b.name === 'super') { const c = ownerCls(fn), k = c && top(c.file, c.bases[0]), m = k?.isClass && method(k, v); return m ? { fn: m } : { ext: '.' + v }; }
      const r = /^(VariableName|MemberExpression)$/.test(b.name) ? target(b, fn) : null;
      if (r?.mod) { const e = exported(r.mod, v, 0) || r.mod.exports.default?.methods?.[v]?.[0]; return !e ? null : e.isClass ? { cls: e } : { fn: e }; }
      const c = r?.cls || typeOf(b, fn); if (c) { const m = method(c, v); return m ? { fn: m } : { ext: '.' + v }; }
      if (r?.ext && /^[\w$@/.-]+$/.test(r.ext) && r.ext[0] !== '.') return { ext: r.ext + '.' + v };
      const only = COMMON.has(v) ? [] : (P.jsMethods ||= Map.groupBy(P.fns.filter(x => x.lang === 'js' && x.kind === 'method'), x => x.name)).get(v) || [];
      return only.length === 1 ? { fn: only[0], guess: true } : { ext: '.' + v };
    }
    return null;
  };
  return { target, top };
}

/* ---------- Java ---------- */
export function extractJava(P, f) {
  const T = n => n ? f.src.slice(n.from, n.to) : '';
  P.javaClass ||= bare();
  const isType = n => /^(TypeName|ScopedTypeName|GenericType|ArrayType|PrimitiveType|void|IntegralType|FloatingPointType|boolean)$/.test(n.name);
  const classDef = (n, outerCls, alias) => {
    const name = alias || T(kid(n, 'Definition')); if (!name) return;
    const c = P.javaClass[name] ||= { isClass: true, java: true, name, file: f, methods: bare(), attrs: bare(), bases: [], doc: commentBefore(n, f.src), from: n.from, line: lineAt(f, n.from), outer: outerCls };
    P.classes.push(c);
    for (const s of ['Superclass', 'SuperInterfaces', 'ExtendsInterfaces']) { const k = kid(n, s); if (k) k.cursor().iterate(x => { if (x.name === 'TypeName') c.bases.push(T(x)); }); }
    const body = kids(n).find(x => /Body$/.test(x.name));
    const members = kids(body).flatMap(x => x.name === 'EnumBodyDeclarations' ? kids(x) : [x]);
    for (const m of members) {
      if (m.name === 'EnumConstant' && kid(m, 'ClassBody')) classDef(m, c, `${name}.${T(kid(m, 'Definition'))}`);
      if (m.name === 'FieldDeclaration' || m.name === 'EnumConstant') m.cursor().iterate(x => { if (x.name === 'ObjectCreationExpression' && kid(x.node, 'ClassBody')) { const base = T(kids(x.node).find(y => /Type/.test(y.name))).replace(/<.*/s, ''), nm = `${base} on line ${lineAt(f, x.from)}`; classDef(x.node, c, nm); P.javaClass[nm]?.bases.push(base); return false; } });
      if (/^(Class|Interface|Enum|Record)Declaration$/.test(m.name)) classDef(m, c);
      else if (m.name === 'FieldDeclaration') { const t = kids(m).find(isType); kids(m).forEach(v => { if (v.name === 'VariableDeclarator') c.attrs[T(kid(v, 'Definition'))] = T(t); }); }
      else if (/^(Method|Constructor|CompactConstructor)Declaration$/.test(m.name)) {
        const b = kid(m, 'Block', 'ConstructorBody'), id = T(kid(m, 'Definition')), ctor = m.name !== 'MethodDeclaration'; if (!b) continue;
        const params = kids(kid(m, 'FormalParameters')).filter(x => /Parameter$/.test(x.name)).map(x => ({ name: T(kid(x, 'Definition') || kid(kid(x, 'VariableDeclarator'), 'Definition')), type: T(kids(x).find(isType)) + (x.name === 'SpreadParameter' ? '...' : '') }));
        const mod = T(kid(m, 'Modifiers'));
        const fn = addFn(P, f, { name: id, cls: c, kind: ctor ? 'constructor' : 'method', from: m.from, to: m.to, head: m.from, body: b, params, ret: ctor ? '' : T(kids(m).find(isType)), doc: parseDoc(commentBefore(m, f.src)), docFrom: 'comment', docNode: -1, types: bare(), decorators: mod.match(/@\w+/g) || [] });
        fn.flags.override = /@Override/.test(mod); fn.flags.static = /\bstatic\b/.test(mod);
        params.forEach(p => { fn.locals.add(p.name); fn.types[p.name] = p.type; });
        b.cursor().iterate(x => {
          if (x.name === 'ObjectCreationExpression' && kid(x.node, 'ClassBody')) { const base = T(kids(x.node).find(y => /Type/.test(y.name))).replace(/<.*/s, ''); classDef(x.node, c, `${base} on line ${lineAt(f, x.from)}`); P.javaClass[`${base} on line ${lineAt(f, x.from)}`]?.bases.push(base); return false; }
          if (/^(LocalVariableDeclaration|Resource|ForSpec)$/.test(x.name)) {
            const nn = x.node, t = kids(nn).find(isType) || kid(nn, 'var'); if (!t && x.name === 'ForSpec') return;
            for (const v of kids(nn)) { const d = v.name === 'Definition' ? v : v.name === 'VariableDeclarator' ? kid(v, 'Definition') : null; if (d) { fn.locals.add(T(d)); fn.types[T(d)] ||= T(t) === 'var' ? T(v) : T(t); } }
          }
        });
        (c.methods[id] ||= []).push(fn);
      }
    }
  };
  for (const n of kids(f.tree.topNode)) if (/^(Class|Interface|Enum|Record)Declaration$/.test(n.name)) classDef(n, null);
}
export function javaResolver(P) {
  const T = (fn, n) => fn.file.src.slice(n.from, n.to);
  const cls = s => { for (const w of (s || '').match(/[A-Za-z_]\w*/g) || []) if (P.javaClass?.[w]) return P.javaClass[w]; return null; };
  const method = (c, name, d = 0) => { if (!c || d > 8) return null; if (c.methods[name]) return c.methods[name]; for (const b of c.bases) { const m = method(P.javaClass[b], name, d + 1); if (m) return m; } return null; };
  const attr = (c, v, d = 0) => !c || d > 8 ? null : c.attrs[v] ?? c.bases.map(b => attr(P.javaClass[b], v, d + 1)).find(Boolean) ?? attr(c.outer, v, d + 1);
  const pick = (m, n) => m.find(x => x.params.length === n) || m[0];
  const typeOf = (n, fn) => {
    if (!n) return null;
    if (n.name === 'this') return fn.cls;
    if (/^(Identifier|TypeName)$/.test(n.name)) { const v = T(fn, n); return fn.types[v] !== undefined ? cls(fn.types[v]) : attr(fn.cls, v) ? cls(attr(fn.cls, v)) : P.javaClass[v] || null; }
    if (n.name === 'FieldAccess') { const b = typeOf(n.firstChild, fn); return b ? cls(attr(b, T(fn, n.lastChild))) : P.javaClass[T(fn, n.lastChild)] || null; }
    if (n.name === 'MethodInvocation') { const r = target(n, fn); return r?.fn ? cls(r.fn.ret) : null; }
    if (n.name === 'super') return P.javaClass[fn.cls?.bases[0]] || null;
    if (n.name === 'ObjectCreationExpression') { const tn = kids(n).find(x => /Type/.test(x.name)); return tn ? cls(T(fn, tn)) : null; }
    if (n.name === 'ParenthesizedExpression') return typeOf(kids(n)[1], fn);
    return null;
  };
  const target = (n, fn) => {
    if (n.name === 'ObjectCreationExpression') { const tn = kids(n).find(x => /Type/.test(x.name) && x.name !== 'TypeArguments'); if (!tn) return null; const t = T(fn, tn).replace(/<.*/s, ''), c = P.javaClass[t.split('.').pop()]; return c ? { cls: c, argc: argc(n) } : { ext: 'new ' + t }; }
    if (n.name === 'MethodReference') { const c = typeOf(n.firstChild, fn), m = method(c, T(fn, n.lastChild)); return m ? { fn: m[0] } : null; }
    if (!kid(n, 'MethodName')) return null; const v = T(fn, kid(n, 'MethodName')), b = n.firstChild;
    if (b.name === 'MethodName') { for (let c = fn.cls; c; c = c.outer) { const m = method(c, v); if (m) return { fn: pick(m, argc(n)) }; } return { ext: v }; }
    const c = b.name === 'super' ? P.javaClass[fn.cls?.bases[0]] : typeOf(b, fn);
    if (c) { const m = method(c, v); return m ? { fn: pick(m, argc(n)) } : { ext: '.' + v }; }
    const base = T(fn, b); return { ext: /^[A-Z]\w*(\.\w+)*$/.test(base) ? base + '.' + v : '.' + v };
  };
  const argc = n => { const a = kids(kid(n, 'ArgumentList')); return a.length > 2 ? a.filter(x => x.name === ',').length + 1 : 0; };
  return { target, method };
}

/* ---------- calls, both languages ---------- */
export function linkBraces(P, R, fn, add) {
  const js = fn.lang === 'js', T = n => fn.file.src.slice(n.from, n.to), own = fn.file.bodies ||= new Set((P.byFile ||= Map.groupBy(P.fns, x => x.file)).get(fn.file).map(x => x.body && x.body.from + ':' + x.body.to));
  const waits = n => { // a small function written in place only runs when something calls it, unless it is called on the spot
    if (n.from === fn.body.from && n.to === fn.body.to) return false; if (!js) return n.name === 'LambdaExpression'; if (!FN.test(n.name) || own.has(n.lastChild.from + ':' + n.lastChild.to)) return false;
    let p = n.parent; while (p?.name === 'ParenthesizedExpression') p = p.parent; return !(p?.name === 'CallExpression' && p.firstChild.to >= n.to) && !(p?.parent?.name === 'NewExpression' && /^new\s+Promise\b/.test(T(p.parent).slice(0, 20)));
  };
  const visit = (n, st) => {
    if (!(n.from === fn.body.from && n.to === fn.body.to) && own.has(n.from + ':' + n.to)) return; // the body of another function
    if (/^(ClassDeclaration|ImportDeclaration|TypeAnnotation|Modifiers|ParamList|FormalParameters)$/.test(n.name)) return;
    const branch = /^(If|Switch|Try|TryWithResources)Statement$|^(ConditionalExpression|TernaryExpression)$/.test(n.name), loop = /^(For|While|Do|EnhancedFor)Statement$/.test(n.name);
    const isCall = js ? n.name === 'CallExpression' : n.name === 'MethodInvocation', isNew = js ? n.name === 'NewExpression' : n.name === 'ObjectCreationExpression';
    const each = isCall && /\.(forEach|map|filter|reduce|some|every|flatMap)$/.test(T(n.firstChild).slice(-12)) || (!js && isCall && /^(forEach|map|filter)$/.test(T(kid(n, 'MethodName') || n.firstChild)));
    const held = st.held || waits(n); let i = 0;
    for (let c = n.firstChild; c; c = c.nextSibling, i++) {
      const isBody = /^(Block|SwitchBody|SwitchBlock)$|Statement$|^CatchClause$/.test(c.name);
      const cond = branch && (/Expression$/.test(n.name) ? i > 1 : /^Try/.test(n.name) ? c.name === 'CatchClause' : isBody);
      visit(c, { loop: st.loop || (loop && isBody) || (each && /^Arg/.test(c.name)), cond: st.cond || cond, held });
    }
    if (isCall) add(n, R.target(js ? n.firstChild : n, fn), 'call', st);
    else if (isNew) add(n, js ? R.target(kids(n)[1], fn) || { ext: 'new' } : R.target(n, fn), 'call', st, true);
    else if (!js && n.name === 'MethodReference') { const r = R.target(n, fn); if (r) add(n, r, 'ref', st); }
    else if (js && (n.name === 'VariableName' || (n.name === 'MemberExpression' && /^this\b/.test(T(n))))) {
      const p = n.parent; if (!p || (/^(CallExpression|NewExpression)$/.test(p.name) && p.lastChild.from !== n.from && p.firstChild.to >= n.to) || p.name === 'MemberExpression' || p.name === 'NewExpression') return;
      if (p.name === 'AssignmentExpression' && p.firstChild.from === n.from) return;
      const jsx = /^JSX/.test(p.name), r = R.target(n, fn);
      if (r?.fn && !r.guess && r.fn !== fn) add(n, r, r.fn.flags.property || jsx ? 'call' : 'ref', st);
    } else if (js && n.name === 'JSXIdentifier' && /^[A-Z]/.test(T(n)) && !/Close/.test(n.parent.name)) { const r = R.top(fn.file, T(n)); if (r && !r.ext && !r.mod && !r.isClass) add(n, { fn: r }, 'call', st); }
  };
  visit(fn.body, { loop: false, cond: false });
}

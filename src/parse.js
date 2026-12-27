// Reads Python, notebook and C/C++ (ROOT) source and works out every function
// and how the functions call each other. No code is ever run.
import { parser as pyParser } from '@lezer/python';
import { parser as cppParser } from '@lezer/cpp';
import { bare, kids, kid, isComment, stringBody, commentBefore, parseDoc, lineAt, addFn, COMMON, notebookToPython } from './common.js';
import { parseJs, parseJava, extractJs, extractJava, jsResolver, javaResolver, linkBraces, jsScript } from './jsjava.js';
import { extractShell, extractMatlab, linkPending } from './shellmatlab.js';
import { extractHtml, extractCss, linkWeb } from './web.js';

export const LANGS = { py: 'Python', cpp: 'C++', js: 'JavaScript', java: 'Java', html: 'HTML', css: 'CSS', sh: 'Shell', m: 'MATLAB' };
const EXT = { py: 'py|pyw|ipynb', cpp: 'c|cc|cpp|cxx|c\\+\\+|h|hh|hpp|hxx|icc|ipp', js: 'js|mjs|cjs|jsx|ts|tsx|mts|cts', java: 'java', html: 'html?|xhtml', css: 'css', sh: 'sh|bash|zsh|ksh', m: 'm' };
const EXT_RE = Object.entries(EXT).map(([k, v]) => [k, new RegExp('\\.(' + v + ')$', 'i')]);
export const langOf = (path, text = '') => {
  if (/\.min\.(js|css)$|\.d\.ts$/i.test(path)) return null;
  const hit = EXT_RE.find(([, re]) => re.test(path))?.[0];
  if (hit === 'm' && /^\s*(#import|@interface|@implementation)/m.test(text)) return null; // Objective-C
  return hit || (!/\.\w+$/.test(path) && /^#!.*\b(ba|z|k|da)?sh\b/.test(text) ? 'sh' : null);
};

// `const string & /*name*/ = "x"` trips the grammar, so show it the name. Same length, so positions still match.
const unhide = s => s.replace(/([&*\w>]\s*)\/\*(\s*\w+\s*)\*\/(?=\s*=[^=])/g, '$1  $2  ');
export function parseProject(input) {
  const P = { files: [], fns: [], classes: [], edges: [], skipped: [] };
  const extract = { py: extractPy, cpp: extractCpp, js: extractJs, java: extractJava, html: extractHtml, css: extractCss, sh: extractShell, m: extractMatlab };
  for (const { path, text } of input) {
    const lang = langOf(path, text);
    if (!lang) continue;
    let src = text.replace(/\r\n?/g, '\n').replace(/^\uFEFF/, '');
    try { if (/\.ipynb$/i.test(path)) src = notebookToPython(src); }
    catch { P.skipped.push({ path, why: 'not a readable notebook' }); continue; }
    const f = { path, lang, src, lines: [0], top: bare(), imports: bare(), stars: [], types: bare(), assigns: bare(), id: P.files.length };
    for (let i = src.indexOf('\n'); i >= 0; i = src.indexOf('\n', i + 1)) f.lines.push(i + 1);
    const tree = { py: s => pyParser.parse(s), cpp: s => cppParser.parse(unhide(s)), js: parseJs, java: parseJava }[lang];
    if (tree) f.tree = tree(src, path);
    const n = P.fns.length, k = P.classes.length;
    try { extract[lang](P, f); P.files.push(f); }
    catch (e) { P.fns.length = n; P.classes.length = k; P.skipped.push({ path, why: 'could not be read (' + e.message + ')' }); }
  }
  finishCppClasses(P);
  P.pathMap = new Map(P.files.map(f => [f.path, f]));
  const R = { py: resolver(P), js: jsResolver(P), java: javaResolver(P) }; R.cpp = R.py;
  const byFile = Map.groupBy(P.fns, x => x.file), ensure = f => { const own = byFile.get(f) || [], s = f.script || f.primary || own.find(x => x.name === 'main') || own.find(x => x.name === f.path.split('/').pop().replace(/\.\w+$/, '')); if (s || f.lang !== 'js') return s || null; const j = jsScript(P, f); j.callAt = new Map(); return j; };
  for (const fn of [...P.fns]) try { linkFn(P, R, fn, ensure); } catch (e) { P.skipped.push({ path: fn.file.path, why: `the calls made by ${fn.name} could not be followed` }); }
  linkRuns(P, ensure, byFile);
  finish(P);
  return P;
}

// Programs started from other code: a shell script running a Python file or a ROOT macro, subprocess calls and so on.
const STARTS = /subprocess|^os\.(system|popen|exec|spawn)|Popen|runpy|child_process|^(exec|execSync|spawn|spawnSync|execFile|fork|system|run|source|Worker|importScripts)$|ProcessBuilder|\.exec$|gSystem|\.(Exec|LoadMacro|Macro|ProcessLine|ProcessLineSync|ProcessFile)$/;
function linkRuns(P, ensure, byFile) {
  const byBase = new Map(); for (const f of P.files) { const b = f.path.split('/').pop(); byBase.set(b, byBase.has(b) ? null : f); }
  const find = (w, fn) => {
    const m = /([\w./${}()"'-]*?)([\w.+-]+\.(?:py|ipynb|sh|bash|zsh|C|cc|cpp|cxx|js|mjs|ts|m|java))\b/i.exec(w); if (!m) return null;
    const rel = [...fn.file.path.split('/').slice(0, -1), ...(m[1].replace(/["'${}()]/g, '') + m[2]).split('/')].reduce((a, s) => (s === '..' ? a.pop() : s && s !== '.' && a.push(s), a), []).join('/');
    const tail = /\//.test(m[1]) && '/' + (m[1].replace(/^.*[}"')]\/?/, '') + m[2]).replace(/^[./]+/, ''); return P.pathMap.get(rel) || byBase.get(m[2]) || (tail && P.files.find(f => f.path.endsWith(tail))) || null;
  };
  for (const fn of [...P.fns]) {
    const hits = [];
    if (fn.lang === 'sh') for (const w of fn.words) {
      if (w.v[0] === '#' || /^-/.test(w.v) || /^(rm|echo|printf|cp|mv|mkdir|ls|cat|grep|sed|chmod|touch|tar|git|scp|rsync|vim?|nano|diff|wc|head|tail)$/.test(w.first)) continue;
      let t = find(w.v, fn), to = null;
      if (!t && w.first === 'java' && w.prev !== undefined && P.javaClass?.[w.v.split('.').pop()]) to = P.javaClass[w.v.split('.').pop()].methods.main?.[0];
      if (!t && w.prev === '-m' && /^python/.test(w.first)) t = P.files.find(f => f.lang === 'py' && ('/' + f.path).endsWith('/' + w.v.replace(/\./g, '/') + '.py'));
      if (t && t !== fn.file) to = ensure(t); if (to) hits.push({ to, at: w.from, loop: w.loop, cond: w.cond, bg: w.bg });
    }
    else if (/^(py|js|java|cpp|m)$/.test(fn.lang)) {
      const starters = fn.calls.filter(c => c.ext && STARTS.test(c.ext)); if (!starters.length) continue;
      const own = fn.file.src.slice(fn.from, fn.to);
      for (const m of own.matchAll(/(["'`])((?:(?!\1)[^\\\n]|\\.)*)\1/g)) { const t = find(m[2], fn); if (!t || t === fn.file || /^\s*$/.test(m[2])) continue; const at = fn.from + m.index; if (fn.kind === 'script' && byFile.get(fn.file)?.some(x => x !== fn && at >= x.from && at < x.to)) continue; const to = ensure(t), s = starters.find(c => c.at <= at && c.end >= at) || starters[0]; if (to) hits.push({ to, at, loop: s.loop, cond: s.cond }); }
    }
    for (const h of hits) if (h.to !== fn) fn.calls.push({ at: h.at, end: h.at, line: lineAt(fn.file, h.at), loop: h.loop, cond: h.cond, bg: !!h.bg, how: 'runs', fn: h.to, ext: null });
  }
}

/* ---------- Python ---------- */
function extractPy(P, f) {
  const T = n => n ? f.src.slice(n.from, n.to) : '';
  const importStmt = n => {
    const c = kids(n), from = c[0]?.name === 'from';
    if (!from) {
      let mod = '', alias = '', as = false;
      const push = () => { if (mod) f.imports[alias || mod.split('.')[0]] = alias ? { mod } : { mod: mod.split('.')[0], full: mod }; mod = alias = ''; as = false; };
      for (const x of c.slice(1)) x.name === ',' ? push() : x.name === 'as' ? as = true : as ? alias = T(x) : mod += T(x);
      return push();
    }
    let mod = '', i = 1;
    for (; i < c.length && c[i].name !== 'import'; i++) mod += T(c[i]);
    let name = '', alias = '', as = false;
    const push = () => { if (name === '*') f.stars.push(mod); else if (name) f.imports[alias || name] = { mod, sym: name }; name = alias = ''; as = false; };
    for (const x of c.slice(i + 1)) /^[,()]$/.test(x.name) ? (x.name === ',' && push()) : isComment(x) ? 0 : x.name === 'as' ? as = true : as ? alias = T(x) : name = T(x);
    push();
  };
  const assigned = (n, scope) => { // names bound by an assignment-like node
    const c = kids(n);
    if (n.name === 'AssignStatement') {
      const eq = c.findIndex(x => x.name === 'AssignOp'), rhs = eq < 0 ? null : c[c.length - 1];
      const lhs = c.slice(0, eq < 0 ? c.length : c.findLastIndex(x => x.name === 'AssignOp'));
      const ann = lhs.find(x => x.name === 'TypeDef');
      for (const x of lhs) {
        if (x.name === 'VariableName') { scope.locals?.add(T(x)); (scope.assigns[T(x)] ||= []).push({ rhs, ann }); }
        else if (x.name === 'TupleExpression') kids(x).forEach(y => y.name === 'VariableName' && scope.locals?.add(T(y)));
        else if (x.name === 'MemberExpression' && scope.cls && T(x.firstChild) === scope.self && x.lastChild.name === 'PropertyName') (scope.cls.attrs[T(x.lastChild)] ||= []).push({ rhs, ann, fn: scope });
      }
    } else if (n.name === 'ForStatement') {
      for (const x of c.slice(1)) { if (x.name === 'in') break; (x.name === 'TupleExpression' ? kids(x) : [x]).forEach(y => y.name === 'VariableName' && scope.locals?.add(T(y))); }
    } else if (n.name === 'WithStatement') {
      c.forEach((x, i) => { if (x.name === 'as' && c[i + 1]?.name === 'VariableName') { scope.locals?.add(T(c[i + 1])); (scope.assigns[T(c[i + 1])] ||= []).push({ rhs: c[i - 1] }); } });
    }
  };
  const params = pl => {
    const out = []; let cur = null, star = '';
    for (const x of kids(pl)) {
      if (/^[(),/]$/.test(x.name)) { cur = null; star = ''; }
      else if (x.name === '*' || x.name === '**') star = x.name;
      else if (x.name === 'AssignOp') { if (cur) cur.eq = true; }
      else if (x.name === 'TypeDef' && cur) { cur.type = T(x).replace(/^:\s*/, ''); cur.ann = x; }
      else if (cur?.eq) cur.def = T(x);
      else if (x.name === 'VariableName') out.push(cur = { name: T(x), star, type: '' });
    }
    return out;
  };
  // ctx: scope = function (or file) that owns the names, cls = class body we are directly in
  const walk = (n, ctx) => {
    for (const c of kids(n)) {
      if (c.name === 'ImportStatement') importStmt(c);
      else if (c.name === 'FunctionDefinition') def(c, c, [], ctx);
      else if (c.name === 'ClassDefinition') cls(c, c, ctx);
      else if (c.name === 'DecoratedStatement') {
        const decs = kids(c).filter(x => x.name === 'Decorator').map(x => T(x).trim());
        const d = kid(c, 'FunctionDefinition'), k = kid(c, 'ClassDefinition');
        if (d) def(d, c, decs, ctx); else if (k) cls(k, c, ctx);
      } else {
        if (/Statement$/.test(c.name)) {
          if (ctx.cls && ctx.inClass) { // class-level fields
            const t = kids(c)[0];
            if (c.name === 'AssignStatement' && t.name === 'VariableName') (ctx.cls.attrs[T(t)] ||= []).push({ rhs: kid(c, 'AssignOp') ? c.lastChild : null, ann: kid(c, 'TypeDef') });
          } else assigned(c, ctx.scope);
        }
        if (/Statement$|^Body$/.test(c.name)) walk(c, ctx);
      }
    }
  };
  const def = (n, outer, decorators, ctx) => {
    const body = kid(n, 'Body'), name = T(kid(n, 'VariableName')), pl = kid(n, 'ParamList');
    if (!name) return;
    const owner = ctx.scope === f ? null : ctx.scope, inClass = ctx.inClass ? ctx.cls : null;
    const first = kids(body).find(x => x.name !== ':' && !isComment(x));
    const isDoc = first?.name === 'ExpressionStatement' && /String$/.test(first.firstChild?.name) && !first.firstChild.nextSibling;
    const retN = kids(n).find(x => x.name === 'TypeDef');
    const fn = addFn(P, f, {
      name, kind: inClass ? (name === '__init__' ? 'constructor' : 'method') : 'function', cls: inClass || null, parent: owner && !inClass ? owner : null,
      from: outer.from, to: n.to, head: n.from, body, decorators, params: params(pl), ret: retN ? T(retN).replace(/^->\s*/, '') : '', retAnn: retN,
      doc: parseDoc(isDoc ? stringBody(T(first.firstChild)) : commentBefore(outer, f.src)), docFrom: isDoc ? 'docstring' : 'comment', docNode: isDoc ? first.from : -1,
    });
    fn.flags.async = !!kid(n, 'async');
    fn.flags.property = decorators.some(d => /^@(\w+\.)*(cached_)?property\b|\.(setter|getter)\b/.test(d));
    fn.flags.static = decorators.some(d => /^@staticmethod/.test(d));
    fn.params.forEach(p => fn.locals.add(p.name));
    if (inClass && !fn.flags.static) fn.self = fn.params[0]?.name;
    else if (owner?.self) { fn.outerSelf = owner.self; }
    if (inClass) (inClass.methods[name] ||= []).push(fn);
    else if (owner) owner.inner[name] = fn; else f.top[name] = fn;
    walk(body, { scope: fn, cls: null });
  };
  const cls = (n, outer, ctx) => {
    const name = T(kid(n, 'VariableName')), args = kid(n, 'ArgList');
    const first = kids(kid(n, 'Body')).find(x => x.name !== ':' && !isComment(x));
    const c = { isClass: true, name, file: f, methods: bare(), attrs: bare(), bases: kids(args).filter(x => /^(VariableName|MemberExpression)$/.test(x.name)), scope: ctx.scope, line: lineAt(f, outer.from), from: outer.from,
      doc: first?.name === 'ExpressionStatement' && first.firstChild?.name === 'String' ? stringBody(T(first.firstChild)) : '', dataclass: outer !== n && /@(\w+\.)?dataclass/.test(f.src.slice(outer.from, n.from)) };
    P.classes.push(c);
    if (ctx.scope === f) f.top[name] ||= c; else ctx.scope.inner[name] = c;
    walk(kid(n, 'Body'), { scope: ctx.scope, cls: c, inClass: true });
  };
  walk(f.tree.topNode, { scope: f, cls: null });

  // Code that runs when the file itself is run becomes its own box in the workflow.
  const active = kids(f.tree.topNode).some(c => /Statement$/.test(c.name) && !/^(Import|Decorated)/.test(c.name) && !/^Assign/.test(c.name) && (/^(For|While|With)/.test(c.name) || hasCall(c)));
  if (active) {
    const base = f.path.split('/').pop();
    const fn = addFn(P, f, { name: base, kind: 'script', from: 0, to: f.src.length, head: 0, body: f.tree.topNode, assigns: f.assigns });
    const first = kids(f.tree.topNode).find(x => !isComment(x));
    const isDoc = first?.name === 'ExpressionStatement' && /String$/.test(first.firstChild?.name);
    fn.doc = parseDoc(isDoc ? stringBody(T(first.firstChild)) : ''); fn.docFrom = 'docstring'; fn.docNode = isDoc ? first.from : -1;
    fn.qual = base; f.script = fn;
  }
}
function hasCall(n) { let y = false; const c = n.cursor(), end = n.to; do { if (c.from >= end) break; if (c.name === 'CallExpression') { y = true; break; } } while (c.next()); return y; }

/* ---------- C and C++ ---------- */
const NOT_NAMES = new Set(['if', 'for', 'while', 'switch', 'return', 'else', 'catch', 'sizeof', 'defined']);
const declName = n => { // deepest declared identifier
  if (!n) return null;
  if (/^(Identifier|FieldIdentifier|ScopedIdentifier|DestructorName|OperatorName|TemplateFunction)$/.test(n.name)) return n;
  for (const c of kids(n)) { if (/ParameterList|ArgumentList|InitializerList/.test(c.name)) continue; if (/Declarator$|Identifier$|Name$/.test(c.name) && !/^(Type|Namespace|ScopedType)/.test(c.name)) { const r = declName(c); if (r) return r; } }
  return null;
};
const fnDeclarator = n => { for (const c of kids(n)) { if (c.name === 'FunctionDeclarator') return c; if (/^(Pointer|Reference|Parenthesized)Declarator$/.test(c.name)) { const r = fnDeclarator(c); if (r) return r; } } return null; };

function extractCpp(P, f) {
  const T = n => n ? f.src.slice(n.from, n.to) : '';
  const squash = s => s.replace(/\s+/g, ' ').trim();
  P.cppDecl ||= bare(); P.cppClass ||= bare(); P.cppFree ||= bare(); P.cppNs ||= new Set();
  const params = pl => kids(pl).filter(x => /ParameterDeclaration$/.test(x.name) || x.name === '...').map(x => {
    if (x.name === '...') return { name: '...', type: '' };
    const d = kids(x).find(y => /Declarator$|^Identifier$/.test(y.name)), id = declName(d);
    const def = /^Optional/.test(x.name) ? T(x.lastChild) : undefined;
    const type = squash(f.src.slice(x.from, id ? id.from : def !== undefined ? x.lastChild.from : x.to)).replace(/=\s*$/, '').trim();
    return { name: T(id), type, def };
  }).filter(p => p.type !== 'void' || p.name);
  const getClass = (name, make = true) => P.cppClass[name] || (make ? (P.classes.push(P.cppClass[name] = { isClass: true, cpp: true, name, file: f, methods: bare(), attrs: bare(), bases: [], doc: '', known: false }), P.cppClass[name]) : null);
  const walk = (n, ctx) => {
    for (const c of kids(n)) {
      if (c.name === 'NamespaceDefinition') { const id = kid(c, 'Identifier', 'ScopedNamespaceIdentifier', 'NamespaceIdentifier'); if (id) P.cppNs.add(T(id).split('::').pop()); walk(kid(c, 'CompoundStatement') || c, ctx); }
      else if (/^(LinkageSpecification|TemplateDeclaration|⚠)$/.test(c.name)) walk(c, { ...ctx, outer: c.name === 'TemplateDeclaration' ? c : null });
      else if (c.name === 'CompoundStatement' && !ctx.fn) walk(c, ctx);
      else if (/^(Class|Struct)Specifier$/.test(c.name)) classSpec(c, ctx);
      else if (c.name === 'FunctionDefinition') def(c, ctx);
      else if (/^(Declaration|FieldDeclaration|TypeDefinition)$/.test(c.name)) decl(c, ctx);
    }
  };
  const classSpec = (n, ctx) => {
    const id = kid(n, 'TypeIdentifier', 'ScopedTypeIdentifier', 'TemplateType'), list = kid(n, 'FieldDeclarationList');
    if (!id || !list) return;
    const c = getClass(T(id).replace(/<.*/, '').split('::').pop());
    c.known = true; c.file = f; c.from = n.from; c.line = lineAt(f, n.from); c.doc = commentBefore(ctx.outer || n, f.src);
    c.bases = kids(kid(n, 'BaseClassClause')).filter(x => /TypeIdentifier$|TemplateType/.test(x.name)).map(x => T(x).replace(/<.*/, '').split('::').pop());
    walk(list, { cls: c });
  };
  const decl = (n, ctx) => {
    for (const s of kids(n)) if (/^(Class|Struct)Specifier$/.test(s.name)) classSpec(s, ctx);
    const fd = fnDeclarator(n);
    if (fd) { // a prototype: keep its comment and flags for the real definition
      const name = T(fd.firstChild), key = (ctx.cls ? ctx.cls.name + '::' : '') + name.split('::').pop(), text = T(n);
      const d = P.cppDecl[key] ||= {};
      d.doc ||= commentBefore(ctx.outer || n, f.src); d.virtual ||= /\bvirtual\b/.test(text); d.override ||= /\boverride\b/.test(text);
      (d.params ||= []).push(params(kid(fd, 'ParameterList')));
      return;
    }
    const type = kids(n).find(x => /TypeIdentifier$|TemplateType|PrimitiveType/.test(x.name));
    if (!type) return;
    for (const x of kids(n)) if (x.from > type.from) { const id = declName(x); if (id) { if (ctx.cls) ctx.cls.attrs[T(id)] = T(type); else f.types[T(id)] = T(type); } }
  };
  const def = (n, ctx) => {
    const fd = fnDeclarator(n), body = kid(n, 'CompoundStatement') || kid(kid(n, 'TryStatement'), 'CompoundStatement');
    if (!fd || !body) return;
    const id = fd.firstChild, parts = squash(T(id)).replace(/<[^<>]*>/g, '').split('::');
    const name = parts.pop().trim(), q = parts.pop();
    if (!name || NOT_NAMES.has(name)) return;
    const cls = ctx.cls || (q && !(P.cppNs.has(q) && !P.cppClass[q]) ? getClass(q) : null);
    const outer = ctx.outer || n;
    const ret = squash(f.src.slice(n.from, fd.from)).replace(/\b(static|inline|virtual|explicit|constexpr|extern)\b\s*/g, '').trim();
    const own = commentBefore(outer, f.src);
    const fn = addFn(P, f, { name, cls, kind: cls ? (name === cls.name ? 'constructor' : name[0] === '~' ? 'destructor' : 'method') : 'function', from: outer.from, to: n.to, head: fd.from, body, params: params(kid(fd, 'ParameterList')), ret, init: kid(n, 'FieldInitializerList'), doc: parseDoc(own), docFrom: 'comment', docNode: -1 });
    fn.flags.virtual = /\bvirtual\b/.test(f.src.slice(n.from, fd.from)); fn.flags.override = /\boverride\b/.test(f.src.slice(fd.from, body.from));
    fn.types = bare(); fn.params.forEach(p => { fn.locals.add(p.name); fn.types[p.name] = p.type; });
    const c = body.cursor();
    do {
      if (c.from >= body.to) break;
      if (c.name === 'Declaration' || c.name === 'ForRangeLoop') {
        const d = c.node, t = kids(d).find(x => /TypeIdentifier$|TemplateType|PrimitiveType|^auto$/.test(x.name));
        for (const x of kids(d)) if (t && x.from > t.from && /Declarator$|^Identifier$/.test(x.name)) {
          const v = declName(x); if (!v || fn.types[T(v)]) { if (c.name === 'ForRangeLoop') break; continue; }
          fn.locals.add(T(v)); fn.types[T(v)] = t.name === 'auto' ? T(x) : T(t);
          if (c.name === 'ForRangeLoop') break;
        }
      }
    } while (c.next());
    if (cls) (cls.methods[name] ||= []).push(fn); else (P.cppFree[name] ||= []).push(fn);
  };
  walk(f.tree.topNode, {});
  f.includes = new Set([...f.src.matchAll(/^\s*#\s*include\s*[<"]([^>"]+)[>"]/gm)].map(m => m[1].split('/').pop()));
}
function finishCppClasses(P) {
  for (const fn of P.fns) if (fn.lang === 'cpp') {
    const d = P.cppDecl?.[(fn.cls ? fn.cls.name + '::' : '') + fn.name];
    if (!d) continue;
    if (!fn.doc && d.doc) fn.doc = parseDoc(d.doc);
    fn.flags.virtual ||= d.virtual; fn.flags.override ||= d.override;
    const match = d.params?.find(p => p.length === fn.params.length);
    match?.forEach((p, i) => { if (p.def !== undefined) fn.params[i].def ??= p.def; });
  }
}

/* ---------- who calls whom ---------- */
function resolver(P) {
  const mods = new Map();
  for (const f of P.files) if (f.lang === 'py') { const m = f.path.replace(/\.(pyw?|ipynb)$/i, '').replace(/\/__init__$/, '').split('/'); f.modParts = m; f.isPkg = /__init__\.py$/.test(f.path); mods.set(m.join('.'), f); }
  // Every way a module can be named from further in, such as b.c and c for a.b.c, so that finding one does not mean looking at them all.
  const endings = new Map(); for (const [k, f] of mods) for (let i = k.indexOf('.'); i >= 0; i = k.indexOf('.', i + 1)) { const e = k.slice(i + 1); endings.has(e) ? endings.get(e).push(f) : endings.set(e, [f]); }
  const findMod = (mod, from) => { const seen = from.found ||= new Map(); let r = seen.get(mod); if (r === undefined) seen.set(mod, r = searchMod(mod, from)); return r; };
  const searchMod = (mod, from) => {
    const rel = /^\.+/.exec(mod);
    if (rel) { const base = from.modParts.slice(0, from.modParts.length - (from.isPkg ? 0 : 1) - (rel[0].length - 1)); const rest = mod.slice(rel[0].length); return mods.get([...base, ...(rest ? rest.split('.') : [])].join('.')) || null; }
    for (let i = from.modParts.length - 1; i >= 0; i--) { const m = mods.get([...from.modParts.slice(0, i), mod].join('.')); if (m && m !== from) return m; }
    const hit = (endings.get(mod) || []).filter(f => f !== from);
    return hit.length === 1 ? hit[0] : null;
  };
  const inFile = (f, name, depth = 0) => { if (depth) return lookIn(f, name, depth); const seen = f.names ||= new Map(); let r = seen.get(name); if (r === undefined) seen.set(name, r = lookIn(f, name, 0)); return r; };
  const lookIn = (f, name, depth) => {
    if (depth > 5) return null;
    if (f.top[name]) return f.top[name];
    const im = f.imports[name];
    if (im) {
      if (!im.sym) { const m = findMod(im.full && im.full !== im.mod ? im.mod : im.mod, f); return m ? { mod: m } : { ext: im.mod }; }
      const m = findMod(im.mod, f);
      if (m) { const r = m.top[im.sym] || (m.imports[im.sym] && inFile(m, im.sym, depth + 1)); if (r) return r; }
      const sub = findMod(im.mod.replace(/\.*$/, d => d) + (/\.$/.test(im.mod) ? '' : '.') + im.sym, f);
      if (sub) return { mod: sub };
      return m ? null : { ext: im.mod + '.' + im.sym };
    }
    for (const s of f.stars) { const m = findMod(s, f), r = m && inFile(m, name, depth + 1); if (r) return r; }
    return null;
  };
  const byName = (name, fn) => {
    for (let s = fn; s; s = s.parent) { if (s.inner[name]) return s.inner[name]; if (s.kind !== 'script' && s.locals.has(name)) return { local: true }; }
    return inFile(fn.file, name) || null;
  };
  const text = (fn, n) => fn.file.src.slice(n.from, n.to);
  const baseClasses = c => c.cpp ? c.bases.map(b => P.cppClass[b]).filter(Boolean) : c.bases.map(b => { const parts = c.file.src.slice(b.from, b.to).split('.'); let r = inFile(c.file, parts[0]); for (const p of parts.slice(1)) r = r?.mod ? inFile(r.mod, p) : null; return r?.isClass ? r : null; }).filter(Boolean);
  const method = (c, name, seen = new Set()) => { if (!c || seen.has(c)) return null; seen.add(c); if (c.methods[name]) return c.methods[name]; for (const b of baseClasses(c)) { const r = method(b, name, seen); if (r) return r; } return null; };
  const attr = (c, name, seen = new Set()) => { if (!c || seen.has(c)) return null; seen.add(c); if (c.attrs[name]) return c.attrs[name]; for (const b of baseClasses(c)) { const r = attr(b, name, seen); if (r) return r; } return null; };
  const selfClass = (fn, name) => { for (let s = fn; s; s = s.parent) if (s.self) return s.self === name ? s.cls : null; return null; };

  // Which classes have a method of this name.
  const owners = { py: new Map(), cpp: new Map() }; for (const c of P.classes) { const m = c.cpp ? owners.cpp : owners.py; for (const k in c.methods) m.has(k) ? m.get(k).push(c) : m.set(k, [c]); }
  let depth = 0;
  const annType = (ann, fn) => { if (!ann) return null; for (const w of text(fn, ann).match(/[A-Za-z_]\w*/g) || []) { const r = inFile(fn.file, w); if (r?.isClass) return r; } return null; };
  const fromAssigns = (list, fn) => { for (const a of list || []) { const owner = a.fn || fn, t = annType(a.ann, owner) || (a.rhs && typeOf(a.rhs, owner)); if (t) return t; } return null; };
  const typeOf = (n, fn) => {
    if (depth > 12) return null; depth++;
    try {
      if (n.name === 'VariableName') {
        const v = text(fn, n), c = selfClass(fn, v); if (c) return c;
        for (let s = fn; s; s = s.parent) {
          const p = s.params.find(p => p.name === v); if (p) return annType(p.ann, s);
          if (s.assigns[v]) return fromAssigns(s.assigns[v], s);
        }
        return fromAssigns(fn.file.assigns[v], fn);
      }
      if (n.name === 'MemberExpression' && n.lastChild.name === 'PropertyName') { const b = typeOf(n.firstChild, fn), p = text(fn, n.lastChild); if (!b) return null; const m = method(b, p)?.[0]; return m?.flags.property ? annType(m.retAnn, m) : fromAssigns(attr(b, p), fn); }
      if (n.name === 'CallExpression') { const r = pyTarget(n.firstChild, fn); if (r?.cls) return r.cls; if (r?.fn) return annType(r.fn.retAnn, r.fn); }
      if (n.name === 'ParenthesizedExpression' || n.name === 'AwaitExpression') return typeOf(kids(n)[1], fn);
      if (n.name === 'ConditionalExpression') return typeOf(n.firstChild, fn) || typeOf(n.lastChild, fn);
      return null;
    } finally { depth--; }
  };
  // What a Python name or dotted name points at.
  const pyTarget = (n, fn) => {
    if (n.name === 'VariableName') {
      const r = byName(text(fn, n), fn);
      if (!r) return { ext: text(fn, n) };
      return r.isClass ? { cls: r } : r.ext ? r : r.mod ? { mod: r.mod } : r.local ? { local: true } : { fn: r };
    }
    if (n.name !== 'MemberExpression' || n.lastChild.name !== 'PropertyName') return null;
    const name = text(fn, n.lastChild), b = n.firstChild;
    if (b.name === 'CallExpression' && text(fn, b.firstChild) === 'super') { const s = selfOwner(fn); for (const c of s ? baseClasses(s) : []) { const m = method(c, name); if (m) return { fn: m[0] }; } return { ext: 'super.' + name, up: true }; }
    const base = /^(VariableName|MemberExpression)$/.test(b.name) ? pyTarget(b, fn) : null;
    if (base?.mod) { const r = inFile(base.mod, name); return !r ? null : r.isClass ? { cls: r } : r.mod || r.ext ? r : { fn: r }; }
    if (base?.cls) { const m = method(base.cls, name); return m ? { fn: m[0] } : { ext: '.' + name }; }
    if (base?.ext && !base.up && base.ext[0] !== '.' && inFile(fn.file, rootName(b, fn))) return { ext: base.ext + '.' + name };
    const t = typeOf(b, fn);
    if (t) { const m = method(t, name); return m ? { fn: m[0] } : { ext: '.' + name, on: t }; }
    const only = !COMMON.has(name) && owners.py.get(name);
    if (only?.length === 1 && !(fn.self && text(fn, b) === fn.self)) return { fn: only[0].methods[name][0], guess: true };
    return { ext: '.' + name };
  };
  const rootName = (n, fn) => { while (n.name === 'MemberExpression') n = n.firstChild; return text(fn, n); };
  const selfOwner = fn => { for (let s = fn; s; s = s.parent) if (s.cls) return s.cls; return null; };

  /* C++ */
  const cppType = (s, d = 0) => { for (const w of (s || '').match(/[A-Za-z_]\w*/g)?.reverse() || []) if (P.cppClass?.[w]?.known || (P.cppClass?.[w] && Object.keys(P.cppClass[w].methods).length)) return P.cppClass[w]; return null; };
  const cppTypeOf = (n, fn) => {
    if (!n) return null;
    if (n.name === 'this') return fn.cls;
    if (n.name === 'Identifier') { const v = text(fn, n); return cppType(fn.types[v] ?? attr(fn.cls, v) ?? fn.file.types[v] ?? ''); }
    if (n.name === 'FieldExpression') { const b = cppTypeOf(n.firstChild, fn); return b ? cppType(attr(b, text(fn, n.lastChild)) || '') : null; }
    if (n.name === 'CallExpression') { const r = cppTarget(n.firstChild, fn, 0); return r?.fn ? cppType(r.fn.ret) : r?.cls || null; }
    if (/^(ParenthesizedExpression|PointerExpression|SubscriptExpression|NewExpression|CastExpression)$/.test(n.name)) return /New|Cast/.test(n.name) ? cppType(text(fn, kid(n, 'TypeIdentifier', 'ScopedTypeIdentifier', 'TypeDescriptor') || n)) : cppTypeOf(kids(n).find(x => /Expression$|^Identifier$|^this$/.test(x.name)), fn);
    return null;
  };
  const pick = (list, n) => list.find(f => n <= f.params.length && n >= f.params.filter(p => p.def === undefined && p.name !== '...').length) || list[0];
  // Several files may define the same function: prefer this file, then files it includes.
  const free = (v, fn, argc) => { const all = P.cppFree[v], same = all.filter(x => x.file === fn.file), inc = same.length ? same : all.filter(x => fn.file.includes?.has(x.file.path.split('/').pop())); return { fn: pick(inc.length ? inc : all, argc), guess: !inc.length && new Set(all.map(x => x.file)).size > 1 }; };
  const cppTarget = (n, fn, argc) => {
    if (n.name === 'TemplateFunction') { const id = text(fn, n.firstChild); if (/^make_(unique|shared)$/.test(id.split('::').pop())) { const c = cppType(text(fn, n.lastChild)); return c ? { cls: c } : { ext: id }; } return cppTarget(n.firstChild, fn, argc); }
    if (n.name === 'Identifier') {
      const v = text(fn, n); if (fn.locals.has(v)) return { local: true };
      const m = fn.cls && method(fn.cls, v); if (m) return { fn: pick(m, argc) };
      if (P.cppFree?.[v]) return free(v, fn, argc);
      if (P.cppClass?.[v]?.known) return { cls: P.cppClass[v] };
      return { ext: v };
    }
    if (n.name === 'ScopedIdentifier') {
      const parts = text(fn, n).replace(/\s|<[^<>]*>/g, '').split('::'), v = parts.pop(), q = parts.pop();
      if (/^make_(unique|shared)$/.test(v)) { const c = cppType(text(fn, n).replace(/^[^<]*/, '')); if (c) return { cls: c }; }
      const c = P.cppClass?.[q]; if (c) { const m = method(c, v); if (m) return { fn: pick(m, argc) }; }
      if (P.cppNs?.has(q) && P.cppFree[v]) return free(v, fn, argc);
      if (!q && P.cppFree?.[v]) return { fn: pick(P.cppFree[v], argc) };
      return { ext: (q ? q + '::' : '') + v };
    }
    if (n.name === 'FieldExpression') {
      const v = text(fn, n.lastChild).replace(/<.*/, ''), t = cppTypeOf(n.firstChild, fn);
      if (t) { const m = method(t, v); if (m) return { fn: pick(m, argc) }; return { ext: '.' + v }; }
      const only = !COMMON.has(v) && !/^(Get|Set|Is)[A-Z]/.test(v) ? owners.cpp.get(v) || [] : [];
      return only.length === 1 ? { fn: pick(only[0].methods[v], argc), guess: true } : { ext: '.' + v };
    }
    return null;
  };
  return { pyTarget, cppTarget, cppType, method, byName, typeOf };
}

function linkFn(P, RR, fn, ensure) {
  const src = fn.file.src, py = fn.lang === 'py', T = n => src.slice(n.from, n.to), R = RR[fn.lang];
  fn.callAt = new Map();
  const add = (n, r, how, st) => {
    const c = { at: n.from, end: n.to, line: lineAt(fn.file, n.from), loop: !!st.loop, cond: !!st.cond, held: !!st.held, bg: !!st.bg, how, fn: null, ext: null };
    if (r?.cls) { const m = r.cls.methods; c.cls = r.cls; c.how = 'create'; c.fn = (py ? RR.py.method(r.cls, '__init__') : m.constructor ? m.constructor : r.argc !== undefined ? (m[r.cls.name] || []).filter(x => x.params.length === r.argc).concat(m[r.cls.name] || []) : m[r.cls.name])?.[0] || null; }
    else if (r?.fn) { c.fn = r.fn; c.guess = !!r.guess; }
    else if (r?.ext) c.ext = r.ext;
    if (how === 'ref' && (!c.fn || r.guess || r.cls)) return;
    fn.calls.push(c); if (!/^(ref|link|loads)$/.test(how)) fn.callAt.set(n.from + ':' + n.to, c);
  };
  if (fn.kind === 'page' || fn.kind === 'stylesheet') return linkWeb(P, fn, add, ensure);
  if (fn.pending) return linkPending(P, fn, add);
  if (fn.lang === 'js' || fn.lang === 'java') return linkBraces(P, R, fn, add);
  const isMain = n => py && n.name === 'IfStatement' && /^if\s*\(?\s*__name__\s*==/.test(src.slice(n.from, n.from + 40));
  const skipPy = /^(FunctionDefinition|ClassDefinition|DecoratedStatement|ImportStatement|TypeDef)$/;
  const visit = (n, st, asCallee) => {
    if (py && skipPy.test(n.name) && n !== fn.body) return;
    if (!py && (/^(Class|Struct)Specifier$/.test(n.name) || n.name === 'PreprocDirective')) return;
    const branch = /^(IfStatement|ConditionalExpression|TryStatement|SwitchStatement|MatchStatement)$/.test(n.name) && !isMain(n);
    const loop = /^(ForStatement|WhileStatement|DoStatement|ForRangeLoop)$/.test(n.name) || /Comprehension/.test(n.name);
    const callee = n.name === 'CallExpression' ? n.firstChild : null;
    const held = st.held || n.name === 'LambdaExpression'; // written here, but only runs when something calls it
    let seenExcept = false, i = 0;
    for (let c = n.firstChild; c; c = c.nextSibling, i++) {
      if (/^(except|catch|CatchClause)$/.test(c.name)) seenExcept = true;
      const isBody = c.name === 'Body' || c.name === 'CompoundStatement' || (!py && /Statement$/.test(c.name)) || c.name === 'CatchClause';
      const inner = { loop: st.loop || (loop && (isBody || /Comprehension/.test(n.name))), cond: st.cond || (branch && (n.name === 'ConditionalExpression' ? i !== 2 && py || (!py && i) : isBody && (n.name !== 'TryStatement' || seenExcept))) };
      visit(c, { loop: !!inner.loop, cond: !!inner.cond, held }, callee && i === 0);
    }
    if (callee) {
      const args = n.lastChild, argc = kids(args).filter(x => x.name === ',').length + (kids(args).length > 2 ? 1 : 0);
      add(n, py ? R.pyTarget(callee, fn) : R.cppTarget(callee, fn, argc), 'call', st);
    } else if (!py && n.name === 'NewExpression') {
      const t = kid(n, 'TypeIdentifier', 'ScopedTypeIdentifier', 'TemplateType'), c = t && R.cppType(T(t));
      add(n, c ? { cls: c } : { ext: 'new ' + (t ? T(t) : '') }, 'call', st);
    } else if (!py && n.name === 'Declaration') {
      const t = kid(n, 'TypeIdentifier', 'ScopedTypeIdentifier'), c = t && R.cppType(T(t));
      const ds = kids(n).filter(x => x.from > (t?.from ?? 0) && (x.name === 'Identifier' || (x.name === 'InitDeclarator' && x.firstChild.name === 'Identifier' && /ArgumentList|InitializerList/.test(x.lastChild.name))));
      if (c && ds.length) add(n, { cls: c }, 'call', st);
    } else if (!asCallee && py && (n.name === 'VariableName' || (n.name === 'MemberExpression' && n.lastChild.name === 'PropertyName'))) {
      const par = n.parent;
      if (par?.name === 'MemberExpression' && par.firstChild.from === n.from && n.name === 'VariableName' && !(T(n) !== fn.self)) return;
      if (par?.name === 'ArgList' && n.nextSibling?.name === 'AssignOp') return;
      const r = R.pyTarget(n, fn);
      if (r?.fn && !r.guess) { if (r.fn.flags.property) add(n, r, 'call', st); else if (r.fn !== fn) add(n, r, 'ref', st); }
    } else if (!asCallee && !py && /^(Identifier|ScopedIdentifier)$/.test(n.name) && n.parent && /^(ArgumentList|PointerExpression|InitDeclarator|AssignmentExpression)$/.test(n.parent.name)) {
      const v = T(n).split('::').pop(); if (fn.locals.has(v)) return;
      const r = R.cppTarget(n, fn, 0); if (r?.fn && r.fn !== fn) add(n, r, 'ref', st);
    }
  };
  if (fn.init) visit(fn.init, { loop: false, cond: false });
  visit(fn.body, { loop: false, cond: false });
}

const RANK = { call: 5, create: 4, runs: 3, loads: 2, ref: 1, link: 0 };
function finish(P) {
  const map = new Map();
  for (const fn of P.fns) {
    fn.calls.sort((a, b) => a.end - b.end || a.at - b.at);
    fn.calls.forEach((c, i) => {
      if (!c.fn) return;
      if (c.fn === fn) { fn.flags.recursive = true; return; }
      const k = fn.id + '>' + c.fn.id;
      let e = map.get(k);
      if (!e) { map.set(k, e = { from: fn, to: c.fn, how: c.how, guess: !!c.guess, sites: [], order: i }); P.edges.push(e); fn.out.push(e); c.fn.in.push(e); }
      if (RANK[c.how] > RANK[e.how]) e.how = c.how;
      e.guess &&= !!c.guess;
      if (!e.sites.some(s => s.line === c.line)) e.sites.push({ line: c.line, loop: c.loop, cond: c.cond });
    });
  }
  const imported = new Set(); // modules other files pull functions from
  for (const e of P.edges) if (e.from.file !== e.to.file && e.how !== 'runs' && e.how !== 'loads') imported.add(e.to.file);
  for (const fn of P.fns) {
    fn.home = fn.file.host || fn.file;
    fn.size = fn.end - fn.line + 1;
    fn.isTest = /^test_|^Test/.test(fn.name) || /(^|\/)tests?\//.test(fn.file.path);
    const ins = fn.in.filter(e => e.how !== 'link').length;
    const runs = fn.kind === 'script' || fn.name === 'main' || fn.kind === 'page';
    fn.entry = !ins && (fn.kind === 'page' ? /^index\.html?$/i.test(fn.name) || !fn.in.length : fn.kind === 'stylesheet' ? false : runs ? !(imported.has(fn.file) && !fn.out.length) : fn.out.length > 0);
    fn.loose = !fn.in.length && !fn.out.length && !fn.entry;
  }
}

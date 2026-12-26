// Turns the syntax tree of a function body into one simple list of steps that is
// the same for every language. The explainer only ever sees this list.
import { kids, kid, isComment } from './common.js';

export function stepsOf(fn) {
  if (fn.ir) return fn.ir;
  const src = fn.file.src, T = n => n ? src.slice(n.from, n.to) : '';
  const X = (k, n, extra) => ({ k, text: T(n), from: n.from, to: n.to, ...extra });
  const args = n => kids(n).filter(c => !/^[(),]$/.test(c.name) && !isComment(c));

  /* ---------- expressions ---------- */
  const E = n => {
    if (!n) return null;
    const c = () => kids(n);
    switch (n.name) {
      case 'ParenthesizedExpression': case 'ConditionClause': case 'AwaitExpression': case 'CastExpression': { const i = c().filter(x => !/^([()]|await)$/.test(x.name)); return n.name === 'CastExpression' ? E(i[i.length - 1]) : i.length === 1 ? E(i[0]) : X('other', n); }
      case 'CallExpression': {
        const f = n.firstChild, a = n.lastChild, list = [];
        let cur = null; for (const x of args(a)) { if (/^(AssignOp|Equals)$/.test(x.name)) { cur = 'kw'; continue; } if (cur === 'kw') { const k = list.pop(); list.push({ ...E(x), kw: k?.text }); cur = null; } else list.push(E(x)); }
        const name = /^(MemberExpression|FieldExpression)$/.test(f.name) ? T(f.lastChild) : T(f).split(/::|\./).pop();
        return X('call', n, { callee: T(f), name, args: list, on: /^(MemberExpression|FieldExpression)$/.test(f.name) ? T(f.firstChild) : '' });
      }
      case 'MethodInvocation': { const nm = kid(n, 'MethodName'), b = n.firstChild.name === 'MethodName' ? null : n.firstChild; return X('call', n, { callee: (b ? T(b) + '.' : '') + T(nm), name: T(nm), on: T(b), args: args(kid(n, 'ArgumentList')).map(E) }); }
      case 'NewExpression': case 'ObjectCreationExpression': { const t = c().find(x => x.name !== 'new'); return X('new', n, { callee: T(t), name: T(t).replace(/<.*/s, ''), args: args(kid(n, 'ArgList', 'ArgumentList')).map(E) }); }
      case 'UnaryExpression': { const op = T(n.firstChild); return op === 'not' || op === '!' ? X('not', n, { a: E(n.lastChild) }) : X(/^-?[\d.]/.test(T(n)) ? 'num' : 'math', n); }
      case 'BinaryExpression': {
        const p = c(), op = src.slice(p[0].to, p[p.length - 1].from).trim();
        if (/^(and|or|&&|\|\|)$/.test(op)) return X('logic', n, { op: /and|&&/.test(op) ? 'and' : 'or', a: E(p[0]), b: E(p[p.length - 1]) });
        if (/^(==|===|!=|!==|<|>|<=|>=|in|not\s+in|is|is\s+not|instanceof)$/.test(op)) return X('cmp', n, { op: op.replace(/\s+/g, ' '), a: E(p[0]), b: E(p[p.length - 1]) });
        if (op === '<<' || op === '>>') { let l = p[0], bits = [p[p.length - 1]]; while (l.name === 'BinaryExpression' && src.slice(l.firstChild.to, l.lastChild.from).trim() === op) { bits.unshift(l.lastChild); l = l.firstChild; } const t = T(l); if (/cout|cerr|clog|endl|stream|file|out|in|log|ofs|ifs|fin|ss|os|G4cout|G4cerr|LOG/i.test(t) && !/^\d/.test(t)) return X('stream', n, { out: op === '<<', target: t, bits: bits.map(T) }); }
        return X('math', n);
      }
      case 'ConditionalExpression': case 'TernaryExpression': { const p = c().filter(x => !/^(if|else|LogicOp|\?|:)$/.test(x.name)); return p.length === 3 ? (fn.lang === 'py' ? X('cond', n, { cond: E(p[1]), a: E(p[0]), b: E(p[2]) }) : X('cond', n, { cond: E(p[0]), a: E(p[1]), b: E(p[2]) })) : X('other', n); }
      case 'LambdaExpression': case 'ArrowFunction': case 'FunctionExpression': return X('lambda', n);
      case 'None': case 'null': case 'nullptr': return X('null', n);
      case 'Boolean': case 'BooleanLiteral': case 'true': case 'false': case 'True': case 'False': return X('bool', n);
      case 'Number': case 'IntegerLiteral': case 'FloatingPointLiteral': return X('num', n);
      case 'String': case 'FormatString': case 'ContinuedString': case 'StringLiteral': case 'TemplateString': case 'CharLiteral': case 'RawString': case 'TextBlock': return X('str', n);
      case 'DictionaryExpression': case 'ObjectExpression': return X('dict', n, { empty: c().length === 2 });
      case 'ArrayExpression': case 'TupleExpression': case 'SetExpression': case 'InitializerList': return X('list', n, { empty: c().length === 2, items: args(n).length });
      case 'VariableName': case 'Identifier': case 'MemberExpression': case 'FieldExpression': case 'FieldAccess': case 'ScopedIdentifier': case 'this': return X('name', n);
      case 'AssignmentExpression': return X('assign', n);
      case 'YieldExpression': return X('other', n);
      default:
        if (/Comprehension/.test(n.name)) { const p = c(), i = p.findIndex(x => x.name === 'for'), j = p.findIndex(x => x.name === 'in'), k = p.findIndex(x => x.name === 'if'); return X('comp', n, { each: src.slice(p[i + 1].from, p[j - 1].to), over: E(p[j + 1]), when: k > 0 ? E(p[k + 1]) : null, item: src.slice(p[/^[([{]$/.test(p[0].name) ? 1 : 0].from, p[i - 1].to), dict: /^\{/.test(T(n)) && p[2]?.name === ':' }); }
        return X('other', n);
    }
  };

  /* ---------- Python ---------- */
  const pyBlock = b => kids(b).filter(c => c.name !== ':' && !isComment(c)).flatMap(c => pyStmt(c) || []);
  const pyStmt = n => {
    const c = kids(n), at = { from: n.from, to: n.to };
    switch (n.name) {
      case 'ImportStatement': case 'PassStatement': case ';': return null;
      case 'FunctionDefinition': case 'DecoratedStatement': case 'ClassDefinition': { if (fn.kind === 'script') return null; const d = n.name === 'DecoratedStatement' ? n.lastChild : n; return [{ k: 'def', name: T(kid(d, 'VariableName')), isClass: d.name === 'ClassDefinition', ...at }]; }
      case 'StatementGroup': return c.flatMap(x => pyStmt(x) || []);
      case 'ExpressionStatement': { if (n.from === fn.docNode) return null; const v = n.firstChild; if (/String$/.test(v.name)) return null; if (v.name === 'YieldExpression') return [{ k: 'yield', value: E(kids(v).pop()), ...at }]; return [{ k: 'do', value: E(v), ...at }]; }
      case 'AssignStatement': { const i = c.findLastIndex(x => x.name === 'AssignOp'); if (i < 0) return null; const t = c.slice(0, i).filter(x => !/^(AssignOp|TypeDef|,)$/.test(x.name)), r = c.slice(i + 1); const v = r.length > 1 ? { k: 'list', text: src.slice(r[0].from, n.to), from: r[0].from, to: n.to, items: r.filter(x => x.name !== ',').length } : r[0]?.name === 'YieldStatement' || !r[0] ? null : E(r[0]); return [{ k: 'set', targets: t.flatMap(x => x.name === 'TupleExpression' ? args(x).map(T) : [T(x)]), op: '=', value: v, ...at }]; }
      case 'UpdateStatement': return [{ k: 'set', targets: [T(c[0])], op: T(c[1]), value: E(c[2]), ...at }];
      case 'IfStatement': {
        let first = null, cur = null;
        for (let i = 0; i < c.length; i++) {
          if (/^(if|elif)$/.test(c[i].name)) { const o = { k: 'if', cond: E(c[i + 1]), then: pyBlock(c[i + 2]), else: null, from: c[i].from, to: n.to, main: /^\(?\s*__name__\s*==/.test(T(c[i + 1])) }; if (cur) cur.else = [o]; else first = o; cur = o; }
          else if (c[i].name === 'else') cur.else = pyBlock(c[i + 1]);
        }
        return [first];
      }
      case 'ForStatement': { const i = c.findIndex(x => x.name === 'in'); return [{ k: 'each', vars: src.slice(c.find(x => !/^(async|for)$/.test(x.name)).from, c[i - 1].to), over: E(c[i + 1]), body: pyBlock(c.find(x => x.name === 'Body')), ...at }]; }
      case 'WhileStatement': return [{ k: 'while', cond: E(c[1]), body: pyBlock(kid(n, 'Body')), ...at }];
      case 'WithStatement': { const items = []; for (let i = 0; i < c.length && c[i].name !== 'Body'; i++) if (!/^(async|with|as|,|[()])$/.test(c[i].name)) { if (c[i - 1]?.name === 'as') items[items.length - 1].as = T(c[i]); else items.push({ value: E(c[i]), as: '' }); } return [{ k: 'with', items, body: pyBlock(kid(n, 'Body')), ...at }]; }
      case 'TryStatement': {
        const o = { k: 'try', body: [], catches: [], fin: null, ok: null, ...at }; let part = '', what = '', from = n.from;
        for (const x of c) { if (/^(try|except|finally|else)$/.test(x.name)) { part = x.name; what = ''; from = x.from; } else if (x.name === 'Body') { const b = pyBlock(x); if (part === 'try') o.body = b; else if (part === 'except') o.catches.push({ what: what.replace(/^\(|\)$/g, ''), body: b, from }); else if (part === 'finally') o.fin = b; else o.ok = b; } else if (part === 'except' && x.name !== 'as' && !what) what = T(x); }
        return [o];
      }
      case 'ReturnStatement': { const r = c.slice(1).filter(x => x.name !== ','); return [{ k: 'return', value: r.length > 1 ? { k: 'list', tuple: true, text: src.slice(r[0].from, n.to), parts: r.map(T), from: r[0].from, to: n.to } : E(r[0]), ...at }]; }
      case 'RaiseStatement': return [{ k: 'raise', value: E(c[1]), ...at }];
      case 'YieldStatement': return [{ k: 'yield', value: E(c[c.length - 1]), ...at }];
      case 'AssertStatement': return [{ k: 'assert', cond: E(c[1]), ...at }];
      case 'BreakStatement': return [{ k: 'break', ...at }]; case 'ContinueStatement': return [{ k: 'next', ...at }];
      case 'DeleteStatement': return [{ k: 'delete', text: src.slice(c[1].from, n.to), ...at }];
      case 'ScopeStatement': return [{ k: 'say', text: `Uses shared values from outside this function: \u0001${T(n).replace(/^\w+\s+/, '')}\u0002.`, ...at }];
      case 'MatchStatement': { const cases = []; for (const x of kids(kid(n, 'MatchBody'))) if (x.name === 'MatchClause') { const b = kid(x, 'Body'); cases.push({ label: src.slice(x.from + 4, b.from).trim(), isDefault: /^case\s+_\s*$/.test(src.slice(x.from, b.from)), body: pyBlock(b), from: x.from }); } return [{ k: 'switch', on: T(c[1]), cases, ...at }]; }
      default: return [{ k: 'raw', text: T(n), ...at }];
    }
  };

  /* ---------- C++, JavaScript, Java ---------- */
  const isStmt = n => /Statement$|^(Block|CompoundStatement|ForRangeLoop)$/.test(n.name);
  const body = n => !n ? [] : /^(Block|CompoundStatement|ConstructorBody|Script)$/.test(n.name) ? kids(n).flatMap(c => stmt(c) || []) : stmt(n) || [];
  const setOrDo = n => {
    if (n.name === 'AssignmentExpression') { const c = kids(n), r = c[c.length - 1]; const op = src.slice(c[0].to, r.from).trim(); if (r.name === 'AssignmentExpression') { const inner = setOrDo(r); return { ...inner, targets: [T(c[0]), ...inner.targets] }; } return { k: 'set', targets: [T(c[0])], op, value: E(r) }; }
    if (/^(UpdateExpression|PostfixExpression)$/.test(n.name) || (n.name === 'UnaryExpression' && /^(\+\+|--)/.test(T(n)))) return { k: 'bump', target: T(n).replace(/\+\+|--/g, ''), up: /\+\+/.test(T(n)) };
    if (n.name === 'DeleteExpression') return { k: 'delete', text: T(n.lastChild), free: true };
    if (n.name === 'YieldExpression') return { k: 'yield', value: E(n.lastChild) };
    if (n.name === 'ThrowExpression') return { k: 'raise', value: E(n.lastChild) };
    return { k: 'do', value: E(n) };
  };
  const declared = n => { // one 'set' per variable that is given a value
    const c = kids(n).filter(x => !isComment(x) && x.name !== ';'), out = [];
    if (fn.lang === 'js') { c.forEach((x, i) => { if (!/^(VariableDefinition|ObjectPattern|ArrayPattern)$/.test(x.name)) return; let j = i + 1; if (c[j]?.name === 'TypeAnnotation') j++; if (c[j]?.name === 'Equals') { const v = c[j + 1]; if (/^(ArrowFunction|FunctionExpression)$/.test(v.name)) out.push({ k: 'def', name: T(x), from: x.from, to: v.to }); else out.push({ k: 'set', targets: /Pattern$/.test(x.name) ? T(x).replace(/^[{[]|[}\]]$/g, '').split(',').map(s => s.trim()).filter(Boolean) : [T(x)], op: '=', value: E(v), from: x.from, to: v.to }); } }); return out; }
    if (fn.lang === 'java') { const t = T(c.find(x => /Type|TypeName|var/.test(x.name))); for (const v of c) if (v.name === 'VariableDeclarator') { const p = kids(v); out.push(p.length > 1 ? { k: 'set', targets: [T(p[0])], op: '=', type: t, value: E(p[p.length - 1]), from: n.from, to: n.to } : { k: 'declare', name: T(p[0]), type: t, from: n.from, to: n.to }); } return out; }
    const t = c.find(x => /TypeIdentifier$|PrimitiveType|TemplateType|^auto$/.test(x.name)); let type = T(t);
    for (const x of c) {
      if (!t || x.from <= t.from) continue;
      const deep = y => /^(Identifier|FieldIdentifier)$/.test(y.name) ? T(y) : kids(y).filter(z => /Declarator$|Identifier$/.test(z.name)).map(deep)[0] || '';
      if (x.name === 'InitDeclarator') { const v = x.lastChild, nm = deep(x.firstChild); out.push(/^(ArgumentList|InitializerList)$/.test(v.name) && !/^PrimitiveType|^auto/.test(t.name) ? { k: 'set', targets: [nm], op: '=', value: X('new', n, { callee: type, name: type, args: args(v).map(E) }), from: n.from, to: n.to } : { k: 'set', targets: [nm], op: '=', type, value: /^(ArgumentList|InitializerList)$/.test(v.name) && args(v).length === 1 ? E(args(v)[0]) : E(v), from: n.from, to: n.to }); }
      else if (/^(Identifier|PointerDeclarator|ArrayDeclarator)$/.test(x.name)) out.push({ k: 'declare', name: deep(x), type: type + (x.name === 'PointerDeclarator' ? '*' : ''), array: x.name === 'ArrayDeclarator', object: x.name === 'Identifier' && t.name !== 'PrimitiveType', value: X('new', n, { callee: type, name: type, args: [] }), from: n.from, to: n.to });
    }
    return out;
  };
  const stmt = n => {
    const c = kids(n).filter(x => !isComment(x)), at = { from: n.from, to: n.to };
    switch (n.name) {
      case 'ExpressionStatement': { const v = c.find(x => x.name !== ';'); if (!v || (fn.lang === 'js' && /^String$/.test(v.name))) return null; return [{ ...setOrDo(v), ...at }]; }
      case 'VariableDeclaration': case 'Declaration': case 'LocalVariableDeclaration': return declared(n);
      case 'Block': case 'CompoundStatement': return body(n);
      case 'FunctionDeclaration': case 'ClassDeclaration': return fn.kind === 'script' ? null : [{ k: 'def', name: T(kid(n, 'VariableDefinition', 'Definition')), isClass: n.name === 'ClassDeclaration', ...at }];
      case 'ExportDeclaration': return c.flatMap(x => /Declaration$/.test(x.name) ? stmt(x) || [] : []);
      case 'IfStatement': { const cond = c.find(x => /^(ParenthesizedExpression|ConditionClause)$/.test(x.name)), i = c.indexOf(cond), e = c.findIndex(x => x.name === 'else'); const then = c.slice(i + 1).find(x => isStmt(x)); const els = e > 0 ? c[e + 1] : kid(n, 'ElseClause')?.lastChild; return [{ k: 'if', cond: E(cond), then: body(then), else: els ? body(els) : null, ...at }]; }
      case 'ForStatement': {
        const spec = kid(n, 'ForSpec', 'ForOfSpec', 'ForInSpec'), b = c[c.length - 1];
        if (spec && /Of|In/.test(spec.name)) { const s = kids(spec), i = s.findIndex(x => /^(of|in)$/.test(x.name)); return [{ k: 'each', vars: T(s[i - 1]), over: E(s[i + 1]), keys: s[i].name === 'in', body: body(b), ...at }]; }
        const h = spec ? T(spec).replace(/^\(|\)$/g, '') : src.slice(n.from, b.from).replace(/^for\s*\(|\)\s*$/g, '');
        return [{ k: 'count', head: h.replace(/\s+/g, ' '), body: body(b), ...at }];
      }
      case 'EnhancedForStatement': { const s = kids(kid(n, 'ForSpec')); return [{ k: 'each', vars: T(s.find(x => x.name === 'Definition')), over: E(s.filter(x => !/^[():]$/.test(x.name)).pop()), body: body(c[c.length - 1]), ...at }]; }
      case 'ForRangeLoop': { const i = c.findIndex(x => /Declarator$|^Identifier$|^StructuredBinding/.test(x.name)), over = c.slice(i + 1).find(x => !/^[:()]$/.test(x.name)); return [{ k: 'each', vars: T(c[i]).replace(/^[&*\s]+/, ''), over: E(over), body: body(c[c.length - 1]), ...at }]; }
      case 'WhileStatement': return [{ k: 'while', cond: E(c[1]), body: body(c[c.length - 1]), ...at }];
      case 'DoStatement': return [{ k: 'while', after: true, cond: E(c.find((x, i) => i > 1 && /^(ParenthesizedExpression|ConditionClause)$/.test(x.name)) || c[c.length - 2]), body: body(c[1]), ...at }];
      case 'SwitchStatement': {
        const cases = [], b = c[c.length - 1]; let cur = null;
        for (const x of kids(b)) {
          if (/^(SwitchLabel|CaseLabel|DefaultLabel)$/.test(x.name)) { const l = T(x).replace(/^case\s*|:\s*$|->\s*$/g, '').trim(), d = /^default/.test(T(x)); if (cur && !cur.body.length) { cur.label += ', ' + l; cur.isDefault ||= d; } else cases.push(cur = { label: l, isDefault: d, body: [], from: x.from }); }
          else if (x.name === 'CaseStatement') { const k = kids(x), d = k[0].name === 'default', l = d ? '' : T(k[1]), b2 = k.slice(d ? 1 : 2).filter(y => y.name !== ':').flatMap(y => stmt(y) || []); if (cur && !cur.body.length) { cur.label += (l ? ', ' + l : ''); cur.isDefault ||= d; cur.body = b2; } else cases.push(cur = { label: l, isDefault: d, body: b2, from: x.from }); }
          else if (cur && !/^[{}:]$/.test(x.name)) cur.body.push(...(stmt(x) || []));
        }
        for (const k of cases) if (k.body[k.body.length - 1]?.k === 'break') k.body.pop();
        return [{ k: 'switch', on: T(c[1]).replace(/^\(|\)$/g, ''), cases, ...at }];
      }
      case 'TryStatement': case 'TryWithResourcesStatement': {
        const res = kids(kid(n, 'ResourceSpecification')).filter(x => x.name === 'Resource').map(x => ({ value: E(x.lastChild), as: T(kid(x, 'Definition')) }));
        const o = { k: 'try', body: body(c.find(x => /^(Block|CompoundStatement)$/.test(x.name))), catches: c.filter(x => x.name === 'CatchClause').map(x => { const t = kid(x, 'CatchFormalParameter', 'ParameterList'); return { what: T(kid(t, 'CatchType')) || (t ? T(t).replace(/^\(|\)$/g, '').replace(/\bconst\b|&|\s\w+$/g, '').trim() : ''), body: body(x.lastChild), from: x.from }; }), fin: kid(n, 'FinallyClause') ? body(kid(n, 'FinallyClause').lastChild) : null, ...at };
        return [res.length ? { k: 'with', items: res, body: [o], ...at } : o];
      }
      case 'ReturnStatement': { const v = c.slice(1).find(x => x.name !== ';'); return [{ k: 'return', value: E(v), ...at }]; }
      case 'ThrowStatement': { const v = c.slice(1).find(x => x.name !== ';'); return [{ k: 'raise', value: E(v), again: !v, ...at }]; }
      case 'BreakStatement': return [{ k: 'break', ...at }]; case 'ContinueStatement': return [{ k: 'next', ...at }];
      case 'LabeledStatement': case 'SynchronizedStatement': return stmt(c[c.length - 1]);
      case 'AssertStatement': return [{ k: 'assert', cond: E(c[1]), ...at }];
      case '⚠': return null;
      default: return null;
    }
  };

  if (fn.lang === 'py') return pyBlock(fn.body);
  const init = fn.init ? kids(fn.init).filter(x => x.name === 'FieldInitializer').map(x => ({ k: 'set', targets: [T(x.firstChild)], op: '=', value: args(x.lastChild).length === 1 ? E(args(x.lastChild)[0]) : X('list', x.lastChild, { empty: !args(x.lastChild).length }), from: x.from, to: x.to })) : [];
  if (!/^(Block|CompoundStatement|ConstructorBody|Script)$/.test(fn.body.name)) return [{ k: 'return', value: E(fn.body), from: fn.body.from, to: fn.body.to }];
  return [...init, ...body(fn.body)];
}

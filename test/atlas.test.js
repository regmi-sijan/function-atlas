import test from 'node:test';
import assert from 'node:assert/strict';
import { parseProject } from '../src/parse.js';
import { explain, plain } from '../src/explain.js';
import { related } from '../src/related.js';

const run = files => parseProject(Object.entries(files).map(([path, text]) => ({ path, text })));
const fn = (P, name) => P.fns.find(f => f.name === name || f.qual === name);
const links = P => P.edges.map(e => `${e.from.name}>${e.to.name}:${e.how}`).sort();
const told = (P, f) => { const out = []; (function go(s) { s.forEach(x => { out.push(plain(P, x.text)); x.kids && go(x.kids); }); })(explain(P, f).steps); return out.join('\n'); };

test('python: imports, methods, inheritance, callbacks and nested functions', () => {
  const P = run({ 'pkg/a.py': 'from .b import Base, helper as h\nclass A(Base):\n  def go(self):\n    self.base()\n    h(1)\n    button(command=self.click)\n  def click(self):\n    def inner(): pass\n    inner()\n', 'pkg/b.py': 'class Base:\n  def base(self): pass\ndef helper(x): return x\n' });
  assert.deepEqual(links(P), ['click>inner:call', 'go>base:call', 'go>click:ref', 'go>helper:call']);
});
test('python: a local variable does not count as the function of the same name', () => assert.equal(run({ 'a.py': 'def f(): pass\ndef g(f):\n  f()\n' }).edges.length, 0));
test('c++: classes, constructors, pointers, overloads and default arguments with commented names', () => {
  const P = run({ 'a.h': 'class K { public: K(int); void go(); int v(); int v(int); };', 'a.C': '#include "a.h"\nK::K(int) {}\nvoid K::go() { v(3); }\nint K::v() { return 1; }\nint K::v(int a) { return a; }\nvoid run(int n = 1, const std::string & /*tag*/ = "x", int m = 2) { K *k = new K(1); k->go(); }' });
  assert.deepEqual(links(P), ['go>v:call', 'run>K:create', 'run>go:call']); assert.equal(fn(P, 'go').out[0].to.params.length, 1); assert.equal(fn(P, 'run').params.length, 3);
});
test('javascript: modules, classes, arrow functions, object methods and functions inside a wrapper', () => {
  const P = run({ 'a.js': "import { two } from './b.js';\nconst one = () => two();\nclass T { constructor() { this.x = 1; } go() { this.stop(); } stop() {} }\nnew T().go();\nvar G = /** x */ (function () { function deep() {} deep(); return deep; })();", 'b.js': 'export function two() {}' });
  const l = links(P); for (const x of ['one>two:call', 'go>stop:call', 'a.js>constructor:create', 'a.js>go:call']) assert.ok(l.includes(x), x + ' in ' + l); assert.ok(fn(P, 'deep'));
});
test('java: fields, statics, constructors and anonymous classes', () => {
  const P = run({ 'A.java': 'class A { B b = new B(); void go() { b.help(1); A.stat(); new Thread() { public void run() { go(); } }; } static void stat() {} }', 'B.java': 'class B { B() {} void help(int x) {} void help(String s, int y) {} }' });
  assert.deepEqual(links(P).filter(x => x.startsWith('go')), ['go>help:call', 'go>stat:call']); assert.ok(P.fns.some(f => f.name === 'run'));
});
test('shell: functions, started programs, and "not" kept the right way round', () => {
  const P = run({ 'run.sh': 'say() { echo "$1"; }\nif ! command -v root; then say no; exit 1; fi\npython3 tools/fit.py | tee log\nroot -b -q "m/plot.C(1)"\ncat <<X\nsay heredoc\nX\n', 'tools/fit.py': 'print(1)\n', 'm/plot.C': 'void plot(int n) {}' });
  assert.deepEqual(links(P), ['run.sh>fit.py:runs', 'run.sh>plot:runs', 'run.sh>say:call']); assert.match(told(P, fn(P, 'run.sh')), /If the program `root` is not installed/); assert.equal(fn(P, 'run.sh').out.find(e => e.to.name === 'say').sites.length, 1);
});
test('matlab: files as functions, handles, transpose against text, indexing is not a call', () => {
  const P = run({ 'main.m': "x = [1 2]';\ny = smooth(x);\nz = y(1);\nf = @peak;\nfunction peak()\nend\n", 'smooth.m': "function out = smooth(in)\n% SMOOTH Evens out a signal.\n  s = 'a ( b';\n  out = in;\nend\n" });
  assert.deepEqual(links(P), ['main.m>peak:ref', 'main.m>smooth:call']); assert.equal(explain(P, fn(P, 'smooth')).purpose, 'Evens out a signal.');
});
test('html and css: what a page loads, and what its buttons run', () => {
  const P = run({ 'index.html': '<title>T</title><link rel="stylesheet" href="s.css"><script src="a.js"></script><button onclick="go()">x</button><a href="b.html">b</a>', 'b.html': '<a href="index.html">back</a>', 'a.js': 'function go() {}', 's.css': '.a { display: none }' });
  assert.deepEqual(links(P), ['b.html>index.html:link', 'index.html>a.js:loads', 'index.html>b.html:link', 'index.html>go:ref', 'index.html>s.css:loads']); assert.match(told(P, fn(P, 's.css')), /`\.a`: hides it/);
});
test('notebooks are read cell by cell', () => assert.ok(fn(run({ 'n.ipynb': JSON.stringify({ cells: [{ cell_type: 'markdown', source: ['# x'] }, { cell_type: 'code', source: ['%matplotlib inline\n', 'def f():\n', '  return 1\n'] }, { cell_type: 'code', source: 'f()' }] }) }), 'f').in.length));
test('names such as "constructor" and "__proto__" are safe', () => { const P = run({ 'a.py': 'def constructor(): pass\ndef __proto__(): constructor()\ndef toString(): __proto__()\n' }); assert.equal(P.edges.length, 2); });
test('conditions read correctly', () => {
  const P = run({ 'a.py': 'def f(x, y):\n  if x is None: return\n  if not y: raise ValueError("no")\n  if len(x) == 0: return 1\n  if 0 <= x < 5: return 2\n  for i in range(3): print(i)\n' }), t = told(P, fn(P, 'f'));
  for (const s of ['If `x` has no value, stops here.', 'If `y` is empty, zero or missing, stops with an error (`ValueError`): `"no"`.', 'If `x` is empty, returns `1`.', 'If `0 <= x < 5`, returns `2`.', 'Counts `i` from 0 up to (not including) `3`']) assert.ok(t.includes(s), s + '\n' + t);
});
test('related: functions used together are close without calling each other', () => {
  const P = run({ 'a.py': 'def a(): pass\ndef b(): pass\ndef both():\n  a()\n  b()\ndef lone(): pass\n' }), r = related(fn(P, 'a'));
  assert.ok(r.score.get(fn(P, 'b')) > 0.3); assert.ok(!r.score.has(fn(P, 'lone')));
});
test('broken code does not stop the rest from being read', () => { const P = run({ 'bad.py': 'def (:\n  x = = 3\nclass', 'bad.C': 'void f( { ) } } }', 'bad.js': 'function { ( =>', 'bad.java': 'class { void (', 'bad.sh': 'if then ( {', 'bad.m': 'if ( [ function', 'bad.html': '<div <script>x(', 'bad.css': '} .a { b:', 'bad.ipynb': '{', 'ok.py': 'def fine(): return 1\n' }); P.fns.forEach(f => explain(P, f)); assert.ok(fn(P, 'fine')); });

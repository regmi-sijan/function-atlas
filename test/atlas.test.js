import test from 'node:test';
import assert from 'node:assert/strict';
import { parseProject } from '../src/parse.js';
import { explain, plain } from '../src/explain.js';
import { related } from '../src/related.js';
import { trace, endsOf, chainEnds } from '../src/order.js';
import { packMp4 } from '../src/mp4.js';
import { makeFilm, SPEEDS } from '../src/film.js';
import { CHATS, chatLink, functionPrompt, projectPrompt, thread } from '../src/ai.js';
import { LIMITS } from '../src/limits.js';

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
const say = m => (m.kind === 'call' ? '' : m.kind + ' ') + m.f.name, steps = (P, ...names) => trace(names.map(n => fn(P, n))).beats.map(b => b.map(say).join(' + ')), ends = (P, name) => endsOf(fn(P, name)).map(f => f.name).join(' + ');
test('order: calls run in the order they are written, going into each one before the next', () => {
  const P = run({ 'a.py': 'def main():\n  load(find())\n  save()\ndef load(x): parse()\ndef parse(): pass\ndef find(): pass\ndef save(): pass\nmain()\n' });
  assert.deepEqual(steps(P, 'a.py'), ['start a.py', 'main', 'find', 'load', 'parse', 'save']); assert.equal(ends(P, 'a.py'), 'save'); assert.deepEqual(chainEnds(P.fns).map(f => f.name).sort(), ['find', 'parse', 'save']);
});
test('order: buttons, timers and lambdas run later, but a function given to map or sorted runs at once', () => {
  const P = run({ 'a.py': 'def main():\n  Button(command=click)\n  root.after(5, lambda: tick())\n  sorted([1], key=rank)\n  root.mainloop()\ndef click(): pass\ndef tick(): pass\ndef rank(x): return x\n' });
  assert.deepEqual(steps(P, 'main'), ['start main', 'rank', 'end main', 'later click', 'later tick']);
  const J = run({ 'a.js': 'function go() { [1].map(x => one(x)); el.onclick = () => two(); (() => three())(); }\nfunction one() {}\nfunction two() {}\nfunction three() {}\n' }); assert.deepEqual(steps(J, 'go'), ['start go', 'one', 'three', 'later two']);
});
test('order: several starting points begin together, share a number, and all their ends count', () => {
  const P = run({ 'a.py': 'def a(): x()\ndef x(): y()\ndef y(): pass\ndef b(): z()\ndef z(): pass\n' }), t = trace([fn(P, 'a'), fn(P, 'b')]);
  assert.deepEqual(steps(P, 'a', 'b'), ['start a + start b', 'x + z', 'y']); assert.deepEqual(t.ends.map(f => f.name), ['y', 'z']); assert.equal(t.number.get(fn(P, 'a')), 1); assert.equal(t.number.get(fn(P, 'b')), 1); assert.equal(t.number.get(fn(P, 'y')), 3);
});
test('order: work the code itself runs side by side is one beat, and can end together', () => {
  const S = run({ 'run.sh': 'python3 one.py &\npython3 two.py &\nwait\n', 'one.py': 'print(1)\n', 'two.py': 'print(2)\n' }); assert.deepEqual(steps(S, 'run.sh'), ['start run.sh', 'one.py + two.py']); assert.equal(ends(S, 'run.sh'), 'one.py + two.py');
  const J = run({ 'a.js': 'async function go() { first(); await Promise.all([one(), two()]); }\nfunction first() {}\nfunction one() { deep(); }\nfunction two() {}\nfunction deep() {}\n' }); assert.deepEqual(steps(J, 'go'), ['start go', 'first', 'one + two', 'deep']); assert.equal(ends(J, 'go'), 'deep + two');
});
test('order: every connection comes up exactly once, whatever kind it is', () => {
  const P = run({ 'a.py': 'def main():\n  a()\n  Button(command=a)\n  Button(command=b)\n  a()\ndef a(): c()\ndef b():\n  c()\n  Button(command=a)\ndef c(): pass\ndef x(): y()\ndef y(): x()\nmain()\n', 'i.html': '<a href="j.html">j</a><script src="s.js"></script><button onclick="go()">x</button>', 'j.html': '<a href="i.html">i</a>', 's.js': 'function go() { go2(); }\nfunction go2() {}\n' });
  const starts = P.fns.filter(f => f.entry && f.out.length), t = trace(starts, { also: P.fns.filter(f => f.out.length) }), drawn = t.beats.flat().filter(m => m.from).map(m => m.from.id + '>' + m.f.id);
  assert.deepEqual([...drawn].sort(), P.edges.map(e => e.from.id + '>' + e.to.id).sort()); assert.equal(t.arrows, P.edges.length);
});
test('order: many starts all begin together, and a limit leaves nothing half said', () => {
  const src = Array.from({ length: 60 }, (_, i) => `def s${i}():\n  a${i}()\n  b${i}()\ndef a${i}(): pass\ndef b${i}(): pass\n`).join(''), P = run({ 'a.py': src }), starts = P.fns.filter(f => f.entry), all = trace(starts); assert.equal(starts.length, 60); assert.equal(all.beats[0].length, 60); assert.equal(all.arrows, 120); assert.ok(!all.cut);
  const some = trace(starts, { max: 60, also: P.fns }); assert.ok(some.cut); assert.equal(some.arrows, 60); assert.equal(new Set(some.beats.flat().filter(m => m.from).map(m => m.from)).size, 60); assert.ok(!some.beats.flat().some(m => m.kind === 'outside'));
});
test('reading: a module is found by the end of its name only when that is certain', () => {
  const files = { 'x/one/util.py': 'def f(): pass\n', 'y/main.py': 'from one.util import f\nf()\n' }; assert.deepEqual(links(run(files)), ['main.py>f:call']); assert.deepEqual(links(run({ ...files, 'z/one/util.py': 'def f(): pass\n' })), []);
});
test('order: the end is the function that finishes, not one that only runs in some cases', () => {
  const P = run({ 'a.py': 'def main():\n  work()\n  if bad: fail()\ndef work(): pass\ndef fail(): pass\ndef other():\n  work()\n  print("done")\n' }); assert.equal(ends(P, 'main'), 'main'); assert.equal(ends(P, 'other'), 'work');
});
test('order: functions that call each other do not loop for ever, and long programs are cut', () => {
  const P = run({ 'a.py': 'def a(): b()\ndef b(): a()\n' }); assert.ok(steps(P, 'a').length < 5); const t = trace(fn(P, 'a'), { max: 1 }); assert.equal(t.arrows, 1); assert.ok(t.cut);
  const deep = Array.from({ length: 1100 }, (_, i) => `def f${i}(): f${i + 1}()\n`).join('') + 'def f1100(): pass\n'; assert.equal(trace(fn(run({ 'a.py': deep }), 'f0')).arrows, 1100);
});
test('video: slow gives every arrow time to be studied, fast is quicker, and changing the speed keeps the place', () => {
  const P = run({ 'a.py': 'def main():\n  one()\n  two()\n  three()\ndef one(): pass\ndef two(): pass\ndef three(): pass\n' }), film = makeFilm(fn(P, 'main'), { name: 'x', label: f => f.name, purpose: () => '' }); assert.equal(film.speed, 'normal');
  const t = film.when(2) + 0.3, before = film.at(t), slow = film.setSpeed('slow', t), after = film.at(slow); assert.equal(after.i, before.i); assert.ok(Math.abs(after.k - before.k) < 1e-9); assert.ok(film.beats.filter(b => b.moves[0].from).every(b => b.d >= 4.5)); assert.equal(film.words(2).src, 'two()');
  assert.ok(film.lasts('slow') > film.lasts('normal') && film.lasts('normal') > film.lasts('fast')); film.setSpeed('fast', slow); assert.equal(film.total, film.lasts('fast')); assert.ok(SPEEDS.fast.secs(1200) >= 0.4 && SPEEDS.slow.secs(1200) === 6);
});
test('ai: a short question travels in the link, a long one does not, and Gemini gets a plain link', () => {
  const link = new URL(chatLink('claude', 'What does a & b do?\n# x')); assert.equal(link.origin + link.pathname, 'https://claude.ai/new'); assert.equal(link.searchParams.get('q'), 'What does a & b do?\n# x'); assert.equal(chatLink('chatgpt', 'x'.repeat(LIMITS.link + 1)), CHATS.chatgpt.chat); assert.equal(chatLink('gemini', 'hi'), CHATS.gemini.chat); for (const c of Object.values(CHATS)) for (const u of [c.login, c.chat, c.logout]) assert.match(u, /^https:\/\/(claude\.ai|chatgpt\.com|gemini\.google\.com)\//);
});
test('ai: the question and the place in the program go into what is asked', () => {
  const P = run({ 'a.py': 'def f():\n  g()\ndef g(): return 1\n' }), t = f => explain(P, f), q = functionPrompt(P, fn(P, 'g'), t, 'Why return 1?', 'At this point f calls it'); assert.match(q, /Why return 1\?/); assert.match(q, /At this point f calls it/); assert.match(q, /def g\(\): return 1/); assert.doesNotMatch(q, /step by step/); assert.match(functionPrompt(P, fn(P, 'g'), t), /step by step/); assert.match(projectPrompt(P, 'x', t, 'Is it safe?'), /Is it safe\?/);
});
test('ai: a chat sends the code when the subject changes, leaves failed questions out, and drops its oldest part when it is long', () => {
  const p = (q, about, a, more) => ({ q, about, a, full: `code of ${about}: ${q}`, ...more }), says = r => r.messages.map(m => m.content); const l = [p('q1', 'f', 'a1'), p('q2', 'f', 'a2'), p('lost', 'f', ''), p('q3', 'g', 'a3'), p('q4', 'g', '')]; const r = thread(l); assert.deepEqual(says(r), ['code of f: q1', 'a1', 'q2', 'a2', 'code of g: q3', 'a3', 'q4']); assert.deepEqual(r.messages.map(m => m.role).join(' '), 'user assistant user assistant user assistant user'); assert.equal(r.left, 0);
  const cut = thread(l, 30); assert.ok(cut.left > 0); assert.match(says(cut)[0], /^code of/); assert.deepEqual(says(thread(l, 1)), ['code of g: q4']); assert.equal(thread([p('', 'f', 'a'), p('', 'f', '')]).messages.at(-1).content, 'code of f: '); assert.match(says(thread([p('a', 'f', 'x'), p('b', 'f', '', { place: 'step 2' })]))[2], /^code of/);
});
test('video file: every part has the size it says it has, and the picture data is where the index points', async () => {
  const shots = [{ data: new Uint8Array([9, 8, 7]), key: true }, { data: new Uint8Array([6, 5]), key: false }], b = Buffer.from(await packMp4(shots, { width: 64, height: 36, fps: 30, h264: true, setup: new Uint8Array([1, 2, 3]) }).arrayBuffer()), names = [];
  for (let i = 0; i < b.length; i += b.readUInt32BE(i)) names.push(b.toString('latin1', i + 4, i + 8)); assert.deepEqual(names, ['ftyp', 'moov', 'mdat']); const at = b.readUInt32BE(b.indexOf('stco') + 12); assert.deepEqual([...b.subarray(at)], [9, 8, 7, 6, 5]);
});
test('broken code does not stop the rest from being read', () => { const P = run({ 'bad.py': 'def (:\n  x = = 3\nclass', 'bad.C': 'void f( { ) } } }', 'bad.js': 'function { ( =>', 'bad.java': 'class { void (', 'bad.sh': 'if then ( {', 'bad.m': 'if ( [ function', 'bad.html': '<div <script>x(', 'bad.css': '} .a { b:', 'bad.ipynb': '{', 'ok.py': 'def fine(): return 1\n' }); P.fns.forEach(f => explain(P, f)); assert.ok(fn(P, 'fine')); });

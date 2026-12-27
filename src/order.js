// Works out what runs first, what runs next and what runs last, by following the calls in the
// order they are written. No code is run, so this is the order the code asks for, not a recording.
import { lookup } from './knowledge.js';
import { LIMITS } from './limits.js';

// A function handed to one of these runs on the spot. Handed to anything else (a button, a timer, a thread) it runs later.
const NOW = /(^|\.|::)(map|forEach|for_each|filter|reduce|some|every|find|findIndex|find_if|flatMap|sort|sorted|min|max|apply|applymap|transform|cellfun|arrayfun|structfun|curve_fit|minimize|quad|any_of|all_of|count_if|accumulate)$/;
// Calls written inside one of these run side by side. So do shell commands that end in &.
const TOGETHER = /^(Promise\.(all|allSettled|race|any)|asyncio\.(gather|wait))$/;
const around = (f, c, re) => f.calls.find(o => o !== c && o.ext && re.test(o.ext) && o.at <= c.at && o.end >= c.end);

// What one function leads to. `now` is what it runs, in order, as groups of calls that run together (mostly one).
// `last` is the group it really finishes with. `later` is what it only sets up, or links to. Each function is listed where it is first used.
function plan(f) {
  if (f.plan) return f.plan;
  const all = [], later = []; let prev = null;
  for (const c of f.calls) {
    if (!c.fn || c.fn === f) continue;
    if (c.how === 'link' || ((c.how === 'ref' || c.held) && !around(f, c, NOW))) { later.push(c); continue; }
    const key = c.bg ? '&' : around(f, c, TOGETHER) || null, g = all[all.length - 1];
    if (key && key === prev) g.push(c); else all.push([c]); prev = key;
  }
  const seen = new Set(), fresh = c => !seen.has(c.fn) && !!seen.add(c.fn);
  return f.plan = { last: all[all.length - 1], now: all.map(g => g.filter(fresh)).filter(g => g.length), later: later.filter(fresh) };
}

// Where the work ends when `start` is run: follow the last call of each function. Stop at a function that still has
// work of its own to do after that call, or whose last call only happens in some cases: it is the one that finishes.
// Calls that run together at the end all count, so there can be several.
const SMALL = /^(print|exit|file|calc|wait)$/; // printing "done", closing a file and the like do not count as work
const carriesOn = (f, c) => f.calls.some(o => o.at >= c.end && o.ext && o.how !== 'ref' && !o.held && !o.cond && !SMALL.test(lookup(f.lang, o.ext)?.kind));
export function endsOf(start) {
  const seen = new Set([start]), out = new Set();
  for (const todo = [start]; todo.length;) {
    const f = todo.shift(), g = plan(f).last, c = g?.[g.length - 1], next = !c || g.some(x => x.cond) || carriesOn(f, c) ? [] : [...new Set(g.map(x => x.fn))].filter(x => !seen.has(x));
    if (next.length) { next.forEach(x => seen.add(x)); todo.unshift(...next); } else out.add(f);
  }
  return [...out];
}

// Everything that runs, from first to last, as beats. A beat holds the moves that happen at the same moment: one, unless things run side by side.
// Every move from one function to another is one connection, and each connection comes up exactly once, so by the end all of them have.
// Several starts all begin on the first beat. `also` is what nothing here starts, such as functions a framework calls. It comes last.
// A move's kind is 'start', 'call' (first time), 'again' (has run before), 'end' (what finishes the work), 'later' (set up earlier,
// runs when something triggers it), 'tie' (sets up something that has already run) or 'outside' (started by something else).
const sideBySide = lanes => Array.from({ length: Math.max(0, ...lanes.map(l => l.length)) }, (_, i) => lanes.flatMap(l => l[i] || []));
export function trace(starts, { max = LIMITS.arrows, also = [] } = {}) {
  starts = [].concat(starts); const whole = follow(starts, max, also, max, 0); return whole.cut && starts.length > 1 ? follow(starts, max, also, 0, Math.max(1, Math.floor(max / starts.length))) : whole; // if not all of it fits, every start gets a fair share
}
function follow(starts, max, also, left, share) {
  const seen = new Set(starts), drawn = new Set(); let cut = false, waiting = [], deep = [];
  const go = (from, c, kind, stack) => { // draws the connection, unless it is there already
    const key = from.id + '>' + c.fn.id; if (drawn.has(key)) return []; if (left <= 0) { cut = true; return []; } left--; drawn.add(key); const fresh = !seen.has(c.fn); seen.add(c.fn);
    return [[{ f: c.fn, from, call: c, kind: kind === 'later' && !fresh ? 'tie' : kind, stack }], ...(!fresh ? [] : stack.length < 200 ? run(c.fn, stack) : (deep.push(c.fn), []))];
  };
  const run = (f, stack) => { const { now, later } = plan(f), inside = [...stack, f]; for (const c of later) waiting.push([f, c]); return now.flatMap(g => sideBySide(g.map(c => go(f, c, 'call', inside)))); };
  const dig = out => { while (deep.length) out.push(...run(deep.shift(), [])); return out; }; // very long chains are picked up again from here, so they cannot overflow
  const rest = () => { const out = []; while (waiting.length) dig(out).push(...go(...waiting.shift(), 'later', [])); return dig(out); };
  const lanes = starts.map(f => {
    left += share; waiting = []; const main = [[{ f, from: null, call: null, kind: 'start', stack: [] }], ...dig(run(f, []))], ends = endsOf(f), done = main[main.length - 1];
    if (!cut && !ends.some(e => done.some(m => m.f === e))) main.push(ends.map(e => ({ f: e, from: null, call: null, kind: 'end', stack: [] }))); return { main, ends, after: rest() };
  });
  const main = sideBySide(lanes.map(l => l.main)), beats = [...main, ...sideBySide(lanes.map(l => l.after))];
  for (const f of also) if (!seen.has(f)) { if (left <= 0) { cut = true; break; } seen.add(f); beats.push([{ f, from: null, call: null, kind: 'outside', stack: [] }], ...dig(run(f, [])), ...rest()); }
  const number = new Map(); let count = 0; // things that happen at the same moment share a number
  for (const b of beats) { const fresh = b.filter(m => !number.has(m.f)); for (const m of b) { const first = fresh.includes(m); if (m.kind === 'call' && !first) m.kind = 'again'; if (m.kind === 'tie' && first) m.kind = 'later'; if (m.kind === 'later' && !first) m.kind = 'tie'; } if (fresh.length) { count++; for (const m of fresh) number.set(m.f, count); } }
  return { starts, beats, straight: main.length, number, count, cut, arrows: drawn.size, ends: [...new Set(lanes.flatMap(l => l.ends))] };
}

// Where chains of work stop: used by something, and using nothing further.
export const chainEnds = fns => { const real = l => l.some(e => e.how !== 'link'); return fns.filter(f => real(f.in) && !real(f.out)); };

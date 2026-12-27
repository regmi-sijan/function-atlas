// "Related" view: start from one function and gather the few dozen most tied to it.
// Two functions are close when one uses the other, when the same functions use both,
// or when both use the same functions. They can be close without ever calling each other.
const LIMIT = 42;
const strong = l => l.filter(e => e.how !== 'link');
const users = f => f.users ||= new Set(strong(f.in).map(e => e.from)), uses = f => f.uses ||= new Set(strong(f.out).map(e => e.to));
const weight = n => 1 / Math.log2(2 + n); // sharing a rarely used function says more than sharing a popular one
function overlap(a, b, size) { let s = 0, wa = 0, wb = 0; const shared = []; for (const x of a) { const w = weight(size(x)); wa += w; if (b.has(x)) { s += w; shared.push(x); } } for (const x of b) wb += weight(size(x)); return { v: s ? s / Math.sqrt(wa * wb) : 0, shared }; }

export function tie(a, b) { // how closely two functions belong together, 0 to 1, and why
  const why = []; let gap = 1; const add = (v, t) => { if (v > 0.02) { gap *= 1 - v; why.push(t); } };
  // a direct call counts most when neither side is busy with many others
  const direct = (x, y) => 0.3 + 0.5 / (1 + 0.45 * Math.log2(users(y).size) + 0.25 * Math.log2(uses(x).size));
  if (uses(a).has(b)) add(direct(a, b), { k: 'uses', a, b }); if (uses(b).has(a)) add(direct(b, a), { k: 'uses', a: b, b: a });
  const u = overlap(users(a), users(b), x => uses(x).size); add(u.v * 0.55, { k: 'usedBy', list: u.shared });
  const v = overlap(uses(a), uses(b), x => users(x).size); add(v.v * 0.55, { k: 'share', list: v.shared });
  if (a.cls && a.cls === b.cls) add(0.12, { k: 'class', name: a.cls.name }); else if (why.length && a.file === b.file) add(0.05, { k: 'file' });
  return { v: 1 - gap, why };
}
const near = f => { if (f.near) return f.near; const s = new Set([...users(f), ...uses(f)]); for (const u of users(f)) if (uses(u).size < 80) for (const x of uses(u)) s.add(x); for (const u of uses(f)) if (users(u).size < 80) for (const x of users(u)) s.add(x); if (f.cls) for (const m of Object.values(f.cls.methods).flat()) s.add(m); s.delete(f); return f.near = [...s].map(x => [x, tie(f, x)]).filter(([, t]) => t.v > 0.04); };

export function related(origin) {
  // Walk outwards along the strongest ties until enough functions are gathered.
  const best = new Map([[origin, { d: 0, via: null }]]), done = new Map(), open = [origin];
  while (open.length && done.size < LIMIT) {
    let k = 0; for (let i = 1; i < open.length; i++) if (best.get(open[i]).d < best.get(open[k]).d) k = i;
    const f = open.splice(k, 1)[0]; if (done.has(f)) continue; done.set(f, best.get(f));
    for (const [x, t] of near(f)) { const d = best.get(f).d - Math.log(t.v) + 0.04; if (!done.has(x) && (!best.has(x) || d < best.get(x).d)) { best.set(x, { d, via: f }); open.push(x); } }
  }
  const fns = [...done.keys()], set = new Set(fns), score = new Map(fns.map(f => [f, Math.exp(-done.get(f).d)])), pairs = new Map();
  for (const f of fns) { const l = near(f).filter(([x]) => set.has(x)).sort((a, b) => b[1].v - a[1].v); l.forEach(([x, t], i) => { const on = i < 4 || done.get(f).via === x || done.get(x).via === f; const k = Math.min(f.id, x.id) + '-' + Math.max(f.id, x.id); if (on && !pairs.has(k)) pairs.set(k, { a: f, b: x, v: t.v }); }); }
  const path = f => { const o = [f]; while (done.get(o[o.length - 1])?.via) o.push(done.get(o[o.length - 1]).via); return o; };
  const count = (pick, list) => list.map(f => [f, [...pick(f)].filter(x => set.has(x)).length]).filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1]).slice(0, 6);
  const above = new Set(fns.flatMap(f => [...users(f)])), below = new Set(fns.flatMap(f => [...uses(f)]));
  return { origin, fns, full: open.some(f => !done.has(f)), score, pairs: [...pairs.values()], path, base: count(users, [...below]), built: count(uses, [...above]), pos: settle(origin, fns, [...pairs.values()]) };
}

// A small force layout: ties pull, everything else pushes apart. Same input, same picture.
function settle(origin, fns, pairs) {
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5, p = fns.map((f, i) => { const a = i * 2.4, r = 3 + Math.sqrt(i) * 4; return i ? [Math.cos(a) * r, rnd() * 12, Math.sin(a) * r] : [0, 0, 0]; }), at = new Map(fns.map((f, i) => [f, i])), v = p.map(() => [0, 0, 0]), n = p.length;
  for (let step = 0; step < 420; step++) {
    const heat = 1 - step / 420, force = p.map(q => [-q[0] * 0.012, -q[1] * 0.05, -q[2] * 0.02]);
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { const d = [0, 1, 2].map(k => p[i][k] - p[j][k]), r2 = d[0] ** 2 + d[1] ** 2 + d[2] ** 2 + 0.5, s = 34 / (r2 * Math.sqrt(r2)) + (r2 < 16 ? 0.12 : 0); for (let k = 0; k < 3; k++) { force[i][k] += d[k] * s; force[j][k] -= d[k] * s; } }
    for (const { a, b, v: t } of pairs) { const i = at.get(a), j = at.get(b), d = [0, 1, 2].map(k => p[j][k] - p[i][k]), r = Math.hypot(...d) || 0.1, want = 4.5 + 11 * (1 - t), s = (r - want) / r * (0.05 + t * 0.12); for (let k = 0; k < 3; k++) { force[i][k] += d[k] * s; force[j][k] -= d[k] * s; } }
    for (let i = 1; i < n; i++) for (let k = 0; k < 3; k++) { v[i][k] = (v[i][k] + force[i][k]) * 0.82; p[i][k] += Math.max(-1.5, Math.min(1.5, v[i][k])) * (0.25 + heat * 0.75); }
  }
  return new Map(fns.map((f, i) => [f, p[i]]));
}

// The 3D workflow map. Every file is a floor. Every function is a block standing on
// its file's floor. Work flows from left to right: callers on the left, what they call to the right.
import * as THREE from 'three';
import { label } from './explain.js';
import { FreeControls } from './controls.js';
import { LOOKS, skin, outline, boxLines, drumLines, ballLines } from './looks.js';
export { LOOKS };
const UP = new THREE.Vector3(0, 1, 0), LINES = { box: boxLines(), drum: drumLines(), ball: ballLines() };

// Bright, clear colours. Each one keeps a single meaning: orange starts, red ends, yellow is chosen, green is used by it, purple uses it.
const THEMES = {
  light: { ground: '#e4ebf0', floor: '#b5d0e3', rim: '#5a92b8', block: '#2f9fd8', body: 0.4, entry: '#f08a00', faded: '#f3cd9c', dim: '#b7d3e4', picked: '#ffc40d', calls: '#46a546', from: '#8a52c9', line: '#6f93ad', quiet: '#bccbd6', text: '#1f4e6d', mark: '#222222', early: '#8fd4f7', late: '#0a3f7a', tie: '#86a5ba', near: '#1c5a80', end: '#d5372c', soft: '#e8877d', sky: '#ffffff', haze: '#cfdae3', paper: '#ffffff', ink: '#333333', mute: '#666666', border: '#c3ccd4', glint: '#0f6ea6', glintBy: 0.45, edge: '#0b4f7a', edgeBy: 0.5, under: '#a9bccb' },
  dark: { ground: '#34393f', floor: '#4f6b80', rim: '#7fb0d1', block: '#4fb4ea', body: 0.28, entry: '#ffa02e', faded: '#80603a', dim: '#4c6474', picked: '#ffcf3a', calls: '#6cc96c', from: '#b58aea', line: '#7f9db1', quiet: '#4f5c66', text: '#cfe6f5', mark: '#ffffff', early: '#b9e4fb', late: '#1c6fb5', tie: '#7d97a9', near: '#d3ecfa', end: '#ff6a5c', soft: '#a85a52', sky: '#4b5159', haze: '#1d2023', paper: '#2e3237', ink: '#eeeeee', mute: '#a9adb1', border: '#14161a', glint: '#ffffff', glintBy: 0.25, edge: '#ffffff', edgeBy: 0.4, under: '#4f5f6c' },
};
export const COLORS = {}, col = {};
export function setTheme(name) { Object.assign(COLORS, THEMES[name] || THEMES.light); for (const k in COLORS) if (typeof COLORS[k] === 'string') col[k] = new THREE.Color(COLORS[k]); }
setTheme('light');
// Ways to look at the video. No direction means the one that suits the code best is worked out.
export const ANGLES = { best: { name: 'Best for this code' }, front: { name: 'From the front', dir: [-0.26, 0.9, 1] }, above: { name: 'From above', dir: [0, 1, 0.001] }, low: { name: 'Low down', dir: [-0.12, 0.36, 1] }, along: { name: 'Along the work', dir: [-1, 0.62, 0.5] }, turn: { name: 'Slow turn' }, circle: { name: 'Full circle' } };
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- where everything goes ---------- */
export function layout(fns, edges) {
  const set = new Set(fns), strong = edges.filter(e => e.how !== 'link' && set.has(e.from) && set.has(e.to)), out = new Map(fns.map(f => [f, []]));
  for (const e of strong) out.get(e.from).push(e.to);
  // depth = longest chain of calls leading here, ignoring loops
  const state = new Map(), order = [];
  const roots = [...fns].sort((a, b) => (b.entry - a.entry) || (a.in.length - b.in.length));
  const back = new Set();
  for (const r of roots) {
    if (state.has(r)) continue; const stack = [[r, 0]]; state.set(r, 1);
    while (stack.length) { const top = stack[stack.length - 1], next = out.get(top[0])[top[1]++]; if (!next) { state.set(top[0], 2); order.push(top[0]); stack.pop(); } else if (!state.has(next)) { state.set(next, 1); stack.push([next, 0]); } else if (state.get(next) === 1) back.add(top[0].id + '>' + next.id); }
  }
  const depth = new Map(fns.map(f => [f, 0]));
  for (const f of order.reverse()) for (const t of out.get(f)) if (!back.has(f.id + '>' + t.id)) depth.set(t, Math.max(depth.get(t), depth.get(f) + 1));
  for (const f of fns) if (f.kind === 'page' && !f.entry && f.in.every(e => e.how === 'link' || !set.has(e.from))) depth.set(f, 1);
  for (const f of fns) if (depth.get(f) && f.kind !== 'page') continue; else for (const e of f.kind === 'page' ? f.out : []) if (e.how !== 'link' && set.has(e.to)) depth.set(e.to, Math.max(depth.get(e.to), depth.get(f) + 1));

  const floors = new Map(); for (const f of fns) { if (!floors.has(f.home)) floors.set(f.home, []); floors.get(f.home).push(f); }
  const SP = 3.3, WRAP = 9, GAP = 8.5, pos = new Map(), info = [];
  const wide = c => Math.ceil(c.length / WRAP);
  const list = [...floors].map(([file, fs]) => { const by = new Map(); for (const f of [...fs].sort((p, q) => depth.get(p) - depth.get(q))) { const d = depth.get(f); by.has(d) ? by.get(d).push(f) : by.set(d, [f]); } const live = fs.filter(f => !f.loose), use = live.length ? live : fs; return { file, by, loose: !live.length, first: Math.min(...use.map(f => depth.get(f))), mean: fs.reduce((t, f) => t + depth.get(f), 0) / fs.length, d: Math.max(...[...by.values()].map(c => Math.min(WRAP, c.length))) * SP + 3.4 }; });
  // put one floor down: X says where each depth sits, z0 is the middle of the floor
  const place = (fl, X, y, z0) => {
    let lo = 1e9, hi = -1e9;
    for (const [d, c] of fl.by) {
      const at = new Map(c.map(f => { const p = f.in.map(e => pos.get(e.from)).filter(Boolean); return [f, p.length ? p.reduce((t, q) => t + q.z, 0) / p.length : 0]; }));
      c.sort((p, q) => at.get(p) - at.get(q) || p.line - q.line);
      c.forEach((f, i) => { const sub = Math.floor(i / WRAP), n = Math.min(WRAP, c.length - sub * WRAP), px = X(d) + sub * SP; pos.set(f, new THREE.Vector3(px, y, z0 + (i % WRAP - (n - 1) / 2) * SP)); lo = Math.min(lo, px); hi = Math.max(hi, px); });
    }
    info.push({ file: fl.file, y, z: z0, x: (lo + hi) / 2, w: hi - lo + 5.4, d: fl.d });
  };
  if (list.length <= 7) { // few files: every floor shares one left-to-right scale, and lower floors step forward like stairs
    const subs = []; for (const fl of list) for (const [d, c] of fl.by) subs[d] = Math.max(subs[d] || 1, wide(c));
    const X = []; let x = 0; for (let d = 0; d < subs.length; d++) { X[d] = x; x += ((subs[d] || 1) - 1) * SP + GAP; }
    let stair = 0; list.sort((p, q) => p.mean - q.mean).forEach((fl, i) => { place(fl, d => X[d], -i * 6.5, stair + fl.d / 2); stair += fl.d * 0.72; });
  } else { // many files: columns of floors, one column per stage of the work, stepping down to the right
    for (const fl of list) { let x = 0; fl.X = new Map(); for (const [d, c] of fl.by) { fl.X.set(d, x + 2.7); x += (wide(c) - 1) * SP + GAP * 0.8; } fl.w = x - GAP * 0.8 + 5.4; }
    const last = Math.max(...list.filter(f => !f.loose).map(f => f.first), 0), ranks = []; for (const fl of list) (ranks[fl.loose ? last + 1 : fl.first] ||= []).push(fl);
    const pack = L => { const cols = []; let x = 0; ranks.forEach((r, k) => { let z = 0, w = 0, col = []; const shut = () => { if (col.length) { cols.push({ x, k, col, len: z }); x += w + 5; } col = []; z = w = 0; }; for (const fl of r) { if (z && z + fl.d > L) shut(); col.push(fl); z += fl.d + 2.4; w = Math.max(w, fl.w); } shut(); x += 3; }); return { cols, x }; };
    ranks.forEach(r => r.sort((p, q) => q.d - p.d)); let L = Math.max(...list.map(f => f.d)), p = pack(L); while (p.x > L * 1.5) p = pack(L *= 1.12);
    for (const { x, k, col, len } of p.cols) { const pull = fl => { const z = [...fl.by.values()].flat().flatMap(f => f.in.map(e => pos.get(e.from)?.z)).filter(v => v !== undefined); return z.length ? z.reduce((t, v) => t + v, 0) / z.length : 0; }, at = new Map(col.map(f => [f, pull(f)])); let z = -len / 2; for (const fl of col.sort((a, b) => at.get(a) - at.get(b))) { place(fl, d => x + fl.X.get(d), -k * 3.2, z + fl.d / 2); z += fl.d + 2.4; } }
  }
  const box = new THREE.Box3(); info.forEach(f => { box.expandByPoint(new THREE.Vector3(f.x - f.w / 2, f.y, f.z - f.d / 2)); box.expandByPoint(new THREE.Vector3(f.x + f.w / 2, f.y + 4, f.z + f.d / 2)); });
  const c = box.getCenter(new THREE.Vector3()); pos.forEach(p => p.sub(c)); info.forEach(f => { f.x -= c.x; f.y -= c.y; f.z -= c.z; }); box.translate(c.clone().negate());
  return { pos, floors: info, box, depth };
}

/* ---------- the view ---------- */
export class Atlas {
  constructor(host, { onPick, onHover, onOpen, onFile, mini }) {
    Object.assign(this, { onOpen, onFile, mini, hops: 0, flat: false, route: null, flags: null, film: null, placed: [], look: 'glass' });
    this.tick = this.tick.bind(this); this.host = host; this.onPick = onPick; this.onHover = onHover;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, premultipliedAlpha: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2)); this.renderer.setClearColor(0x000000, 0);
    this.canvas = this.renderer.domElement; this.surface = document.createElement('div'); this.surface.className = 'surface'; this.labels = document.createElement('div'); this.labels.className = 'labels'; this.surface.append(this.canvas, this.labels); host.prepend(this.surface); this.pool = [];
    this.scene = new THREE.Scene(); this.scene.fog = new THREE.Fog(COLORS.ground, 100, 400);
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.5, 3000);
    this.controls = new FreeControls(this.camera, this.surface, () => { this.stayInside(); this.draw(); }); this.controls.glide = !calm(); this.controls.start = () => { this.fly = null; };
    this.scene.add(new THREE.HemisphereLight('#ffffff', COLORS.under, 2.2)); const sun = new THREE.DirectionalLight('#fff6e0', 2.2); sun.position.set(-30, 60, 40); this.scene.add(sun);
    this.world = new THREE.Group(); this.marks = new THREE.Group(); this.scene.add(this.world, this.marks);
    this.ray = new THREE.Raycaster(); this.dots = [];
    let down = null, last = null; const at = e => e.target.fn || (e.target.file ? null : this.hit(e)), el = this.surface;
    el.addEventListener('pointerdown', e => { down = { x: e.clientX, y: e.clientY, fn: e.target.fn, file: e.target.file }; el.classList.add('held'); }, true);
    el.addEventListener('pointerup', e => {
      el.classList.remove('held'); const d = down; down = null; if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6 || this.controls.multi || e.button) return;
      if (d.file) return this.onFile(d.file); const f = d.fn || this.hit(e), now = performance.now();
      if (f && last?.f === f && now - last.t < 400) { last = null; return this.onOpen(f); } last = { f, t: now };
      if (f) return this.onPick(f); const floor = this.hitFloor(e); if (floor && !this.sel) this.onFile(floor); else this.onPick(null);
    });
    el.addEventListener('pointermove', e => { if (e.pointerType === 'touch' || e.buttons) return; const f = at(e); if (f !== this.over) { this.peek(f); el.classList.toggle('point', !!f); } this.onHover(f, e); });
    el.addEventListener('pointerleave', () => { this.peek(null); this.onHover(null); });
    this.peekRing = new THREE.Mesh(new THREE.TorusGeometry(1.9, 0.16, 8, 48), new THREE.MeshBasicMaterial({ color: COLORS.entry })); this.peekRing.rotation.x = Math.PI / 2; this.peekRing.visible = false; this.scene.add(this.peekRing);
    if (mini) { let on = false; const jump = e => { const r = mini.getBoundingClientRect(), m = this.miniMap; if (!m) return; const x = (e.clientX - r.left - m.ox) / m.k, z = (e.clientY - r.top - m.oz) / m.k, d = new THREE.Vector3(x - this.controls.target.x, 0, z - this.controls.target.z); this.fly = null; this.controls.target.add(d); this.controls.update(); this.draw(); }; mini.addEventListener('pointerdown', e => { on = true; mini.setPointerCapture(e.pointerId); jump(e); }); mini.addEventListener('pointermove', e => on && jump(e)); mini.addEventListener('pointerup', () => on = false); mini.addEventListener('pointercancel', () => on = false); }
    new ResizeObserver(() => this.resize()).observe(host); this.resize();
  }
  resize() { const w = this.host.clientWidth, h = this.host.clientHeight; if (!w || !h) return; const first = !this.sized; this.sized = true; this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); if (first && this.plan) this.fit(true); this.draw(); }
  draw() { if (!this.raf) this.raf = requestAnimationFrame(this.tick); }

  clear() { const dispose = g => { g.traverse(o => { o.geometry?.dispose(); [].concat(o.material || []).forEach(m => { m.map?.dispose(); m.dispose(); }); }); g.clear(); }; dispose(this.world); dispose(this.marks); this.edgeLines = null; this.film = null; this.dots = []; this.floors = []; this.near = { calls: new Set(), from: new Set() }; }

  /* ---------- the "related" arrangement ---------- */
  showRelated(rel, stage) { // size = how many functions use it, shade = how late in the work it comes
    this.clear(); this.rel = rel; this.peekRing.visible = false; this.fns = rel.fns; this.edges = []; this.sel = rel.origin; this.where = new Map();
    const pos = new Map([...rel.pos].map(([f, p]) => [f, new THREE.Vector3(...p)])), box = new THREE.Box3(); this.size = f => 0.75 + Math.sqrt(f.in.length) * 0.42; pos.forEach((p, f) => box.expandByPoint(p.clone().addScalar(this.size(f) + 1)).expandByPoint(p.clone().addScalar(-this.size(f) - 1))); this.plan = { pos, floors: [], box };
    const top = Math.max(1, ...rel.fns.map(f => stage.get(f) || 0)), light = col.early, deep = col.late; this.shade = f => light.clone().lerp(deep, (stage.get(f) || 0) / top);
    const mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 32, 22), skin(this.look, this.renderer, COLORS), rel.fns.length), m = new THREE.Matrix4(); mesh.userData = { list: rel.fns, lines: LINES.ball }; rel.fns.forEach((f, i) => { const r = this.size(f), p = pos.get(f); m.makeScale(r, r, r); m.setPosition(p); mesh.setMatrixAt(i, m); this.where.set(f, [mesh, i]); }); mesh.computeBoundingSphere(); this.world.add(mesh); this.meshes = [mesh];
    this.ties = rel.pairs.map(t => { const a = pos.get(t.a), b = pos.get(t.b), d = b.clone().sub(a), len = d.length(), rod = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, len, 6, 1, true), new THREE.MeshBasicMaterial({ color: COLORS.tie, transparent: true })), w = 0.03 + t.v * 0.13; rod.scale.set(w, 1, w); rod.position.copy(a).addScaledVector(d, 0.5); rod.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); rod.userData = { ...t, w }; this.world.add(rod); return rod; });
    this.paint(); this.fit(true);
  }
  paintRelated() {
    const { rel } = this, focus = this.over || this.sel || rel.origin, path = new Set(rel.path(focus)), list = [...path], onPath = t => { const i = list.indexOf(t.a), j = list.indexOf(t.b); return i >= 0 && j >= 0 && Math.abs(i - j) === 1; }, touch = t => t.a === focus || t.b === focus, close = new Set([focus]); for (const t of rel.pairs) if (touch(t)) { close.add(t.a); close.add(t.b); }
    this.marks.traverse(o => { o.geometry?.dispose(); o.material?.dispose?.(); }); this.marks.clear(); this.dots = []; this.path = path; this.close = close;
    for (const [f, [mesh, i]] of this.where) mesh.setColorAt(i, path.has(f) || close.has(f) || focus === rel.origin ? this.shade(f) : this.shade(f).lerp(col.ground, 0.6)); this.meshes[0].instanceColor.needsUpdate = true;
    for (const r of this.ties) { const t = r.userData, p = onPath(t), n = touch(t); r.material.color.set(p ? COLORS.entry : n ? COLORS.near : COLORS.tie); r.material.opacity = p ? 1 : n ? 0.85 : focus === rel.origin ? 0.22 + t.v * 0.4 : 0.13; const w = p ? Math.max(0.15, t.w) : t.w; r.scale.set(w, 1, w); }
    const ring = (f, color, k) => { const g = new THREE.Mesh(new THREE.TorusGeometry(this.size(f) * k, 0.13, 8, 56), new THREE.MeshBasicMaterial({ color })); g.position.copy(this.plan.pos.get(f)); g.userData.face = true; this.marks.add(g); }; ring(rel.origin, COLORS.entry, 1.3); if (focus !== rel.origin) ring(focus, COLORS.mark, 1.3);
    this.outlines(); this.miniBase(); this.draw();
  }

  show(fns, edges) {
    this.clear(); this.rel = null; this.peekRing.visible = false; this.fns = fns; const set = new Set(fns); this.edges = edges.filter(e => set.has(e.from) && set.has(e.to));
    this.plan = layout(fns, this.edges); this.sel = null;
    for (const f of this.plan.floors) {
      const g = new THREE.Mesh(new THREE.BoxGeometry(f.w, 0.35, f.d), new THREE.MeshStandardMaterial({ color: col.floor, transparent: true, opacity: 0.8, roughness: this.look === 'glass' ? 0.15 : 0.9, depthWrite: false, side: THREE.DoubleSide })); g.userData.file = f.file; g.position.set(f.x, f.y - 0.2, f.z); this.world.add(g);
      const rim = new THREE.LineSegments(new THREE.EdgesGeometry(g.geometry), new THREE.LineBasicMaterial({ color: COLORS.rim, transparent: true, opacity: 0.45 })); rim.position.copy(g.position); this.world.add(rim); const sign = this.sign(f); this.world.add(sign); this.floors.push({ file: f.file, parts: [[g.material, this.floorShow()], [rim.material, LOOKS[this.look].rim], [sign.material, 1]] });
    }
    const kinds = [[f => !this.round(f), new THREE.BoxGeometry(2, 1, 2)], [f => this.round(f), new THREE.CylinderGeometry(1.3, 1.3, 1, 28)]]; this.meshes = []; this.where = new Map();
    const m = new THREE.Matrix4();
    for (const [want, geo] of kinds) {
      const list = fns.filter(want); if (!list.length) continue;
      const mesh = new THREE.InstancedMesh(geo, skin(this.look, this.renderer, COLORS), list.length); mesh.userData = { list, lines: geo.type === 'BoxGeometry' ? LINES.box : LINES.drum };
      list.forEach((f, i) => { const h = this.tall(f), p = this.plan.pos.get(f); m.makeScale(1, h, 1); m.setPosition(p.x, p.y + h / 2, p.z); mesh.setMatrixAt(i, m); mesh.setColorAt(i, col.block); this.where.set(f, [mesh, i]); });
      mesh.computeBoundingSphere(); this.world.add(mesh); this.meshes.push(mesh);
    }
    const pts = [], N = 14; this.edges.forEach(e => { const c = this.curve(e).getPoints(N); for (let i = 0; i < N; i++) pts.push(c[i], c[i + 1]); });
    const geo = new THREE.BufferGeometry().setFromPoints(pts); geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(pts.length * 3), 3)); this.lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.75 })); this.lines.userData.n = N * 2; this.world.add(this.lines);
    this.paint(); this.fit(true);
  }
  round(f) { return f.kind === 'script' || f.kind === 'page' || f.kind === 'stylesheet' || f.name === 'main'; }
  tall(f) { return 0.7 + Math.log2(1 + (this.round(f) && f.kind !== 'function' ? 6 : f.size)) * 0.55; }
  tip(f) { const p = this.plan.pos.get(f); if (this.rel) return new THREE.Vector3(p.x, p.y + this.size(f), p.z); return new THREE.Vector3(p.x, p.y + this.tall(f), p.z); }
  curve(e) {
    const a = this.tip(e.from), b = this.tip(e.to), d = a.distanceTo(b), same = Math.abs(this.plan.pos.get(e.from).y - this.plan.pos.get(e.to).y) < 0.1;
    if (same) return new THREE.CubicBezierCurve3(a, a.clone().add(new THREE.Vector3(d * 0.2, 1.2 + d * 0.16, 0)), b.clone().add(new THREE.Vector3(-d * 0.2, 1.2 + d * 0.16, 0)), b);
    const s = Math.max(3, Math.abs(b.x - a.x) * 0.5); return new THREE.CubicBezierCurve3(a, a.clone().add(new THREE.Vector3(s, 2.5, 0)), b.clone().add(new THREE.Vector3(-s, 4, 0)), b);
  }
  sign(f) { // the file name, painted on the front edge of its floor
    const text = f.file.path.split('/').slice(-2).join('/'), c = document.createElement('canvas'), g = c.getContext('2d'), font = '600 44px "Helvetica Neue", Helvetica, Arial, sans-serif'; g.font = font; const w = Math.ceil(g.measureText(text).width) + 16; c.width = w; c.height = 60; g.font = font; g.fillStyle = COLORS.text; g.textBaseline = 'middle'; g.fillText(text, 6, 32);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; const h = Math.min(1.7, (f.w - 0.6) / (w / 60)); const m = new THREE.Mesh(new THREE.PlaneGeometry(h * w / 60, h), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false })); m.rotation.x = -Math.PI / 2; m.position.set(f.x - f.w / 2 + 0.3 + h * w / 120, f.y + 0.03, f.z + f.d / 2 - h / 2 - 0.15); return m;
  }

  /* ---------- highlighting ---------- */
  select(fn, { fly = true, via = null } = {}) {
    if (fn && !this.where?.has(fn)) return false; this.sel = fn; this.via = via; this.paint();
    if (fn && fly && this.rel) { const c = this.controls; if (fn !== this.rel.origin) this.to(this.plan.pos.get(fn).clone().multiplyScalar(0.5), c.q, c.dist); else this.fit(); }
    else if (fn && fly) this.frameSel();
    return true;
  }
  paint() {
    if (this.rel) return this.paintRelated(); if (this.film) return this.paintFilm();
    const s = this.sel, calls = new Set(), from = new Set(); this.marks.traverse(o => { o.geometry?.dispose(); o.material?.dispose?.(); }); this.marks.clear(); this.dots = [];
    if (s) for (const e of this.edges) { if (e.from === s) calls.add(e.to); if (e.to === s) from.add(e.from); }
    this.near = { calls, from }; this.keep = null; this.peekRing.visible = false;
    if (s && this.hops) { let edge = [s]; this.keep = new Set(edge); for (let h = 0; h < this.hops; h++) { const next = []; for (const e of this.edges) { if (e.how === 'link') continue; for (const [x, y] of [[e.from, e.to], [e.to, e.from]]) if (edge.includes(x) && !this.keep.has(y)) { this.keep.add(y); next.push(y); } } edge = next; } for (const f of [...calls, ...from]) this.keep.add(f); if (this.route) for (const f of this.route.fns) this.keep.add(f); }
    const gone = f => this.keep && !this.keep.has(f), g = this.flags, flag = f => g.start.has(f) ? col.entry : g.end.has(f) ? col.end : g.late.has(f) ? col.faded : g.soft.has(f) ? col.soft : col.dim;
    for (const [f, [mesh, i]] of this.where) mesh.setColorAt(i, !s && g ? flag(f) : !s ? (f.entry ? col.entry : col.block) : f === s ? col.picked : calls.has(f) ? col.calls : from.has(f) ? col.from : f.entry ? col.faded : col.dim);
    this.meshes.forEach(m => m.instanceColor.needsUpdate = true);
    const m = new THREE.Matrix4(), keep = new Set(); if (s) for (const f of [s, ...calls, ...from]) keep.add(f.home);
    for (const [f, [mesh, i]] of this.where) { const on = !s || f === s || calls.has(f) || from.has(f), mid = this.keep?.has(f) || this.route?.fns.includes(f), h = gone(f) ? 0 : this.tall(f) * (on || mid ? 1 : 0.4), w = gone(f) ? 0 : on || mid ? 1 : 0.55, p = this.plan.pos.get(f); m.makeScale(w, h, w); m.setPosition(p.x, p.y + h / 2, p.z); mesh.setMatrixAt(i, m); }
    this.meshes.forEach(x => x.instanceMatrix.needsUpdate = true); { const ix = [], n = this.lines.userData.n; this.edges.forEach((e, i) => { if (!gone(e.from) && !gone(e.to)) for (let j = 0; j < n; j++) ix.push(i * n + j); }); this.lines.geometry.setIndex(ix); this.lines.visible = !s || !!this.keep || this.fns.length < 160; }
    const homes = this.keep && new Set([...this.keep].map(f => f.home)); for (const f of this.floors) for (const [mat, o] of f.parts) mat.visible = !homes || homes.has(f.file);
    for (const f of this.floors) for (const [mat, o] of f.parts) mat.opacity = !s || keep.has(f.file) ? o : o * 0.18;
    const c = this.lines.geometry.attributes.color, n = this.lines.userData.n; this.edges.forEach((e, i) => { const k = s || e.how === 'link' ? col.quiet : col.line; for (let j = 0; j < n; j++) c.setXYZ(i * n + j, k.r, k.g, k.b); }); c.needsUpdate = true;
    if (s) {
      const mine = this.edges.filter(e => e.from === s || e.to === s || this.route?.edges.includes(e)).slice(0, 160);
      for (const e of mine) {
        const curve = this.curve(e), color = e === this.via || this.route?.edges.includes(e) ? COLORS.entry : e.from === s ? COLORS.calls : COLORS.from, soft = e.how === 'link' || e.guess;
        const mat = new THREE.MeshBasicMaterial({ color, transparent: soft, opacity: soft ? 0.5 : 1 });
        this.marks.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 28, e === this.via || this.route?.edges.includes(e) ? 0.17 : 0.1, 6), mat));
        const cone = new THREE.Mesh(new THREE.ConeGeometry(0.42, 1.1, 12), mat), t = curve.getTangent(0.985); cone.position.copy(curve.getPoint(0.965)); cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), t); this.marks.add(cone);
        if (!calm() && mine.length < 60) { const dot = new THREE.Mesh(new THREE.SphereGeometry(0.26, 12, 8), new THREE.MeshBasicMaterial({ color: COLORS.mark })); this.marks.add(dot); this.dots.push([dot, curve, Math.random()]); }
      }
      this.ring(s, COLORS.mark);
    }
    if (g) for (const [set, c] of [[g.start, COLORS.entry], [g.end, COLORS.end]]) for (const f of set) if (this.where.has(f) && !gone(f)) this.ring(f, c, g.start.has(f) && c === COLORS.end ? 2.9 : 2.4, 0.2);
    this.outlines(); this.miniBase(); this.draw();
  }

  ring(f, color, r = 1.95, thick = 0.13) { const p = this.plan.pos.get(f), m = new THREE.Mesh(new THREE.TorusGeometry(r, thick, 8, 48), new THREE.MeshBasicMaterial({ color })); m.rotation.x = Math.PI / 2; m.position.set(p.x, p.y + 0.12, p.z); this.marks.add(m); }
  setFlags(flags) { this.flags = flags; if (this.plan && !this.rel && !this.film) this.paint(); } // start and end: where work begins and finishes. late and soft: the lesser ones

  /* ---------- the video: the same map, lit up in the order things run, with one new arrow at a time ---------- */
  showFilm(film, edges) {
    this.show(film.fns, edges); this.film = film; this.filmKey = ''; this.lines.visible = false; this.wires = new Map(); this.drawn = null; this.speed = [0, 0, 0, 0]; this.first = new Set(film.starts); this.final = new Set(film.ends); this.bestView = null;
    const flat = (color, o = {}) => new THREE.MeshBasicMaterial({ color, ...o }), byId = new Map(this.edges.map(e => [e.from.id + '>' + e.to.id, e])), cone = new THREE.ConeGeometry(0.36, 1, 12);
    this.wireLook = { now: flat(COLORS.entry), open: flat(COLORS.from), done: flat(COLORS.rim), soft: flat(COLORS.rim, { transparent: true, opacity: 0.5 }) };
    for (const s of film.beats.flatMap(b => b.moves)) {
      const e = byId.get(s.wire); if (!e || this.wires.has(s.wire)) continue; const curve = this.curve(e), look = this.wireLook.done, m = new THREE.Mesh(new THREE.TubeGeometry(curve, 40, 0.09, 6), look), head = new THREE.Mesh(cone, look);
      m.visible = head.visible = false; this.world.add(m, head); this.wires.set(s.wire, { m, head, curve, soft: /^(later|tie)$/.test(s.kind) });
    }
    this.filmAt(0);
  }
  stretch(w, grown) { // an arrow drawn this far, 0 to 1, with its head at the tip
    if (grown === 1 && w.full) return; w.full = grown === 1; const t = 0.03 + grown * 0.935; w.m.geometry.setDrawRange(0, Math.max(1, Math.round(t * 40)) * 36); w.head.position.copy(w.curve.getPoint(t)); w.head.quaternion.setFromUnitVectors(UP, w.curve.getTangent(Math.min(0.985, t + 0.02)));
  }
  filmAt(time) { // the picture at one moment. Any moment can be asked for, in any order
    const { i, k } = this.film.at(time), w = this.wires.get(this.film.beats[i]?.moves[0].wire), go = w ? Math.min(1, k / 0.42) : 1, key = i + (go === 1 ? '!' : '?');
    if (key !== this.filmKey) { this.filmKey = key; this.moment = { i, lit: go === 1 }; this.paintFilm(); } if (w) this.stretch(w, go * go * (3 - 2 * go)); return i;
  }
  paintFilm() {
    const F = this.film, { i, lit } = this.moment, n = F.beats.length, beat = F.beats[i], moves = beat?.moves || [], over = i >= n, ran = this.ran = new Set(); for (let j = 0; j < Math.min(i + (lit ? 1 : 0), n); j++) for (const s of F.beats[j].moves) ran.add(s.f);
    const now = this.now = new Set([...(beat?.mates || []), ...moves.map(s => lit ? s.f : s.from || s.f)]), busy = (beat ? F.moments[beat.group] : []).filter(s => s.stack.length), wait = this.waiting = new Set(busy.flatMap(s => s.stack)); now.forEach(f => wait.delete(f)); this.near = { calls: new Set(), from: new Set() }; this.keep = null; this.over = null; this.peekRing.visible = false;
    this.marks.traverse(o => { o.geometry?.dispose(); o.material?.dispose?.(); }); this.marks.clear(); this.dots = []; const m = new THREE.Matrix4(), { first, final } = this;
    for (const [f, [mesh, j]] of this.where) {
      const on = ran.has(f) || now.has(f) || first.has(f), h = this.tall(f) * (on ? 1 : 0.4), w = on ? 1 : 0.55, p = this.plan.pos.get(f); m.makeScale(w, h, w); m.setPosition(p.x, p.y + h / 2, p.z); mesh.setMatrixAt(j, m);
      mesh.setColorAt(j, now.has(f) ? col.picked : first.has(f) ? col.entry : over && final.has(f) ? col.end : wait.has(f) ? col.from : on ? col.block : col.dim);
    }
    for (const x of this.meshes) { x.instanceColor.needsUpdate = true; x.instanceMatrix.needsUpdate = true; }
    const was = this.drawn || new Set(), drawn = this.drawn = new Set(), open = new Set(busy.flatMap(s => s.stack.slice(1).map((f, j) => s.stack[j].id + '>' + f.id)));
    for (let j = 0; j <= Math.min(i, n - 1); j++) for (const { wire } of F.beats[j].moves) { // every arrow drawn so far stays, head and all
      const w = this.wires.get(wire); if (!w) continue; drawn.add(w); was.delete(w); w.m.visible = w.head.visible = true; w.m.material = w.head.material = this.wireLook[j === i ? 'now' : open.has(wire) ? 'open' : w.soft ? 'soft' : 'done']; if (j !== i) this.stretch(w, 1);
    }
    for (const w of was) w.m.visible = w.head.visible = false; const homes = new Set([...ran, ...now, ...first].map(f => f.home)); for (const f of this.floors) for (const [mat, o] of f.parts) { mat.visible = true; mat.opacity = homes.has(f.file) ? o : o * 0.3; }
    for (const f of now) this.ring(f, COLORS.mark); for (const f of first) this.ring(f, COLORS.entry, 2.4, 0.2); if (over) for (const f of final) this.ring(f, COLORS.end, first.has(f) ? 2.9 : 2.4, 0.2);
    this.outlines(); this.miniBase(); this.draw();
  }

  /* ---------- where the video is seen from ---------- */
  setAngle(kind, mine, now) { // one of ANGLES, or 'mine' with the turn the person dragged to
    this.angle = { kind, mine: mine ? new THREE.Quaternion(...mine) : null }; if (now && this.film) this.controls.q.copy(this.angleAt(0)); this.draw();
  }
  angleAt(time) { // the turn wanted at this moment. Only 'turn' and 'circle' change with time
    const { kind, mine } = this.angle || {}; if (kind === 'mine' && mine) return mine; const dir = ANGLES[kind]?.dir, q = this.aim(dir ? new THREE.Vector3(...dir) : this.best()).q; const spin = kind === 'turn' ? Math.sin(time * Math.PI / 24) * 0.6 : kind === 'circle' ? time / this.film.total * Math.PI * 2 : 0; return spin ? q.premultiply(new THREE.Quaternion().setFromAxisAngle(UP, spin)) : q;
  }
  best() { // tries many angles and keeps the one where the names cover each other least and the map fills the picture. Never so high that it looks flat
    if (this.bestView) return this.bestView; const step = Math.ceil(this.fns.length / 160), tips = this.fns.filter((f, i) => i % step === 0).map(f => this.tip(f)), tv = Math.tan(this.camera.fov * Math.PI / 360), th = tv * this.camera.aspect, tries = [];
    for (const up of [34, 42, 50, 58]) for (const side of [-50, -35, -15, 0, 15, 35, 50]) {
      const e = up * Math.PI / 180, a = side * Math.PI / 180, dir = new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)), { c, r, q } = this.aim(dir), right = new THREE.Vector3(1, 0, 0).applyQuaternion(q), top = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
      const at = tips.map(p => { const v = p.clone().sub(c), z = r - v.dot(dir); return [v.dot(right) / z / th, v.dot(top) / z / tv]; }); let clash = 0; for (let i = 0; i < at.length; i++) for (let j = i + 1; j < at.length; j++) if (Math.abs(at[i][0] - at[j][0]) < 0.15 && Math.abs(at[i][1] - at[j][1]) < 0.065) clash++;
      tries.push({ dir, r, clash: clash / at.length, odd: Math.abs(side) / 50 * 0.12 + Math.abs(up - 45) / 45 * 0.12 });
    }
    const near = Math.min(...tries.map(t => t.r)); return this.bestView = tries.sort((a, b) => a.clash + a.r / near * 0.8 + a.odd - (b.clash + b.r / near * 0.8 + b.odd))[0].dir;
  }
  aimFilm(whole) { // where the camera wants to be: what is running, what called it and what comes next, or the whole map. Sits high to leave room for the words
    const F = this.film, { i } = this.moment, all = this.whole, b = F.beats[i], up = this.controls.up, touch = m => [m.f, m.from].filter(Boolean), near = !whole && b && new Set([...F.moments[b.group].flatMap(touch), ...(F.beats[i - 1]?.moves || []).map(m => m.f), ...(F.beats[i + 1]?.moves || []).map(m => m.f)]);
    const a = near ? this.aim(this.lookFrom(), this.spots(near), Math.max(26, all * 0.42), up) : this.aim(this.lookFrom(), null, 12, up), r = Math.min(a.r * (near ? 1.12 : 1.3), near ? all * 1.3 : Infinity);
    return [a.c.addScaledVector(up, -r * Math.tan(this.camera.fov * Math.PI / 360) * (near ? 0.15 : 0.2)), r];
  }
  place(cam, time) { const c = this.controls; c.q.copy(this.angleAt(time)); if (cam !== 'still') { const [to, r] = this.aimFilm(cam === 'whole'); c.target.copy(to); c.dist = r; } this.speed = [0, 0, 0, 0]; c.update(); } // straight there, no gliding
  follow(dt, time, cam) { // glides towards the chosen angle and place, easing in and out. Returns true while still moving
    if (dt <= 0) return true; const c = this.controls, q = this.angleAt(time), off = c.q.angleTo(q); this.fly = null; if (off > 1e-4) c.q.slerp(q, 1 - Math.exp(-dt * 5)); if (cam === 'still') return off > 1e-3;
    const [to, r] = this.aimFilm(cam === 'whole'), at = [c.target.x, c.target.y, c.target.z, Math.log(c.dist)], want = [to.x, to.y, to.z, Math.log(r)], v = this.speed, o = 2 / 0.55, x = o * dt, k = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x); let far = 0;
    for (let j = 0; j < 4; j++) { const d = at[j] - want[j], p = (v[j] + o * d) * dt; v[j] = (v[j] - o * p) * k; at[j] = want[j] + (d + p) * k; far += Math.abs(at[j] - want[j]) * (j === 3 ? 30 : 1) + Math.abs(v[j]) * 0.2; }
    c.target.set(at[0], at[1], at[2]); c.dist = Math.exp(at[3]); return far > 0.02 || off > 1e-3;
  }

  outlines() { // the edges that give glass its rim and are all there is in the frame look
    if (this.edgeLines) { this.world.remove(this.edgeLines); this.edgeLines.geometry.dispose(); this.edgeLines.material.dispose(); this.edgeLines = null; } if (!LOOKS[this.look].line) return;
    const items = []; for (const mesh of this.meshes) mesh.userData.list.forEach((f, i) => { const m = new THREE.Matrix4(), c = new THREE.Color(); mesh.getMatrixAt(i, m); if (!m.elements[5]) return; mesh.getColorAt(i, c); items.push([m, c, mesh.userData.lines]); });
    this.edgeLines = outline(this.look, items, COLORS); if (this.edgeLines) this.world.add(this.edgeLines);
  }
  floorShow() { return LOOKS[this.look].floor + (this.look === 'glass' ? COLORS.body - 0.26 : 0); }
  setLook(look) { this.look = LOOKS[look] ? look : 'glass'; if (!this.plan) return; for (const m of this.meshes) { m.material.dispose(); m.material = skin(this.look, this.renderer, COLORS); } for (const f of this.floors) { f.parts[0][1] = this.floorShow(); f.parts[1][1] = LOOKS[this.look].rim; f.parts[0][0].roughness = this.look === 'glass' ? 0.15 : 0.9; } this.paint(); }

  view() { const c = this.controls; return [c.target.clone(), c.q.clone(), c.dist]; } // to put the view back after redrawing in other colours
  restore([t, q, d]) { this.to(t, q, d, true); this.peekRing.material.color.set(COLORS.entry); }

  /* ---------- moving about ---------- */
  setDrag(how) { this.controls.drag = how; } // what a plain drag or one finger does. Right-drag and Shift-drag do the other.
  setFlat(on) { this.flat = this.controls.flat = on; this.controls.spin = [0, 0]; if (!this.plan) return; if (this.sel && !this.rel) this.frameSel(on ? null : new THREE.Vector3(-0.26, 0.9, 1)); else this.fit(); }
  stayInside() { // the view can never drift away from the map
    if (!this.plan) return; const t = this.controls.target, q = this.plan.box.clampPoint(t, new THREE.Vector3()), d = q.sub(t); if (d.lengthSq() > 1e-6) t.add(d);
  }
  peek(f) { // point something out without going there
    if (f && !this.where?.has(f)) f = null; if (this.over === f) return; this.over = f; if (this.rel) this.paintRelated(); else { this.peekRing.visible = !!f && f !== this.sel; if (f) { const p = this.plan.pos.get(f); this.peekRing.position.set(p.x, p.y + 0.15, p.z); } } this.draw();
  }
  turn(dx, dy, roll) { if (this.flat) return; const c = this.controls; if (this.film) { c.turn(dx, dy, roll); return this.draw(); } const was = c.q.clone(); if (this.fly) c.q.copy(this.fly.q1); c.turn(dx, dy, roll); const q = c.q.clone(); c.q.copy(was); this.to(this.fly?.b || c.target, q, this.fly?.d1 || c.dist); }
  level() { if (this.film) return this.onLevel?.(); this.frame(new THREE.Vector3(-0.26, 0.9, 1), false, this.sel && !this.rel ? this.around() : null, 26, UP); }
  shift(dx, dz) { const c = this.controls, t = c.target.clone(), k = c.el.clientHeight * 0.14; c.slide(-dx * k, dz * k); const to = c.target.clone(); c.target.copy(t); this.to(to, c.q, c.dist); }
  spots(fns) { const o = []; for (const f of fns) { const p = this.plan.pos.get(f); if (!p) continue; for (const x of [-2.4, 2.4]) for (const z of [-2, 2]) o.push(new THREE.Vector3(p.x + x, p.y, p.z + z), new THREE.Vector3(p.x + x, p.y + this.tall(f) + 1.4, p.z + z)); } return o; }
  lookFrom() { return this.flat ? new THREE.Vector3(0, 1, 0.001) : this.controls.axis(0, 0, 1); } // keep looking from wherever the person has turned to
  around() { const s = this.sel, p = this.plan.pos.get(s), set = this.keep && this.hops ? [...this.keep] : [s, ...this.near.calls, ...this.near.from], far = set.map(f => [f, this.plan.pos.get(f).distanceTo(p)]).sort((a, b) => a[1] - b[1]), room = Math.max(34, (far[Math.min(5, far.length - 1)]?.[1] || 0) * 1.15); return this.spots(far.filter(([, d]) => d <= room).map(([f]) => f)); }
  frameSel(dir) { this.frame(dir || this.lookFrom(), false, this.around(), 26, dir ? UP : null); } // the chosen block and everything it touches, all in view
  frameFile(file) { this.frame(this.lookFrom(), false, this.spots(this.fns.filter(f => f.home === file)), 24); }
  to(target, q, dist, now) { const c = this.controls; c.spin = [0, 0]; if (this.film && !now) this.onTake?.(); if (now || calm() || !this.sized) { this.fly = null; c.target.copy(target); c.q.copy(q); c.dist = dist; c.update(); return this.draw(); } this.fly = { at: performance.now(), a: c.target.clone(), b: target.clone(), q0: c.q.clone(), q1: q.clone(), d0: c.dist, d1: dist }; this.draw(); }
  aim(dir, only, least = 12, stand = null) { // where to stand to fit everything (or just some points) into view, looking from a direction
    const f = dir.clone().normalize(), up = this.flat ? new THREE.Vector3(0, 0, -1) : stand || (only ? this.controls.up : UP), right = new THREE.Vector3().crossVectors(up, f).normalize(), top = new THREE.Vector3().crossVectors(f, right), tv = Math.tan(this.camera.fov * Math.PI / 360), th = tv * this.camera.aspect, pts = only || [];
    if (only) ; else if (this.rel) this.plan.pos.forEach((p, g) => { const r = this.size(g) + 1.6; pts.push(p.clone().addScaledVector(right, r), p.clone().addScaledVector(right, -r), p.clone().addScaledVector(top, r), p.clone().addScaledVector(top, -r)); });
    else for (const g of this.plan.floors) for (const x of [-1, 1]) for (const z of [-1, 1]) for (const y of [0, 4]) pts.push(new THREE.Vector3(g.x + x * g.w / 2, g.y + y, g.z + z * g.d / 2));
    const c = only ? new THREE.Box3().setFromPoints(pts).getCenter(new THREE.Vector3()) : this.plan.box.getCenter(new THREE.Vector3()); let r = least;
    for (let k = 0; k < 6; k++) { // slide the centre until the picture is balanced, then back off just far enough
      let l = 1e9, h = -1e9, lo = 1e9, hi = -1e9; r = least; for (const p of pts) { const q = p.clone().sub(c), z = q.dot(f); r = Math.max(r, z + Math.abs(q.dot(right)) / th, z + Math.abs(q.dot(top)) / tv); }
      for (const p of pts) { const q = p.clone().sub(c), z = r - q.dot(f), x = q.dot(right) / z, y = q.dot(top) / z; l = Math.min(l, x); h = Math.max(h, x); lo = Math.min(lo, y); hi = Math.max(hi, y); } c.addScaledVector(right, (l + h) / 2 * r * 0.8).addScaledVector(top, (lo + hi) / 2 * r * 0.8);
    } return { c, r: r * (only ? 1.22 : 1.12), q: new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, top, f)) };
  }
  frame(dir, now, only, least, stand) {
    const { c, r, q } = this.aim(dir, only, least, stand);
    if (!only) { this.whole = r; this.camera.near = Math.max(0.3, r / 500); this.camera.far = r * 8; this.camera.updateProjectionMatrix(); this.controls.maxDistance = r * 1.6; this.scene.fog.near = r * 1.6; this.scene.fog.far = r * 5; } this.to(c, q, Math.min(r, only ? this.controls.maxDistance : r), now);
  }
  fit(now) { if (this.plan) this.frame(this.flat ? new THREE.Vector3(0, 1, 0.001) : this.rel ? new THREE.Vector3(0.15, 0.75, 1) : new THREE.Vector3(-0.26, this.camera.aspect > 1.2 ? 0.95 : 0.8, 1), now); }
  zoom(k) { const c = this.controls, d = (this.fly?.d1 || c.dist) * k; this.to(this.fly?.b || c.target, this.fly?.q1 || c.q, Math.min(c.maxDistance, Math.max(c.minDistance, d))); }
  hitFloor(e) { if (this.rel) return null; const r = this.canvas.getBoundingClientRect(); this.ray.setFromCamera(new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1), this.camera); return this.ray.intersectObjects(this.world.children.filter(o => o.userData.file && o.visible))[0]?.object.userData.file || null; }
  hit(e) { const r = this.canvas.getBoundingClientRect(); this.ray.setFromCamera(new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1), this.camera); const h = this.ray.intersectObjects(this.meshes || [])[0]; return h ? h.object.userData.list[h.instanceId] : null; }

  tick(now) {
    this.raf = 0; if (!this.sized || this.host.offsetParent === null) return; let more = false;
    if (this.fly) { const f = this.fly, t = Math.min(1, (now - f.at) / 700), k = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2, c = this.controls; c.target.lerpVectors(f.a, f.b, k); c.q.slerpQuaternions(f.q0, f.q1, k); c.dist = f.d0 * (f.d1 / f.d0) ** k; if (t >= 1) this.fly = null; more = true; }
    if (this.film && this.onFilm?.(now)) more = true; if (this.controls.update()) more = true;
    for (const d of this.dots) { d[2] = (d[2] + 0.006) % 1; d[1].getPoint(d[2], d[0].position); more = true; }
    if (this.rel) for (const m of this.marks.children) if (m.userData.face) m.quaternion.copy(this.camera.quaternion);
    this.render(); this.drawMini(); if (more) this.draw();
  }
  render() { this.renderer.render(this.scene, this.camera); this.placeLabels(); }
  placeLabels() {
    const W = this.host.clientWidth, H = this.host.clientHeight; if (!this.fns) return; const cam = this.camera.position, v = new THREE.Vector3(), s = this.sel, limit = W < 560 ? 16 : 36;
    const film = this.film, over = film && this.moment.i >= film.beats.length, g = !film && !this.rel && this.flags; const rank = film ? f => f === this.over ? 0 : this.now.has(f) ? 1 : this.waiting.has(f) || this.first.has(f) || (over && this.final.has(f)) ? 2 : this.ran.has(f) ? 4 : 9 : this.rel ? f => f === this.over ? 0 : f === s || f === this.rel.origin ? 1 : this.path.has(f) ? 2 : this.close.has(f) ? 3 : 4 : f => f === this.over ? 0 : f === s ? 1 : this.near.calls.has(f) || this.near.from.has(f) || this.route?.fns.includes(f) ? 2 : g && (g.start.has(f) || g.end.has(f)) ? 2 : this.keep?.has(f) ? 3 : s ? 9 : g ? (g.late.has(f) || g.soft.has(f) ? 3 : 9) : f.entry ? 3 : 4, must = /* these names move aside instead of giving way */ f => f && (film ? this.now.has(f) || this.first.has(f) || (over && this.final.has(f)) : g && (g.start.has(f) || g.end.has(f)));
    const list = [], at = (p, up) => { v.copy(p); v.y += up; v.project(this.camera); return [(v.x + 1) / 2 * W, (1 - v.y) / 2 * H, v.z]; };
    for (const f of this.fns) {
      const k = rank(f); if (this.keep && !this.keep.has(f)) continue; if (k === 9 && (film || (g && !s) || this.fns.length > 12)) continue; const p = this.tip(f), dist = p.distanceTo(cam); let [x, y, z] = at(p, film ? 1.35 : 0.35), away = ''; if (z > 1) continue;
      if (x < 0 || x > W || y < 14 || y > H) { if (k !== 2 || this.rel || film) continue; const cx = W / 2, cy = H / 2, a = Math.atan2(y - cy, x - cx); away = ['→', '↘', '↓', '↙', '←', '↖', '↑', '↗'][(Math.round(a / (Math.PI / 4)) + 8) % 8]; }
      list.push({ o: k * 1000 + dist - Math.min(8, f.in.length + f.out.length) * 4 + (away ? 500 : 0), f, x, y, k, away });
    }
    if (!this.rel) for (const g of this.plan.floors) { if (this.keep && ![...this.keep].some(f => f.home === g.file)) continue; const l = new THREE.Vector3(g.x - g.w / 2, g.y, g.z + g.d / 2), d = l.distanceTo(cam), px = 1.4 / d * H / (2 * Math.tan(this.camera.fov * Math.PI / 360)); if ((px > 13 && cam.y > g.y) || (film && ![...this.ran, ...this.first].some(f => f.home === g.file)) || (s && this.fns.length > 12 && ![s, ...this.near.calls, ...this.near.from].some(f => f.home === g.file))) continue; const [x, y, z] = at(l, 0); if (z > 1 || x < 0 || x > W || y < 0 || y > H) continue; list.push({ o: (film ? 6000 : 2500) + d * 0.5 - g.w, file: g.file, x, y: y + 24, k: 3 }); }
    this.placed = [];
    list.sort((a, b) => a.o - b.o); const taken = this.avoid ? this.avoid() : []; let n = 0, aways = 0;
    for (const t of list) {
      if (n >= limit) break; const full = t.file ? t.file.path.split('/').pop() : label(t.f); let name = full.length > 30 ? full.slice(0, 28) + '…' : full; if (t.f && film) name = (over && this.first.has(t.f) ? (this.final.has(t.f) ? 'Start and end: ' : 'Start: ') : over && this.final.has(t.f) ? 'End: ' : film.number.get(t.f) + '. ') + name; else if (t.f && g) name = (g.start.has(t.f) && g.end.has(t.f) ? 'Start and end: ' : g.start.has(t.f) ? 'Start: ' : g.end.has(t.f) ? 'End: ' : '') + name; if (t.away) { if (aways >= 8) continue; name = /[←↖↙]/.test(t.away) ? t.away + ' ' + name : name + ' ' + t.away; }
      const w = name.length * 7.3 + 18; let { x, y } = t; if (t.file) x += w / 2; if (t.away) { x = Math.min(W - w / 2 - 6, Math.max(w / 2 + 6, x)); y = Math.min(H - 70, Math.max(66, y)); } else if (x - w / 2 < 2 || x + w / 2 > W - 2) { if (t.k > 2) continue; x = Math.min(W - w / 2 - 4, Math.max(w / 2 + 4, x)); }
      const box = q => [x - w / 2, q - 27, x + w / 2, q - 1], hit = r => taken.some(b => r[0] < b[2] && r[2] > b[0] && r[1] < b[3] && r[3] > b[1]); let r = box(y); if (t.away) for (let i = 0; i < 8 && hit(r); i++) r = box(y += y < H / 2 ? 28 : -28); else if (must(t.f) && hit(r)) { const free = [-24, -48, 24, 48, -72, 72].find(d => y + d > 30 && y + d < H && !hit(box(y + d))); r = box(y += free || 0); } if (t.k > 0 && hit(r) && !(t.k === 1 && !t.away)) continue; taken.push(r); if (t.away) aways++;
      let el = this.pool[n]; if (!el) { el = this.pool[n] = document.createElement('span'); this.labels.append(el); } if (el.textContent !== name) el.textContent = name; el.fn = t.f || null; el.file = t.file || null; const f = t.f;
      const cls = (t.file ? 'file' : film ? (this.now.has(f) ? 'picked' : this.first.has(f) ? 'entry' : over && this.final.has(f) ? 'finish' : this.waiting.has(f) ? 'from' : '') : this.rel ? (f === this.rel.origin ? 'entry' : f === s || f === this.over ? 'picked' : '') : f === s ? 'picked' : this.route?.fns.includes(f) ? 'entry' : this.near.calls.has(f) ? 'calls' : this.near.from.has(f) ? 'from' : g?.start.has(f) ? 'entry' : g?.end.has(f) ? 'finish' : f.entry && !s && !g ? 'entry' : '') + (t.away ? ' away' : ''); if (el.className !== cls) el.className = cls; el.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px) translate(-50%,-108%)`; el.hidden = false; this.placed.push({ name, x, y, cls }); n++;
    }
    for (; n < this.pool.length; n++) this.pool[n].hidden = true;
  }

  /* ---------- the small overview map ---------- */
  miniBase() {
    const c = this.mini; if (!c || !this.plan || !c.clientWidth) return; const d = Math.min(devicePixelRatio || 1, 2), W = c.clientWidth, H = c.clientHeight, b = this.plan.box, w = b.max.x - b.min.x, h = b.max.z - b.min.z, k = Math.min((W - 14) / w, (H - 14) / h); this.miniMap = { k, ox: W / 2 - (b.min.x + b.max.x) / 2 * k, oz: H / 2 - (b.min.z + b.max.z) / 2 * k };
    const base = this.miniPic ||= document.createElement('canvas'); base.width = W * d; base.height = H * d; const g = base.getContext('2d'), m = this.miniMap; g.scale(d, d); g.fillStyle = COLORS.floor; for (const f of this.plan.floors) if (!this.keep || [...this.keep].some(x => x.home === f.file)) g.fillRect(m.ox + (f.x - f.w / 2) * k, m.oz + (f.z - f.d / 2) * k, f.w * k, f.d * k);
    for (const f of this.fns) { if (this.keep && !this.keep.has(f)) continue; const p = this.plan.pos.get(f), on = this.film ? this.now.has(f) : f === this.sel, near = !this.rel && this.sel && (this.near.calls.has(f) ? COLORS.calls : this.near.from.has(f) ? COLORS.from : ''); g.fillStyle = on ? COLORS.mark : near || (this.film ? (this.first.has(f) ? COLORS.entry : this.waiting.has(f) ? COLORS.from : this.ran.has(f) ? COLORS.near : COLORS.dim) : f.entry && !this.rel ? COLORS.entry : COLORS.near); const r = on ? 4 : near ? 2.8 : Math.max(1, Math.min(2.2, k * 1.1)); g.beginPath(); g.arc(m.ox + p.x * k, m.oz + p.z * k, r, 0, 7); g.fill(); }
  }
  drawMini() {
    const c = this.mini; if (!c || !c.clientWidth) return; if (!this.miniPic || this.miniPic.width !== Math.round(c.clientWidth * Math.min(devicePixelRatio || 1, 2))) this.miniBase(); const m = this.miniMap; if (!m) return; const d = Math.min(devicePixelRatio || 1, 2); if (c.width !== this.miniPic.width || c.height !== this.miniPic.height) { c.width = this.miniPic.width; c.height = this.miniPic.height; } const g = c.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height); g.drawImage(this.miniPic, 0, 0); g.setTransform(d, 0, 0, d, 0, 0);
    const y = this.controls.target.y, v = new THREE.Vector3(), o = this.camera.position, pts = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => { v.set(a, b, 0.5).unproject(this.camera).sub(o).normalize(); const far = this.controls.dist * 3, hit = (y - o.y) / v.y, t = hit > 0 ? Math.min(far, hit) : far; return [m.ox + (o.x + v.x * t) * m.k, m.oz + (o.z + v.z * t) * m.k]; });
    g.beginPath(); pts.forEach(([a, b], i) => i ? g.lineTo(a, b) : g.moveTo(a, b)); g.closePath(); g.fillStyle = COLORS.mark + '14'; g.fill(); g.strokeStyle = COLORS.mark; g.lineWidth = 1.5; g.stroke();
  }
}

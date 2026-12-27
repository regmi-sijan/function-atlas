// The video: turns the running order into a timeline with words, and paints finished frames for saving.
import { trace } from './order.js';
import { COLORS } from './scene.js';

const INTRO = 3, OUTRO = 5, VERB = { runs: 'starts', loads: 'loads', create: 'creates' };
export const PAST = m => m.call?.how === 'link' ? 'linked' : /^(later|tie)$/.test(m.kind) ? 'set up' : { runs: 'started', loads: 'loaded', create: 'created' }[m.call?.how] || 'called';
const code = t => ({ t, code: true });
// Three speeds, set by how long each arrow gets, so Slow is slow enough to study in any project. n is how many arrows there are:
// Normal and Fast hurry up a little when there are very many.
export const SPEEDS = {
  slow: { name: 'Slow', about: 'for studying each step, with the line of code', secs: () => 6, glide: 0.8, rate: 2e6 },
  normal: { name: 'Normal', about: 'for following along', secs: n => Math.min(2.5, Math.max(1.2, 300 / n)), glide: 1.15, rate: 3.5e6 },
  fast: { name: 'Fast', about: 'for an overview', secs: n => Math.min(1, Math.max(0.4, 90 / n)), glide: 1.9, rate: 5e6 },
};

// say: { name, label(f), purpose(f) }, the page's own words for things. starts: one function, or several that begin together
export function makeFilm(starts, say, also, speed = 'normal') {
  const o = trace(starts, { also }), n = o.beats.reduce((t, moves) => t + moves.filter(m => m.from).length + moves.some(m => !m.from), 0), beats = []; let t = 0, drawn = 0;
  const add = (moves, group, nth, of) => {
    const share = (moves.some(m => /^(start|later|end|outside)$/.test(m.kind)) ? 1.25 : moves[0].kind === 'call' ? 1 : 0.75) * (1 + Math.min(moves.length - 1, 2) * 0.3); if (moves[0].from) drawn++;
    beats.push({ i: beats.length, moves, group, nth, of, share, at: 0, d: 0, drawn, mates: beats.filter(b => b.group === group).flatMap(b => b.moves.map(m => m.f)) });
  };
  o.beats.forEach((moves, g) => { // the arrows of one moment are drawn one after another, never two at once. Starts light up together, and so do endings
    for (const m of moves) m.wire = m.from ? m.from.id + '>' + m.f.id : ''; const arrows = moves.filter(m => m.from), still = moves.filter(m => !m.from); arrows.forEach((m, j) => add([m], g, j, arrows.length)); if (still.length) add(still, g, 0, 1);
  });
  const fns = [...o.number.keys()], many = o.starts.length > 1, L = say.label, early = new Set(o.beats.slice(0, o.straight).flatMap(b => b.map(m => m.f))).size, turn = beats.findIndex(b => b.group >= o.straight), straight = turn < 0 ? n : turn;
  // -1 is the opening, n is the ending
  const at = time => { if (time < INTRO) return { i: -1, k: time / INTRO }; let a = 0, z = n; while (a < z) { const m = (a + z) >> 1; if (time < beats[m].at + beats[m].d) z = m; else a = m + 1; } return a < n ? { i: a, k: (time - beats[a].at) / beats[a].d } : { i: n, k: Math.min(1, (time - t) / OUTRO) }; };
  const when = i => i < 0 ? 0 : i >= n ? t + 0.01 : beats[i].at + (beats[i].moves[0].from ? beats[i].d * 0.43 : 0.01); // the moment a beat lights up
  const names = l => { const more = l.length > 3 ? l.length - 2 : 0, show = more ? l.slice(0, 2) : l; return [...show.flatMap((f, i) => [!i ? '' : i === show.length - 1 && !more ? ' and ' : ', ', code(L(f))]), more ? ` and ${more} more` : ''].filter(Boolean); }; // "a, b and c"
  const words = i => { // { top, rows, sub }: a small line above, one row for each thing to say, and a line below
    if (i < 0) return { top: say.name, rows: [many ? [...names(o.starts), ' all start together'] : ['What runs first, starting from ', ...names(o.starts)]], sub: `${fns.length} function${fns.length === 1 ? '' : 's'}, joined by ${o.arrows} arrow${o.arrows === 1 ? '' : 's'}, drawn one by one in the order they run.` };
    if (i >= n) { const same = o.ends.length === 1 && o.ends[0] === o.starts[0] && !many, long = o.starts.length + o.ends.length > 2; return { top: 'The end', rows: same ? [['Started at ', ...names(o.starts), ' and ended there too']] : long ? [['Started at ', ...names(o.starts)], ['Ended at ', ...names(o.ends)]] : [['Started at ', ...names(o.starts), ' and ended at ', ...names(o.ends)]], sub: [o.cut ? `Only the first ${o.arrows} arrows are shown.` : o.arrows && `All ${o.arrows} arrows are drawn.`, fns.length > early && `${fns.length - early} functions run only when something triggers them.`].filter(Boolean).join(' ') }; }
    const { moves, nth, of } = beats[i], m = moves[0], c = m.call, all = moves.length > 1, spot = `Step ${o.number.get(m.f)} of ${o.count}`;
    if (m.kind === 'start') return { top: spot, rows: [all ? [...names(moves.map(m => m.f)), ' run first, together'] : [code(L(m.f)), ' runs first']], sub: all ? '' : say.purpose(m.f) };
    if (m.kind === 'end') return { top: 'Finishing', rows: [[...names(moves.map(m => m.f)), all ? ' finish the work' : ' finishes the work']], sub: all ? '' : 'It has nothing left to wait for, and does the last part itself.' };
    if (m.kind === 'outside') return { top: spot, rows: [[code(L(m.f)), ' is started by something else']], sub: m.f.flags.override || m.f.isTest ? 'A framework or a test runner calls it, not this code.' : 'Nothing that has run so far leads to it.' };
    const row = c.how === 'link' ? [code(L(m.from)), ' links to ', code(L(m.f))] : m.kind === 'tie' ? [code(L(m.from)), ' also sets up ', code(L(m.f))] : m.kind === 'later' ? [code(L(m.f)), ' runs later, when something triggers it'] : [code(L(m.from)), ` ${VERB[c.how] || 'runs'} `, code(L(m.f)), m.kind === 'again' ? ' again' : ''].filter(Boolean);
    if (i === straight - 1 && m.kind === 'call' && o.ends.length === 1 && o.ends[0] === m.f) row.push(', the last to run');
    return { top: `${spot}${of > 1 ? `, ${nth + 1} of ${of} side by side` : ''} · ${PAST(m)} on line ${c.line} of ${m.from.file.path.split('/').pop()}${c.loop ? ', in a loop' : ''}${c.cond ? ', only in some cases' : ''}${c.guess ? ', likely match by name' : ''}`, rows: [row], sub: say.purpose(m.f), src: m.from.file.src.split('\n')[c.line - 1]?.trim() || '' };
  };
  const count = time => { const { i, k } = at(time); return i < 0 ? 0 : i >= n ? o.arrows : beats[i].drawn - (beats[i].moves[0].from && k < 0.42 ? 1 : 0); }; // arrows finished so far
  const film = { ...o, moments: o.beats, beats, straight, fns, many, at, when, words, count, name: many ? `all ${o.starts.length} starts` : L(o.starts[0]) }, lasts = s => INTRO + OUTRO + SPEEDS[s].secs(n) * beats.reduce((t, b) => t + b.share, 0);
  // Changes the speed and gives back the time that shows the same picture as `time` did before.
  const setSpeed = (s, time = 0) => { const { i, k } = film.speed ? at(time) : { i: -1, k: 0 }, secs = SPEEDS[s].secs(n); t = INTRO; for (const b of beats) { b.at = t; t += b.d = b.share * secs; } Object.assign(film, { speed: s, total: t + OUTRO, laterAt: straight < n ? beats[straight].at : t + OUTRO }); return i < 0 ? k * INTRO : i >= n ? t + k * OUTRO : beats[i].at + k * beats[i].d; };
  setSpeed(speed); return Object.assign(film, { setSpeed, lasts });
}
export const clock = s => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');

/* ---------- a finished picture: the map, its names and the words, all on one canvas ---------- */
export const SIZE = [1280, 720];
const FONT = '"Helvetica Neue", Helvetica, Arial, sans-serif', MONO = 'Menlo, Monaco, Consolas, "Courier New", monospace';
const TAGS = { entry: ['#b85c00', '#ffffff'], finish: ['#b3261e', '#ffffff'], picked: ['#ffc40d', '#222222'], calls: ['#357f35', '#ffffff'], from: ['#7a43b6', '#ffffff'] };
export function paintBar(g, film, time) { const [W, H] = SIZE; g.fillStyle = COLORS.border; g.fillRect(0, H - 5, W, 5); g.fillStyle = COLORS.block; g.fillRect(0, H - 5, W * Math.min(1, time / film.total), 5); }
export function paintFrame(g, atlas, film, time, title, key = true) {
  const [W, H] = SIZE, { i } = film.at(time), w = film.words(i), box = (x, y, bw, bh, r = 4) => { g.beginPath(); g.roundRect(x, y, bw, bh, r); };
  const fit = (t, max) => { if (g.measureText(t).width <= max) return t; while (t && g.measureText(t + '…').width > max) t = t.slice(0, -1); return t.trimEnd() + '…'; };
  const sky = g.createRadialGradient(W / 2, H * 0.38, 0, W / 2, H * 0.38, W * 0.62); sky.addColorStop(0, COLORS.sky); sky.addColorStop(1, COLORS.haze); g.fillStyle = sky; g.fillRect(0, 0, W, H);
  g.drawImage(atlas.canvas, 0, 0, W, H); g.textBaseline = 'middle';
  for (const l of [...atlas.placed].reverse()) { // the names, nearest and most important on top
    const file = /\bfile\b/.test(l.cls), tag = TAGS[l.cls.split(' ')[0]]; g.font = (file || tag === TAGS.picked ? '700 ' : '') + '12.5px ' + FONT; const tw = g.measureText(l.name).width, x = l.x - tw / 2 - 8, y = l.y - 21;
    if (!file) { g.shadowColor = '#0003'; g.shadowBlur = 3; g.shadowOffsetY = 1; g.fillStyle = tag ? tag[0] : COLORS.paper; box(x, y, tw + 16, 19); g.fill(); g.shadowColor = 'transparent'; g.lineWidth = 1; g.strokeStyle = tag ? tag[0] : COLORS.border; g.stroke(); }
    g.fillStyle = file ? COLORS.near : tag ? tag[1] : COLORS.ink; g.textAlign = 'left'; g.fillText(l.name, x + 8, y + 10);
  }
  if (key) { g.font = '700 20px ' + FONT; const head = fit(title, 700), tally = `${film.count(time)} of ${film.arrows} arrows`, wide = Math.max(600, g.measureText(head).width + 28); g.fillStyle = COLORS.paper; g.globalAlpha = 0.88; box(12, 12, wide, 64, 6); g.fill(); g.globalAlpha = 1; // what this is, and what the colours mean
  g.textAlign = 'left'; g.fillStyle = COLORS.ink; g.fillText(head, 24, 33); let x = 24; g.font = '13px ' + FONT; for (const [c, t] of [['entry', 'Start'], ['picked', 'Running now'], ['from', 'Waiting for it'], ['block', 'Has run'], ['end', 'End']]) { g.fillStyle = COLORS[c]; box(x, 53, 12, 12, 3); g.fill(); g.fillStyle = COLORS.ink; g.fillText(t, x + 18, 60); x += g.measureText(t).width + 38; } g.textAlign = 'right'; g.fillStyle = COLORS.mute; g.fillText(tally, 12 + wide - 14, 60); g.textAlign = 'left'; }
  const max = 1040, size = w.rows.length > 1 ? 19 : 23, part = p => p.code ? `600 ${size}px ${MONO}` : `${size}px ${FONT}`, rows = w.rows.map(r => { const l = r.map(p => typeof p === 'string' ? { t: p } : p).map(p => { g.font = part(p); return { ...p, w: g.measureText(p.t).width }; }), wide = l.reduce((t, p) => t + p.w, 0); return { l, k: Math.min(1, max / wide), wide: Math.min(max, wide) }; });
  g.font = '15px ' + MONO; const src = film.speed === 'slow' && w.src ? fit(w.src, max - 28) : '', srcW = src ? g.measureText(src).width + 28 : 0, srcH = src ? 36 : 0;
  g.font = '16px ' + FONT; const sub = w.sub ? fit(w.sub, max) : '', tall = rows.length * (size + 9), bw = Math.min(max, Math.max(...rows.map(r => r.wide), g.measureText(sub).width, srcW, 420)) + 48, bh = 46 + tall + (sub ? 28 : 0) + srcH, bx = (W - bw) / 2, by = H - bh - 28;
  g.shadowColor = '#0004'; g.shadowBlur = 14; g.shadowOffsetY = 4; g.fillStyle = COLORS.paper; box(bx, by, bw, bh, 6); g.fill(); g.shadowColor = 'transparent'; g.shadowOffsetY = 0; g.shadowBlur = 0;
  g.textAlign = 'center'; g.fillStyle = COLORS.mute; g.font = '14px ' + FONT; g.fillText(fit(w.top, max), W / 2, by + 21); if (sub) { g.font = '16px ' + FONT; g.fillText(sub, W / 2, by + bh - 22 - srcH); }
  if (src) { g.fillStyle = COLORS.haze; g.globalAlpha = 0.55; box(W / 2 - srcW / 2, by + bh - 45, srcW, 30); g.fill(); g.globalAlpha = 1; g.fillStyle = COLORS.ink; g.font = '15px ' + MONO; g.fillText(src, W / 2, by + bh - 29); }
  g.textAlign = 'left'; g.fillStyle = COLORS.ink; rows.forEach((r, j) => { g.save(); g.translate(W / 2 - r.wide / 2, by + 51 + j * (size + 9)); g.scale(r.k, 1); let px = 0; for (const p of r.l) { g.font = part(p); g.fillText(p.t, px, 0); px += p.w; } g.restore(); });
  paintBar(g, film, time);
}

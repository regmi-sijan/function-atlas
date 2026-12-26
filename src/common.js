// Helpers shared by every language reader.
// A map with no inherited keys, so code that names something 'constructor' is safe.
export const bare = () => Object.create(null);
export const kids = n => { const a = []; for (let c = n?.firstChild; c; c = c.nextSibling) a.push(c); return a; };
export const isComment = n => /Comment$/.test(n.name);
export const kid = (n, ...names) => { for (let c = n?.firstChild; c; c = c.nextSibling) if (names.includes(c.name)) return c; return null; };

/* ---------- notebooks ---------- */
export function notebookToPython(text) {
  const nb = JSON.parse(text);
  const cells = nb.cells || (nb.worksheets || []).flatMap(w => w.cells || []);
  let n = 0;
  return cells.filter(c => c.cell_type === 'code').map(c => {
    const src = [].concat(c.source ?? c.input ?? '').join('');
    const foreign = /^\s*%%(?!time|capture)/.test(src);
    return `# %% cell ${++n}\n` + src.split('\n').map(l => foreign || /^\s*[%!?]/.test(l) ? '# ' + l : l).join('\n');
  }).join('\n\n');
}

/* ---------- documentation text ---------- */
export function cleanComment(s) {
  return s.split('\n').map(l => l.trim()
    .replace(/^(\/\*[*!]*|\/{2,}[!<]*|\*+\/|\*(?!\*)|#+!?|%+)\s?/, '').replace(/\s*\*+\/$/, '').trimEnd())
    .filter(l => !/^[-=*#~_\s/]{3,}$/.test(l)).join('\n').trim();
}
export function stringBody(s) {
  const m = /^[a-zA-Z]*("""|'''|"|')([\s\S]*?)\1$/.exec(s.trim());
  const lines = (m ? m[2] : s).split('\n');
  const pad = Math.min(...lines.slice(1).filter(l => l.trim()).map(l => l.match(/^\s*/)[0].length), 99);
  return lines.map((l, i) => i ? l.slice(pad) : l.trim()).join('\n').trim();
}
export function parseDoc(raw) {
  if (!raw) return null;
  raw = raw.replace(/^[ \t]*\S[^\n]*\n[ \t]*[=~^*#]{4,}[ \t]*\n(?=\s*\S)/, ''); // a title with a line drawn under it
  const params = {}, body = [];
  let returns = '', mode = 'text', last = null;
  for (const line of raw.split('\n')) {
    let m;
    if ((m = /^\s*(?:[@\\]param(?:\[[^\]]*\])?(?:\s*\{[^}]*\})?|:param(?:\s+[\w.\[\]]+(?=\s+\w+:))?)\s+\*{0,2}(\w+)\s*:?\s*(.*)$/.exec(line))) { params[last = m[1]] = m[2]; mode = 'tag'; continue; }
    if ((m = /^\s*(?:[@\\]returns?|:returns?:)\s*(.*)$/.exec(line))) { returns = m[1]; last = null; mode = 'tag'; continue; }
    if (/^\s*(?::\w+.*:|[@\\](?:throws?|author|date|file|see|note|tparam)\b)/.test(line)) { if (/author|date|file/.test(line)) continue; mode = 'other'; last = null; continue; }
    if (/^\s*(Args|Arguments|Parameters|Params|Inputs?|Keyword Args)\s*:?\s*$/i.test(line)) { mode = 'params'; last = null; continue; }
    if (/^\s*(Returns?|Yields?|Outputs?)\s*:?\s*$/i.test(line)) { mode = 'returns'; continue; }
    if (/^\s*(Raises|Examples?|Notes?|See Also|References|Attributes|Warnings?|Usage)\s*:?\s*$/i.test(line)) { mode = 'other'; continue; }
    if (/^\s*-{3,}\s*$/.test(line)) continue;
    if (mode === 'params') {
      if ((m = /^\s*\*{0,2}(\w+)\s*(?:\(([^)]*)\))?\s*:\s*(.*)$/.exec(line)) && !(last && /^\s{4,}/.test(line) && !m[2] && / /.test(m[1]))) { params[last = m[1]] = m[3]; }
      else if (last && line.trim()) params[last] = (params[last] + ' ' + line.trim()).trim();
      continue;
    }
    if (mode === 'returns') { if (line.trim()) returns = (returns + ' ' + line.trim()).trim(); continue; }
    if (mode === 'other') continue;
    if (mode === 'tag') { if (line.trim()) { if (last) params[last] += ' ' + line.trim(); else returns += ' ' + line.trim(); continue; } mode = 'text'; }
    body.push(line.replace(/^\s*[@\\](brief|details|short)\s*/, ''));
  }
  const text = body.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return { text, params, returns };
}
export function commentBefore(node, src) {
  // Comments that sit directly above `node`, with no blank line between.
  let out = [], at = node.from, p = node.prevSibling;
  while (p && isComment(p) && !/\n[ \t]*\n/.test(src.slice(p.to, at)) && /^\s*$/.test(src.slice(p.to, at).replace(/\\/g, ''))) {
    const lineStart = src.lastIndexOf('\n', p.from - 1) + 1;
    if (src.slice(lineStart, p.from).trim()) break; // trailing comment of the line above
    if (/^\W*[-=*#~]{4,}[^\n]*\w/.test(src.slice(p.from, p.to))) break; // "---- section ----" headings describe a group, not this function
    out.unshift(cleanComment(src.slice(p.from, p.to))); at = p.from; p = p.prevSibling;
  }
  const s = out.join('\n').trim();
  return /[A-Za-z]{2,}\W+[A-Za-z]{2,}/.test(s) && !/^(%%|type:|noqa|pylint|SPDX|copyright)/i.test(s) ? s : '';
}

export const lineAt = (f, pos) => { let a = 0, b = f.lines.length - 1; while (a < b) { const m = (a + b + 1) >> 1; f.lines[m] <= pos ? a = m : b = m - 1; } return a + 1; };

export function addFn(P, f, o) {
  const fn = { id: P.fns.length, file: f, lang: f.lang, params: [], ret: '', cls: null, parent: null, inner: bare(), assigns: bare(), locals: new Set(), decorators: [], calls: [], out: [], in: [], flags: {}, ...o };
  fn.line = lineAt(f, fn.from); fn.end = lineAt(f, Math.max(fn.from, fn.to - 1));
  fn.qual = (fn.parent ? fn.parent.qual + ' › ' : '') + (fn.cls && !fn.parent ? fn.cls.name + '.' : '') + fn.name;
  if (f.lang === 'cpp') fn.qual = fn.qual.replace(/\.(?=[^.]*$)/, '::');
  P.fns.push(fn);
  return fn;
}

// Method names too common to match on the name alone.
export const COMMON = new Set('get set read write open close append add update run fit plot show save load copy items keys values join split strip format index count sort pop insert remove clear extend find replace start stop reset size begin end push_back at data name draw Draw Fill Write Close Fit Print Clear Add Get Set Reset Update Init init next send exists mkdir sum mean min max all any predict transform forward step train eval to item apply map filter group bind pack grid config configure destroy after title'.split(' '));


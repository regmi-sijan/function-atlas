// The page's side of ChatGPT: talks to helper.mjs, the small program on this computer that holds the login.
// When the app is opened as a plain file there is no helper, and none of this is used.
export const helped = !!document.querySelector('meta[name="atlas-helper"]');
const PLACE = 'atlas-key'; let key = ''; // proves to the helper that a request comes from this page. It arrives after the # of the address, so it is never sent anywhere else
if (helped) { const m = /[#&]k=([\w-]+)/.exec(location.hash); try { if (m) localStorage.setItem(PLACE, m[1]); key = m?.[1] || localStorage.getItem(PLACE) || ''; } catch { key = m?.[1] || ''; } if (m) history.replaceState(null, '', location.pathname); }
export class Problem extends Error { constructor({ kind, text }) { super(text); this.kind = kind; } }
const CLOSED = { kind: 'closed', text: 'Function atlas cannot reach its helper. The small window that came with it was probably closed. Open “Start Function atlas” again, then try once more here.' };
async function post(what, body, signal) {
  let r; try { r = await fetch('/api/' + what, { method: 'POST', headers: { 'content-type': 'application/json', 'x-atlas': key }, body: JSON.stringify(body || {}), signal }); } catch (e) { if (signal?.aborted) throw new Problem({ kind: 'stopped', text: 'Stopped.' }); throw new Problem(CLOSED); } return r;
}
async function get(what, body) { const r = await post(what, body), d = await r.json().catch(() => ({ error: CLOSED })); if (d.error) throw new Problem(d.error); return d; }
export const state = () => get('state'), models = async () => (await get('models')).models, login = how => get('login', how), logout = () => get('logout');
// Asks, and hands over the answer as it grows. Gives back the whole answer.
export async function ask(question, onText, signal) {
  const r = await post('ask', question, signal), read = r.body.getReader(), text = new TextDecoder(); let rest = '', all = '', done = false;
  const line = l => { if (!l.trim()) return; let d; try { d = JSON.parse(l); } catch { throw new Problem(CLOSED); } if (d.error) throw new Problem(d.error); if (d.more) onText(all += d.more); if (d.done) done = true; };
  try { for (;;) { const { value, done: end } = await read.read(); rest += text.decode(value || new Uint8Array(), { stream: !end }); const l = rest.split('\n'); rest = l.pop(); l.forEach(line); if (end) break; } line(rest); }
  catch (e) { if (e instanceof Problem) throw e; throw new Problem(signal?.aborted ? { kind: 'stopped', text: 'Stopped.' } : CLOSED); }
  if (!done) throw new Problem({ kind: 'busy', text: 'The answer was cut off on the way here. Try again.' }); return all;
}

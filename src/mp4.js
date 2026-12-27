// Makes an MP4 out of pictures, inside the browser. Nothing is uploaded.
// The browser compresses the pictures. The part here packs them into a file that players understand.
const u = (n, size = 4) => Array.from({ length: size }, (_, i) => Math.floor(n / 256 ** (size - 1 - i)) & 255), text = s => [...s].map(c => c.charCodeAt(0)), none = n => new Array(n).fill(0);
const box = (name, ...parts) => { const body = parts.flat(1), out = new Uint8Array(8 + body.length); out.set([...u(out.length), ...text(name)]); out.set(body, 8); return Array.from(out); };
const MATRIX = [...u(65536), ...none(12), ...u(65536), ...none(12), ...u(0x40000000)];

function colour(c) { // which colour rules the pictures were compressed with, so players show the same colours
  const p = { bt709: 1, bt470bg: 5, smpte170m: 6 }[c?.primaries], t = { bt709: 1, smpte170m: 6, 'iec61966-2-1': 13 }[c?.transfer], m = { rgb: 0, bt709: 1, bt470bg: 5, smpte170m: 6 }[c?.matrix];
  return p === undefined || t === undefined || m === undefined ? [] : box('colr', text('nclx'), u(p, 2), u(t, 2), u(m, 2), [c.fullRange ? 128 : 0]);
}
export function packMp4(shots, { width, height, fps, h264, setup, space }) { // shots: [{ data, key }] in order
  const n = shots.length, body = shots.reduce((t, s) => t + s.data.length, 0);
  const look = box(h264 ? 'avc1' : 'vp09', none(6), u(1, 2), none(16), u(width, 2), u(height, 2), u(72 * 65536), u(72 * 65536), none(4), u(1, 2), none(32), u(24, 2), [255, 255], h264 ? box('avcC', Array.from(setup)) : box('vpcC', [1, 0, 0, 0, 0, 40, 0x82, 1, 1, 1, 0, 0]), colour(space));
  const head = at => {
    const table = box('stbl', box('stsd', u(0), u(1), look), box('stts', u(0), u(1), u(n), u(1)), box('stss', u(0), u(shots.filter(s => s.key).length), shots.flatMap((s, i) => s.key ? u(i + 1) : [])), box('stsc', u(0), u(1), u(1), u(n), u(1)), box('stsz', u(0), u(0), u(n), shots.flatMap(s => u(s.data.length))), box('stco', u(0), u(1), u(at)));
    const media = box('mdia', box('mdhd', u(0), none(8), u(fps), u(n), u(0x55c4, 2), u(0, 2)), box('hdlr', u(0), u(0), text('vide'), none(12), text('Video'), [0]), box('minf', box('vmhd', u(1), none(8)), box('dinf', box('dref', u(0), u(1), box('url ', u(1)))), table));
    return box('moov', box('mvhd', u(0), none(8), u(fps), u(n), u(65536), u(256, 2), none(10), MATRIX, none(24), u(2)), box('trak', box('tkhd', u(3), none(8), u(1), none(4), u(n), none(8), none(8), MATRIX, u(width * 65536), u(height * 65536)), media));
  };
  const first = box('ftyp', text('isom'), u(512), text('isomiso2'), text(h264 ? 'avc1' : 'vp09'), text('mp41')), size = head(0).length;
  return new Blob([new Uint8Array(first), new Uint8Array(head(first.length + size + 8)), new Uint8Array([...u(body + 8), ...text('mdat')]), ...shots.map(s => s.data)], { type: 'video/mp4' });
}

// Compresses `count` pictures. draw(i) must leave picture i on the canvas. Stops early, with null, when stop() says so.
export const canRecord = () => typeof VideoEncoder === 'function' && typeof VideoFrame === 'function';
export async function record({ canvas, count, fps, rate, draw, stop, progress }) {
  const { width, height } = canvas, options = ['avc1.640028', 'avc1.4d0028', 'avc1.42e028', 'vp09.00.40.08'].map(codec => ({ codec, width, height, framerate: fps, bitrate: rate, contentHint: 'detail', /* keeps thin moving lines clean */ ...(codec[0] === 'a' ? { avc: { format: 'avc' } } : {}) })); let use = null;
  for (const o of options) if ((await VideoEncoder.isConfigSupported(o).catch(() => null))?.supported) { use = o; break; }
  if (!use) throw new Error('This browser cannot make video files. Chrome or Edge can.');
  const shots = []; let failed = null, setup = null, space = null;
  const enc = new VideoEncoder({ error: e => failed = e, output: (c, meta) => { const d = meta?.decoderConfig; if (d) { if (d.description) setup ||= new Uint8Array(ArrayBuffer.isView(d.description) ? d.description.buffer.slice(d.description.byteOffset, d.description.byteOffset + d.description.byteLength) : d.description.slice(0)); space ||= d.colorSpace; } const data = new Uint8Array(c.byteLength); c.copyTo(data); shots.push({ data, key: c.type === 'key' }); } });
  const { port1, port2 } = new MessageChannel(), breathe = () => new Promise(r => { port1.onmessage = r; port2.postMessage(0); }); // lets the page react, and keeps going in a background tab
  try {
    enc.configure(use);
    for (let i = 0; i < count; i++) {
      if (stop()) return null; if (failed) throw failed; draw(i);
      const f = new VideoFrame(canvas, { timestamp: Math.round(i * 1e6 / fps), duration: Math.round(1e6 / fps) }); enc.encode(f, { keyFrame: i % (fps * 2) === 0 }); f.close();
      progress((i + 1) / count); do await breathe(); while (enc.encodeQueueSize > 4 && !failed);
    }
    await enc.flush(); if (failed) throw failed;
  } finally { if (enc.state !== 'closed') enc.close(); port1.close(); }
  return packMp4(shots, { width, height, fps, h264: use.codec[0] === 'a', setup, space });
}

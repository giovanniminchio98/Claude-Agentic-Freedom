// Sounds are synthesised once (no files) and played with Web Audio.
// iPhone/iPad rules handled here:
//  1. audio only starts after a real tap (touchend/click, NOT pointerdown) -> unlock on those;
//  2. the ring/silent switch mutes web sounds -> ask for the 'playback' audio session (iOS 17+),
//     or on older iOS keep a silent looping <audio> playing, which has the same effect;
//  3. iOS suspends audio when the app goes to the background -> resume when it comes back.
const SR = 22050;

function buffer(sec) { return new Float32Array(Math.ceil(sec * SR)); }

// add a tone with fast attack and exponential decay; optional pitch glide to `to`
function tone(b, t0, freq, dur, { type = 'sine', vol = 0.3, to = null } = {}) {
  const n0 = Math.floor(t0 * SR), n = Math.floor(dur * SR);
  let ph = 0;
  for (let i = 0; i < n && n0 + i < b.length; i++) {
    const x = i / n;
    const f = to ? freq * Math.pow(to / freq, x) : freq;
    ph += f / SR;
    const p = ph % 1;
    let w = type === 'square' ? (p < 0.5 ? 1 : -1) : type === 'triangle' ? 4 * Math.abs(p - 0.5) - 1 : Math.sin(2 * Math.PI * p);
    const env = Math.min(1, i / (0.006 * SR)) * Math.exp(-5 * x);
    b[n0 + i] += w * env * vol;
  }
}

// wooden "clack": band-passed noise burst + low thump
function clack(b, t0, { pitch = 1, vol = 1 } = {}) {
  const n0 = Math.floor(t0 * SR), n = Math.floor(0.05 * SR);
  const fc = 1700 * pitch, Q = 1.2, w0 = 2 * Math.PI * fc / SR, al = Math.sin(w0) / (2 * Q);
  const a0 = 1 + al, b0 = al / a0, b2 = -al / a0, a1 = -2 * Math.cos(w0) / a0, a2 = (1 - al) / a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < n && n0 + i < b.length; i++) {
    const x = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 4);
    const y = b0 * x + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    b[n0 + i] += y * 1.6 * vol;
  }
  tone(b, t0, 170 * pitch, 0.08, { vol: 0.35 * vol, to: 90 * pitch });
}

function silentDataURI() {
  const n = 4000, dv = new DataView(new ArrayBuffer(44 + n * 2));
  const str = (o, s) => [...s].forEach((c, i) => dv.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF'); dv.setUint32(4, 36 + n * 2, true); str(8, 'WAVEfmt ');
  dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
  dv.setUint32(24, 8000, true); dv.setUint32(28, 16000, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
  str(36, 'data'); dv.setUint32(40, n * 2, true);
  let bin = '';
  new Uint8Array(dv.buffer).forEach((b) => (bin += String.fromCharCode(b)));
  return 'data:audio/wav;base64,' + btoa(bin);
}

const RECIPES = {
  move: () => { const b = buffer(0.12); clack(b, 0); return b; },
  oppMove: () => { const b = buffer(0.12); clack(b, 0, { pitch: 0.82 }); return b; },
  capture: () => { const b = buffer(0.16); clack(b, 0, { pitch: 1.1 }); clack(b, 0.045, { pitch: 0.8, vol: 0.6 }); return b; },
  oppCapture: () => { const b = buffer(0.16); clack(b, 0, { pitch: 0.9 }); clack(b, 0.045, { pitch: 0.7, vol: 0.6 }); return b; },
  good: () => { const b = buffer(0.45); tone(b, 0, 880, 0.2, { vol: 0.35 }); tone(b, 0.09, 1318.5, 0.34, { vol: 0.35 }); return b; },
  bad: () => { const b = buffer(0.4); tone(b, 0, 220, 0.34, { type: 'square', vol: 0.12, to: 110 }); tone(b, 0, 110, 0.34, { vol: 0.4, to: 70 }); return b; },
  win: () => { const b = buffer(0.85); [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(b, i * 0.09, f, i === 3 ? 0.55 : 0.22, { type: 'triangle', vol: 0.35 })); return b; },
};
const DATA = {};
for (const [k, make] of Object.entries(RECIPES)) {
  const d = make();
  let peak = 0;
  for (const x of d) peak = Math.max(peak, Math.abs(x));
  if (peak > 0) for (let i = 0; i < d.length; i++) d[i] *= 0.95 / peak;
  DATA[k] = d;
}

let ctx = null, silentEl = null;
const bufs = {};
const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

function ensure() {
  if (ctx) return ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { /* older Safari */ }
  ctx = new AC();
  for (const [k, d] of Object.entries(DATA)) {
    const b = ctx.createBuffer(1, d.length, SR);
    b.getChannelData(0).set(d);
    bufs[k] = b;
  }
  return ctx;
}

// must run inside a tap
export function unlock() {
  const c = ensure();
  if (!c) return;
  if (c.state !== 'running') c.resume().catch(() => {});
  try {
    const s = c.createBufferSource();
    s.buffer = c.createBuffer(1, 1, SR);
    s.connect(c.destination); s.start(0);
  } catch { /* ignore */ }
  if (isIOS && !navigator.audioSession && !silentEl) {
    silentEl = new Audio(silentDataURI());
    silentEl.loop = true;
    silentEl.setAttribute('playsinline', '');
    const p = silentEl.play();
    if (p && p.catch) p.catch(() => { silentEl = null; });
  }
}
['touchend', 'click', 'keydown'].forEach((ev) => window.addEventListener(ev, () => {
  if (!ctx || ctx.state !== 'running' || (isIOS && !navigator.audioSession && !silentEl)) unlock();
}, { capture: true, passive: true }));
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && ctx && ctx.state !== 'running') ctx.resume().catch(() => {});
});

export function audioStatus() {
  if (!(window.AudioContext || window.webkitAudioContext)) return 'not supported by this browser';
  if (!ctx) return 'waiting for your first tap';
  return `${ctx.state}${navigator.audioSession ? ' · session ' + navigator.audioSession.type : silentEl ? ' · silent-switch bypass on' : ''}`;
}

export function makeSounds(enabled) {
  const play = (k) => {
    if (!enabled()) return;
    const c = ensure();
    if (!c) return;
    if (c.state !== 'running') c.resume().catch(() => {});
    try {
      const src = c.createBufferSource();
      src.buffer = bufs[k];
      src.connect(c.destination);
      src.start();
    } catch { /* ignore */ }
  };
  return {
    move: (mine) => play(mine ? 'move' : 'oppMove'),
    capture: (mine) => play(mine ? 'capture' : 'oppCapture'),
    good: () => play('good'),
    bad: () => play('bad'),
    win: () => play('win'),
  };
}

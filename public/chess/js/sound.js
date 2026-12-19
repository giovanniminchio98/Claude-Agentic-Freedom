// Sounds rendered once into small WAV files and played with <audio> elements.
// Why not Web Audio: on iPhone/iPad Web Audio is silenced by the ring/silent switch,
// while normal media (<audio>) still plays. iOS also needs one tap before any audio,
// so every element is "unlocked" on the first touch.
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

function wavURL(samples) {
  let peak = 0;
  for (const s of samples) peak = Math.max(peak, Math.abs(s));
  const k = peak > 0.95 ? 0.95 / peak : 1;
  const dv = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const str = (o, s) => [...s].forEach((c, i) => dv.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF'); dv.setUint32(4, 36 + samples.length * 2, true); str(8, 'WAVEfmt ');
  dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
  dv.setUint32(24, SR, true); dv.setUint32(28, SR * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
  str(36, 'data'); dv.setUint32(40, samples.length * 2, true);
  samples.forEach((s, i) => dv.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s * k)) * 32767, true));
  return URL.createObjectURL(new Blob([dv], { type: 'audio/wav' }));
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

const POOL = 3; // a few copies so quick sounds can overlap
const pools = {};
const cursor = {};
for (const [k, make] of Object.entries(RECIPES)) {
  const url = wavURL(make());
  pools[k] = Array.from({ length: POOL }, () => { const a = new Audio(url); a.preload = 'auto'; a.setAttribute('playsinline', ''); return a; });
  cursor[k] = 0;
}

let unlocked = false;
function unlock() {
  if (unlocked) return;
  unlocked = true;
  for (const list of Object.values(pools)) for (const a of list) {
    a.muted = true;
    const p = a.play();
    const done = () => { a.pause(); a.currentTime = 0; a.muted = false; };
    if (p && p.then) p.then(done, () => { a.muted = false; unlocked = false; }); else done();
  }
}
['touchend', 'pointerdown', 'keydown', 'click'].forEach((ev) => window.addEventListener(ev, unlock, { passive: true, capture: true }));

export function makeSounds(enabled) {
  const play = (k) => {
    if (!enabled()) return;
    const list = pools[k];
    const a = list[cursor[k]++ % list.length];
    try { a.pause(); a.currentTime = 0; a.muted = false; a.volume = 1; const p = a.play(); if (p && p.catch) p.catch(() => {}); } catch { /* ignore */ }
  };
  return {
    move: (mine) => play(mine ? 'move' : 'oppMove'),
    capture: (mine) => play(mine ? 'capture' : 'oppCapture'),
    good: () => play('good'),
    bad: () => play('bad'),
    win: () => play('win'),
  };
}

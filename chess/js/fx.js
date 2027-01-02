// Neon style: light effects over the board for what the pieces do (games, puzzles, openings: every board).
//   move      a wave of lit squares spreading out from where the piece lands (cyan for White, pink for Black)
//   capture   a flash, a shock ring and sparks flying out of the square
//   check     the king's square pulses red and the board shakes
//   castling  two waves, from the king and from the rook
//   promotion a golden burst and a golden wave
// Only for the Neon style, and never when the device asks for reduced motion.
const COL = { w: '47,243,255', b: '255,63,180', gold: '255,208,74', red: '255,60,90', boom: '255,140,60' };

export function boardFx(board, ev) {
  if (!ev || document.documentElement.dataset.ui !== 'neon') return;
  if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const root = board.root;
  const at = (sq) => { const [c, r] = board.colRow(sq); return { c, r, x: (c + 0.5) * 12.5, y: (r + 0.5) * 12.5 }; };
  const layer = (cls, ms) => { const l = document.createElement('div'); l.className = 'cb-fx ' + cls; root.append(l); setTimeout(() => l.remove(), ms); return l; };

  const wave = (sq, rgb, speed = 55, strength = 0.55) => {
    const o = at(sq), l = layer('fx-under', 1700);
    let h = '';
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      const d = Math.hypot(c - o.c, r - o.r);
      h += `<i class="fx-tile" style="left:${c * 12.5}%;top:${r * 12.5}%;animation-delay:${Math.round(d * speed)}ms;--rgb:${rgb};--a:${(strength * (1 - d / 14)).toFixed(2)}"></i>`;
    }
    l.innerHTML = h;
  };
  const burst = (sq, rgb, n = 12, ring = true) => {
    const o = at(sq), l = layer('fx-over', 1000);
    let h = `<i class="fx-flash" style="left:${o.x}%;top:${o.y}%;--rgb:${rgb}"></i>`;
    if (ring) h += `<i class="fx-ring" style="left:${o.x}%;top:${o.y}%;--rgb:${rgb}"></i>`;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + Math.random() * 0.4, d = 10 + Math.random() * 9;
      h += `<i class="fx-spark" style="left:${o.x}%;top:${o.y}%;--rgb:${rgb};--dx:${(Math.cos(a) * d).toFixed(1)}cqw;--dy:${(Math.sin(a) * d).toFixed(1)}cqw;animation-delay:${Math.round(Math.random() * 60)}ms"></i>`;
    }
    l.innerHTML = h;
  };

  const rgb = COL[ev.color] || COL.w;
  if (ev.promo) { wave(ev.to, COL.gold, 45, 0.6); burst(ev.to, COL.gold, 16); }
  else if (ev.castle) { wave(ev.to, rgb, 60, 0.45); wave(ev.rookTo, rgb, 60, 0.45); }
  else wave(ev.to, rgb);
  if (ev.cap) burst(ev.cap, COL.boom, 14);
  else { const o = at(ev.from), l = layer('fx-over', 700); l.innerHTML = `<i class="fx-trail" style="left:${o.x}%;top:${o.y}%;--rgb:${rgb}"></i>`; }
  if (ev.check) {
    const o = at(ev.check), l = layer('fx-over', 1600);
    l.innerHTML = `<i class="fx-check" style="left:${o.c * 12.5}%;top:${o.r * 12.5}%"></i><i class="fx-ring red" style="left:${o.x}%;top:${o.y}%;--rgb:${COL.red}"></i>`;
    root.classList.remove('fx-shake'); void root.offsetWidth; root.classList.add('fx-shake');
    setTimeout(() => root.classList.remove('fx-shake'), 450);
  }
}

// what a move did, from the position before and after it
export function moveEvent(prev, now, mv, check) {
  const p = prev[mv.from];
  if (!p) return null;
  const ev = { from: mv.from, to: mv.to, color: p[0], piece: p[1], check: check || null };
  if (prev[mv.to] && prev[mv.to][0] !== p[0]) ev.cap = mv.to;
  else if (p[1] === 'P' && mv.from[0] !== mv.to[0] && !prev[mv.to]) ev.cap = mv.to[0] + mv.from[1]; // en passant
  if (p[1] === 'P' && now[mv.to] && now[mv.to][1] !== 'P') ev.promo = true;
  const df = mv.to.charCodeAt(0) - mv.from.charCodeAt(0);
  if (p[1] === 'K' && Math.abs(df) === 2) { ev.castle = true; ev.rookTo = String.fromCharCode(mv.from.charCodeAt(0) + df / 2) + mv.to[1]; }
  return ev;
}

// Game report for every game mode (Coach, Sparring, Two players):
// move classification (Genius !!, Smart !, Best, Good, Book, Inaccuracy ?!, Mistake ?, Blunder ??) for both sides,
// accuracy, an estimated game rating, and recommended training ("needs work" / "nailed it" themes).
// Also the move badges shown on the board during games.
//
// Evaluations come as ev[ply] = { s, m, best, pv, d, s2 }: s = score of the position after `ply` moves,
// from White's point of view (centipawns, mate as ±(10000 − n)); m = mate distance (White's view, 0 = checkmate on the board);
// best = engine's best move there; s2 = score of the second-best move (when analysed with 2 lines).
import { Chess } from '../vendor/chess.js';
import { analyse, scoreFor } from './engine.js';
import { explainMove } from './explain.js';
import { THEMES } from './themes.js';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const V = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const mvArgs = (u) => ({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
export const winPct = (cp) => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * Math.max(-2000, Math.min(2000, cp)))) - 1);
// accuracy of one move from how much winning chance it lost. Steeper than lichess's curve on purpose:
// side by side with other sites it read too generous, and a strict number is more useful for training.
export const moveAcc = (drop) => Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.075 * drop) - 3.1669));
// a game's accuracy, the lichess way: half a mean weighted by how sharp the position was, half a harmonic
// mean (so a few bad moves cost a lot more than a plain average lets them)
export function combineAcc(accs, weights) {
  if (!accs.length) return null;
  const ws = weights || accs.map(() => 1);
  const W = ws.reduce((s, w) => s + w, 0);
  const wm = accs.reduce((s, a, i) => s + a * ws[i], 0) / W;
  const hm = accs.length / accs.reduce((s, a) => s + 1 / Math.max(10, a), 0); // floor: one blunder must not zero a whole game
  return (wm + hm) / 2;
}
const sd = (xs) => { const m = xs.reduce((s, x) => s + x, 0) / xs.length; return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / xs.length); };
const epd = (fen) => fen.split(' ').slice(0, 4).join(' ');

const BOOK_SVG = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 3.2c1.9-.7 3.7-.6 5.5.6v9c-1.8-1.1-3.6-1.3-5.5-.6zM13.5 3.2c-1.9-.7-3.7-.6-5.5.6v9c1.8-1.1 3.6-1.3 5.5-.6z" fill="currentColor"/></svg>';
// [key, symbol, label]
export const KINDS = [
  ['genius', '!!', 'Genius'], ['smart', '!', 'Smart'], ['best', '★', 'Best'], ['good', '✓', 'Good'], ['book', BOOK_SVG, 'Book'],
  ['inaccuracy', '?!', 'Inaccuracy'], ['mistake', '?', 'Mistake'], ['blunder', '??', 'Blunder'],
];
const KIND = Object.fromEntries(KINDS.map((k) => [k[0], k]));
export const badgeHTML = (cls, mini = false) => (KIND[cls] ? `<span class="bdg k-${cls}${mini ? ' mini' : ''}" title="${KIND[cls][2]}">${KIND[cls][1]}</span>` : '');
export const kindLabel = (cls) => (KIND[cls] ? KIND[cls][2] : cls);
// the great moves of one side (genius and smart), as [ply, cls], for the key moments
export function greatMoves(cls, side) {
  const out = [];
  cls.forEach((k, i) => { if (k && k.mover === side && (k.cls === 'genius' || k.cls === 'smart')) out.push([i, k.cls]); });
  return out.sort((a, b) => (a[1] === b[1] ? 0 : a[1] === 'genius' ? -1 : 1)).slice(0, 3);
}
export const GREAT_WHY = {
  genius: 'A sacrifice that works: you gave up material and the position still holds or wins.',
  smart: 'The only good move here: every other move was clearly worse.',
};

// ---------------------------------------------------------------- opening book (named positions, Lichess chess-openings, CC0)
let BOOK = null, bookP = null;
export function loadBook() {
  if (!bookP) bookP = fetch('data/openings.json').then((r) => r.json()).then((m) => { BOOK = new Set(Object.keys(m)); return BOOK; }).catch(() => (BOOK = new Set()));
  return bookP;
}

// one engine line -> ev entry
export function evOf(ply, lines) {
  const l = lines && lines[0];
  if (!l || !l.pv || !l.pv.length) return null;
  const turn = ply % 2 === 0 ? 'w' : 'b';
  const sc = scoreFor(l.score, turn, 'w');
  const e = { s: sc.val, m: sc.mate != null ? sc.mate : null, best: l.pv[0], pv: l.pv.slice(0, 8), d: l.depth || 0 };
  if (lines[1] && lines[1].pv && lines[1].pv.length) e.s2 = scoreFor(lines[1].score, turn, 'w').val;
  return e;
}
// a better (deeper) entry replaces an older one
export function putEv(ev, ply, e) {
  if (!e) return false;
  const old = ev[ply];
  if (old && old.d > e.d && !(e.s2 != null && old.s2 == null)) return false;
  ev[ply] = e;
  return true;
}
// the position after the last move ends the game: score it without the engine
export function terminalEv(chess) {
  if (chess.isCheckmate()) return { s: chess.turn() === 'w' ? -10000 : 10000, m: 0, best: null, pv: [], d: 99 };
  if (chess.isGameOver()) return { s: 0, m: null, best: null, pv: [], d: 99, draw: true };
  return null;
}

// does the move give up material (a piece, not a pawn) that the opponent can take?
function isSacrifice(after, mv) {
  const pv = V[mv.piece];
  if (pv < 3 || mv.promotion) return false;
  const gain = mv.captured ? V[mv.captured] : 0;
  if (gain >= pv) return false;
  const opp = mv.color === 'w' ? 'b' : 'w';
  const att = after.attackers(mv.to, opp);
  if (!att.length) return false;
  const defended = after.attackers(mv.to, mv.color).length > 0;
  const vals = att.map((sq) => { const p = after.get(sq); return p.type === 'k' ? (defended ? 99 : 0) : V[p.type]; });
  const low = Math.min(...vals);
  if (low >= 99) return false;
  const loss = defended ? pv - gain - low : pv - gain;
  return loss >= 2;
}

// classification of every move: [{cls, drop, mover, w0, w1, best} | null]
export function classifyAll(fen0, moves, ev) {
  const c = new Chess(fen0);
  let inBook = fen0 === START && !!BOOK && BOOK.size > 0;
  const out = [];
  for (let i = 0; i < moves.length; i++) {
    const mover = c.turn(), u = moves[i];
    let mv;
    try { mv = c.move(mvArgs(u)); } catch { break; }
    let k = null;
    if (inBook) {
      if (i < 30 && BOOK.has(epd(c.fen()))) k = { cls: 'book', drop: 0, mover };
      else inBook = false;
    }
    const a = ev[i], b = ev[i + 1];
    if (!k && a && b && !(a.best == null && a.d === 99)) {
      const wp = (e) => (e.m === 0 ? ((e.s > 0) === (mover === 'w') ? 100 : 0) : winPct(mover === 'w' ? e.s : -e.s));
      const w0 = wp(a), w1 = wp(b), drop = Math.max(0, w0 - w1);
      const isBest = u === a.best || (b.m === 0 && !b.draw);
      let cls;
      if (!isBest && drop >= 20) cls = 'blunder';
      else if (!isBest && drop >= 10) cls = 'mistake';
      else if (!isBest && drop >= 5) cls = 'inaccuracy';
      else {
        cls = isBest ? 'best' : 'good';
        if (drop < 2 && w1 >= 50 && w0 < 97 && isSacrifice(c, mv)) cls = 'genius';
        else if (isBest && a.s2 != null && w0 < 97 && w1 >= 35 && w0 - winPct(mover === 'w' ? a.s2 : -a.s2) >= 15) cls = 'smart';
      }
      k = { cls, drop, mover, w0, w1, best: a.best };
    }
    out.push(k);
  }
  return out;
}

// estimated playing strength in this game from the accuracy (rough, like other sites' "game rating")
const RATE_PTS = [[0, 100], [40, 300], [50, 500], [60, 750], [70, 1050], [75, 1300], [80, 1450], [85, 1650], [90, 1900], [95, 2250], [98, 2550], [100, 2750]];
export function gameRating(acc) {
  for (let i = 1; i < RATE_PTS.length; i++) {
    const [a0, r0] = RATE_PTS[i - 1], [a1, r1] = RATE_PTS[i];
    if (acc <= a1) return Math.round((r0 + ((acc - a0) / (a1 - a0)) * (r1 - r0)) / 50) * 50;
  }
  return 2850;
}

// Estimated rating for one game, per side.
// With known strengths (Coach, Sparring) the most reliable starting point is the opponent's rating: you
// then move up or down by how much more or less accurate you were than them in this same game (same
// positions, same engine), plus a little for the result. Accuracy alone (the table above) is a second,
// smaller voice that grows with the length of the game. With nothing known (Two players) the table is all we have.
export function estimateRatings(acc, n, priors, result) {
  const out = { w: null, b: null, anchored: false };
  for (const side of ['w', 'b']) {
    const o = side === 'w' ? 'b' : 'w';
    if (acc[side] == null || n[side] < 5) continue;
    const byAcc = gameRating(acc[side]);
    const opp = priors ? priors[o] : null;
    if (opp == null || acc[o] == null) { out[side] = byAcc; continue; }
    const diff = Math.max(-300, Math.min(300, 20 * (acc[side] - acc[o]))); // ~20 points per accuracy point
    const res = !result || result === 'd' ? 0 : result === side ? 40 : -40;
    const w = Math.min(0.4, 0.15 + n[side] / 200); // longer game → its accuracy says more
    out[side] = Math.max(100, Math.round(((opp + diff + res) * (1 - w) + byAcc * w) / 50) * 50);
    out.anchored = true;
  }
  return out;
}

const TACTICS = ['fork', 'pin', 'skewer', 'discoveredAttack', 'doubleCheck', 'hangingPiece', 'sacrifice', 'trappedPiece', 'deflection', 'attraction'];
function phaseTheme(c, ply) {
  const pcs = c.board().flat().filter((p) => p && p.type !== 'k' && p.type !== 'p');
  if (pcs.length <= 6) {
    const t = new Set(pcs.map((p) => p.type));
    if (!t.size) return 'pawnEndgame';
    if (t.size === 1) return { r: 'rookEndgame', q: 'queenEndgame', b: 'bishopEndgame', n: 'knightEndgame' }[[...t][0]];
    if (t.size === 2 && t.has('q') && t.has('r')) return 'queenRookEndgame';
    return 'endgame';
  }
  return ply < 20 ? 'opening' : 'middlegame';
}
function moveThemes(fen, u, a, mover) {
  const ex = explainMove(fen, u, true);
  const tags = ex.tags.filter((t) => TACTICS.includes(t));
  const mate = a && a.m != null && a.m !== 0 ? (mover === 'w' ? a.m : -a.m) : 0;
  if (mate > 0 && u === a.best) tags.unshift(mate >= 4 ? 'mateIn4' : `mateIn${mate}`);
  if (u[4]) tags.push('promotion');
  return tags;
}

// themes to train ("needs work") and themes handled well ("nailed it") for one player
export function training(fen0, moves, ev, cls, mover) {
  const needs = new Map(), nailed = new Map();
  const add = (map, t, ply) => { if (!t || !THEMES[t]) return; const x = map.get(t) || { n: 0, ply }; x.n++; map.set(t, x); };
  const c = new Chess(fen0);
  for (let i = 0; i < moves.length; i++) {
    const fen = c.fen(), k = cls[i], a = ev[i], b = ev[i + 1];
    const phase = k && k.mover === mover ? phaseTheme(c, i) : null;
    try { c.move(mvArgs(moves[i])); } catch { break; }
    if (!k || k.mover !== mover) continue;
    if ((k.cls === 'mistake' || k.cls === 'blunder') && a && a.best) {
      const tags = moveThemes(fen, a.best, a, mover);
      const allowedMate = b && b.m != null && b.m !== 0 && (mover === 'w' ? b.m < 0 : b.m > 0);
      if (allowedMate) tags.push('defensiveMove');
      if (/Endgame|endgame/.test(phase)) tags.push(phase);
      if (!tags.length) tags.push(phase);
      for (const t of new Set(tags)) add(needs, t, i);
    } else if (k.cls === 'genius' || k.cls === 'smart' || k.cls === 'best') {
      const tags = moveThemes(fen, moves[i], a, mover);
      if (k.cls === 'genius') tags.push('sacrifice');
      for (const t of new Set(tags)) add(nailed, t, i);
    }
  }
  const top = (m, n) => [...m.entries()].sort((x, y) => y[1].n - x[1].n || x[1].ply - y[1].ply).slice(0, n);
  return { needs: top(needs, 4), nailed: top(nailed, 5) };
}

export function summarize(fen0, moves, ev, priors = null, result = null) {
  const cls = classifyAll(fen0, moves, ev);
  const out = { cls, acc: {}, rating: {}, count: {}, n: {} };
  // how sharp the position was around each move: spread of White's winning chances nearby
  const wps = [];
  for (let i = 0; i <= moves.length; i++) { const p = barPct(ev[i]); wps.push(p == null ? (wps.length ? wps[wps.length - 1] : 50) : p); }
  const win = Math.max(2, Math.min(8, Math.floor(moves.length / 10)));
  const weightOf = (i) => Math.max(0.5, Math.min(12, sd(wps.slice(Math.max(0, i + 1 - win), Math.max(win, i + 1) + 1))));
  for (const side of ['w', 'b']) {
    const mine = cls.filter((k) => k && k.mover === side);
    out.count[side] = Object.fromEntries(KINDS.map(([k]) => [k, mine.filter((x) => x.cls === k).length]));
    const own = mine.filter((k) => k.cls !== 'book'); // book moves say nothing about your play
    out.n[side] = own.length;
    const a = combineAcc(own.map((k) => moveAcc(k.drop)), own.map((k) => weightOf(cls.indexOf(k))));
    out.acc[side] = a == null ? null : Math.round(a * 10) / 10;
    out[side] = training(fen0, moves, ev, cls, side);
  }
  const est = estimateRatings(out.acc, out.n, priors, result);
  out.rating = { w: est.w, b: est.b };
  out.anchored = est.anchored;
  return out;
}

// ---------------------------------------------------------------- analysis of the whole game (positions the game did not analyse)
export class Report {
  // names: {w, b}; sides: players who get training advice; onUpdate(); isDead()
  // priors: known ratings {w, b} (null when unknown); result(): 'w' | 'b' | 'd' | null — both for the rating estimate
  constructor({ fen0 = START, moves, ev, names, sides = ['w', 'b'], onUpdate = () => {}, isDead = () => false, priors = null, result = null }) {
    Object.assign(this, { fen0, moves, ev, names, sides, onUpdate, isDead, priors, result });
    this.total = moves.length + 1;
    this.done = false;
    this.sum = null;
  }
  missing() {
    const out = [];
    for (let i = 0; i <= this.moves.length; i++) { const e = this.ev[i]; if (!e || (e.d < 10 && e.d !== 99)) out.push(i); }
    return out;
  }
  progress() { return this.total - this.missing().length; }
  async run() {
    await loadBook();
    const n = this.moves.length;
    const c = new Chess(this.fen0);
    const fens = [c.fen()];
    for (const u of this.moves) { try { c.move(mvArgs(u)); } catch { break; } fens.push(c.fen()); }
    if (!this.ev[n] || this.ev[n].d !== 99) { const t = terminalEv(c); if (t) this.ev[n] = t; }
    let k = 0;
    for (const i of this.missing()) {
      if (this.isDead()) return;
      if (!fens[i]) continue;
      const r = await analyse(fens[i], { depth: 12, movetime: 700, multipv: 2 });
      if (this.isDead()) return;
      if (r && r.lines.length) putEv(this.ev, i, evOf(i, r.lines));
      else if (!this.ev[i]) this.ev[i] = { s: 0, m: null, best: null, pv: [], d: 99 };
      if (++k % 4 === 0) { this.sum = null; this.onUpdate(); }
    }
    this.done = true;
    this.sum = null;
    this.onUpdate();
  }
  summary() { return (this.sum = this.sum || summarize(this.fen0, this.moves, this.ev, this.priors, typeof this.result === 'function' ? this.result() : this.result)); }

  html() {
    const s = this.summary(), N = this.names;
    const pct = (v) => (v == null ? '—' : `${v.toFixed(1)}%`);
    const p = this.progress();
    let h = `<div class="rep"><div class="rep-box rep-head">
      <div class="rep-p"><div class="av w">♔</div><div class="rep-n">${esc(N.w)}</div></div>
      <div class="rep-vs">vs</div>
      <div class="rep-p"><div class="av b">♚</div><div class="rep-n">${esc(N.b)}</div></div>
      <div class="rep-v">${pct(s.acc.w)}</div><div class="rep-l">Accuracy</div><div class="rep-v">${pct(s.acc.b)}</div>
      <div class="rep-v">${s.rating.w || '—'}</div><div class="rep-l">Est. rating</div><div class="rep-v">${s.rating.b || '—'}</div>
      <div class="rep-note small muted">${s.rating.w || s.rating.b ? `Estimated from this game only — ${s.anchored
        ? 'how accurate each side was compared with the other, starting from the known level of the opponent'
        : 'from accuracy alone, so take it as a rough guide'}.` : 'No rating estimate: it needs at least 5 moves per player after the opening.'}</div>
      ${this.done ? '' : `<div class="rep-prog"><div class="small muted">Analysing the game… ${p}/${this.total}</div><div class="progress"><div style="width:${(p / this.total) * 100}%"></div></div></div>`}
    </div>`;
    h += '<div class="rep-box"><h3 class="rep-h">Recommended training</h3>';
    for (const side of this.sides) {
      const t = s[side];
      if (this.sides.length > 1) h += `<div class="rep-who">${side === 'w' ? '♔' : '♚'} ${esc(N[side])}</div>`;
      const chips = (list, cls) => list.map(([th, x]) => `<button type="button" class="chip big rc ${cls}" data-lesson="${th}" data-goply="${x.ply}">${esc(THEMES[th].name)}${x.n > 1 ? ` <small>×${x.n}</small>` : ''}</button>`).join('');
      h += `<div class="rep-sub">Needs work</div><div class="chips">${t.needs.length ? chips(t.needs, 'bad') : `<span class="small muted">${this.done ? 'Nothing — no real mistakes.' : '…'}</span>`}</div>`;
      h += `<div class="rep-sub">Nailed it</div><div class="chips">${t.nailed.length ? chips(t.nailed, 'ok') : '<span class="small muted">—</span>'}</div>`;
    }
    h += '<div class="small muted rep-tip">Tap to learn more · Hold to go to the move</div></div>';
    h += `<div class="rep-box"><h3 class="rep-h">Move classification</h3><table class="rep-cls">
      <tr><th>${esc(N.w)}</th><th></th><th>${esc(N.b)}</th></tr>
      ${KINDS.map(([k, , lbl]) => `<tr><td class="n ${s.count.w[k] ? `c-${k}` : 'zero'}">${s.count.w[k]}</td><td class="lbl">${badgeHTML(k)} ${lbl}</td><td class="n ${s.count.b[k] ? `c-${k}` : 'zero'}">${s.count.b[k]}</td></tr>`).join('')}
    </table></div></div>`;
    return h;
  }
}

// chips: tap = lesson, hold = jump to the move
export function bindReport(el, onPly) {
  let t = null, long = false;
  el.addEventListener('pointerdown', (e) => {
    const c = e.target.closest('[data-goply]');
    if (!c) return;
    long = false;
    clearTimeout(t);
    t = setTimeout(() => { long = true; onPly(+c.dataset.goply); }, 450);
  });
  const stop = () => clearTimeout(t);
  el.addEventListener('pointerup', stop);
  el.addEventListener('pointercancel', stop);
  el.addEventListener('contextmenu', (e) => { if (e.target.closest('[data-goply]')) e.preventDefault(); });
  el.addEventListener('click', (e) => {
    const c = e.target.closest('[data-goply]');
    if (!c) return;
    e.preventDefault(); e.stopPropagation();
    if (long) { long = false; return; }
    document.dispatchEvent(new CustomEvent('open-lesson', { detail: c.dataset.lesson }));
  }, true);
}

// badges for the last two moves on the board (or one chosen move in a review)
export function lastBadges(fen0, moves, ev, only = null) {
  const cls = classifyAll(fen0, moves, ev);
  const out = [];
  const idx = only != null ? [only] : [moves.length - 1, moves.length - 2];
  const taken = new Set();
  for (const i of idx) {
    if (i < 0 || !moves[i]) continue;
    const to = moves[i].slice(2, 4);
    if (taken.has(to)) continue;
    taken.add(to);
    if (cls[i]) out.push({ sq: to, html: badgeHTML(cls[i].cls) });
  }
  return out;
}

// eval bar fill (White's share, 0–100) for an ev entry
export const barPct = (e) => (!e ? null : e.m === 0 ? (e.draw ? 50 : e.s > 0 ? 100 : 0) : winPct(e.s));
// paints an eval bar: white part from White's side, and the number on the side that is better
export function paintBar(bar, e, flip, show = true) {
  if (!bar) return;
  bar.classList.toggle('flip', !!flip);
  const w = show ? barPct(e) : 50;
  if (w == null) return;
  bar.querySelector('.evw').style.height = `${flip ? 100 - w : w}%`; // flipped: the bottom part is Black's
  let n = bar.querySelector('.evn');
  if (!n) { n = document.createElement('span'); n.className = 'evn'; bar.appendChild(n); }
  const white = !e || (e.m === 0 ? e.s >= 0 : e.s >= 0);
  n.textContent = show && e ? barText(e) : '';
  n.className = `evn ${white ? 'on-w' : 'on-b'} ${white !== !!flip ? 'at-bot' : 'at-top'}`;
  bar.title = !e ? '' : `${e.m === 0 ? (e.draw ? 'draw' : 'game over') : e.m != null ? `mate in ${Math.abs(e.m)}` : `${e.s > 0 ? '+' : ''}${(e.s / 100).toFixed(1)}`} (White's view)`;
}
const barText = (e) => {
  if (e.m === 0) return e.draw ? '½' : e.s > 0 ? '1-0' : '0-1';
  if (e.m != null) return `M${Math.abs(e.m)}`;
  const v = Math.abs(e.s) / 100;
  return v >= 9.95 ? String(Math.round(v)) : v.toFixed(1);
};
export const evText = (e) => (!e ? '' : e.m === 0 ? (e.draw ? '½' : '#') : e.m != null ? `M${Math.abs(e.m)}` : (Math.abs(e.s) / 100).toFixed(1));

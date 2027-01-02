// Coach mode: play a whole game against the computer at the level you choose.
// After each of your moves the engine compares it with the best move. Good moves (even if not the best) pass silently;
// a mistake / blunder (and, if you want, an inaccuracy) stops the game: you see what it allows, then you can
// try again, see the better move, or keep your move.
import { Chess } from '../vendor/chess.js';
import { Board } from './board.js';
import { explainMove, NAME } from './explain.js';
import * as S from './store.js';
import { analyse, stopEngine, startEngine, scoreFor, verdict, engineAvailable } from './engine.js';
import { Report, bindReport, evOf, putEv, terminalEv, lastBadges, paintBar, loadBook, classifyAll, badgeHTML, combineAcc } from './report.js';

const $ = (sel, el = document) => el.querySelector(sel);
// short dates for tables: the time today, "29 Dec" this year, "29 Dec 25" before
export function shortDate(t) {
  const d = new Date(t), now = new Date();
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  return d.toLocaleDateString(undefined, d.getFullYear() === now.getFullYear() ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: '2-digit' });
}
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const GAME_KEY = 'chesspuzzles.coach';

export const LEVELS = [
  [800, 'Beginner'], [1000, 'Novice'], [1200, 'Club starter'], [1400, 'Club player'], [1600, 'Strong club'],
  [1800, 'Advanced'], [2000, 'Expert'], [2200, 'Candidate master'], [0, 'Full strength'],
];
export const MAX_ELO = 2700; // rough strength of the full-strength setting on this device
export const levelLabel = (elo) => (elo ? `${elo}` : 'Max');
const STRICT = {
  blunder: ['Blunders only', 'Stops only on big mistakes that lose material or the game.'],
  normal: ['Mistakes & blunders', 'Recommended. Stops on clear mistakes; small inaccuracies get a short note.'],
  strict: ['Strict', 'Also stops on inaccuracies — moves that waste time or make your position a bit worse.'],
};
// thresholds on the drop of your winning chances (0–100%) caused by your move
export const CLS = [
  ['blunder', 20, '??', 'Blunder'],
  ['mistake', 10, '?', 'Mistake'],
  ['inaccuracy', 5, '?!', 'Inaccuracy'],
];
export const RANK = { best: 0, good: 0, inaccuracy: 1, mistake: 2, blunder: 3 };
const PAUSE_AT = { blunder: 3, normal: 2, strict: 1 };

// winning chances (0–100) for a score in centipawns (mate scores come as ±10000)
export const winPct = (cp) => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * Math.max(-2000, Math.min(2000, cp)))) - 1);
export const moveAcc = (drop) => Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.075 * drop) - 3.1669)); // same as report.js

export function dests(chess) {
  const m = new Map();
  for (const mv of chess.moves({ verbose: true })) {
    if (!m.has(mv.from)) m.set(mv.from, []);
    m.get(mv.from).push(mv.to);
  }
  return m;
}
export function kingInCheck(chess) {
  if (!chess.inCheck()) return null;
  for (const row of chess.board()) for (const c of row) if (c && c.type === 'k' && c.color === chess.turn()) return c.square;
  return null;
}
export const uciOf = (m) => m.from + m.to + (m.promotion || '');
export const mvArgs = (u) => ({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
export function sanLabel(fen, u) {
  const c = new Chess(fen);
  const num = c.moveNumber(), w = c.turn() === 'w';
  const mv = c.move(mvArgs(u));
  return `${num}${w ? '.' : '…'} ${mv.san}`;
}
export function pvSan(fen, pv, n = 6) {
  const c = new Chess(fen);
  const out = [];
  for (const u of pv.slice(0, n)) {
    const num = c.moveNumber(), w = c.turn() === 'w';
    let mv;
    try { mv = c.move(mvArgs(u)); } catch { break; }
    out.push(w ? `${num}. ${mv.san}` : out.length === 0 ? `${num}… ${mv.san}` : mv.san);
  }
  return out.join(' ');
}
// puzzle commentary reused for games: drop the puzzle-only sentence
export const clean = (t) => (t || '').replace('A quiet move: no check, no capture, but it prepares a threat the opponent cannot meet.', '').trim();
// commentary of the OPPONENT's tactic, told to you
export const toYou = (t) => clean(t).replace(/The opponent can't save everything\./g, "You can't save everything.")
  .replace(/the opponent must deal with it first/g, 'you must deal with it first').replace(/the opponent has no legal move/g, 'you have no legal move');

// weak computer levels (below Stockfish's own minimum): [search depth, candidate moves, how much worse (cp) a candidate may be, chance of a random move]
const ANCHORS = [[600, [1, 5, 450, 0.18]], [800, [2, 5, 350, 0.12]], [1000, [3, 4, 220, 0.06]], [1200, [5, 3, 120, 0.025]], [1400, [6, 2, 80, 0.01]]];
function botParams(elo) {
  if (elo <= ANCHORS[0][0]) return ANCHORS[0][1];
  for (let i = 1; i < ANCHORS.length; i++) {
    const [e1, a] = ANCHORS[i - 1], [e2, b] = ANCHORS[i];
    if (elo <= e2) {
      const k = (elo - e1) / (e2 - e1);
      return [Math.round(a[0] + (b[0] - a[0]) * k), Math.round(a[1] + (b[1] - a[1]) * k), a[2] + (b[2] - a[2]) * k, a[3] + (b[3] - a[3]) * k];
    }
  }
  return ANCHORS[ANCHORS.length - 1][1];
}

// ---------------------------------------------------------------- saved game
export function loadGame(key = GAME_KEY) { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; } }
export function saveGame(g, key = GAME_KEY) { try { localStorage.setItem(key, JSON.stringify(g)); } catch { /* full */ } }

// ---------------------------------------------------------------- setup page (#/coach)
export function viewCoachSetup(app) {
  const st = S.get();
  const cs = { elo: 1000, color: 'w', strict: 'normal', ...(st.settings.coach || {}) };
  const saved = loadGame();
  const ongoing = saved && !saved.result && saved.moves.length > 0;
  const games = (st.coachGames || []).slice(-8).reverse();
  if (!engineAvailable()) {
    app.innerHTML = '<div class="card"><h2>🤖 Coach</h2><p>This browser can\'t run the chess engine (it needs WebAssembly and Web Workers). Try an up-to-date Safari, Chrome or Firefox.</p></div>';
    return null;
  }
  startEngine();
  const seg = (k, opts, cur) => `<div class="seg" data-k="${k}">${opts.map(([v, t, sub]) =>
    `<button type="button" class="${String(v) === String(cur) ? 'on' : ''}" data-v="${v}">${esc(t)}${sub ? `<small>${esc(sub)}</small>` : ''}</button>`).join('')}</div>`;
  app.innerHTML = `
    <div class="card"><h2>🤖 Play with a coach</h2>
      <p>Play a real game against the computer. After every move of yours the coach checks it with the engine:</p>
      <ul class="tight"><li><b>Good move</b> (even if not the very best) → nothing to say, the game goes on.</li>
      <li><b>Mistake or blunder</b> → the game stops. You see what your move allows (red arrow) and you choose: <b>try again</b>, <b>see the better move</b>, or <b>keep your move</b>.</li></ul>
      <p class="small muted">This is the habit that makes you improve fastest at 1000–1400: before every move, check what your opponent can do next.</p></div>
    ${ongoing ? `<div class="card"><div class="row between wrap gap"><div><b>Game in progress</b> · you play ${saved.color === 'w' ? 'White' : 'Black'} vs ${levelLabel(saved.elo)} · move ${Math.ceil(saved.moves.length / 2)}</div>
      <a class="btn primary" href="#/coach/play">▶ Continue game</a></div></div>` : ''}
    <div class="card">
      <h3>Opponent level</h3>${seg('elo', LEVELS.map(([v, t]) => [v, v ? String(v) : 'Max', t]), cs.elo)}
      <p class="small muted">Your game rating: <b>${st.grating != null ? st.grating : '—'}</b>${st.grating == null ? ' (starts from your puzzle rating after your first game)' : ''} · puzzle rating ${st.rating}.<br>Tip: pick a level about your rating to learn, 200 below to practise converting wins, 200 above for a challenge.</p>
      <h3>Your colour</h3>${seg('color', [['w', '♔ White'], ['b', '♚ Black'], ['r', '🎲 Random']], cs.color)}
      <h3>Coach</h3>${seg('strict', Object.entries(STRICT).map(([k, [t]]) => [k, t]), cs.strict)}
      <p class="small muted" id="strict-desc">${esc(STRICT[cs.strict][1])}</p>
      <button class="btn primary big-btn" id="go">${ongoing ? 'Start a new game (the current one is dropped)' : 'Start game'}</button>
    </div>
    ${games.length ? `<div class="card"><h3>Recent games</h3><div class="tbl-wrap"><table class="tbl"><tr><th>Date</th><th>Vs</th><th>Result</th><th>Accuracy</th><th>?? / ? / ?!</th><th>Rating</th></tr>
      ${games.map((g) => `<tr><td class="nw">${shortDate(g.t)}</td><td>${levelLabel(g.elo)} ${g.color === 'w' ? '♔' : '♚'}</td>
        <td class="${g.res === 'win' ? 'up' : g.res === 'loss' ? 'down' : ''}">${g.res === 'win' ? 'Won' : g.res === 'loss' ? 'Lost' : 'Draw'}</td>
        <td>${g.acc}%</td><td>${g.n.blunder} / ${g.n.mistake} / ${g.n.inaccuracy}</td><td>${g.r != null ? `${g.r} <span class="${g.d > 0 ? 'up' : g.d < 0 ? 'down' : 'muted'}">${g.d > 0 ? '+' : ''}${g.d || 0}</span>` : ''}</td></tr>`).join('')}</table></div></div>` : ''}`;
  app.querySelectorAll('.seg').forEach((s) => s.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    s.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    const v = b.dataset.v;
    cs[s.dataset.k] = s.dataset.k === 'elo' ? +v : v;
    if (s.dataset.k === 'strict') $('#strict-desc').textContent = STRICT[v][1];
  }));
  $('#go').onclick = () => {
    st.settings.coach = cs; S.save();
    const color = cs.color === 'r' ? (Math.random() < 0.5 ? 'w' : 'b') : cs.color;
    saveGame({ id: Date.now(), color, elo: cs.elo, strict: cs.strict, moves: [], marks: {}, takebacks: 0, hints: 0, result: null, t0: Date.now() });
    location.hash = '#/coach/play';
  };
  return null;
}

// ---------------------------------------------------------------- the game (#/coach/play)
export class CoachGame {
  constructor(el, { SND, applyBoardSettings, key = GAME_KEY, home = '#/coach' }) {
    this.SND = SND; this.applyBoard = applyBoardSettings;
    this.skey = key; this.home = home;
    this.g = loadGame(key);
    el.innerHTML = `
      <div class="play coach-game">
        <div class="board-col">
          <div class="goal-bar"><span class="turn-dot"></span><span class="goal-text"></span></div>
          <div class="board-area">
            <div class="evbar cg-ev"><div class="evw"></div></div>
            <div class="board-wrap"><div class="board"></div><div class="pop hidden"></div></div>
            <div class="side">
              <div class="side-status"></div>
              <div class="moves"></div>
              <div class="side-btns"></div>
            </div>
          </div>
        </div>
        <div class="panel"></div>
      </div>`;
    this.el = el;
    this.board = new Board($('.board', el), { onMove: (f, t, p) => this.userMove(f, t, p) });
    this.popEl = $('.pop', el);
    this.applySettings();
    el.addEventListener('click', (e) => this.onClick(e));
    if (!this.g) { location.hash = this.home; return; }
    this.g.ev = this.g.ev || {}; // engine evaluation of every position (for badges, the eval bar and the game report)
    bindReport(el, (i) => { if (this.state === 'over') { this.popEl.classList.add('hidden'); this.showPly(i); } });
    loadBook().then(() => { if (!this.dead && this.viewPly == null) this.showBadges(); });
    this.init();
    this.chess = new Chess();
    for (const u of this.g.moves) this.chess.move(mvArgs(u));
    this.me = this.g.color;
    this.board.setOrientation(this.me);
    this.note = null; // {cls, html} feedback shown in the panel
    this.viewPly = null;
    this.peekPly = null; // a move looked at during the game (◀ ▶)
    startEngine();
    this.show();
    if (this.g.result) return this.finish(this.g.result, this.g.reason, true);
    this.next();
  }

  init() {}
  save() { saveGame(this.g, this.skey); }
  preOpts() { return { depth: 14, movetime: 2500, multipv: 2 }; }
  oppName() { return `Computer ${levelLabel(this.g.elo)}`; }

  // ---- evaluations of the game's positions
  fenAt(ply) { const c = new Chess(); for (let k = 0; k < ply; k++) c.move(mvArgs(this.g.moves[k])); return c.fen(); }
  recEv(ply, fen, lines) {
    if (this.dead || !lines || ply > this.g.moves.length || this.fenAt(ply) !== fen) return false;
    if (!putEv(this.g.ev, ply, evOf(ply, lines))) return false;
    this.save();
    return true;
  }
  pruneEv() { for (const k of Object.keys(this.g.ev)) if (+k > this.g.moves.length) delete this.g.ev[k]; }
  showBadges() {
    if (!this.board || this.viewPly != null || this.peekPly != null) return;
    if (!S.get().settings.badges) { this.board.setBadges([]); return; }
    this.board.setBadges(lastBadges(new Chess().fen(), this.g.moves, this.g.ev));
  }
  updateBar(ply = this.viewPly != null ? this.viewPly + 1 : this.peekPly != null ? this.peekPly + 1 : this.g.moves.length) {
    const bar = $('.cg-ev', this.el);
    if (!bar || !S.get().settings.evalBar) return;
    const e = this.g.ev[ply] || (this.viewPly == null ? this.g.ev[ply - 1] : null);
    if (e) paintBar(bar, e, this.board.orientation === 'b');
    else bar.classList.toggle('flip', this.board.orientation === 'b');
  }

  applySettings() {
    this.applyBoard(this.board);
    $('.play', this.el).classList.toggle('ev-on', !!S.get().settings.evalBar);
    if (this.g && this.chess) {
      this.updateBar(); this.renderMoves(); // move list symbols follow the "Move badges" setting
      if (this.viewPly == null) this.showBadges(); else this.showPly(this.viewPly);
    }
    $('.board-area', this.el).classList.toggle('flip', S.get().settings.boardSide === 'right');
  }
  destroy() { this.dead = true; this.tok = Symbol(); stopEngine(); }

  // whose turn: computer moves, or you move
  next() {
    if (this.dead) return;
    if (this.gameOver()) return;
    if (this.chess.turn() === this.me) this.userTurn();
    else this.pcMove();
  }

  gameOver() {
    const c = this.chess;
    if (!c.isGameOver()) return false;
    this.g.ev[this.g.moves.length] = terminalEv(c);
    if (c.isCheckmate()) this.finish(c.turn() === this.me ? 'loss' : 'win', 'checkmate');
    else this.finish('draw', c.isStalemate() ? 'stalemate' : c.isInsufficientMaterial() ? 'insufficient material' : c.isThreefoldRepetition() ? 'threefold repetition' : '50-move rule');
    return true;
  }

  // ---- your turn: the engine prepares the best move in the background while you think
  userTurn() {
    this.state = 'user';
    const fen = this.chess.fen();
    if (!this.pre || this.pre.fen !== fen || (this.pre.done && !this.pre.res)) {
      const pre = { fen, res: null };
      pre.promise = analyse(fen, this.preOpts()).then((r) => { pre.res = r; pre.done = true; return r; });
      this.pre = pre;
      const ply = this.g.moves.length;
      pre.promise.then((r) => { if (r && this.recEv(ply, fen, r.lines)) { this.updateBar(); if (this.viewPly == null) this.showBadges(); } });
    }
    this.show();
  }

  async userMove(from, to, promo) {
    if (this.peekPly != null) return this.show(); // looking at an earlier move: back to the game first
    if (this.state !== 'user') return;
    const c = this.chess;
    const fen0 = c.fen();
    let mv;
    try { mv = c.move({ from, to, promotion: promo || 'q' }); } catch { return; }
    const u = uciOf(mv), ply = this.g.moves.length;
    this.g.moves.push(u); this.save();
    (mv.captured ? this.SND.capture : this.SND.move)(true);
    this.board.setArrows([]);
    const retry = this.retryPly === ply ? this.g.marks[ply] : null;
    this.retryPly = null;
    this.state = 'check';
    this.note = null;
    this.show({ from: mv.from, to: mv.to });
    const tok = (this.tok = Symbol());
    const r = await this.evaluate(fen0, u, ply, tok, retry);
    if (!r) return;
    this.afterUserMove(r.mark, r.post, ply, retry);
  }

  // engine verdict on your move u played in fen0 -> {mark, post}, or null if cancelled
  async evaluate(fen0, u, ply, tok, retry) {
    const c = this.chess;
    // 1. the best move in the position before your move
    let pre = this.pre && this.pre.fen === fen0 ? await this.pre.promise : null;
    if (tok !== this.tok) return null;
    if (!pre || !pre.lines.length) { pre = await analyse(fen0, { depth: 12, movetime: 1500 }); if (tok !== this.tok) return null; if (pre) this.recEv(ply, fen0, pre.lines); }
    // 2. the position after your move
    let post = null, sc1;
    const sc0 = pre && pre.lines[0] ? scoreFor(pre.lines[0].score, this.me, this.me) : null;
    if (c.isCheckmate()) sc1 = { txt: '#', val: 10000, mate: 0 };
    else if (c.isGameOver()) sc1 = { txt: '0.0', val: 0 };
    else if (sc0 && pre.bestmove !== u) {
      post = await analyse(c.fen(), { depth: 14, movetime: 2000 });
      if (tok !== this.tok) return null;
      if (post && post.lines[0]) sc1 = scoreFor(post.lines[0].score, c.turn(), this.me);
    }
    // the position after your move, for the badges / eval bar / report
    const term = terminalEv(c);
    if (term) this.g.ev[ply + 1] = term;
    else if (post && post.lines[0]) this.recEv(ply + 1, c.fen(), post.lines);
    else if (pre && pre.lines[0] && pre.bestmove === u) {
      const e0 = evOf(ply, pre.lines);
      if (e0) putEv(this.g.ev, ply + 1, { s: e0.s, m: e0.m, best: e0.pv[1] || null, pv: e0.pv.slice(1), d: Math.max(0, e0.d - 1) });
    }
    let cls = 'good', drop = 0;
    if (!sc0) cls = 'good'; // engine unavailable: no coaching
    else if (pre.bestmove === u || c.isCheckmate()) cls = 'best';
    else if (sc1) {
      drop = Math.max(0, winPct(sc0.val) - winPct(sc1.val));
      for (const [k, t] of CLS) if (drop >= t) { cls = k; break; }
    }
    const mark = { cls, drop: Math.round(drop * 10) / 10, u };
    if (sc0) Object.assign(mark, { best: pre.bestmove, sc0: sc0.txt, sc1: sc1 ? sc1.txt : sc0.txt, fen: fen0,
      w0: Math.round(winPct(sc0.val)), w1: Math.round(winPct(sc1 ? sc1.val : sc0.val)) });
    if (pre && pre.lines[1]) mark.w2 = Math.round(winPct(scoreFor(pre.lines[1].score, this.me, this.me).val));
    if (post && post.lines[0]) mark.reply = post.lines[0].pv.slice(0, 8);
    if (pre && pre.lines[0]) mark.pv = pre.lines[0].pv.slice(0, 8);
    if (sc0 && pre.lines[0].score.mate > 0) mark.hadMate = pre.lines[0].score.mate;
    if (post && post.lines[0] && post.lines[0].score.mate > 0) mark.allowsMate = post.lines[0].score.mate;
    if (retry) { mark.first = retry.first || retry.cls; mark.firstDrop = retry.firstDrop != null ? retry.firstDrop : retry.drop; mark.retried = true; }
    this.g.marks[ply] = mark; this.save();
    this.updateBar(); this.showBadges();
    return { mark, post };
  }

  afterUserMove(mark, post, ply, retry) {
    const cls = mark.cls;
    if (RANK[cls] >= PAUSE_AT[this.g.strict]) return this.pause(ply);
    if (RANK[cls] >= 1) this.note = { cls: 'hint', html: this.shortNote(mark) };
    else if (retry) this.note = { cls: 'good', html: `✓ ${cls === 'best' ? 'Best move!' : 'Much better — good move.'} Keep going.` };
    if (retry && RANK[cls] === 0) this.SND.good();
    if (this.gameOver()) return;
    this.pcMove(post && !this.g.elo ? post.bestmove : null);
  }

  // ---- the coach stops the game
  pause(ply) {
    const m = this.g.marks[ply];
    this.state = 'fix';
    this.fixPly = ply;
    this.SND.bad();
    this.note = { cls: 'bad', html: this.explain(m) };
    this.show();
    if (m.reply && m.reply[0]) {
      const r = m.reply[0];
      this.board.setArrows([{ from: r.slice(0, 2), to: r.slice(2, 4), color: 'r' }]);
    }
  }

  // one line above the board: "?? 2. Ba6 allows 2… Nxa6"
  fixLine() {
    const m = this.g.marks[this.fixPly];
    if (!m) return 'The coach stopped the game';
    const [, , sym] = CLS.find(([k]) => k === m.cls);
    const after = new Chess(m.fen); after.move(mvArgs(m.u));
    const r = m.reply && m.reply[0];
    return `${sym} ${sanLabel(m.fen, m.u)} ${m.allowsMate ? `allows mate in ${m.allowsMate}` : r ? `allows ${sanLabel(after.fen(), r)} (red)` : 'is a mistake'}`;
  }

  shortNote(m) {
    const [, , sym, name] = CLS.find(([k]) => k === m.cls);
    return `<b>${sym} ${name}</b> (not stopping the game for this one): ${esc(sanLabel(m.fen, m.best))} was a bit better. ${this.betterWhy(m, true)}`;
  }

  // why your move is a problem (without giving away the better move)
  explain(m) {
    const [, , sym, name] = CLS.find(([k]) => k === m.cls);
    const after = new Chess(m.fen); after.move(mvArgs(m.u));
    const afterFen = after.fen();
    const parts = [];
    if (m.allowsMate) parts.push(`Your move allows <b>mate in ${m.allowsMate}</b>: ${esc(pvSan(afterFen, m.reply, m.allowsMate * 2 - 1))}.`);
    else if (m.reply && m.reply[0]) {
      const r = m.reply[0];
      const ex = explainMove(afterFen, r, true);
      const t = toYou(ex.text);
      parts.push(`Your opponent can answer <b>${esc(sanLabel(afterFen, r))}</b>${t ? ` — ${esc(t)}` : '.'}`);
      const loss = this.materialSwing(afterFen, m.reply.slice(0, 6));
      if (loss >= 1) parts.push(`After ${esc(pvSan(afterFen, m.reply, 4))} you are down about <b>${loss}</b> point${loss > 1 ? 's' : ''} of material (pawn 1, knight/bishop 3, rook 5, queen 9).`);
      else if (!t) parts.push(`The engine line: ${esc(pvSan(afterFen, m.reply, 5))}.`);
    }
    if (m.hadMate && !m.allowsMate) parts.push(`You had a <b>forced mate in ${m.hadMate}</b> — look for it!`);
    else if (m.best) {
      const b = new Chess(m.fen).move(mvArgs(m.best));
      const clue = b.san.includes('#') ? 'a checkmate' : b.san.includes('+') ? (b.captured ? 'a capture with check' : 'a check') : b.captured ? 'a capture' : null;
      if (clue) parts.push(`Clue: the better move is <b>${clue}</b>.`);
    }
    parts.push(`<span class="muted">Evaluation ${esc(m.sc0)} → ${esc(m.sc1)} (+ good for you).</span>`);
    return `<b>${sym} ${name}.</b> ${parts.join(' ')}`;
  }

  // material lost by you along a line (pieces only count when the line ends there)
  materialSwing(fen, pv) {
    const val = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
    const c = new Chess(fen);
    let bal = 0;
    for (const u of pv) {
      let mv;
      try { mv = c.move(mvArgs(u)); } catch { break; }
      if (mv.captured) bal += mv.color === this.me ? val[mv.captured] : -val[mv.captured];
      if (mv.promotion) bal += (mv.color === this.me ? 1 : -1) * (val[mv.promotion] - 1);
    }
    return Math.max(0, -bal);
  }

  // why the better move is better
  betterWhy(m, short = false) {
    if (!m.best) return '';
    const ex = explainMove(m.fen, m.best, true);
    const t = clean(ex.text);
    const line = m.pv ? pvSan(m.fen, m.pv, short ? 4 : 7) : '';
    if (short) return t ? esc(t) : '';
    return `${t ? esc(t) + ' ' : 'It keeps your pieces safe and improves your position. '}${line ? `<span class="muted">Engine line: ${esc(line)}</span>` : ''}`;
  }

  tryAgain(showBest = false) {
    const ply = this.fixPly;
    const m = this.g.marks[ply];
    this.tok = Symbol();
    this.board.setArrows([]);
    this.chess.undo();
    this.g.moves.length = ply;
    this.pruneEv();
    this.retryPly = ply;
    this.save();
    this.SND.move(true);
    if (showBest) {
      m.shown = true; this.save();
      this.note = { cls: 'hint', html: `<b>Better was ${esc(sanLabel(m.fen, m.best))}</b> (green arrow). ${this.betterWhy(m)}<br>Play it — or any move you like.` };
    } else {
      this.note = { cls: 'info', html: 'Your move was taken back. <b>Find a better one</b>: what does your opponent threaten? Is every piece of yours safe after your move? Look at checks, captures and threats.' };
    }
    this.userTurn();
    if (showBest) this.board.setArrows([{ from: m.best.slice(0, 2), to: m.best.slice(2, 4), color: 'g' }]);
  }

  keepMove() {
    this.note = { cls: 'info', html: 'You kept your move. Now defend as well as you can!' };
    this.board.setArrows([]);
    if (this.gameOver()) return;
    this.pcMove();
  }

  // ---- the computer's move at the chosen strength
  async pcMove(known = null) {
    this.state = 'pc';
    this.show();
    const tok = (this.tok = Symbol());
    const t0 = Date.now();
    const u = known || await this.pickMove(this.chess.fen());
    if (tok !== this.tok || this.dead) return;
    const wait = 450 - (Date.now() - t0);
    if (wait > 0) { await sleep(wait); if (tok !== this.tok || this.dead) return; }
    if (!u) { this.note = { cls: 'bad', html: 'The engine did not answer. Reload the page to continue.' }; return this.show(); }
    const mv = this.chess.move(mvArgs(u));
    this.g.moves.push(u); this.save();
    (mv.captured ? this.SND.capture : this.SND.move)(false);
    this.show({ from: mv.from, to: mv.to });
    this.next();
  }

  async pickMove(fen, movetime = null) {
    const elo = this.g.elo;
    if (!elo || elo >= 1400) {
      const r = await analyse(fen, { movetime: movetime || (elo ? 500 : 900), elo: elo ? Math.max(1320, Math.min(3190, Math.round(elo))) : undefined });
      return r && r.bestmove && r.bestmove !== '(none)' ? r.bestmove : null;
    }
    // below the engine's own minimum strength: shallow search + human-like slips
    const [depth, multipv, margin, slip] = botParams(elo);
    const c = new Chess(fen);
    const legal = c.moves({ verbose: true });
    if (Math.random() < slip) return uciOf(legal[Math.floor(Math.random() * legal.length)]);
    const r = await analyse(fen, { depth, multipv });
    if (!r || !r.lines.length) return r && r.bestmove && r.bestmove !== '(none)' ? r.bestmove : uciOf(legal[0]);
    const val = (l) => (l.score.mate != null ? (l.score.mate > 0 ? 10000 : -10000) : l.score.cp);
    const best = val(r.lines[0]);
    const ok = r.lines.filter((l) => l.pv[0] && (best - val(l) <= margin || (l.score.mate > 0)));
    const pickL = ok[Math.floor(Math.random() * ok.length)] || r.lines[0];
    return pickL.pv[0];
  }

  // ---- buttons
  hint() {
    if (this.state !== 'user' || !this.pre) return;
    const pre = this.pre;
    this.note = { cls: 'hint', html: '💡 Thinking…' }; this.renderPanel();
    pre.promise.then((r) => {
      if (this.pre !== pre || this.state !== 'user' || !r || !r.bestmove || r.bestmove === '(none)') return;
      this.g.hints++; this.save();
      const b = r.bestmove;
      this.board.setArrows([{ from: b.slice(0, 2), to: b.slice(2, 4), color: 'g' }]);
      this.note = { cls: 'hint', html: `💡 The engine suggests <b>${esc(sanLabel(pre.fen, b))}</b>. ${esc(clean(explainMove(pre.fen, b, true).text))}` };
      this.renderPanel();
    });
  }

  takeback() {
    if (this.state === 'over' || !this.g.moves.length) return;
    this.tok = Symbol(); stopEngine();
    // back to your previous turn (your move + the computer's reply)
    do { this.chess.undo(); this.g.moves.pop(); } while (this.g.moves.length && this.chess.turn() !== this.me);
    if (this.chess.turn() !== this.me) { // you are Black and took back to the start
      this.g.moves = []; this.chess = new Chess();
    }
    for (const k of Object.keys(this.g.marks)) if (+k >= this.g.moves.length) delete this.g.marks[k];
    this.pruneEv();
    this.g.takebacks++;
    this.save();
    this.SND.move(true);
    this.note = { cls: 'info', html: '↶ Move taken back.' };
    this.retryPly = null;
    this.board.setArrows([]);
    this.next();
  }

  resign() {
    if (this.state === 'over') return;
    if (!confirm('Resign this game?')) return;
    this.tok = Symbol(); stopEngine();
    this.finish('loss', 'resignation');
  }

  finish(res, reason, restored = false) {
    this.state = 'over';
    this.board.setMovable(null);
    const g = this.g;
    const sum = this.summary();
    if (!restored) {
      g.result = res; g.reason = reason; this.save();
      this.recordResult(res, reason, sum);
      if (res === 'win') this.SND.win(); else if (res === 'loss') this.SND.bad();
      this.note = null;
      this.showPop(res, reason, sum);
    }
    this.viewPly = null;
    this.show();
    this.startReport();
  }

  // the full game report (analyses what the game did not)
  startReport() {
    if (this.rep) return;
    const opp = this.oppName();
    const st = S.get(), you = this.g.myPrior != null ? this.g.myPrior : st.grating != null ? st.grating : st.rating;
    const them = this.me === 'w' ? 'b' : 'w';
    this.rep = new Report({ moves: this.g.moves, ev: this.g.ev, names: { w: this.me === 'w' ? 'You' : opp, b: this.me === 'b' ? 'You' : opp }, sides: [this.me],
      priors: { [this.me]: Math.round(you), [them]: Math.round(this.g.elo || MAX_ELO) },
      result: () => (this.g.result === 'win' ? this.me : this.g.result === 'loss' ? them : this.g.result === 'draw' ? 'd' : null),
      onUpdate: () => {
        this.save();
        if (this.rep.done) { this.afterReport(); this.storeAcc(); }
        if (this.state === 'over' && !this.dead) { this.renderPanel(); if (this.viewPly == null) this.showBadges(); } },
      isDead: () => this.dead });
    this.rep.run();
  }

  afterReport() {}
  // the game list keeps the report's accuracy once it is ready
  storeAcc() {
    const sum = this.summary(), t = this.g.recT, st = S.get();
    if (!t) return;
    for (const list of [st.coachGames, st.spar && st.spar.games]) {
      const rec = (list || []).find((x) => x.t === t);
      if (rec) { rec.acc = sum.acc; rec.n = sum.n; S.save(); }
    }
  }

  recordResult(res, reason, sum) {
    const g = this.g, st = S.get();
    st.coachGames = st.coachGames || [];
    // a game counts for your game rating once you have made a few moves
    const rated = g.moves.length >= 6 || res !== 'loss';
    g.myPrior = Math.round(st.grating != null ? st.grating : st.rating); // your rating before this game, for the report's estimate
    const d = rated ? S.rateGame(g.elo || MAX_ELO, res === 'win' ? 1 : res === 'draw' ? 0.5 : 0) : 0;
    g.rdiff = d; g.recT = Date.now(); this.save();
    st.coachGames.push({ t: g.recT, elo: g.elo, color: g.color, res, reason, acc: sum.acc, n: sum.n, moves: g.moves.length, r: st.grating, d, rated });
    if (st.coachGames.length > 200) st.coachGames.splice(0, st.coachGames.length - 200);
    S.save();
  }

  summary() {
    const n = { best: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0 };
    const accs = [];
    for (const m of Object.values(this.g.marks)) {
      const cls = m.first || m.cls;
      n[cls]++;
      accs.push(moveAcc(m.firstDrop != null ? m.firstDrop : m.drop));
    }
    // once the full report is in, its accuracy (every move analysed, book moves left out) is the one we show
    const r = this.rep && this.rep.done ? this.rep.summary().acc[this.me] : null;
    return { n, acc: r != null ? Math.round(r) : accs.length ? Math.round(combineAcc(accs)) : 100 };
  }

  showPop(res, reason, sum) {
    const icon = res === 'win' ? '✓' : res === 'loss' ? '✗' : '½';
    const title = res === 'win' ? 'You won!' : res === 'loss' ? 'You lost' : 'Draw';
    this.popEl.innerHTML = `<div class="pop-card">
      <div class="pop-icon ${res === 'win' ? '' : 'meh'}">${icon}</div>
      <div class="pop-title">${title}</div>
      <div class="pop-sub">by ${esc(reason)} · accuracy <b>${sum.acc}%</b>${this.g.rdiff ? `<br>game rating ${S.get().grating} <b class="${this.g.rdiff > 0 ? 'up' : 'down'}">${this.g.rdiff > 0 ? '+' : ''}${this.g.rdiff}</b>` : ''}<br>${sum.n.blunder} blunders · ${sum.n.mistake} mistakes · ${sum.n.inaccuracy} inaccuracies</div>
      <button class="btn primary block" data-a="again">Play again</button>
      <button class="btn block" data-a="review">Review my game</button></div>`;
    this.popEl.classList.remove('hidden');
  }

  // ---- review: tap a move to see the position; flagged moves show your move (red) and the better one (green)
  showPly(i) {
    this.viewPly = i;
    const c = new Chess();
    for (let k = 0; k < i; k++) c.move(mvArgs(this.g.moves[k]));
    const m = this.g.marks[i];
    if (m && RANK[m.cls] >= 1 && m.best) {
      // position before the flagged move
      const last = c.history({ verbose: true }).slice(-1)[0];
      this.board.setPosition(c.board(), { lastMove: last ? [last.from, last.to] : null, check: kingInCheck(c) });
      this.board.setArrows([{ from: m.u.slice(0, 2), to: m.u.slice(2, 4), color: 'r' }, { from: m.best.slice(0, 2), to: m.best.slice(2, 4), color: 'g' }]);
    } else {
      const mv = c.move(mvArgs(this.g.moves[i]));
      this.board.setPosition(c.board(), { lastMove: [mv.from, mv.to], check: kingInCheck(c) });
      this.board.setArrows([]);
      this.board.setBadges(S.get().settings.badges ? lastBadges(new Chess().fen(), this.g.moves, this.g.ev, i) : []);
    }
    this.updateBar(i + 1);
    this.renderMoves();
    this.renderPanel();
  }

  onClick(e) {
    if (e.target === this.popEl) return this.popEl.classList.add('hidden');
    if (this.peekPly != null && e.target.closest('.cb')) return this.show(); // tap the board: back to the game
    const mvEl = e.target.closest('[data-ply]');
    if (mvEl && this.state === 'over') { this.popEl.classList.add('hidden'); return this.showPly(+mvEl.dataset.ply); }
    if (mvEl) return this.peek(+mvEl.dataset.ply);
    const a = e.target.closest('[data-a]');
    if (!a) return;
    const act = a.dataset.a;
    if (act === 'hint') this.hint();
    if (act === 'takeback') this.takeback();
    if (act === 'resign') this.resign();
    if (act === 'retry' && this.state === 'fix') this.tryAgain(false);
    if (act === 'better' && this.state === 'fix') this.tryAgain(true);
    if (act === 'keep' && this.state === 'fix') this.keepMove();
    if (act === 'review') { this.popEl.classList.add('hidden'); const k = Object.keys(this.g.marks).find((x) => RANK[this.g.marks[x].first || this.g.marks[x].cls] >= 1); if (k != null) this.showPly(+k); }
    if (act === 'again') { this.newGame(); dispatchEvent(new HashChangeEvent('hashchange')); }
    this.onAction(act, a);
    if (act === 'pgn') this.copyPgn(a);
    if (act === 'live') { this.viewPly = null; this.show(); }
  }

  onAction() {}
  newGame() {
    const cs = S.get().settings.coach || {};
    const color = cs.color === 'r' ? (Math.random() < 0.5 ? 'w' : 'b') : (cs.color || this.g.color);
    saveGame({ id: Date.now(), color, elo: this.g.elo, strict: this.g.strict, moves: [], marks: {}, takebacks: 0, hints: 0, result: null, t0: Date.now() });
  }

  copyPgn(btn) {
    const c = new Chess();
    for (const u of this.g.moves) c.move(mvArgs(u));
    c.header('White', this.me === 'w' ? 'Me' : `Computer ${levelLabel(this.g.elo)}`, 'Black', this.me === 'b' ? 'Me' : `Computer ${levelLabel(this.g.elo)}`,
      'Result', this.g.result === 'draw' ? '1/2-1/2' : (this.g.result === 'win') === (this.me === 'w') ? '1-0' : '0-1');
    const pgn = c.pgn();
    (navigator.clipboard ? navigator.clipboard.writeText(pgn) : Promise.reject()).then(() => { btn.textContent = '✓ Copied'; }, () => prompt('Copy the PGN:', pgn));
  }

  // ---- during the game: step back through the moves already played (◀ ▶ or the move list); the game goes on underneath
  peek(i) {
    const n = this.g.moves.length;
    if (i == null || i >= n - 1 || this.state === 'over') { if (this.peekPly != null) this.show(); return; }
    if (this.peekPly == null) this.peekArrows = this.board.arrows || [];
    this.peekPly = Math.max(-1, i);
    const c = new Chess(); let mv = null;
    for (let k = 0; k <= this.peekPly; k++) mv = c.move(mvArgs(this.g.moves[k]));
    this.board.setPosition(c.board(), { lastMove: mv ? [mv.from, mv.to] : null, check: kingInCheck(c) });
    this.board.setArrows([]); this.board.setMovable(null);
    this.board.setBadges(S.get().settings.badges && mv ? lastBadges(new Chess().fen(), this.g.moves, this.g.ev, this.peekPly) : []);
    this.el.dataset.peek = `${this.peekPly + 1}/${n}`;
    this.updateBar(this.peekPly + 1);
    this.renderMoves();
  }

  key(e) {
    if (this.state !== 'over') {
      const n = this.g.moves.length, cur = this.peekPly != null ? this.peekPly : n - 1;
      if (e.key === 'ArrowLeft' && cur >= 0) this.peek(cur - 1);
      if (e.key === 'ArrowRight' && this.peekPly != null) this.peek(cur + 1);
      if (e.key === 'End' && this.peekPly != null) this.show();
      return;
    }
    const n = this.g.moves.length;
    const cur = this.viewPly == null ? n : this.viewPly;
    if (e.key === 'ArrowLeft' && cur > 0) this.showPly(cur - 1);
    if (e.key === 'ArrowRight' && cur < n - 1) this.showPly(cur + 1);
    if (e.key === 'End' && n) this.showPly(n - 1);
    if (e.key === 'Escape') this.popEl.classList.add('hidden');
  }

  // ---- rendering
  show(lastMove) {
    if (this.peekPly != null) { this.peekPly = null; delete this.el.dataset.peek; this.board.setArrows(this.peekArrows || []); }
    const c = this.chess;
    const last = c.history({ verbose: true }).slice(-1)[0];
    const lm = lastMove || (last ? { from: last.from, to: last.to } : null);
    this.board.setPosition(c.board(), { lastMove: lm ? [lm.from, lm.to] : null, check: kingInCheck(c), animate: lastMove });
    if (this.state !== 'fix') this.board.setArrows(this.state === 'user' ? this.board.arrows : []);
    this.showBadges(); this.updateBar();
    this.board.setMovable(this.state === 'user' ? this.me : null, dests(c));
    const turn = c.turn();
    $('.turn-dot', this.el).className = 'turn-dot ' + turn;
    const who = `You play ${this.me === 'w' ? 'White' : 'Black'} · vs computer ${levelLabel(this.g.elo)}`;
    $('.goal-text', this.el).textContent = this.goalText(who);
    const S_ = this.statusInfo();
    if (this.state === 'over') S_[1] = this.g.result === 'win' ? '✓' : this.g.result === 'loss' ? '✗' : '½';
    const ss = $('.side-status', this.el);
    ss.className = 'side-status ' + S_[0];
    ss.innerHTML = `<div class="ss-icon">${S_[1]}</div><div class="ss-text">${esc(S_[2])}</div>`;
    $('.side-btns', this.el).innerHTML = this.buttonsHTML();
    this.renderMoves();
    this.renderPanel();
  }

  goalText(who) { return this.state === 'over' ? `Game over · ${who}` : this.state === 'fix' ? this.fixLine() : who; }

  statusInfo() {
    const m = this.g.marks[this.fixPly];
    return {
      user: ['', '?', 'Your move'],
      check: ['', '…', 'Coach is checking'],
      pc: ['', '…', 'Computer is thinking'],
      fix: m ? (m.cls === 'inaccuracy' ? ['hint', '?!', 'Inaccuracy'] : ['bad', m.cls === 'blunder' ? '??' : '?', m.cls === 'blunder' ? 'Blunder' : 'Mistake']) : ['bad', '?', 'Mistake'],
      over: ['', this.g.result === 'win' ? '1–0' : this.g.result === 'loss' ? '0–1' : '½', this.g.result === 'win' ? 'You won' : this.g.result === 'loss' ? 'You lost' : 'Draw'],
    }[this.state] || ['', '', ''];
  }

  buttonsHTML() {
    let b = '';
    if (this.state === 'fix') {
      b = '<button class="btn primary" data-a="retry">↺ Try again</button><button class="btn" data-a="better">👁 Better move</button><button class="btn ghost" data-a="keep">▶ Keep it</button>';
    } else if (this.state === 'over') {
      b = '<button class="btn primary" data-a="again">Play again</button><a class="btn" href="#/coach">⚙ New game</a>';
    } else {
      b = `<button class="btn" data-a="hint" ${this.state === 'user' ? '' : 'disabled'}>💡 Hint</button>
        <button class="btn" data-a="takeback" ${this.g.moves.length && this.state !== 'check' ? '' : 'disabled'}>↶ Takeback</button>
        <button class="btn ghost" data-a="resign">🏳 Resign</button>`;
    }
    return b;
  }

  renderMoves() {
    const el = $('.moves', this.el);
    const c = new Chess();
    // move-quality symbols only when "Move badges" is on in Settings
    const q = S.get().settings.badges ? classifyAll(new Chess().fen(), this.g.moves, this.g.ev) : null;
    el.innerHTML = this.g.moves.map((u, i) => {
      const num = c.moveNumber(), w = c.turn() === 'w';
      const mv = c.move(mvArgs(u));
      const mine = mv.color === this.me;
      const mk = this.g.marks[i];
      let tag = '';
      const k = q && q[i];
      if (k && (mine || k.cls !== 'good')) tag = badgeHTML(k.cls, true);
      if (q && mine && mk && mk.retried) tag = `<i class="ok" title="corrected after the coach stopped you">↺</i>` + tag;
      return `<div class="mv ${mine ? 'me' : 'opp'} ${(this.viewPly ?? this.peekPly) === i ? 'cur' : ''}" data-ply="${i}">${esc(`${num}${w ? '.' : '…'} ${mv.san}`)}${tag}</div>`;
    }).join('');
    if (this.viewPly == null && this.peekPly == null) el.scrollTop = el.scrollHeight;
  }

  renderPanel() {
    const panel = $('.panel', this.el);
    const g = this.g;
    let h = '';
    if (this.state === 'over') {
      const sum = this.summary();
      const res = g.result === 'win' ? 'You won' : g.result === 'loss' ? 'You lost' : 'Draw';
      h += `<div class="msg ${g.result === 'win' ? 'good' : g.result === 'loss' ? 'bad' : 'info'}"><b>${res}</b> by ${esc(g.reason || '')} · accuracy <b>${sum.acc}%</b>${g.rdiff ? ` · game rating ${S.get().grating} (${g.rdiff > 0 ? '+' : ''}${g.rdiff})` : ''}</div>
        ${this.rep ? this.rep.html() : ''}
        <div class="kv small"><span>★ best <b>${sum.n.best}</b></span><span>✓ good <b>${sum.n.good}</b></span><span>?! <b>${sum.n.inaccuracy}</b></span><span>? <b>${sum.n.mistake}</b></span><span>?? <b>${sum.n.blunder}</b></span><span>takebacks <b>${g.takebacks}</b></span><span>hints <b>${g.hints}</b></span></div>`;
      const vm = this.viewPly != null ? g.marks[this.viewPly] : null;
      if (vm && RANK[vm.cls] >= 1 && vm.best) {
        h += `<div class="msg hint">${this.explain(vm)}<br><b>Better: ${esc(sanLabel(vm.fen, vm.best))}</b> (green). ${this.betterWhy(vm)}</div>`;
      }
      const flagged = Object.entries(g.marks).filter(([, m]) => RANK[m.first || m.cls] >= 1);
      h += '<h3>Your mistakes in this game</h3>';
      h += flagged.length ? `<div class="steps">${flagged.map(([k, m]) => {
        const cls = m.first || m.cls;
        const [, , sym] = CLS.find(([x]) => x === cls);
        return `<div class="step mine ${+k === this.viewPly ? 'cur' : ''}" data-ply="${k}"><div class="san">${esc(sanLabel(m.fen, m.u))} ${sym}${m.retried ? ' → corrected' : ''}</div>
          <div class="why">Better: ${esc(sanLabel(m.fen, m.best))}. ${esc(clean(explainMove(m.fen, m.best, true).text))}</div></div>`;
      }).join('')}</div><p class="small muted">Tap a move to see it on the board: red = your move, green = the better one. ← → keys also work.</p>` : '<p>No mistakes — excellent game! 🎉</p>';
      h += `<div class="row gap wrap"><button class="btn primary" data-a="again">Play again</button><a class="btn" href="#/coach">⚙ Change level / colour</a>
        <button class="btn" data-a="pgn">📋 Copy PGN</button>${this.viewPly != null ? '<button class="btn ghost" data-a="live">Final position</button>' : ''}</div>`;
      panel.innerHTML = h;
      return;
    }
    if (this.note) h += `<div class="msg ${this.note.cls}">${this.note.html}</div>`;
    else if (this.state === 'user') h += `<div class="msg info">${g.moves.length < 2 ? 'Your move. The coach stays quiet while you play well and steps in when a move is a real mistake.' : 'Your move.'}</div>`;
    else if (this.state === 'check') h += '<div class="msg info">The coach is checking your move…</div>';
    else if (this.state === 'pc') h += '<div class="msg info">The computer is thinking…</div>';
    if (this.state === 'fix') {
      h += `<div class="row gap wrap"><button class="btn primary" data-a="retry">↺ Try again</button><button class="btn" data-a="better">👁 Show the better move</button><button class="btn ghost" data-a="keep">▶ Keep my move</button></div>`;
    }
    h += `<details class="coach" ${S.get().settings.coachTipsClosed ? '' : 'open'}><summary>Before every move (blunder check)</summary>
      <ol class="cct"><li><b>What does my opponent want?</b> What does their last move attack or threaten?</li>
      <li><b>Checks, captures, threats</b> — for you first, then for them.</li>
      <li><b>Is everything safe?</b> After your move, can any of your pieces be taken for free?</li>
      <li>Then improve your worst piece: develop, castle, take the centre, connect your rooks.</li></ol></details>`;
    const sum = this.summary();
    h += `<div class="small muted">Game: ${STRICT[g.strict][0]} coach · ${sum.n.blunder} ?? · ${sum.n.mistake} ? · ${sum.n.inaccuracy} ?! · takebacks ${g.takebacks} · hints ${g.hints}</div>
      <div class="row gap wrap"><a class="btn ghost" href="#/coach">⚙ New game / change level</a></div>`;
    panel.innerHTML = h;
  }
}

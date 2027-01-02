// Two players, one device: an over-the-board game on the iPad (or phone / computer).
// - Live score: the engine evaluates every position (eval bar + "+1.3" for each player), plus material.
// - 💡 Suggestions on request, per player (unlimited / a few / none): first a clue (which piece), tap again for the move.
// - Help per player, so a beginner can play a strong player: 🌱 Learner gets threat arrows, a blunder guard
//   (take back a move that loses material) and a tip after each move; 🙂 Casual sees move marks; 🏆 Strong plays clean.
// - Handicaps: piece odds and time odds, optional chess clock.
// - Board views: face to face (iPad flat between you, Black's side upside down), turn each move, fixed.
// - After the game: who was better when, accuracy and key moments for each player, rematch with colours swapped.
// Games here never change your ratings.
import { Chess } from '../vendor/chess.js';
import { Board } from './board.js';
import * as S from './store.js';
import { explainMove, NAME } from './explain.js';
import { analyse, stopEngine, startEngine, engineAvailable, scoreFor } from './engine.js';
import { winPct, moveAcc, CLS, RANK, esc, shortDate, dests, kingInCheck, uciOf, mvArgs, sanLabel, pvSan, clean } from './coach.js';
import { playTabs, threatsAgainst, openingOf } from './sparring.js';
import { Report, bindReport, evOf, putEv, paintBar, lastBadges, classifyAll, badgeHTML, loadBook, greatMoves, kindLabel, GREAT_WHY } from './report.js';

const KEY = 'chesspuzzles.duo';
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const $ = (sel, el = document) => el.querySelector(sel);
const OPP = (c) => (c === 'w' ? 'b' : 'w');
const V = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const GLYPH = { w: { k: '♔', q: '♕', r: '♖', b: '♗', n: '♘', p: '♙' }, b: { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' } };
const turnAt = (ply) => (ply % 2 === 0 ? 'w' : 'b'); // every game starts with White to move (odds included)

export const HELP = {
  learner: ['🌱', 'Learner', 'Unlimited suggestions · red arrows for what the opponent threatens · ⚠ blunder guard: right after a move that loses material you can take it back · a short tip after each move.', -1],
  casual: ['🙂', 'Casual', 'A few suggestions · your moves get marks (★ ✓ ?! ? ??) and a short note as you play.', 3],
  strong: ['🏆', 'Strong', 'No help — just the suggestions you allow yourself.', 1],
};
const SUGS = [[-1, '∞'], [5, '5'], [3, '3'], [1, '1'], [0, '0']];
const VIEWS = {
  facing: ['🔄 Face to face', 'iPad flat on the table between you: Black\'s pieces and Black\'s panel are upside down, so each of you reads them from your own side.'],
  turn: ['↻ Turn each move', 'The board turns so the player to move is always at the bottom (pass the device).'],
  fixed: ['⬜ Fixed', 'White at the bottom, nothing turns.'],
};
const CLOCKS = [['0', 'No clock'], ['3+2', '3+2'], ['5+3', '5+3'], ['10+5', '10+5'], ['15+10', '15+10'], ['30+0', '30 min']];
const ODDS = [['', 'None'], ['n', '♘ Knight'], ['r', '♖ Rook'], ['q', '♕ Queen']];

const DEF = () => ({
  w: { name: 'Player 1', help: 'casual', sug: 3 },
  b: { name: 'Player 2', help: 'casual', sug: 3 },
  view: 'facing', score: 'live', clock: '0', todds: '', odds: '', oddsBy: 'w',
});
function cfgGet() {
  const st = S.get();
  const d = DEF(), c = st.settings.duo || {};
  return { ...d, ...c, w: { ...d.w, ...(c.w || {}) }, b: { ...d.b, ...(c.b || {}) } };
}
function cfgSave(cfg) { S.get().settings.duo = cfg; S.save(); }
const history = () => { const st = S.get(); if (!Array.isArray(st.duoGames)) st.duoGames = []; return st.duoGames; };

export function loadDuo() { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; } }
function saveDuo(g) { try { localStorage.setItem(KEY, JSON.stringify(g)); } catch { /* full */ } }

// starting position with piece odds: the side `by` plays without that piece
export function oddsFen(p, by) {
  if (!p) return START;
  const rows = START.split(' ')[0].split('/');
  const idx = by === 'w' ? 7 : 0;
  const file = p === 'q' ? 3 : p === 'n' ? 1 : 0;
  const r = rows[idx].split('');
  r[file] = '1';
  rows[idx] = r.join('');
  const cast = p === 'r' ? 'KQkq'.replace(by === 'w' ? 'Q' : 'q', '') : 'KQkq';
  return `${rows.join('/')} w ${cast} - 0 1`;
}

function newGame(cfg) {
  const [m, inc] = cfg.clock === '0' ? [0, 0] : cfg.clock.split('+').map(Number);
  const ms = m * 60000;
  const pl = (c) => ({ name: (cfg[c].name || '').trim() || (c === 'w' ? 'White' : 'Black'), help: cfg[c].help, sug: +cfg[c].sug, used: 0, guard: 0 });
  saveDuo({
    id: Date.now(), t0: Date.now(), fen0: oddsFen(cfg.odds, cfg.oddsBy), odds: cfg.odds ? { p: cfg.odds, by: cfg.oddsBy } : null,
    p: { w: pl('w'), b: pl('b') }, view: cfg.view, score: cfg.score,
    clock: m ? { w: ms * (cfg.todds === 'w' ? 0.5 : 1), b: ms * (cfg.todds === 'b' ? 0.5 : 1), inc: inc * 1000, run: null, since: 0, paused: null, started: false, label: cfg.clock } : null,
    moves: [], ev: {}, takebacks: 0, result: null, reason: null, opening: null,
  });
}

// "Anna 3 · Marco 2 · draws 1" between two names
function headToHead(a, b) {
  const A = a.trim().toLowerCase(), B = b.trim().toLowerCase();
  if (!A || !B || A === B) return null;
  let wa = 0, wb = 0, d = 0;
  for (const g of history()) {
    const W = (g.w || '').toLowerCase(), Bl = (g.b || '').toLowerCase();
    if (!((W === A && Bl === B) || (W === B && Bl === A))) continue;
    if (g.res === 'd') d++;
    else if ((g.res === 'w' ? W : Bl) === A) wa++; else wb++;
  }
  return wa + wb + d ? `${esc(a)} <b>${wa}</b> · ${esc(b)} <b>${wb}</b>${d ? ` · draws <b>${d}</b>` : ''}` : null;
}

// ---------------------------------------------------------------- setup page (#/duo)
export function viewDuoSetup(app) {
  if (!engineAvailable()) { app.innerHTML = `${playTabs('duo')}<div class="card"><h2>👥 Two players</h2><p>This browser can't run the chess engine, which the live score needs.</p></div>`; return; }
  startEngine();
  const cfg = cfgGet();
  const saved = loadDuo();
  const ongoing = saved && !saved.result && saved.moves.length > 0;
  const seg = (k, opts, cur, c = '') => `<div class="seg" data-k="${k}" ${c ? `data-c="${c}"` : ''}>${opts.map(([v, t, sub]) =>
    `<button type="button" class="${String(v) === String(cur) ? 'on' : ''}" data-v="${v}">${t}${sub ? `<small>${sub}</small>` : ''}</button>`).join('')}</div>`;
  const player = (c) => `<div class="card duo-pl">
      <h3 style="margin-top:0">${c === 'w' ? '♔ White' : '♚ Black'}</h3>
      <input class="inp" data-c="${c}" maxlength="18" value="${esc(cfg[c].name)}" placeholder="Name" aria-label="${c === 'w' ? 'White' : 'Black'} player name">
      <div class="small muted" style="margin:8px 0 4px">Help</div>
      ${seg('help', Object.entries(HELP).map(([k, [ic, t]]) => [k, `${ic} ${t}`]), cfg[c].help, c)}
      <p class="small muted help-desc">${esc(HELP[cfg[c].help][2])}</p>
      <div class="small muted" style="margin:4px 0">💡 Suggestions per game</div>
      ${seg('sug', SUGS, cfg[c].sug, c)}
    </div>`;
  // everything lives in a wrapper of its own, so its listeners go away with the page
  app.innerHTML = '<div class="duo-setup"></div>';
  const root = app.firstElementChild;
  const render = () => {
    const h2h = headToHead(cfg.w.name, cfg.b.name);
    const games = history().slice(-8).reverse();
    root.innerHTML = `
      ${playTabs('duo')}
      <div class="card"><h2>👥 Two players, one iPad</h2>
        <p>Play a friend over the board. The computer only watches: a <b>live score</b> shows who's better (and by how much), and each player can ask for a <b>💡 suggestion</b> when not sure. Give the less experienced player more help — or a handicap — and it's a fair fight.</p>
        <p class="small muted">Games here don't change your ratings.</p></div>
      ${ongoing ? `<div class="card"><div class="row between wrap gap"><div><b>Game in progress</b> · ${esc(saved.p.w.name)} vs ${esc(saved.p.b.name)} · move ${Math.ceil(saved.moves.length / 2)}</div>
        <a class="btn primary" href="#/duo/play">▶ Continue game</a></div></div>` : ''}
      <div class="grid2">${player('w')}${player('b')}</div>
      <div class="row gap wrap" style="margin:-4px 0 12px"><button class="btn" id="swap">⇄ Swap colours</button><button class="btn" id="rnd">🎲 Random colours</button>
        ${h2h ? `<span class="small" style="align-self:center">Head to head: ${h2h}</span>` : ''}</div>
      <div class="card">
        <h3 style="margin-top:0">Board view</h3>${seg('view', Object.entries(VIEWS).map(([k, [t]]) => [k, t]), cfg.view)}
        <p class="small muted" id="view-desc">${esc(VIEWS[cfg.view][1])}</p>
        <h3>Live score</h3>${seg('score', [['live', '📈 Show live'], ['end', '🙈 Hide until the end']], cfg.score)}
        <p class="small muted">The score is in pawns: +1 ≈ one pawn up, +3 ≈ a piece up. Hidden, it's a real game — you see the analysis afterwards.</p>
        <h3>Clock</h3>${seg('clock', CLOCKS, cfg.clock)}
        <div id="todds" class="${cfg.clock === '0' ? 'hidden' : ''}"><div class="small muted" style="margin:8px 0 4px">Time handicap</div>
          ${seg('todds', [['', 'Same time'], ['w', 'White gets half'], ['b', 'Black gets half']], cfg.todds)}</div>
        <h3>Piece handicap</h3>${seg('odds', ODDS, cfg.odds)}
        <div id="oddsby" class="${cfg.odds ? '' : 'hidden'}"><div class="small muted" style="margin:8px 0 4px">Who plays without it (the stronger player)</div>
          ${seg('oddsBy', [['w', `♔ ${esc(cfg.w.name)}`], ['b', `♚ ${esc(cfg.b.name)}`]], cfg.oddsBy)}</div>
        <p class="small muted">Rough guide: 400 rating points ≈ a knight, 600 ≈ a rook, 900+ ≈ the queen. Half the time is about 150 points.</p>
        <button class="btn primary big-btn" id="go">${ongoing ? 'Start a new game (the current one is dropped)' : '▶ Start the game'}</button>
      </div>
      ${games.length ? `<div class="card"><h3>Recent games</h3><div class="tbl-wrap"><table class="tbl"><tr><th>Date</th><th>♔ White</th><th>♚ Black</th><th>Result</th><th>Accuracy</th></tr>
        ${games.map((g) => `<tr><td class="nw">${shortDate(g.t)}</td><td>${esc(g.w)}</td><td>${esc(g.b)}</td>
          <td>${g.res === 'w' ? '1–0' : g.res === 'b' ? '0–1' : '½–½'} <span class="small muted">${esc(g.reason || '')}</span></td>
          <td>${g.acc ? `${g.acc.w}% / ${g.acc.b}%` : '—'}</td></tr>`).join('')}</table></div></div>` : ''}`;
  };
  render();
  root.addEventListener('input', (e) => {
    const i = e.target.closest('.inp');
    if (!i) return;
    cfg[i.dataset.c].name = i.value; cfgSave(cfg);
    const ob = root.querySelector(`.seg[data-k="oddsBy"] button[data-v="${i.dataset.c}"]`);
    if (ob) ob.textContent = `${i.dataset.c === 'w' ? '♔' : '♚'} ${i.value}`;
  });
  root.addEventListener('click', (e) => {
    if (e.target.id === 'swap' || e.target.id === 'rnd') {
      if (e.target.id === 'swap' || Math.random() < 0.5) { const w = cfg.w; cfg.w = cfg.b; cfg.b = w; cfg.oddsBy = OPP(cfg.oddsBy); cfg.todds = cfg.todds ? OPP(cfg.todds) : ''; }
      cfgSave(cfg); return render();
    }
    if (e.target.id === 'go') {
      cfgSave(cfg); newGame(cfg); location.hash = '#/duo/play'; return;
    }
    const b = e.target.closest('.seg button');
    if (!b) return;
    const s = b.parentElement, k = s.dataset.k, c = s.dataset.c, v = b.dataset.v;
    s.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    if (c) {
      if (k === 'help') {
        cfg[c].help = v; cfg[c].sug = HELP[v][3];
        s.parentElement.querySelector('.help-desc').textContent = HELP[v][2];
        s.parentElement.querySelectorAll('.seg[data-k="sug"] button').forEach((x) => x.classList.toggle('on', +x.dataset.v === cfg[c].sug));
      } else cfg[c].sug = +v;
    } else {
      cfg[k] = v;
      if (k === 'view') $('#view-desc').textContent = VIEWS[v][1];
      if (k === 'clock') $('#todds').classList.toggle('hidden', v === '0');
      if (k === 'odds') $('#oddsby').classList.toggle('hidden', !v);
    }
    cfgSave(cfg);
  });
}

// ---------------------------------------------------------------- the game (#/duo/play)
export class DuoGame {
  constructor(el, { SND, applyBoardSettings }) {
    this.SND = SND; this.applyBoard = applyBoardSettings; this.el = el;
    this.g = loadDuo();
    if (!this.g) { location.hash = '#/duo'; return; }
    el.innerHTML = `
      <div class="duo">
        <div class="duo-main">
          <div class="pstrip" data-pos="top"></div>
          <div class="duo-row"><div class="evbar"><div class="evw"></div></div>
            <div class="board-wrap duo-bw"><div class="board"></div><div class="pop hidden"></div></div></div>
          <div class="pstrip" data-pos="bot"></div>
        </div>
        <div class="duo-side"><div class="goal-bar duo-tools"></div><div class="panel duo-panel"></div></div>
      </div>`;
    this.root = $('.duo', el);
    this.board = new Board($('.board', el), { onMove: (f, t, p) => this.onMove(f, t, p) });
    this.popEl = $('.pop', el);
    this.applyBoard(this.board);
    this.chess = new Chess(this.g.fen0);
    for (const u of this.g.moves) this.chess.move(mvArgs(u));
    this.msg = { w: null, b: null };
    this.sug = null;
    this.viewPly = null;
    this.peekPly = null; // a move looked at during the game (◀ ▶)
    this.state = this.g.result ? 'over' : 'play';
    const clk = this.g.clock;
    if (clk && clk.run) { clk.paused = clk.run; clk.run = null; this.save(); } // the app was closed: wait for ▶
    el.addEventListener('click', (e) => this.onClick(e));
    startEngine();
    bindReport(el, (i) => { if (this.state === 'over') { this.popEl.classList.add('hidden'); this.showPly(i); } });
    loadBook().then(() => { if (!this.dead && this.viewPly == null) this.show(); });
    this.applyView();
    this.show();
    if (this.state === 'over') this.startReport();
    else this.live();
    if (this.g.moves.length && !this.g.odds) this.findOpening();
    if (clk) this.timer = setInterval(() => this.tick(), 200);
  }

  destroy() { this.dead = true; this.atok = Symbol(); clearInterval(this.timer); clearTimeout(this.flipT); stopEngine(); if (this.state !== 'over') this.pauseClock(true); }
  save() { saveDuo(this.g); }
  applySettings() { this.applyBoard(this.board); this.renderMoves(); if (this.viewPly == null) this.show(); else this.showPly(this.viewPly); }
  name(c) { return this.g.p[c].name; }
  help(c) { return this.g.p[c].help; }
  live_() { return this.g.score === 'live' || this.state === 'over'; }

  // ---------------------------------------------------------------- board view
  bottom() {
    if (this.g.view !== 'turn') return 'w';
    if (this.state === 'over') return this.board.orientation || 'w';
    return this.chess.turn();
  }
  applyView() {
    this.root.className = `duo view-${this.g.view}${this.live_() ? '' : ' noscore'}`;
    this.board.rotColor = this.g.view === 'facing' ? 'b' : null;
    this.board.setOrientation(this.bottom());
    this.board.render();
  }

  // ---------------------------------------------------------------- engine: live score + gaps
  setEv(ply, lines) { return putEv(this.g.ev, ply, evOf(ply, lines)); }

  live() {
    if (this.dead || this.state === 'over') return;
    const ply = this.g.moves.length, fen = this.chess.fen();
    const tok = (this.atok = Symbol());
    let last = 0;
    this.livePromise = analyse(fen, {
      depth: 18, movetime: 2500, multipv: 2,
      onInfo: (lines) => {
        if (tok !== this.atok || this.dead) return;
        if (!lines[0] || !this.setEv(ply, lines)) return;
        if (this.state === 'check' && lines[0].depth >= 10) return this.guardDecide(ply, false);
        const now = Date.now();
        if (now - last > 150) { last = now; this.renderScore(); }
      },
    }).then((r) => {
      if (tok !== this.atok || this.dead) return;
      if (r && r.lines[0]) this.setEv(ply, r.lines);
      this.save();
      if (this.state === 'check') this.guardDecide(ply, true);
      this.feedback(ply - 1);
      this.show();
      this.fillGaps();
    });
  }

  // positions the live analysis skipped (fast moves) or after the game: analyse them when the engine is free
  fillGaps() {
    if (this.dead || this.state === 'check' || this.state === 'guard' || this.state === 'over') return;
    const n = this.g.moves.length;
    let i = -1;
    for (let k = this.state === 'over' ? n : n - 1; k >= 0; k--) if (!this.g.ev[k] || this.g.ev[k].d < 10) { i = k; break; }
    if (i < 0) { if (this.state === 'over') this.analysed(); return; }
    const c = new Chess(this.g.fen0);
    for (let k = 0; k < i; k++) c.move(mvArgs(this.g.moves[k]));
    const tok = (this.atok = Symbol());
    analyse(c.fen(), { depth: 12, movetime: 700, multipv: 2 }).then((r) => {
      if (tok !== this.atok || this.dead) return;
      if (r && r.lines[0]) this.setEv(i, r.lines);
      else if (!r || !r.lines.length) this.g.ev[i] = { s: 0, m: null, best: null, pv: [], d: 99 }; // engine gave nothing
      this.save();
      if (this.state === 'over') this.renderPanel(); else this.renderMoves();
      this.fillGaps();
    });
  }

  // the review is complete: store the accuracies
  analysed() {
    const rec = history().find((h) => h.id === this.g.id);
    const acc = this.rep.summary().acc;
    if (rec && !rec.acc && acc.w != null) { rec.acc = { w: Math.round(acc.w), b: Math.round(acc.b) }; S.save(); }
  }

  startReport() {
    if (this.rep) return;
    this.rep = new Report({ fen0: this.g.fen0, moves: this.g.moves, ev: this.g.ev, names: { w: this.name('w'), b: this.name('b') }, sides: ['w', 'b'],
      onUpdate: () => {
        if (this.dead) return;
        this.save();
        if (this.rep.done) this.analysed();
        this.renderPanel();
        if (this.viewPly == null) this.show();
      },
      isDead: () => this.dead });
    this.rep.run();
  }

  // quality of the move played at ply i (needs the evaluations before and after it)
  mark(i) {
    const a = this.g.ev[i], b = this.g.ev[i + 1];
    if (!a || !b || a.best == null && a.d === 99) return null;
    const mover = turnAt(i), u = this.g.moves[i];
    const wp = (e) => winPct(mover === 'w' ? e.s : -e.s);
    const drop = Math.max(0, wp(a) - wp(b));
    let cls = u === a.best ? 'best' : 'good';
    if (cls !== 'best') for (const [k, t] of CLS) if (drop >= t) { cls = k; break; }
    return { cls, drop, best: a.best, u, w0: wp(a), w1: wp(b), mover };
  }

  // ---------------------------------------------------------------- moves
  onMove(from, to, promo) {
    if (this.peekPly != null) return this.show(); // looking at an earlier move: back to the game first
    if (this.state !== 'play' || this.paused()) return;
    const c = this.chess.turn();
    let mv;
    try { mv = this.chess.move({ from, to, promotion: promo || 'q' }); } catch { return; }
    const ply = this.g.moves.length;
    this.g.moves.push(uciOf(mv));
    for (const k of Object.keys(this.g.ev)) if (+k > ply) delete this.g.ev[k];
    this.clockMove(c);
    this.sug = null; this.board.setMarks({});
    this.msg[c] = null; this.msg[OPP(c)] = null;
    (mv.captured ? this.SND.capture : this.SND.move)(c === 'w');
    if (this.endCheck()) return;
    // 🌱 blunder guard: wait for the engine's verdict before the opponent moves
    if (this.help(c) === 'learner' && this.g.ev[ply]) {
      this.state = 'check'; this.checkPly = ply + 1;
      this.holdClock();
      clearTimeout(this.guardT);
      this.guardT = setTimeout(() => this.guardDecide(ply + 1, true), 4000);
      this.msg[c] = '<span class="muted">🛡 Checking your move…</span>';
    }
    this.save();
    this.show({ from: mv.from, to: mv.to });
    this.flipLater();
    this.live();
    if (ply < 30 && !this.g.odds) this.findOpening();
  }

  flipLater() {
    if (this.g.view !== 'turn') return;
    clearTimeout(this.flipT);
    this.flipT = setTimeout(() => { if (this.dead || this.state === 'over') return; this.applyView(); this.show(); }, 450);
  }

  findOpening() {
    openingOf(this.g.moves).then((n) => { if (this.dead || !n || n === this.g.opening) return; this.g.opening = n; this.save(); this.renderPanel(); });
  }

  endCheck() {
    const c = this.chess;
    if (!c.isGameOver()) return false;
    const n = this.g.moves.length;
    if (c.isCheckmate()) {
      const winner = OPP(c.turn());
      this.g.ev[n] = { s: winner === 'w' ? 10000 : -10000, m: 0, best: null, pv: [], d: 99 };
      this.finish(winner, 'checkmate');
    } else {
      this.g.ev[n] = { s: 0, m: null, best: null, pv: [], d: 99 };
      this.finish('d', c.isStalemate() ? 'stalemate' : c.isInsufficientMaterial() ? 'insufficient material' : c.isThreefoldRepetition() ? 'threefold repetition' : '50-move rule');
    }
    return true;
  }

  // ---- 🌱 blunder guard
  guardDecide(ply, final) {
    if (this.state !== 'check' || this.checkPly !== ply) return;
    const m = this.mark(ply - 1);
    if (!m && !final) return;
    clearTimeout(this.guardT);
    const c = turnAt(ply - 1);
    if (m && m.cls === 'blunder' && m.w0 > 20) {
      this.state = 'guard';
      this.g.p[c].guard++;
      this.SND.bad();
      this.msg[c] = this.guardText(ply, c);
    } else {
      this.state = 'play';
      this.msg[c] = null;
      this.releaseClock();
      this.feedback(ply - 1);
    }
    this.save();
    this.show();
  }

  guardText(ply, c) {
    const e = this.g.ev[ply];
    const fen = this.chess.fen();
    let t;
    const mateVs = e.m != null && e.m !== 0 && (c === 'w' ? e.m < 0 : e.m > 0);
    if (mateVs) t = `This move allows <b>mate in ${Math.abs(e.m)}</b>`;
    else if (e.pv[0]) {
      const loss = materialLoss(fen, e.pv.slice(0, 6), c);
      t = `After <b>${esc(sanLabel(fen, e.pv[0]))}</b> ${loss >= 1 ? `you lose about <b>${loss}</b> point${loss > 1 ? 's' : ''}` : 'your position gets much worse'}`;
    } else t = 'This move is a big mistake';
    return `⚠ <b>Careful!</b> ${t}. <span class="gbtns"><button class="btn primary" data-a="gtake">↶ Take back</button><button class="btn ghost" data-a="gkeep">Keep it</button></span>`;
  }

  // a short note to the player who just moved (Learner and Casual; only with the live score for Casual)
  feedback(i) {
    if (i < 0 || this.state === 'over') return;
    const m = this.mark(i);
    if (!m) return;
    const c = m.mover, h = this.help(c);
    if (h === 'strong' || (h === 'casual' && this.g.score !== 'live')) return;
    if (this.g.moves.length !== i + 1 || this.msg[c]) return;
    const [, , sym, nm] = CLS.find(([k]) => k === m.cls) || [];
    const fen0 = this.fenAt(i);
    const better = m.best ? esc(sanLabel(fen0, m.best)) : '';
    let t;
    if (m.cls === 'best') t = '★ Best move!';
    else if (m.cls === 'good') t = '✓ Good move.';
    else if (h === 'learner') {
      const why = m.cls !== 'inaccuracy' && m.best ? clean(explainMove(fen0, m.best, true).text) : '';
      t = `${sym} ${nm} — <b>${better}</b> was better${why ? `: ${esc(why)}` : '.'}`;
    } else t = `${sym} ${nm} (${better} was better)`;
    this.msg[c] = `<span class="fb ${m.cls}">${t}</span>`;
  }

  fenAt(i) {
    const c = new Chess(this.g.fen0);
    for (let k = 0; k < i; k++) c.move(mvArgs(this.g.moves[k]));
    return c.fen();
  }

  undoLast(guard = false) {
    if (!this.g.moves.length) return;
    this.atok = Symbol(); clearTimeout(this.guardT);
    const ply = this.g.moves.length - 1;
    const c = turnAt(ply);
    this.chess.undo();
    this.g.moves.pop();
    for (const k of Object.keys(this.g.ev)) if (+k > ply) delete this.g.ev[k];
    this.clockUndo(c, guard);
    if (!guard) this.g.takebacks++;
    this.state = 'play';
    this.sug = null; this.board.setMarks({});
    this.msg = { w: null, b: null };
    if (guard) this.msg[c] = '↶ Taken back — find a safer move.';
    this.SND.move(c === 'w');
    this.save();
    if (this.g.view === 'turn') this.applyView();
    this.show();
    this.live();
  }

  // ---------------------------------------------------------------- 💡 suggestions
  sugLeft(c) { const P = this.g.p[c]; return P.sug < 0 ? Infinity : Math.max(0, P.sug - P.used); }

  async suggest(c) {
    if (this.state !== 'play' || this.chess.turn() !== c || this.paused()) return;
    const ply = this.g.moves.length;
    if (this.sug && this.sug.ply === ply) {
      if (this.sug.stage === 1 && this.sug.best) { this.sug.stage = 2; this.show(); }
      return;
    }
    if (!this.sugLeft(c)) return;
    this.g.p[c].used++; this.save();
    const s = (this.sug = { ply, c, stage: 1, best: null });
    this.msg[c] = '💡 Thinking…';
    this.renderStrips();
    let e = this.g.ev[ply];
    if (!e || e.d < 12) { await this.livePromise; e = this.g.ev[ply]; }
    if (this.sug !== s || this.dead) return;
    if (!e || !e.best) { this.msg[c] = 'The engine did not answer — try again.'; this.g.p[c].used--; this.sug = null; return this.show(); }
    s.best = e.best;
    this.msg[c] = null;
    this.show();
  }

  sugHTML(c) {
    const s = this.sug;
    if (!s || s.c !== c || !s.best) return null;
    const fen = this.chess.fen();
    const mv = new Chess(fen).move(mvArgs(s.best));
    if (s.stage === 1) {
      const clue = mv.san.includes('#') ? 'there is a checkmate!' : mv.san.includes('+') ? (mv.captured ? 'a capture with check.' : 'a check.') : mv.captured ? 'a capture.' : mv.flags.includes('k') || mv.flags.includes('q') ? 'castle.' : 'a quiet move.';
      return `💡 Look at your <b>${NAME[mv.piece]}</b> on ${mv.from} (blue) — ${clue} <span class="muted">Tap 💡 again for the move.</span>`;
    }
    const why = clean(explainMove(fen, s.best, true).text);
    return `💡 <b>${esc(sanLabel(fen, s.best))}</b> (green)${why ? ` — ${esc(why)}` : '.'}`;
  }

  // ---------------------------------------------------------------- clock
  paused() { return !!(this.g.clock && this.g.clock.paused); }
  clkNow(c) { const k = this.g.clock; return k.run === c ? k[c] - (Date.now() - k.since) : k[c]; }
  settle() { const k = this.g.clock; if (k && k.run) { k[k.run] -= Date.now() - k.since; k.since = Date.now(); } }
  clockMove(c) {
    const k = this.g.clock;
    if (!k) return;
    this.settle();
    if (k.started) k[c] += k.inc;
    k.started = true;
    k.run = OPP(c); k.since = Date.now();
  }
  holdClock() { const k = this.g.clock; if (!k) return; this.settle(); k.hold = k.run; k.run = null; }
  releaseClock() { const k = this.g.clock; if (!k || this.state === 'over') return; if (k.hold) { k.run = k.hold; k.since = Date.now(); } k.hold = null; }
  clockUndo(c, guard) {
    const k = this.g.clock;
    if (!k) return;
    this.settle();
    if (guard || k.started) k[c] = Math.max(1000, k[c] - (this.g.moves.length ? k.inc : 0));
    k.hold = null;
    if (!this.g.moves.length) { k.run = null; k.started = false; k.paused = null; } else if (k.paused) k.paused = c; else { k.run = c; k.since = Date.now(); }
  }
  pauseClock(silent) {
    const k = this.g.clock;
    if (!k || k.paused || !k.run) return;
    this.settle(); k.paused = k.run; k.run = null; this.save();
    if (!silent) this.show();
  }
  resumeClock() {
    const k = this.g.clock;
    if (!k || !k.paused) return;
    k.run = k.paused; k.paused = null; k.since = Date.now(); this.save();
    this.show();
  }
  tick() {
    const k = this.g.clock;
    if (!k || this.dead) return;
    for (const c of ['w', 'b']) {
      const el = this.el.querySelector(`.ps-clock[data-c="${c}"]`);
      if (!el) continue;
      const ms = this.clkNow(c);
      el.textContent = fmtClock(ms);
      el.classList.toggle('low', ms < 20000);
      el.classList.toggle('run', k.run === c);
    }
    if (this.state !== 'over' && k.run && this.clkNow(k.run) <= 0) {
      const loser = k.run;
      this.settle(); k[loser] = 0; k.run = null;
      const winner = OPP(loser);
      const onlyKing = this.chess.board().flat().filter((p) => p && p.color === winner).length === 1;
      this.finish(onlyKing ? 'd' : winner, onlyKing ? 'timeout vs insufficient material' : 'time');
    }
  }

  // ---------------------------------------------------------------- end of the game
  finish(res, reason) {
    this.state = 'over';
    this.atok = Symbol(); clearTimeout(this.guardT);
    const k = this.g.clock;
    if (k) { this.settle(); k.run = null; k.paused = null; }
    this.g.result = res; this.g.reason = reason;
    this.sug = null; this.board.setMarks({});
    this.save();
    const h = history();
    h.push({ id: this.g.id, t: Date.now(), w: this.name('w'), b: this.name('b'), res, reason, moves: this.g.moves.length, odds: this.g.odds, acc: null });
    if (h.length > 100) h.splice(0, h.length - 100);
    S.save();
    if (res === 'd') this.SND.good(); else this.SND.win();
    const title = res === 'd' ? 'Draw' : `${esc(this.name(res))} wins!`;
    this.popEl.innerHTML = `<div class="pop-card">
      <div class="pop-icon ${res === 'd' ? 'meh' : ''}">${res === 'w' ? '♔' : res === 'b' ? '♚' : '½'}</div>
      <div class="pop-title">${title}</div>
      <div class="pop-sub">${res === 'w' ? '1–0' : res === 'b' ? '0–1' : '½–½'} · ${esc(reason)}</div>
      <button class="btn primary block" data-a="closepop">📊 See the game review</button>
      <button class="btn block" data-a="rematch">🔁 Rematch (swap colours)</button></div>`;
    this.popEl.classList.remove('hidden');
    stopEngine();
    this.root.classList.remove('noscore');
    this.show();
    this.startReport();
  }

  summary() {
    const out = {};
    for (const c of ['w', 'b']) out[c] = { n: { best: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0 }, acc: 100, cnt: 0 };
    let sum = { w: 0, b: 0 };
    for (let i = 0; i < this.g.moves.length; i++) {
      const m = this.mark(i);
      if (!m) continue;
      const o = out[m.mover];
      o.n[m.cls]++; o.cnt++; sum[m.mover] += moveAcc(m.drop);
    }
    for (const c of ['w', 'b']) out[c].acc = out[c].cnt ? Math.round(sum[c] / out[c].cnt) : 100;
    return out;
  }

  rematch() {
    const cfg = cfgGet(), g = this.g;
    cfg.w = { name: g.p.b.name, help: g.p.b.help, sug: g.p.b.sug };
    cfg.b = { name: g.p.w.name, help: g.p.w.help, sug: g.p.w.sug };
    if (g.odds) { cfg.odds = g.odds.p; cfg.oddsBy = OPP(g.odds.by); } else cfg.odds = '';
    if (cfg.todds) cfg.todds = OPP(cfg.todds);
    cfgSave(cfg);
    newGame(cfg);
    dispatchEvent(new HashChangeEvent('hashchange'));
  }

  copyPgn(btn) {
    const c = new Chess(this.g.fen0);
    for (const u of this.g.moves) c.move(mvArgs(u));
    c.header('White', this.name('w'), 'Black', this.name('b'), 'Result', this.g.result === 'w' ? '1-0' : this.g.result === 'b' ? '0-1' : this.g.result === 'd' ? '1/2-1/2' : '*');
    const pgn = c.pgn();
    (navigator.clipboard ? navigator.clipboard.writeText(pgn) : Promise.reject()).then(() => { btn.textContent = '✓ Copied'; }, () => prompt('Copy the PGN:', pgn));
  }

  // ---------------------------------------------------------------- review
  showPly(i) {
    this.viewPly = i;
    const c = new Chess(this.g.fen0);
    for (let k = 0; k < i; k++) c.move(mvArgs(this.g.moves[k]));
    const m = this.mark(i);
    if (m && RANK[m.cls] >= 1 && m.best) {
      const last = c.history({ verbose: true }).slice(-1)[0];
      this.board.setPosition(c.board(), { lastMove: last ? [last.from, last.to] : null, check: kingInCheck(c) });
      this.board.setArrows([{ from: m.u.slice(0, 2), to: m.u.slice(2, 4), color: 'r' }, { from: m.best.slice(0, 2), to: m.best.slice(2, 4), color: 'g' }]);
    } else {
      const mv = c.move(mvArgs(this.g.moves[i]));
      this.board.setPosition(c.board(), { lastMove: [mv.from, mv.to], check: kingInCheck(c) });
      this.board.setArrows([]);
      this.board.setBadges(S.get().settings.badges ? lastBadges(this.g.fen0, this.g.moves, this.g.ev, i) : []);
    }
    const e = m && RANK[m.cls] >= 1 ? this.g.ev[i] : this.g.ev[i + 1];
    this.renderScore(e || null);
    this.renderPanel();
  }

  // during the game: step back through the moves already played (◀ ▶ or the move list); the clock keeps running
  peek(i) {
    const n = this.g.moves.length;
    if (i == null || i >= n - 1 || this.state === 'over') { if (this.peekPly != null) this.show(); return; }
    this.peekPly = Math.max(-1, i);
    const c = new Chess(this.g.fen0); let mv = null;
    for (let k = 0; k <= this.peekPly; k++) mv = c.move(mvArgs(this.g.moves[k]));
    this.board.setPosition(c.board(), { lastMove: mv ? [mv.from, mv.to] : null, check: kingInCheck(c) });
    this.board.setArrows([]); this.board.setMarks({}); this.board.setMovable(null);
    this.board.setBadges(S.get().settings.badges && this.live_() && mv ? lastBadges(this.g.fen0, this.g.moves, this.g.ev, this.peekPly) : []);
    this.el.dataset.peek = `${this.peekPly + 1}/${n}`;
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

  onClick(e) {
    if (e.target === this.popEl) return this.popEl.classList.add('hidden');
    if (this.peekPly != null && e.target.closest('.cb')) return this.show(); // tap the board: back to the game
    const pl = e.target.closest('[data-ply]');
    if (pl && this.state === 'over') { this.popEl.classList.add('hidden'); return this.showPly(+pl.dataset.ply); }
    if (pl && pl.classList.contains('mv2')) return this.peek(+pl.dataset.ply);
    const a = e.target.closest('[data-a]');
    if (!a) return;
    const act = a.dataset.a, c = a.dataset.c;
    if (act === 'sug') this.suggest(c);
    if (act === 'resign' && this.state !== 'over' && confirm(`${this.name(c)} resigns?`)) this.finish(OPP(c), 'resignation');
    if (act === 'draw' && this.state !== 'over' && confirm('Do both players agree to a draw?')) this.finish('d', 'agreement');
    if (act === 'undo' && this.state !== 'over' && this.g.moves.length && confirm('Take back the last move? (both players agree)')) this.undoLast();
    if (act === 'gtake' && this.state === 'guard') this.undoLast(true);
    if (act === 'gkeep' && this.state === 'guard') {
      const pc = turnAt(this.g.moves.length - 1);
      this.state = 'play'; this.msg[pc] = '<span class="fb blunder">?? Kept — now defend!</span>';
      this.releaseClock(); this.save(); this.show();
    }
    if (act === 'pause') this.pauseClock();
    if (act === 'resume') this.resumeClock();
    if (act === 'view') {
      const order = Object.keys(VIEWS);
      this.g.view = order[(order.indexOf(this.g.view) + 1) % order.length]; this.save();
      this.applyView(); this.show();
    }
    if (act === 'scoreTog' && this.state !== 'over') { this.g.score = this.g.score === 'live' ? 'end' : 'live'; this.save(); this.applyView(); this.show(); }
    if (act === 'closepop') this.popEl.classList.add('hidden');
    if (act === 'rematch') this.rematch();
    if (act === 'pgn') this.copyPgn(a);
    if (act === 'final') { this.viewPly = null; this.show(); }
  }

  // ---------------------------------------------------------------- rendering
  show(anim) {
    if (this.peekPly != null) { this.peekPly = null; delete this.el.dataset.peek; }
    const c = this.chess;
    const lu = this.g.moves[this.g.moves.length - 1];
    this.board.setPosition(c.board(), { lastMove: lu ? [lu.slice(0, 2), lu.slice(2, 4)] : null, check: kingInCheck(c), animate: anim });
    const turn = c.turn();
    const can = this.state === 'play' && !this.paused();
    this.board.setMovable(can ? turn : null, dests(c));
    const arrows = [], marks = {};
    if (this.state === 'play') {
      if (this.help(turn) === 'learner') for (const t of this.threats()) arrows.push({ from: t.from, to: t.to, color: 'r' });
      const s = this.sug;
      if (s && s.best && s.ply === this.g.moves.length) {
        if (s.stage === 1) marks[s.best.slice(0, 2)] = 'hint';
        else arrows.push({ from: s.best.slice(0, 2), to: s.best.slice(2, 4), color: 'g' });
      }
    }
    if (this.viewPly == null) {
      this.board.setArrows(arrows); this.board.setMarks(marks);
      if (S.get().settings.badges && this.live_()) this.board.setBadges(lastBadges(this.g.fen0, this.g.moves, this.g.ev));
    }
    this.renderStrips();
    this.renderScore();
    this.renderPanel();
    this.tick();
  }

  threats() {
    const ply = this.g.moves.length;
    if (!this.thr || this.thr.ply !== ply || this.thr.fen !== this.chess.fen()) this.thr = { ply, fen: this.chess.fen(), list: threatsAgainst(this.chess.fen(), this.chess.turn()) };
    return this.thr.list;
  }

  material() {
    const cnt = (fenOrChess) => {
      const o = { w: { p: 0, n: 0, b: 0, r: 0, q: 0 }, b: { p: 0, n: 0, b: 0, r: 0, q: 0 } };
      for (const p of fenOrChess.board().flat()) if (p && p.type !== 'k') o[p.color][p.type]++;
      return o;
    };
    const now = cnt(this.chess), st = cnt(new Chess(this.g.fen0));
    const pts = (o) => Object.entries(o).reduce((a, [t, n]) => a + V[t] * n, 0);
    const out = {};
    for (const c of ['w', 'b']) {
      const o = OPP(c);
      // pieces of the opponent that c has captured (promotions can make a count negative: ignore those)
      out[c] = { taken: ['q', 'r', 'b', 'n', 'p'].map((t) => GLYPH[o][t].repeat(Math.max(0, st[o][t] - now[o][t]))).join(''), diff: pts(now[c]) - pts(now[o]) };
    }
    return out;
  }

  scoreOf(c, e) {
    if (!e) return { txt: '…', cls: '' };
    if (e.m === 0) return (e.s > 0) === (c === 'w') ? { txt: '# Won', cls: 'up' } : { txt: 'Mated', cls: 'down' };
    if (e.m != null) { const m = c === 'w' ? e.m : -e.m; return { txt: `${m > 0 ? '' : '-'}M${Math.abs(m)}`, cls: m > 0 ? 'up' : 'down' }; }
    const v = c === 'w' ? e.s : -e.s;
    return { txt: `${v > 0 ? '+' : v < 0 ? '−' : ''}${(Math.abs(v) / 100).toFixed(1)}`, cls: v >= 40 ? 'up' : v <= -40 ? 'down' : '' };
  }

  renderStrips() {
    const bot = this.board.orientation;
    for (const pos of ['top', 'bot']) {
      const c = pos === 'bot' ? bot : OPP(bot);
      const el = $(`.pstrip[data-pos="${pos}"]`, this.el);
      el.dataset.c = c;
      el.innerHTML = this.stripHTML(c);
      el.classList.toggle('turn', this.state !== 'over' && this.chess.turn() === c);
    }
  }

  stripHTML(c) {
    const P = this.g.p[c], [ic, hn] = HELP[P.help];
    const turn = this.state !== 'over' && this.chess.turn() === c;
    const mat = this.material()[c];
    const left = this.sugLeft(c);
    const s = this.sug && this.sug.c === c && this.sug.ply === this.g.moves.length ? this.sug : null;
    const sugLbl = s && s.stage === 1 && s.best ? '👁 Show' : `💡${left === Infinity ? '' : ` ${left}`}`;
    const canSug = this.state === 'play' && turn && !this.paused() && (left > 0 || (s && s.stage === 1));
    let msg = this.msg[c] || '';
    if (!msg && turn && this.state === 'play') msg = this.sugHTML(c) || '';
    if (turn && this.state === 'play' && this.help(c) === 'learner') {
      const th = this.threats();
      if (th.length) msg += `${msg ? '<br>' : ''}<span class="thr">⚠ ${th.map((t) => t.kind === 'mate' ? `${esc(t.label)} would be <b>mate</b>` : `${esc(t.label)} would win your ${NAME[t.captured]}${t.defended ? '' : ' (undefended)'}`).join('; ')}</span>`;
    }
    if (!msg && turn) msg = this.state === 'play' ? (this.paused() ? '⏸ Clock paused' : '<span class="muted">Your move</span>') : this.state === 'check' ? '' : '';
    if (this.state === 'over') msg = this.g.result === 'd' ? '½ Draw' : this.g.result === c ? '🏆 Winner!' : '';
    const sc = this.scoreOf(c, this.curEv());
    return `<div class="ps-top"><span class="ps-dot ${c}"></span><b class="ps-name">${esc(P.name)}</b><span class="ps-help" title="${hn}">${ic}</span>
        <span class="ps-cap">${mat.taken}${mat.diff > 0 ? ` <b>+${mat.diff}</b>` : ''}</span><span class="ps-sp"></span>
        <span class="ps-score ${sc.cls}" data-c="${c}" title="Score for ${esc(P.name)} (pawns)">${sc.txt}</span>
        ${this.g.clock ? `<span class="ps-clock" data-c="${c}">${fmtClock(this.clkNow(c))}</span>` : ''}</div>
      <div class="ps-bot"><div class="ps-msg">${msg}</div>
        ${this.state === 'over' ? '' : `<button class="btn ps-b" data-a="sug" data-c="${c}" ${canSug ? '' : 'disabled'} title="Suggestion">${sugLbl}</button>
        <button class="btn ghost ps-b" data-a="resign" data-c="${c}" title="Resign">🏳</button>`}</div>`;
  }

  curEv() {
    return this.g.ev[this.g.moves.length] || null;
  }

  renderScore(e = this.viewPly == null ? this.curEv() : undefined) {
    const show = this.live_();
    if (e !== undefined) paintBar($('.evbar', this.el), e, this.board.orientation === 'b', show);
    if (e === undefined) return;
    for (const c of ['w', 'b']) {
      const el = this.el.querySelector(`.ps-score[data-c="${c}"]`);
      if (!el) continue;
      const sc = this.scoreOf(c, e);
      el.textContent = sc.txt; el.className = `ps-score ${sc.cls}`;
    }
    const adv = $('#duo-adv', this.el);
    if (adv) adv.innerHTML = this.advText(e);
  }

  advText(e) {
    if (!e) return '<span class="muted">Evaluating…</span>';
    if (e.m === 0) return `<b>${esc(this.name(e.s > 0 ? 'w' : 'b'))}</b> checkmated!`;
    if (e.m != null) { const side = e.m > 0 ? 'w' : 'b'; return `<b>${esc(this.name(side))}</b> has a forced mate in ${Math.abs(e.m)}!`; }
    const v = e.s, a = Math.abs(v), side = v > 0 ? 'w' : 'b', n = `<b>${esc(this.name(side))}</b>`;
    const sc = `(${v > 0 ? '+' : '−'}${(a / 100).toFixed(1)} for ${side === 'w' ? 'White' : 'Black'})`;
    if (a < 40) return `About equal <span class="muted">(${(v / 100).toFixed(1)})</span>`;
    if (a < 120) return `${n} is slightly better <span class="muted">${sc}</span>`;
    if (a < 300) return `${n} is clearly better <span class="muted">${sc}</span>`;
    return `${n} is winning <span class="muted">${sc}</span>`;
  }

  movesHTML() {
    const c = new Chess(this.g.fen0);
    const showMarks = this.live_() && S.get().settings.badges;
    const cls = showMarks ? classifyAll(this.g.fen0, this.g.moves, this.g.ev) : [];
    let h = '';
    this.g.moves.forEach((u, i) => {
      const num = c.moveNumber(), w = c.turn() === 'w';
      const mv = c.move(mvArgs(u));
      const k = cls[i];
      const tag = k && k.cls !== 'good' ? badgeHTML(k.cls, true) : '';
      h += `${w ? `<span class="mn">${num}.</span>` : i === 0 ? `<span class="mn">${num}…</span>` : ''}<span class="mv2 ${(this.viewPly ?? this.peekPly) === i ? 'cur' : ''}" data-ply="${i}">${esc(mv.san)}${tag}</span> `;
    });
    return h || '<span class="muted">No moves yet — White starts.</span>';
  }

  renderMoves() { const el = $('.duo-moves', this.el); if (el) { el.innerHTML = this.movesHTML(); if (this.peekPly == null) el.scrollTop = el.scrollHeight; } }

  chart(clickable) {
    const n = this.g.moves.length;
    const pts = [];
    for (let i = 0; i <= n; i++) { const e = this.g.ev[i]; if (e) pts.push([i, e.m === 0 ? (e.s > 0 ? 100 : 0) : winPct(e.s)]); }
    if (pts.length < 2) return '';
    const W = 600, H = 110, X = (i) => (n ? (i / n) * W : 0), Y = (w) => H - (w / 100) * H;
    let dots = '';
    if (clickable) for (let i = 0; i < n; i++) {
      const m = this.mark(i);
      if (!m || RANK[m.cls] < 2) continue;
      const e = this.g.ev[i + 1];
      dots += `<circle data-ply="${i}" cx="${X(i + 1)}" cy="${Y(e.m === 0 ? (e.s > 0 ? 100 : 0) : winPct(e.s))}" r="7" fill="${m.cls === 'blunder' ? '#e06464' : '#f0874f'}" stroke="${m.mover === 'w' ? '#fff' : '#000'}" stroke-width="2" vector-effect="non-scaling-stroke" style="cursor:pointer"/>`;
    }
    const area = `0,${H} ${pts.map(([i, w]) => `${X(i)},${Y(w)}`).join(' ')} ${X(pts[pts.length - 1][0])},${H}`;
    return `<svg class="chart adv duo-chart" viewBox="-8 -8 ${W + 16} ${H + 16}"><rect x="0" y="0" width="${W}" height="${H}" fill="#222"/>
      <polygon points="${area}" fill="#e8e8e8"/>
      <line x1="0" y1="${H / 2}" x2="${W}" y2="${H / 2}" stroke="#888" stroke-dasharray="4 4" vector-effect="non-scaling-stroke"/>${dots}</svg>`;
  }

  renderPanel() {
    const panel = $('.duo-panel', this.el);
    if (!panel) return;
    const g = this.g;
    if (this.state === 'over') return (panel.innerHTML = this.reviewHTML());
    let h = '';
    const k = g.clock;
    if (this.paused()) h += `<div class="msg info">⏸ <b>Clock paused.</b> <button class="btn primary" data-a="resume">▶ Resume</button></div>`;
    else if (this.state === 'check') h += '<div class="msg info">🛡 Checking the move for the 🌱 learner…</div>';
    else if (this.state === 'guard') h += `<div class="msg hint">⚠ The blunder guard stopped <b>${esc(this.name(turnAt(g.moves.length - 1)))}</b>: take the move back or keep it.</div>`;
    if (g.opening) h += `<div class="small">📖 <b>${esc(g.opening)}</b></div>`;
    if (g.odds) h += `<div class="small">♟ Handicap: ${esc(this.name(g.odds.by))} plays without a ${NAME[g.odds.p]}.</div>`;
    if (g.score === 'live') h += `<div class="duo-adv" id="duo-adv">${this.advText(this.curEv())}</div>${this.chart(false)}`;
    else h += '<div class="small muted">🙈 Live score hidden — you\'ll see the analysis after the game.</div>';
    h += `<div class="duo-moves">${this.movesHTML()}</div>`;
    h += `<div class="row gap wrap duo-ctl">
      <button class="btn" data-a="undo" ${g.moves.length && this.state !== 'check' ? '' : 'disabled'}>↶ Undo</button>
      <button class="btn" data-a="draw">½ Draw</button>
      ${k ? (this.paused() ? '<button class="btn" data-a="resume">▶ Clock</button>' : `<button class="btn" data-a="pause" ${k.run ? '' : 'disabled'}>⏸ Pause</button>`) : ''}
      <button class="btn" data-a="view" title="Board view">${VIEWS[g.view][0]}</button>
      <button class="btn" data-a="scoreTog">${g.score === 'live' ? '🙈 Hide score' : '📈 Show score'}</button>
      <a class="btn ghost" href="#/duo">⚙ New game</a></div>`;
    h += `<details class="coach"><summary>How it works</summary><ul class="tight">
      <li><b>Score</b>: in pawns, for each player (+1 ≈ a pawn up, +3 ≈ a piece up). The bar shows White's share of winning chances.</li>
      <li><b>💡 Suggestion</b>: first tap shows which piece (blue) and a clue, second tap shows the move. The number is how many are left.</li>
      <li>🌱 <b>Learner</b>: red arrows = what the opponent threatens right now; ⚠ the blunder guard stops a move that loses material.</li>
      <li>🙂 <b>Casual</b>: a short note after each move. 🏆 <b>Strong</b>: no notes.</li>
      <li><b>↶ Undo</b> takes back the last move — only if you both agree.</li></ul></details>`;
    panel.innerHTML = h;
    const mv = $('.duo-moves', panel);
    if (mv) mv.scrollTop = mv.scrollHeight;
  }

  reviewHTML() {
    const g = this.g;
    const n = g.moves.length;
    const done = this.rep && this.rep.done ? n + 1 : 0;
    const res = g.result === 'd' ? '½–½ Draw' : `${g.result === 'w' ? '1–0' : '0–1'} · <b>${esc(this.name(g.result))}</b> wins`;
    let h = `<div class="msg ${g.result === 'd' ? 'info' : 'good'}">${res} by ${esc(g.reason || '')}</div>`;
    if (g.opening) h += `<div class="small">📖 ${esc(g.opening)}</div>`;
    if (this.rep) h += this.rep.html();
    h += `<div class="small">💡 Suggestions used: ${esc(this.name('w'))} <b>${g.p.w.used}</b> · ${esc(this.name('b'))} <b>${g.p.b.used}</b>${g.p.w.guard + g.p.b.guard ? ` · 🛡 blunders caught: <b>${g.p.w.guard}</b> / <b>${g.p.b.guard}</b>` : ''}</div>`;
    h += this.chart(true);
    h += '<div class="small muted">White\'s winning chances move by move (white area = White better). Dots = mistakes (white ring: White\'s, black ring: Black\'s) — tap one.</div>';
    const vi = this.viewPly;
    if (vi != null) {
      const m = this.mark(vi);
      const fen = this.fenAt(vi);
      if (m && RANK[m.cls] >= 1 && m.best) {
        const [, , sym, nm] = CLS.find(([x]) => x === m.cls);
        const after = new Chess(fen); after.move(mvArgs(m.u));
        const rep = g.ev[vi + 1] && g.ev[vi + 1].pv[0];
        const why = clean(explainMove(fen, m.best, true).text);
        h += `<div class="msg hint"><b>${sym} ${nm}</b> by ${esc(this.name(m.mover))}: ${esc(sanLabel(fen, m.u))} (red)${rep && RANK[m.cls] >= 2 ? `, which allows ${esc(sanLabel(after.fen(), rep))}` : ''}.
          Better: <b>${esc(sanLabel(fen, m.best))}</b> (green)${why ? ` — ${esc(why)}` : '.'}
          ${g.ev[vi] && g.ev[vi].pv.length ? `<br><span class="muted">Engine line: ${esc(pvSan(fen, g.ev[vi].pv, 6))}</span>` : ''}</div>`;
      } else if (m) h += `<div class="msg ${m.cls === 'best' ? 'good' : 'info'}">${esc(sanLabel(fen, m.u))} — ${m.cls === 'best' ? '★ the best move' : '✓ a good move'}.</div>`;
    }
    // key moments for each player: the biggest drops, and the great moves (genius / smart) from the report
    const rc = this.rep ? this.rep.summary().cls : [];
    for (const c of ['w', 'b']) {
      const list = [];
      for (let i = 0; i < n; i++) { const m = this.mark(i); if (m && m.mover === c && RANK[m.cls] >= 2) list.push([i, m]); }
      list.sort((a, b) => b[1].drop - a[1].drop);
      const top = [...list.slice(0, 3), ...greatMoves(rc, c).map(([i, cls]) => [i, null, cls])].sort((a, b) => a[0] - b[0]);
      h += `<h3>${c === 'w' ? '♔' : '♚'} ${esc(this.name(c))}: key moments</h3>`;
      h += top.length ? `<div class="steps">${top.map(([i, m, gc]) => {
        const fen = this.fenAt(i);
        if (gc) {
          const u = this.g.moves[i];
          return `<div class="step great ${i === vi ? 'cur' : ''}" data-ply="${i}"><div class="san">${badgeHTML(gc)} ${esc(sanLabel(fen, u))} · ${kindLabel(gc)}</div>
            <div class="why">${GREAT_WHY[gc]} ${esc(clean(explainMove(fen, u, true).text))}</div></div>`;
        }
        const k = rc[i] && RANK[rc[i].cls] >= 2 ? rc[i].cls : m.cls;
        return `<div class="step ${i === vi ? 'cur' : ''}" data-ply="${i}"><div class="san">${badgeHTML(k)} ${esc(sanLabel(fen, m.u))} · ${kindLabel(k)}</div>
          <div class="why">Better: <b>${esc(sanLabel(fen, m.best))}</b>. ${esc(clean(explainMove(fen, m.best, true).text))}</div></div>`;
      }).join('')}</div>` : `<p class="small">${done < n + 1 ? 'Still analysing…' : 'No real mistakes — well played! 🎉'}</p>`;
    }
    h += `<div class="duo-moves">${this.movesHTML()}</div><p class="small muted">Tap any move to see it on the board (← → keys work too).</p>`;
    h += `<div class="row gap wrap"><button class="btn primary" data-a="rematch">🔁 Rematch (swap colours)</button><a class="btn" href="#/duo">⚙ New setup</a>
      <button class="btn" data-a="pgn">📋 Copy PGN</button>${vi != null ? '<button class="btn ghost" data-a="final">Final position</button>' : ''}</div>`;
    return h;
  }
}

// material lost by `me` along a line
function materialLoss(fen, pv, me) {
  const c = new Chess(fen);
  let bal = 0;
  for (const u of pv) {
    let mv;
    try { mv = c.move(mvArgs(u)); } catch { break; }
    if (mv.captured) bal += mv.color === me ? V[mv.captured] : -V[mv.captured];
    if (mv.promotion) bal += (mv.color === me ? 1 : -1) * (V[mv.promotion] - 1);
  }
  return Math.max(0, -bal);
}

function fmtClock(ms) {
  ms = Math.max(0, ms);
  if (ms < 10000) return `0:0${(ms / 1000).toFixed(1)}`;
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

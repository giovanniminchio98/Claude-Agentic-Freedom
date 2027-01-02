import { Chess } from '../vendor/chess.js';
import { Board } from './board.js';
import { THEMES, GROUPS, STUDY_PLAN, HABITS, goalOf } from './themes.js';
import { explainLine, explainMove, NAME } from './explain.js';
import * as S from './store.js';
import { makeSounds, unlock as unlockAudio, audioStatus } from './sound.js';
import { startEngine, analyse, stopEngine, scoreFor, verdict, engineAvailable } from './engine.js';
import { viewCoachSetup, CoachGame, winPct, shortDate } from './coach.js';
import { viewSparSetup, SparGame, playTabs, WEAK, setMatchMode, matchPending, startMatch } from './sparring.js';
// match.html: sparring only, no resigning
const MATCH = document.documentElement.dataset.mode === 'match';
if (MATCH) setMatchMode();
import { viewDuoSetup, DuoGame } from './duo.js';
import { viewOpenings, viewOpening, OpeningTrainer, statsHTML as opStatsHTML, loadIndex as loadOpIndex, loadPuz, puzStat, dueOf } from './openings.js';
import { TrapTrainer, TRAPS, trapsFor, trapStat } from './traps.js';
import { initFocus, refreshFocus } from './focus.js';
import { boardFx, moveEvent } from './fx.js';
import { viewBots, LadderGame } from './ladder.js';
import { viewHome as hubHome, viewPlay, viewYou } from './hub.js';
import { checkXP, toast } from './xp.js';
Board.fx = (b, prev, now, mv, check) => boardFx(b, moveEvent(prev, now, mv, check));

const BANDS = Array.from({ length: 17 }, (_, i) => 800 + i * 100);
const $ = (sel, el = document) => el.querySelector(sel);
let app = $('#app'); // replaced by a fresh element on every page, so listeners of the old page go with it
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const bandOf = (r) => Math.max(800, Math.min(2400, Math.round(r / 100) * 100));
const themeName = (k) => (k === 'myGame' ? 'From my games' : THEMES[k] ? THEMES[k].name : k);
const levelName = (b) => b < 1000 ? 'Beginner' : b < 1300 ? 'Novice' : b < 1600 ? 'Intermediate' : b < 1900 ? 'Advanced' : b < 2200 ? 'Expert' : 'Master';

S.load();

// ---------------------------------------------------------------- data
const DATA = { index: null, bands: {} };
async function loadIndex() {
  if (!DATA.index) DATA.index = await (await fetch('data/index.json')).json();
  return DATA.index;
}
function myPuzzleList() {
  return Object.entries(S.get().myPuzzles || {}).map(([id, x]) => ({ id, fen: x.fen, moves: x.moves.split(' '), rating: x.rating, themes: x.themes,
    band: 'my', my: true, wBest: x.wBest, played: x.played, cls: x.cls, weak: x.weak, t: x.t }));
}
async function loadBand(b) {
  if (b === 'my') { const list = myPuzzleList(); return { list, byId: Object.fromEntries(list.map((p) => [p.id, p])), byTheme: {} }; }
  if (typeof b === 'string' && b.startsWith('op:')) { // puzzles from one opening (both sides)
    if (!DATA.bands[b]) {
      const d = await loadPuz(b.slice(3));
      const list = ['w', 'b'].flatMap((solver) => d[solver].map(([id, fen, moves, rating, themes]) => ({ id, fen, moves: moves.split(' '), rating, themes, band: b, solver })));
      DATA.bands[b] = { list, byId: Object.fromEntries(list.map((p) => [p.id, p])), byTheme: {} };
    }
    return DATA.bands[b];
  }
  if (!DATA.bands[b]) {
    const d = await (await fetch(`data/b${b}.json`)).json();
    d.list = d.puzzles.map(([id, fen, moves, rating, themes]) => ({ id, fen, moves: moves.split(' '), rating, themes, band: b }));
    d.byId = Object.fromEntries(d.list.map((p) => [p.id, p]));
    DATA.bands[b] = d;
  }
  return DATA.bands[b];
}
async function puzzlesOf(b, theme) {
  const d = await loadBand(b);
  return (d.byTheme[theme] || []).map((i) => d.list[i]);
}

// ---------------------------------------------------------------- sound (see sound.js)
const SND = makeSounds(() => S.get().settings.sound);

// ---------------------------------------------------------------- helpers
function dests(chess) {
  const m = new Map();
  for (const mv of chess.moves({ verbose: true })) {
    if (!m.has(mv.from)) m.set(mv.from, []);
    m.get(mv.from).push(mv.to);
  }
  return m;
}
function kingInCheck(chess) {
  if (!chess.inCheck()) return null;
  for (const row of chess.board()) for (const c of row) if (c && c.type === 'k' && c.color === chess.turn()) return c.square;
  return null;
}
const fmtMs = (ms) => { const s = Math.round(ms / 1000); return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`; };
// engine line (UCI moves) -> "25. Qh6+ Kg8 26. Rxb8#"
function pvSan(fen, pv, n = 6) {
  const c = new Chess(fen);
  const out = [];
  for (const u of pv.slice(0, n)) {
    const num = c.moveNumber(), w = c.turn() === 'w';
    let mv;
    try { mv = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); } catch { break; }
    out.push(w ? `${num}. ${mv.san}` : out.length === 0 ? `${num}… ${mv.san}` : mv.san);
  }
  return out.join(' ');
}

function statusOf(id) {
  const a = S.get().attempts[id];
  if (!a) return 'new';
  return a.s === 1 ? 'ok' : a.s > 0 ? 'half' : 'bad';
}

function applyBoardSettings(board) {
  const st = S.get().settings;
  board.animMs = st.anim ? 220 : 0;
  if (board.showCoords !== st.coords) board.setCoords(st.coords);
  document.documentElement.dataset.board = st.boardTheme;
}

// ---------------------------------------------------------------- puzzle runner
// Layout: [board | side column with moves ✓/✗ and buttons] then the coaching panel
// (below on phones, to the right on tablets/computers).
class Runner {
  constructor(el, opts = {}) {
    this.opts = { hideThemes: false, quick: false, rated: true, mode: 'train', theme: null, ...opts };
    el.innerHTML = `
      <div class="play">
        <div class="board-col">
          <div class="goal-bar"><span class="turn-dot"></span><span class="goal-text"></span><span class="grow"></span><span class="pr small muted"></span></div>
          <div class="board-area">
            <div class="board-wrap"><div class="board"></div><div class="pop hidden"></div></div>
            <div class="side">
              <div class="side-status"></div>
              <div class="moves"></div>
              <div class="clock small muted"></div>
              <div class="side-btns"></div>
            </div>
          </div>
        </div>
        <div class="panel"></div>
      </div>`;
    this.el = el;
    this.board = new Board($('.board', el), { onMove: (f, t, p) => (this.an ? this.anMove(f, t, p) : this.userMove(f, t, p)) });
    this.panel = $('.panel', el);
    this.side = $('.side', el);
    this.popEl = $('.pop', el);
    this.clockEl = $('.clock', el);
    this.applySettings();
    this.tick = setInterval(() => this.updateClock(), 500);
    el.addEventListener('click', (e) => this.onClick(e));
    el.addEventListener('change', (e) => {
      if (e.target.id === 'an-elo') { S.get().settings.engineElo = +e.target.value; S.save(); if (this.an) this.an.elo = +e.target.value; }
    });
  }

  applySettings() {
    applyBoardSettings(this.board);
    $('.board-area', this.el).classList.toggle('flip', S.get().settings.boardSide === 'right');
  }

  destroy() { clearInterval(this.tick); this.dead = true; this.an = null; stopEngine(); }

  updateClock() {
    if (this.dead) return clearInterval(this.tick);
    if (this.p && !this.done && this.t0) this.clockEl.textContent = '⏱ ' + fmtMs(Date.now() - this.t0);
  }

  async start(p, retry = false) {
    this.p = p; this.ply = 0; this.failed = false; this.hint = 0; this.done = false; this.recorded = retry; this.ratingDiff = 0;
    this.t0 = 0; this.token = Symbol(); this.played = []; this.lesson = null; this.busy = false;
    this.an = null; this.wrongWait = null;
    stopEngine();
    if (!this.opts.quick && engineAvailable()) startEngine(); // warm up in the background
    const tok = this.token;
    this.chess = new Chess(p.fen);
    this.solver = this.chess.turn() === 'w' ? 'b' : 'w';
    this.board.setArrows([]); this.board.setMarks({});
    this.board.setOrientation(this.solver);
    this.board.setPosition(this.chess.board());
    this.board.setMovable(null);
    this.clockEl.textContent = '';
    this.hidePop();
    const side = this.solver === 'w' ? 'White' : 'Black';
    $('.turn-dot', this.el).className = 'turn-dot ' + this.solver;
    $('.goal-text', this.el).textContent = p.my ? `From your game: find the better move (${side} to play)` : goalOf(p.themes, side);
    $('.pr', this.el).textContent = this.opts.hideThemes ? '' : `★ ${p.rating}`;
    this.setState('wait');
    await sleep(this.opts.quick ? 350 : 650);
    if (tok !== this.token || this.dead) return;
    this.playMove(this.p.moves[0], 'opp');
    this.ply = 1;
    this.t0 = Date.now();
    this.enable();
    this.setState('think');
  }

  // puzzles from your own games: another move that is as good as the solution also counts
  async goodAlternative(after, tok) {
    this.busy = true;
    this.board.setMovable(null);
    const r = await analyse(after.fen(), { depth: 12, movetime: 1500 });
    this.busy = false;
    if (tok !== this.token) return false;
    if (!r || !r.lines[0]) { this.enable(); return false; }
    const ok = winPct(scoreFor(r.lines[0].score, after.turn(), this.solver).val) >= (this.p.wBest || 0) - 5;
    if (!ok) this.enable();
    return ok;
  }

  // plays a UCI move on the board; who = 'opp' | 'me' | 'bad'
  playMove(uci, who) {
    const num = this.chess.moveNumber(), color = this.chess.turn();
    const mv = this.chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    this.board.setPosition(this.chess.board(), { lastMove: [mv.from, mv.to], check: kingInCheck(this.chess), animate: { from: mv.from, to: mv.to } });
    (mv.captured ? SND.capture : SND.move)(who !== 'opp');
    this.played.push({ label: color === 'w' ? `${num}. ${mv.san}` : `${num}… ${mv.san}`, who, i: who === 'bad' || who === 'ref' ? null : this.ply });
    this.renderMoves();
    return mv;
  }

  enable() { this.board.setMovable(this.chess.turn(), dests(this.chess)); }

  async userMove(from, to, promo) {
    if (this.done || this.busy) return;
    const tok = this.token;
    const expected = this.p.moves[this.ply];
    let uci = from + to + (promo || '');
    const test = new Chess(this.chess.fen());
    let mv;
    try { mv = test.move({ from, to, promotion: promo || 'q' }); } catch { return; }
    if (!promo && mv.promotion) uci += mv.promotion;
    const altMate = test.isCheckmate();
    if (uci !== expected && !altMate && this.p.my && engineAvailable() && !this.opts.quick && await this.goodAlternative(test, tok)) {
      if (tok !== this.token) return;
      this.playMove(uci, 'me');
      this.board.setMarks({}); this.board.setArrows([]);
      this.ply++;
      return this.finish(true);
    }
    if (tok !== this.token) return;
    if (uci === expected || altMate) {
      this.playMove(uci, 'me');
      this.board.setMarks({}); this.board.setArrows([]);
      this.ply++;
      if (altMate || this.ply >= this.p.moves.length) return this.finish(true);
      SND.good();
      this.board.setMovable(null);
      this.busy = true;
      this.setState('good');
      await sleep(this.opts.quick ? 300 : 550);
      this.busy = false;
      if (tok !== this.token) return;
      this.playMove(this.p.moves[this.ply], 'opp');
      this.ply++;
      this.enable();
      this.setState('think2');
    } else {
      // wrong move: show it and explain why it fails (asking the engine for the refutation)
      const why = this.whyWrong(this.chess.fen(), uci);
      const wrongMv = this.playMove(uci, 'bad');
      setTimeout(SND.bad, 90);
      this.board.setMovable(null);
      this.busy = true;
      this.fail();
      if (!this.opts.quick && engineAvailable()) return this.refuteWrong(tok, wrongMv, why);
      this.setState('wrong', why);
      await sleep(this.opts.quick ? 500 : 900);
      this.busy = false;
      if (tok !== this.token) return;
      this.chess.undo();
      this.board.setPosition(this.chess.board(), { check: kingInCheck(this.chess) });
      if (this.opts.quick) {
        this.board.setArrows([{ from: expected.slice(0, 2), to: expected.slice(2, 4), color: 'g' }]);
        return this.finish(false);
      }
      this.enable();
      this.setState('retry', why);
    }
  }

  async refuteWrong(tok, wrongMv, why) {
    this.wrongWait = { plies: 1, why, ref: null };
    this.busy = false;
    this.setState('wrong', `${why} Asking the engine for the refutation…`);
    const fen = this.chess.fen();
    let res = null;
    try { res = await Promise.race([analyse(fen, { movetime: 1200 }), sleep(9000).then(() => null)]); } catch { res = null; }
    if (tok !== this.token || !this.wrongWait || this.wrongWait.plies !== 1) return;
    const line = res && res.lines && res.lines[0];
    if (!line || !line.pv[0]) return this.setState('wrong', why);
    const ref = line.pv[0];
    const sc = scoreFor(line.score, this.chess.turn(), this.solver);
    const ex = explainMove(fen, ref, true);
    const opp = this.solver === 'w' ? 'Black' : 'White';
    this.wrongWait.ref = ref;
    this.board.setArrows([{ from: ref.slice(0, 2), to: ref.slice(2, 4), color: 'r' }]);
    const head = sc.val >= 200
      ? `${wrongMv.san} is not the best: ${opp} answers ${ex.san}. You would still be better (${sc.txt}), but the puzzle has a stronger move — find it.`
      : `${wrongMv.san} is a mistake: ${opp} answers ${ex.san}! ${ex.text}`;
    this.setState('wrong', `${head} Engine: ${sc.txt} — ${verdict(sc)}. Likely continuation: ${pvSan(fen, line.pv, 5)}.`);
  }

  tryAgain() {
    const w = this.wrongWait;
    if (!w) return;
    this.wrongWait = null;
    stopEngine();
    for (let i = 0; i < w.plies; i++) this.chess.undo();
    this.played = this.played.filter((m) => m.who !== 'ref');
    this.board.setArrows([]);
    this.board.setPosition(this.chess.board(), { check: kingInCheck(this.chess) });
    this.enable();
    this.setState('retry', w.why);
  }

  showRefutation() {
    const w = this.wrongWait;
    if (!w || !w.ref || w.plies !== 1) return;
    this.playMove(w.ref, 'ref');
    this.board.setArrows([]);
    w.plies = 2;
    this.setState('wrong', this.msg);
  }

  // ---------- analysis board (after the puzzle): try any move, see evaluation and best lines, play on vs the computer
  enterAnalysis() {
    if (!engineAvailable()) return;
    this.hidePop();
    const c = new Chess(this.p.fen);
    const upto = this.lesson ? this.viewIdx : this.ply - 1;
    for (let k = 0; k <= upto; k++) { const u = this.p.moves[k]; c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); }
    this.an = { chess: c, startLen: c.history().length, floor: 1, auto: true, elo: S.get().settings.engineElo || 0, lines: [], tok: null };
    this.anShow();
    this.setState('analysis');
    this.anContinue();
  }

  // Vs PC: if it's the computer's turn it moves now; then the engine analyses the position
  async anContinue() {
    await this.anPcMove();
    if (this.an) this.anThink();
  }

  async anPcMove() {
    const an = this.an;
    if (!an || !an.auto) return;
    const c = an.chess;
    if (c.isGameOver() || c.turn() === this.solver) return;
    an.busy = true;
    this.board.setMovable(null);
    const tok = (an.tok = Symbol());
    this.renderAn('Computer is thinking…');
    const res = await analyse(c.fen(), { movetime: 700, elo: an.elo || undefined });
    if (this.an !== an || tok !== an.tok) return;
    an.busy = false;
    if (!res || !res.bestmove || res.bestmove === '(none)') { this.anShow(); return; }
    const u = res.bestmove;
    const m2 = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
    (m2.captured ? SND.capture : SND.move)(false);
    this.anShow({ from: m2.from, to: m2.to });
    this.renderMoves();
  }

  exitAnalysis() {
    this.an = null;
    stopEngine();
    this.board.setMovable(null);
    this.setState(this.result && this.result.ok ? 'solved' : 'failed');
    if (this.lesson) this.showStep(this.p.moves.length - 1); // back to the puzzle's last move
  }

  anShow(animate) {
    const c = this.an.chess;
    this.clockEl.textContent = '';
    const last = c.history({ verbose: true }).slice(-1)[0];
    this.board.setPosition(c.board(), { lastMove: last ? [last.from, last.to] : null, check: kingInCheck(c), animate });
    this.board.setArrows([]); this.board.setMarks({});
    const canMove = !c.isGameOver() && !this.an.busy && (!this.an.auto || c.turn() === this.solver);
    this.board.setMovable(canMove ? c.turn() : null, dests(c));
  }

  async anMove(from, to, promo) {
    const an = this.an, c = an.chess;
    if (an.busy) return;
    let mv;
    try { mv = c.move({ from, to, promotion: promo || 'q' }); } catch { return; }
    (mv.captured ? SND.capture : SND.move)(true);
    this.anShow({ from: mv.from, to: mv.to });
    this.renderMoves();
    const tok = Symbol(); an.moveTok = tok;
    await this.anPcMove();
    if (this.an === an && an.moveTok === tok && !an.busy) this.anThink();
  }

  // steps back one move at a time, also through the puzzle's own moves, down to where the puzzle started.
  // Playing against the computer, it takes back your move and its reply together.
  anUndo() {
    const an = this.an;
    if (!an) return;
    if (an.busy) { an.tok = Symbol(); an.busy = false; stopEngine(); } // cancel the computer's pending reply
    const c = an.chess;
    const len = c.history().length;
    if (len <= an.floor) { this.anShow(); return this.renderAn('Start of the puzzle'); }
    c.undo();
    // against the computer, keep going back until it is your turn (your move + its reply)
    if (an.auto) while (c.turn() !== this.solver && c.history().length > an.floor) c.undo();
    SND.move(true);
    this.anShow();
    this.renderMoves();
    this.anContinue();
  }

  anThink() {
    const an = this.an, c = an.chess;
    const tok = (an.tok = Symbol());
    an.lines = []; an.final = false;
    this.renderMoves();
    if (c.isGameOver()) return this.renderAn();
    this.renderAn();
    let queued = false;
    analyse(c.fen(), {
      multipv: 3, movetime: 8000,
      onInfo: (lines) => {
        if (this.an !== an || tok !== an.tok) return;
        an.lines = lines;
        if (!queued) { queued = true; setTimeout(() => { queued = false; if (this.an === an && tok === an.tok) this.renderAn(); }, 250); }
      },
    }).then((res) => {
      if (this.an !== an || tok !== an.tok || !res) return;
      if (res.lines.length) an.lines = res.lines;
      an.final = true;
      this.renderAn();
    });
  }

  renderAn(note = '') {
    const an = this.an;
    if (!an) return;
    const c = an.chess;
    const ss = $('.side-status', this.el);
    const box = $('.an-box', this.el);
    let evalTxt = '…', cls = '', verdictTxt = 'thinking';
    if (c.isCheckmate()) { evalTxt = '#'; verdictTxt = c.turn() === this.solver ? 'you are mated' : 'checkmate!'; cls = c.turn() === this.solver ? 'bad' : 'good'; }
    else if (c.isGameOver()) { evalTxt = '½'; verdictTxt = 'draw'; }
    else if (an.lines[0]) {
      const sc = scoreFor(an.lines[0].score, c.turn(), this.solver);
      evalTxt = sc.txt; verdictTxt = verdict(sc).replace('the position is ', '').replace('you are ', '').replace('your opponent has', 'they have');
      cls = sc.val >= 120 ? 'good' : sc.val <= -120 ? 'bad' : '';
    }
    ss.className = 'side-status ' + cls;
    ss.innerHTML = `<div class="ss-icon">${esc(evalTxt)}</div><div class="ss-text">${esc(note || verdictTxt)}</div>`;
    if (!box) return;
    const depth = an.lines[0] ? an.lines[0].depth : 0;
    const lines = an.lines.map((l, i) => {
      const sc = scoreFor(l.score, c.turn(), this.solver);
      return `<div class="an-line" data-line="${i}"><b class="${sc.val >= 120 ? 'up' : sc.val <= -120 ? 'down' : ''}">${esc(sc.txt)}</b> ${esc(pvSan(c.fen(), l.pv, 8))}</div>`;
    }).join('');
    const side = this.solver === 'w' ? 'White' : 'Black';
    const elo = an.elo || 0;
    box.innerHTML = `<h3>🔍 Analysis board</h3>
      <p class="small muted">Move any piece to test an idea ("what if I play…?"). Scores are from your side (${side}): + good for you, − good for your opponent, M = forced mate.
      ${an.auto ? 'The computer answers for your opponent.' : 'You move both sides.'}</p>
      ${c.isGameOver() ? `<div class="msg ${cls}">${c.isCheckmate() ? 'Checkmate.' : 'Draw.'}</div>` : `<div class="an-lines">${lines || '<div class="muted small">Engine is thinking…</div>'}</div>
      <div class="small muted">Stockfish 19 · depth ${depth}${an.final ? '' : ' · thinking…'} · tap a line to see its first move</div>`}
      <div class="row gap wrap an-opts"><label class="small">Computer plays at <select id="an-elo">
        ${[[0, 'full strength'], [2200, '2200'], [1800, '1800'], [1500, '1500'], [1320, '1320 (weakest)']].map(([v, t]) => `<option value="${v}" ${v === elo ? 'selected' : ''}>${t}</option>`).join('')}
      </select></label><button class="btn small-btn" data-a="an-reset">↺ Back to puzzle position</button></div>`;
  }

  whyWrong(fen, uci) {
    const c = new Chess(fen);
    const me = c.turn(), opp = me === 'w' ? 'b' : 'w';
    const mv = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    if (c.isStalemate()) return 'That is stalemate — a draw! Always check that the opponent still has a legal move.';
    const att = c.attackers(mv.to, opp);
    const def = c.attackers(mv.to, me);
    if (att.length && !def.length && mv.piece !== 'k') return `Careful: your ${NAME[mv.piece]} on ${mv.to} could simply be captured.`;
    const exp = new Chess(fen);
    const u = this.p.moves[this.ply];
    const e = exp.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
    if (exp.inCheck() && !c.inCheck()) return 'There is a stronger, more forcing move. Did you look at every check?';
    if (e.captured && !mv.captured) return 'There is a stronger move. Did you look at every capture?';
    return 'Not the best move. Ask: what does your opponent\'s last move allow? Look for checks, captures and threats.';
  }

  fail() {
    if (this.failed) return;
    this.failed = true;
    this.record(0);
  }

  record(s) {
    if (this.recorded) return;
    this.recorded = true;
    const p = this.p;
    this.ratingDiff = S.record({ id: p.id, band: p.band, theme: this.opts.theme, themes: p.themes, pr: p.rating, s,
      ms: Date.now() - (this.t0 || Date.now()), mode: p.my ? 'mine' : this.opts.mode, rated: this.opts.rated && !p.my && !S.get().attempts[p.id] });
    if (this.opts.onRecord) this.opts.onRecord(s);
  }

  finish(ok) {
    this.done = true;
    this.board.setMovable(null);
    const s = this.failed ? 0 : this.hint >= 2 ? 0 : this.hint === 1 ? 0.5 : 1;
    if (ok && !this.failed) this.record(s);
    const solved = ok && !this.failed;
    if (solved) SND.win();
    this.result = { ok: solved, s: this.failed ? 0 : s, ms: Date.now() - this.t0 };
    if (!this.opts.quick) {
      this.lesson = explainLine(this.p.fen, this.p.moves);
      if (this.p.my && this.lesson.steps[0]) {
        const pre = new Chess(this.p.fen); pre.move({ from: this.p.moves[0].slice(0, 2), to: this.p.moves[0].slice(2, 4), promotion: this.p.moves[0][4] });
        let played = '';
        try { played = pre.move({ from: this.p.played.slice(0, 2), to: this.p.played.slice(2, 4), promotion: this.p.played[4] }).san; } catch { /* */ }
        this.lesson.steps[0].text = `From your sparring game. Here you played ${played}${this.p.cls ? ` (a ${this.p.cls})` : ''}${this.p.weak && WEAK[this.p.weak] ? ` — ${WEAK[this.p.weak][0].toLowerCase()}` : ''}.`;
        this.lesson.summary = this.p.weak && WEAK[this.p.weak] ? `Lesson: ${WEAK[this.p.weak][1]}` : 'Lesson: before every move, check what your opponent threatens and what you can attack.';
      }
      this.viewIdx = this.p.moves.length - 1;
    }
    this.setState(solved ? 'solved' : 'failed');
    if (this.lesson) this.showStep(this.viewIdx);
    if (ok && !this.opts.quick) this.showPop(solved); // you reached the end yourself
    if (this.opts.onDone) this.opts.onDone(this.result);
  }

  showPop(clean) {
    const d = this.ratingDiff;
    this.popEl.innerHTML = `<div class="pop-card">
      <div class="pop-icon ${clean ? '' : 'meh'}">${clean ? '✓' : '!'}</div>
      <div class="pop-title">${!clean ? 'Finished, with a mistake' : this.hint ? 'Solved with a hint' : 'Solved!'}</div>
      <div class="pop-sub">${fmtMs(this.result.ms)}${d ? ` · rating ${S.get().rating} <b class="${d > 0 ? 'up' : 'down'}">${d > 0 ? '+' : ''}${d}</b>` : ''}</div>
      ${this.opts.next !== false ? '<button class="btn primary block" data-a="next">Next puzzle →</button>' : ''}
      <button class="btn block" data-a="why">See why it works</button></div>`;
    this.popEl.classList.remove('hidden');
  }
  hidePop() { this.popEl.classList.add('hidden'); }

  // hint level 1: which piece, 2: which move, 3: full solution
  async useHint() {
    if (this.done || this.busy || !this.t0) return;
    const exp = this.p.moves[this.ply];
    this.hint++;
    if (this.hint === 1) {
      const pc = this.chess.get(exp.slice(0, 2));
      this.board.setMarks({ [exp.slice(0, 2)]: 'hint' });
      this.setState('hint', `Move your ${NAME[pc.type]} (highlighted). Where can it go to create a check, a capture or a big threat?`);
    } else if (this.hint === 2) {
      this.board.setArrows([{ from: exp.slice(0, 2), to: exp.slice(2, 4), color: 'g' }]);
      this.fail();
      const ex = explainMove(this.chess.fen(), exp, true);
      this.setState('hint', `Play ${ex.san}. ${ex.text}`);
    } else {
      this.fail();
      this.busy = true;
      this.board.setMovable(null); this.board.setMarks({}); this.board.setArrows([]);
      while (this.ply < this.p.moves.length && !this.dead) {
        this.playMove(this.p.moves[this.ply], this.ply % 2 ? 'me' : 'opp');
        this.ply++;
        await sleep(650);
      }
      this.busy = false;
      this.finish(false);
    }
  }

  showStep(i) {
    if (!this.lesson) return;
    this.viewIdx = i;
    const c = new Chess(this.p.fen);
    let mv;
    for (let k = 0; k <= i; k++) { const u = this.p.moves[k]; mv = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); }
    this.board.setPosition(c.board(), { lastMove: [mv.from, mv.to], check: kingInCheck(c) });
    this.board.setArrows(this.lesson.steps[i].arrows || []);
    this.board.setMarks({});
    this.el.querySelectorAll('[data-step]').forEach((d) => d.classList.toggle('cur', +d.dataset.step === i));
  }

  renderMoves() {
    const el = $('.moves', this.el);
    if (this.an) {
      const h = this.an.chess.history({ verbose: true });
      el.innerHTML = h.map((m, i) => {
        const num = m.before.split(' ')[5];
        const label = m.color === 'w' ? `${num}. ${m.san}` : `${num}… ${m.san}`;
        const extra = i >= this.an.startLen ? ' an' : '';
        return `<div class="mv ${m.color === this.solver ? 'me' : 'opp'}${extra}">${esc(label)}</div>`;
      }).join('');
      el.scrollTop = el.scrollHeight;
      return;
    }
    el.innerHTML = this.played.map((m) => {
      const mark = m.who === 'me' ? '<i class="ok">✓</i>' : m.who === 'bad' ? '<i class="bad">✗</i>' : m.who === 'ref' ? '<i class="bad">!</i>' : '';
      return `<div class="mv ${m.who}" ${m.i != null && this.lesson ? `data-step="${m.i}"` : ''}>${esc(m.label)}${mark}</div>`;
    }).join('');
    el.scrollTop = el.scrollHeight;
  }

  // updates the short status in the side column + the full panel
  setState(state, msg = '') {
    this.state = state; this.msg = msg;
    const st = {
      wait: ['', '…', 'Watch the opponent\'s move'],
      think: ['', '?', 'Your move'],
      think2: ['', '?', 'Your move again'],
      good: ['good', '✓', 'Correct!'],
      wrong: ['bad', '✗', 'Wrong move'],
      retry: ['', '?', 'Your move — try again'],
      hint: ['hint', '💡', 'Hint'],
      solved: ['good', '✓', this.hint ? 'Solved (hint)' : 'Solved!'],
      failed: ['bad', '✗', this.opts.quick ? 'Missed' : this.ply >= this.p.moves.length && this.hint < 2 ? 'Finished, 1+ mistake' : 'Not solved'],
      analysis: ['', '…', 'Engine'],
    }[state];
    $('.side-status', this.el).className = 'side-status ' + st[0];
    $('.side-status', this.el).innerHTML = `<div class="ss-icon">${st[1]}</div><div class="ss-text">${esc(st[2])}</div>`;
    let b = '';
    if (this.an) {
      b += `<button class="btn" data-a="an-best">💡 Best</button><button class="btn" data-a="an-undo">↶ Undo</button>
        <button class="btn" data-a="an-auto">🤖 ${this.an.auto ? 'Vs PC' : 'Free'}</button><button class="btn ghost" data-a="an-exit">✕ Exit</button>`;
    } else if (this.wrongWait) {
      b += '<button class="btn primary" data-a="tryagain">↺ Try again</button>';
      if (this.wrongWait.ref && this.wrongWait.plies === 1) b += '<button class="btn" data-a="showref">▶ Their reply</button>';
      b += '<button class="btn ghost" data-a="solution">👁 Solution</button>';
    } else if (!this.done) {
      if (!this.opts.quick) {
        b += `<button class="btn" data-a="hint">💡 ${this.hint === 0 ? 'Hint' : this.hint === 1 ? 'Show move' : 'Solution'}</button>`;
        if (this.hint === 0) b += '<button class="btn ghost" data-a="solution">👁 Solution</button>';
      }
    } else if (!this.opts.quick) {
      if (this.opts.next !== false) b += '<button class="btn primary" data-a="next">Next →</button>';
      b += '<button class="btn" data-a="retry">↺ Retry</button>';
      if (engineAvailable()) b += '<button class="btn" data-a="analyze">🔍 Analyze</button>';
      b += '<button class="btn ghost only-stacked" data-a="why">Why? ↓</button>';
    }
    $('.side-btns', this.el).innerHTML = b;
    this.renderMoves();
    this.renderPanel();
    if (this.an) this.renderAn();
  }

  renderPanel() {
    const p = this.p, o = this.opts, state = this.state, msg = this.msg;
    const th = o.theme && THEMES[o.theme] && o.theme !== 'mix' ? THEMES[o.theme] : null;
    const msgs = {
      wait: ['info', 'Watch your opponent\'s move — it is a mistake you can punish.'],
      think: ['info', 'Your turn. Find the best move.'],
      think2: ['info', 'Good — the opponent replied. Keep going: find the next move.'],
      good: ['good', '✓ Correct! Keep going…'],
      wrong: ['bad', '✗ ' + msg],
      retry: ['bad', '✗ ' + msg + ' Try again.'],
      hint: ['hint', '💡 ' + msg],
      solved: ['good', this.hint ? '✓ Solved with a hint.' : '✓ Solved! Well done.'],
      failed: ['bad', o.quick ? '✗ Missed — the green arrow shows the right move.' : 'Not solved this time — the solution is explained below. Study it, then try the next one.'],
    };
    const [cls, txt] = msgs[state] || ['info', ''];
    let h = this.an ? '<div class="an-box"></div>' : `<div class="msg ${cls}">${esc(txt)}</div>`;
    if (!this.done) {
      if (!o.quick) {
        h += `<details class="coach" ${S.get().games < 15 ? 'open' : ''}><summary>How to think (checklist)</summary>
          <ol class="cct"><li><b>Why</b> did the opponent play that? What does it attack, what did it stop defending?</li>
          <li><b>Checks</b> — list every check, even "crazy" ones.</li>
          <li><b>Captures</b> — every capture. Is anything undefended?</li>
          <li><b>Threats</b> — moves that attack something big or threaten mate.</li>
          <li><b>Calculate</b> the opponent's best reply before you move.</li></ol></details>`;
        if (th && !o.hideThemes) {
          h += `<details class="coach"><summary>What to look for: ${esc(th.name)}</summary><p>${esc(th.what)}</p><ul>${th.spot.map((s) => `<li>${esc(s)}</li>`).join('')}</ul></details>`;
        }
      }
    } else if (this.lesson) {
      const diff = this.ratingDiff;
      if (diff) h += `<div class="rdiff ${diff > 0 ? 'up' : 'down'}">Your rating: ${S.get().rating} (${diff > 0 ? '+' : ''}${diff})</div>`;
      h += `<h3 class="why-title">Why it works</h3><div class="steps">` + this.lesson.steps.map((st) =>
        `<div class="step ${st.mine ? 'mine' : 'theirs'}" data-step="${st.i}"><div class="san">${esc(st.label)}</div><div class="why">${esc(st.text || '')}</div></div>`).join('') + '</div>';
      h += `<div class="summary">${esc(this.lesson.summary)}</div>`;
      h += '<div class="muted small">Tap a move to see that position on the board. ← → keys also work.</div>';
      h += `<h3>Themes in this puzzle</h3><div class="chips">${p.themes.split(' ').filter((t) => THEMES[t]).map((t) => `<a class="chip" href="#/learn/${t}" data-lesson="${t}">${esc(THEMES[t].name)}</a>`).join('')}</div>`;
      const first = p.themes.split(' ').find((t) => THEMES[t] && THEMES[t].group && THEMES[t].group !== 'time' && THEMES[t].group !== 'phase');
      if (first) h += `<div class="lesson"><b>${esc(THEMES[first].name)}:</b> ${esc(THEMES[first].why)}</div>`;
      h += `<div class="row gap wrap">${engineAvailable() && !this.an ? '<button class="btn" data-a="analyze">🔍 Analyze / play on vs computer</button>' : ''}
        <a class="btn ghost" href="https://lichess.org/training/${p.id}" target="_blank" rel="noopener">Open on Lichess ↗</a></div>`;
    }
    this.panel.innerHTML = h;
  }

  onClick(e) {
    const step = e.target.closest('[data-step]');
    if (step && this.done && this.lesson) { if (this.an) this.exitAnalysis(); this.hidePop(); return this.showStep(+step.dataset.step); }
    const ln = e.target.closest('[data-line]');
    if (ln && this.an) {
      const l = this.an.lines[+ln.dataset.line];
      if (l) this.board.setArrows(l.pv.slice(0, 2).map((u, i) => ({ from: u.slice(0, 2), to: u.slice(2, 4), color: i ? 'b' : 'g' })));
      return;
    }
    const les = e.target.closest('[data-lesson]');
    if (les) { e.preventDefault(); return openLesson(les.dataset.lesson); }
    if (e.target === this.popEl) return this.hidePop();
    const a = e.target.closest('[data-a]');
    if (!a) return;
    const act = a.dataset.a;
    if (act === 'hint') this.useHint();
    if (act === 'solution') { if (this.wrongWait) this.tryAgain(); this.hint = 2; this.useHint(); }
    if (act === 'tryagain') this.tryAgain();
    if (act === 'showref') this.showRefutation();
    if (act === 'analyze') { this.enterAnalysis(); window.scrollTo({ top: 0, behavior: 'smooth' }); }
    if (this.an) {
      if (act === 'an-exit') this.exitAnalysis();
      if (act === 'an-undo') this.anUndo();
      if (act === 'an-reset') this.enterAnalysis();
      if (act === 'an-auto') {
        if (this.an.busy) { this.an.tok = Symbol(); this.an.busy = false; stopEngine(); }
        this.an.auto = !this.an.auto; this.setState('analysis'); this.anShow(); this.anContinue();
      }
      if (act === 'an-best') {
        const l = this.an.lines[0];
        if (l) this.board.setArrows([{ from: l.pv[0].slice(0, 2), to: l.pv[0].slice(2, 4), color: 'g' }]);
      }
    }
    if (act === 'retry') this.start(this.p, true);
    if (act === 'why') { this.hidePop(); $('.why-title', this.el)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
    if (act === 'next' && this.opts.onNext) { this.hidePop(); this.opts.onNext(); }
  }

  key(e) {
    if (!this.done || !this.lesson || this.an) return;
    if (e.key === 'ArrowLeft' && this.viewIdx > 0) this.showStep(this.viewIdx - 1);
    if (e.key === 'ArrowRight' && this.viewIdx < this.p.moves.length - 1) this.showStep(this.viewIdx + 1);
    if ((e.key === 'n' || e.key === 'Enter') && this.opts.onNext) { this.hidePop(); this.opts.onNext(); }
    if (e.key === 'Escape') this.hidePop();
  }
}

// ---------------------------------------------------------------- modal (settings, lessons) — opens over the puzzle, so you never lose it
function openModal(html, onClose, title = '') {
  closeModal();
  const m = document.createElement('div');
  m.className = 'modal';
  const back = $('.coach-game') ? 'Done — back to the game' : $('.play') ? 'Done — back to the puzzle' : 'Done';
  m.innerHTML = `<div class="sheet"><div class="sheet-bar"><span class="t">${esc(title)}</span><button class="x" aria-label="Close">✕ Close</button></div>
    <div class="sheet-body">${html}</div><button class="btn primary done x">${back}</button></div>`;
  document.body.appendChild(m);
  document.body.classList.add('noscroll');
  const close = () => { m.remove(); document.body.classList.remove('noscroll'); if (onClose) onClose(); };
  m._close = close;
  m.addEventListener('click', (e) => { if (e.target === m || e.target.closest('.x') || e.target.closest('a[href^="#"]')) close(); });
  return $('.sheet-body', m);
}
function closeModal() { const m = $('.modal'); if (m) m._close(); }
function openLesson(k) { openModal(lessonHTML(k), null, 'Lesson'); }

// ---------------------------------------------------------------- router
let current = null; // active runner/cleanup
function cleanup() {
  if (current && current.destroy) current.destroy();
  current = null;
  document.onkeydown = null;
}
function nav(hash) { location.hash = hash; }
window.addEventListener('hashchange', route);

const PLAY_ROUTES = ['set', 'smart', 'review', 'p', 'placement', 'rush', 'exam'];
const LAST_KEY = 'chesspuzzles.last';

// a floating "back to your puzzle" button on every non-puzzle page
function updateResume(r) {
  let btn = $('#resume');
  const last = localStorage.getItem(LAST_KEY);
  if (!last || PLAY_ROUTES.includes(r)) { if (btn) btn.remove(); return; }
  const [kind, b, theme, n] = last.replace('#/', '').split('/');
  const label = kind === 'set' ? `Back to puzzle · ${b} ${themeName(theme)}${n != null ? ` #${+n + 1}` : ''}` : kind === 'smart' ? 'Back to smart training' : 'Back to review';
  if (!btn) { btn = document.createElement('a'); btn.id = 'resume'; document.body.appendChild(btn); }
  btn.href = last;
  btn.textContent = '▶ ' + label;
}

async function route() {
  if (MATCH && !['#/spar/play', '#/', '#/results', '#/settings'].includes(location.hash)) history.replaceState(null, '', '#/spar/play'); // match.html: the game, its home, results, settings
  cleanup();
  closeModal();
  const fresh = app.cloneNode(false); delete fresh.dataset.peek;
  app.replaceWith(fresh);
  app = fresh;
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  const [r, a, b, c, d] = parts;
  if (['set', 'smart', 'review'].includes(r)) localStorage.setItem(LAST_KEY, location.hash);
  updateResume(r);
  const tab = !r ? 'home' : ['play', 'coach', 'spar', 'duo', 'bots'].includes(r) ? 'play' : ['openings', 'trap', 'workout'].includes(r) ? 'openings' : ['you', 'stats', 'settings', 'learn', 'test'].includes(r) ? 'you' : 'puzzles';
  document.querySelectorAll('.tabbar a').forEach((x) => x.classList.toggle('on', x.dataset.tab === tab));
  const navKey = ['coach', 'spar', 'duo', 'bots'].includes(r) ? 'play' : ['openings', 'trap', 'workout'].includes(r) ? 'openings' : r === 'mine' || r === 'review' ? '' : r || '';
  document.querySelectorAll('.nav a').forEach((x) => x.classList.toggle('on', (x.getAttribute('href') || '').replace('#/', '') === navKey));
  window.scrollTo(0, 0);
  try {
    if (MATCH && (!r || r === 'results')) return (await import('./matchpage.js')).viewMatch(app, r);
    if (!r) return hubHome(app, { ratingBadge, bandOf, themeName, THEMES });
    if (r === 'play') return viewPlay(app, { ratingBadge });
    if (r === 'you') return viewYou(app);
    if (r === 'bots') {
      if (a !== 'play') { const off = viewBots(app, { openModal, closeModal, toast }); current = { destroy: off }; return; }
      const game = new LadderGame(app, { SND, applyBoardSettings });
      current = game;
      document.onkeydown = (e) => game.key(e);
      return;
    }
    if (r === 'levels') return await viewLevels();
    if (r === 'level') return await viewLevel(+a);
    if (r === 'set') return await viewSet(+a, b, c ? +c : null);
    if (r === 'p') return await viewSingle(/^\d+$/.test(a) ? +a : a, b);
    if (r === 'smart') return await viewSmart();
    if (r === 'test') return viewTestMenu();
    if (r === 'placement') return await viewPlacement();
    if (r === 'rush') return await viewRush(a);
    if (r === 'exam') return await viewExam(a);
    if (r === 'review') return await viewReview();
    if (r === 'learn') return a ? viewTheme(a) : viewLearn();
    if (r === 'stats') return await viewStats();
    if (r === 'openings') {
      if (!a) return await viewOpenings(app);
      if (!b) return await viewOpening(app, a);
      if (b === 'puzzles') return await viewOpPuzzles(a, c, d);
      const t = new OpeningTrainer(app, { SND, applyBoardSettings, id: a, color: b, mode: c });
      current = t;
      document.onkeydown = (e) => t.key(e);
      return;
    }
    if (r === 'mine') return await viewMine();
    if (r === 'coach' || r === 'spar') {
      if (a !== 'play') {
        if (r === 'spar') return viewSparSetup(app);
        viewCoachSetup(app);
        return app.insertAdjacentHTML('afterbegin', playTabs('coach'));
      }
      const game = new (r === 'spar' ? SparGame : CoachGame)(app, { SND, applyBoardSettings });
      current = game;
      document.onkeydown = (e) => game.key(e);
      return;
    }
    if (r === 'duo') {
      if (a !== 'play') return viewDuoSetup(app);
      const game = new DuoGame(app, { SND, applyBoardSettings });
      current = game;
      document.onkeydown = (e) => game.key(e);
      return;
    }
    if (r === 'trap') {
      const t = new TrapTrainer(app, { SND, applyBoardSettings, id: a, color: b });
      current = t;
      document.onkeydown = (e) => t.key(e);
      return;
    }
    if (r === 'workout') return await viewWorkout();
    if (r === 'settings') return renderSettings(app);
    hubHome(app, { ratingBadge, bandOf, themeName, THEMES });
  } catch (err) {
    console.error(err);
    app.innerHTML = `<div class="card"><h2>Something went wrong</h2><p>${esc(err.message)}</p><p class="muted">If you are offline, open the app once online so the puzzles can be saved.</p><a class="btn" href="#/">Home</a></div>`;
  }
}

function ratingBadge() {
  const st = S.get();
  const prov = st.rd > 110 ? '?' : '';
  return `${st.rating}${prov}`;
}

// ---------------------------------------------------------------- home
async function viewHome() {
  const st = S.get();
  const today = S.todayCount(), goal = st.settings.dailyGoal;
  const due = S.dueReviews().length;
  const myBand = bandOf(st.rating);
  const stats = S.themeStats();
  const weak = Object.entries(stats).filter(([k, v]) => THEMES[k] && THEMES[k].group && THEMES[k].group !== 'time' && THEMES[k].group !== 'phase' && v.n >= 4)
    .map(([k, v]) => [k, v.ok / v.n, v.n]).sort((x, y) => x[1] - y[1]).slice(0, 3);
  const isNew = st.games === 0 && st.tests.length === 0;

  app.innerHTML = `
    ${isNew ? `<div class="card hero"><h2>Welcome! 👋</h2>
      <p>This app trains you with <b>real puzzles from rated games</b>, from 800 to 2400, sorted by level and by theme — and after each one it explains <b>what to do and why</b>.</p>
      <p><b>Start here:</b> take the 20-puzzle placement test (~10–15 min) so the app knows your level. Or set it yourself in Settings.</p>
      <div class="row gap wrap"><a class="btn primary" href="#/placement">Take the placement test</a><a class="btn" href="#/learn">How to use this app</a></div></div>` : ''}
    <div class="grid2">
      <div class="card stat-card">
        <div class="row gap wrap rt-pair"><div><div class="muted small">🧩 Puzzle rating</div><div class="big">${ratingBadge()}</div></div>
        <div><div class="muted small">♟ Game rating</div><div class="big g">${st.grating != null ? st.grating : '—'}</div></div></div>
        <div class="muted small">${st.rd > 110 ? 'Provisional — keeps adjusting as you solve' : levelName(myBand) + ' level'} · ${st.games} rated puzzles</div>
        <div class="progress"><div style="width:${Math.min(100, (today / goal) * 100)}%"></div></div>
        <div class="small">Today: <b>${today}</b> / ${goal} puzzles ${today >= goal ? '✅' : ''} · 🔥 ${S.streakDays()}-day streak</div>
      </div>
      <div class="card">
        <a class="btn primary block" href="#/smart">▶ Smart training <span class="small">— puzzles at your level, focused on your weak spots</span></a>
        <a class="btn block" href="#/levels">📚 Train by level & theme <span class="small">— 800 → 2400</span></a>
        <a class="btn block" href="#/spar">🥊 Sparring <span class="small">— real games vs a bot that follows your level (${S.spar().level != null ? S.spar().level : 'new'})</span></a>
        <a class="btn block" href="#/coach">🤖 Play with a coach <span class="small">— it stops you when you blunder</span></a>
        <a class="btn block" href="#/duo">👥 Two players <span class="small">— play a friend on one iPad, with live score and suggestions</span></a>
        <a class="btn block" href="#/openings">📖 Openings <span class="small">— learn the main openings move by move, White & Black</span></a>
        <a class="btn block" href="#/workout">⚡ Opening workout <span class="small">— 8 quick tasks: theory, opening tactics, traps</span></a>
        <a class="btn block" href="#/test">🎯 Test my skills <span class="small">— placement test, timed rush, exams</span></a>
        <a class="btn block" href="#/review">🔁 Review mistakes <span class="small">${due ? `— <b>${due}</b> due today` : '— nothing due'}</span></a>
      </div>
    </div>
    <div class="card">
      <h3>Suggested for you</h3>
      ${weak.length ? `<p class="muted">Your weakest themes so far (accuracy):</p><div class="row gap wrap">${weak.map(([k, acc]) =>
        `<a class="btn" href="#/set/${myBand}/${k}">${esc(themeName(k))} · ${Math.round(acc * 100)}%</a>`).join('')}</div>`
      : `<p class="muted">Solve a few puzzles and I'll find your weak spots. A good start for ~1000–1200:</p>
         <div class="row gap wrap">${['mateIn1', 'hangingPiece', 'fork', 'pin'].map((k) => `<a class="btn" href="#/set/${myBand}/${k}">${esc(themeName(k))} @ ${myBand}</a>`).join('')}</div>`}
      <p class="small muted">Tip: train mostly at your level (${myBand}) and 100–200 above it. Too easy = no learning; too hard = guessing.</p>
    </div>`;
}

// ---------------------------------------------------------------- levels
async function viewLevels() {
  const idx = await loadIndex();
  const st = S.get();
  const myBand = bandOf(st.rating);
  const solvedBy = {};
  for (const h of st.history) if (h.s === 1) solvedBy[h.band] = (solvedBy[h.band] || new Set()).add(h.id);
  app.innerHTML = `<div class="card"><h2>Choose a level</h2>
    <p class="muted">Each level is a 100-point rating range (e.g. <b>1200</b> = puzzles rated 1150–1249). Inside each level the puzzles are split by theme, ~20 per theme. Your level is <b>${myBand}</b>.</p></div>
    <div class="bands">${BANDS.map((b) => {
      const n = (solvedBy[b] && solvedBy[b].size) || 0;
      const rel = b - myBand;
      const tag = rel === 0 ? 'Your level' : rel > 0 && rel <= 200 ? 'Stretch' : rel < 0 && rel >= -100 ? 'Warm-up' : '';
      return `<a class="band ${rel === 0 ? 'mine' : ''}" href="#/level/${b}"><div class="bn">${b}</div><div class="small">${levelName(b)}</div>
        <div class="small muted">${Object.keys(idx.bands[b] || {}).length - 1} themes${n ? ` · ✓${n}` : ''}</div>${tag ? `<div class="tag">${tag}</div>` : ''}</a>`;
    }).join('')}</div>`;
}

async function viewLevel(b) {
  const idx = await loadIndex();
  const counts = idx.bands[b] || {};
  const d = await loadBand(b);
  const prog = (theme) => {
    const ids = (d.byTheme[theme] || []).map((i) => d.list[i].id);
    const ok = ids.filter((id) => statusOf(id) === 'ok').length;
    const tried = ids.filter((id) => statusOf(id) !== 'new').length;
    return { ok, tried, n: ids.length };
  };
  const tile = (k) => {
    const t = THEMES[k], pr = prog(k);
    if (!pr.n) return '';
    return `<a class="tile" href="#/set/${b}/${k}"><div class="tn">${esc(t.name)}</div><div class="small muted">${esc(t.short)}</div>
      <div class="progress thin"><div style="width:${(pr.ok / pr.n) * 100}%"></div></div><div class="small">${pr.ok}/${pr.n} solved${pr.tried > pr.ok ? ` · ${pr.tried - pr.ok} missed` : ''}</div></a>`;
  };
  const i = BANDS.indexOf(b);
  app.innerHTML = `<div class="card"><div class="row between"><a class="btn ghost" href="#/levels">← Levels</a>
      <div class="row gap">${i > 0 ? `<a class="btn ghost" href="#/level/${b - 100}">← ${b - 100}</a>` : ''}${i < BANDS.length - 1 ? `<a class="btn ghost" href="#/level/${b + 100}">${b + 100} →</a>` : ''}</div></div>
      <h2>Level ${b} <span class="muted small">${levelName(b)} · puzzles rated ${b - 50}–${b + 49}</span></h2>
      <div class="tiles">${tile('mix')}</div></div>
    ${GROUPS.map((g) => {
      const tiles = Object.keys(THEMES).filter((k) => THEMES[k].group === g.key && counts[k]).map(tile).join('');
      return tiles ? `<div class="card"><h3>${g.icon} ${esc(g.name)}</h3><p class="muted small">${esc(g.blurb)}</p><div class="tiles">${tiles}</div></div>` : '';
    }).join('')}`;
}

// ---------------------------------------------------------------- set player (band + theme, ~20 puzzles)
async function viewSet(b, theme, n) {
  const list = await puzzlesOf(b, theme);
  if (!list.length) throw new Error('No puzzles for this theme at this level.');
  if (n == null) {
    const firstNew = list.findIndex((p) => statusOf(p.id) === 'new');
    n = firstNew >= 0 ? firstNew : 0;
  }
  n = Math.max(0, Math.min(list.length - 1, n));
  localStorage.setItem(LAST_KEY, `#/set/${b}/${theme}/${n}`);
  app.innerHTML = `<div class="set-head card slim"><div class="row between wrap gap">
      <div><a href="#/level/${b}" class="muted">← Level ${b}</a> · <b>${esc(themeName(theme))}</b> · puzzle ${n + 1}/${list.length}</div>
      <div class="dots">${list.map((p, i) => `<a href="#/set/${b}/${theme}/${i}" class="dot ${statusOf(p.id)} ${i === n ? 'cur' : ''}" title="${i + 1}"></a>`).join('')}</div>
    </div></div><div id="runner"></div>`;
  const next = () => {
    const after = list.findIndex((p, i) => i > n && statusOf(p.id) !== 'ok');
    if (after >= 0) nav(`#/set/${b}/${theme}/${after}`);
    else if (n < list.length - 1) nav(`#/set/${b}/${theme}/${n + 1}`);
    else nav(`#/level/${b}`);
  };
  const runner = new Runner($('#runner'), {
    theme, mode: 'set', hideThemes: theme === 'mix', onNext: next,
    onDone: (res) => {
      const dot = document.querySelectorAll('.dots .dot')[n];
      if (dot) dot.className = `dot ${statusOf(list[n].id)} cur`;
      if (res.ok && S.get().settings.autoNext) setTimeout(() => { if (current === runner) next(); }, 1500);
    },
  });
  current = runner;
  document.onkeydown = (e) => runner.key(e);
  runner.start(list[n]);
}

async function viewSingle(b, id) {
  const d = await loadBand(b);
  const p = d.byId[id];
  if (!p) throw new Error('Puzzle not found');
  app.innerHTML = `<div class="card slim"><a href="javascript:history.back()" class="muted">← Back</a> · Puzzle ${esc(id)} (level ${b})</div><div id="runner"></div>`;
  const runner = new Runner($('#runner'), { mode: 'single', onNext: () => history.back() });
  current = runner;
  document.onkeydown = (e) => runner.key(e);
  runner.start(p);
}

// ---------------------------------------------------------------- smart training
async function weightedTheme(band) {
  const d = await loadBand(band);
  const stats = S.themeStats();
  const keys = Object.keys(d.byTheme).filter((k) => THEMES[k] && THEMES[k].group && THEMES[k].group !== 'phase');
  const w = keys.map((k) => {
    const s = stats[k];
    const acc = s && s.n >= 3 ? s.ok / s.n : 0.6;
    const fromGames = 1 + Math.min(1.5, ((S.get().spar && S.get().spar.weakThemes[k]) || 0) / 4); // weaknesses seen in your sparring games
    return Math.max(0.15, 1.2 - acc) * (k === 'endgame' || k === 'oneMove' ? 0.5 : 1) * fromGames;
  });
  let r = Math.random() * w.reduce((a, x) => a + x, 0);
  for (let i = 0; i < keys.length; i++) { r -= w[i]; if (r <= 0) return keys[i]; }
  return keys[0];
}

async function smartPick() {
  const st = S.get();
  const roll = Math.random();
  const off = roll < 0.2 ? -100 : roll < 0.65 ? 0 : roll < 0.9 ? 100 : 200;
  const band = Math.max(800, Math.min(2400, bandOf(st.rating) + off));
  const theme = await weightedTheme(band);
  const list = await puzzlesOf(band, theme);
  const fresh = list.filter((p) => statusOf(p.id) === 'new');
  const d = await loadBand(band);
  const p = fresh.length ? pick(fresh) : pick(d.list.filter((x) => statusOf(x.id) === 'new')) || pick(list);
  return { p, theme };
}

async function viewSmart() {
  app.innerHTML = `<div class="card slim"><div class="row between"><div><b>Smart training</b> <span class="muted small">— adapts to your rating, more puzzles from your weak themes. The theme is hidden, like in a real game.</span></div><div class="small" id="sess"></div></div></div><div id="runner"></div>`;
  let n = 0, ok = 0;
  const SMART_KEY = 'chesspuzzles.smart';
  const go = async (resume) => {
    let saved = resume ? JSON.parse(localStorage.getItem(SMART_KEY) || 'null') : null;
    let p = saved && (await loadBand(saved.band)).byId[saved.id], theme = saved && saved.theme;
    if (!p) ({ p, theme } = await smartPick());
    localStorage.setItem(SMART_KEY, JSON.stringify({ band: p.band, id: p.id, theme }));
    runner.opts.theme = theme;
    runner.start(p);
  };
  const runner = new Runner($('#runner'), {
    mode: 'smart', hideThemes: true,
    onNext: () => go(false),
    onDone: (res) => { n++; if (res.ok) ok++; $('#sess').textContent = `This session: ${ok}/${n}`; localStorage.removeItem(SMART_KEY); },
  });
  current = runner;
  document.onkeydown = (e) => runner.key(e);
  go(true);
}

// ---------------------------------------------------------------- puzzles from your own games
async function viewMine() {
  const list = myPuzzleList().sort((a, b) => b.t - a.t);
  if (!list.length) {
    app.innerHTML = '<div class="card"><h2>🧩 Puzzles from your games</h2><p>None yet. Every mistake you make in a sparring game is saved here as a puzzle.</p><a class="btn primary" href="#/spar">🥊 Play a sparring game</a></div>';
    return;
  }
  app.innerHTML = `<div class="card slim"><b>🧩 Puzzles from your games</b> · <span id="mine-n">1</span>/${list.length} · <span class="muted small">newest first · any move as good as the best one also counts</span></div><div id="runner"></div>`;
  let i = 0;
  const go = () => {
    if (i >= list.length) { app.innerHTML = '<div class="card"><h2>Done ✅</h2><p>You went through all the positions from your games.</p><a class="btn primary" href="#/spar">🥊 Sparring</a></div>'; return; }
    $('#mine-n').textContent = i + 1;
    runner.opts.theme = 'myGame';
    runner.start(list[i++]);
  };
  const runner = new Runner($('#runner'), { mode: 'mine', rated: false, onNext: go });
  current = runner;
  document.onkeydown = (e) => runner.key(e);
  go();
}

// ---------------------------------------------------------------- puzzles from one opening (#/openings/<id>/puzzles/<color>/<mine|theirs>)
// pick n puzzles near your rating, unseen first
function pickNear(list, n, rating, exclude = new Set()) {
  const att = S.get().attempts;
  const fresh = list.filter((p) => !att[p.id] && !exclude.has(p.id));
  const pool = (fresh.length >= n ? fresh : list.filter((p) => !exclude.has(p.id)))
    .map((p) => [Math.abs(p.rating - rating) + Math.random() * 120, p]).sort((x, y) => x[0] - y[0]).slice(0, Math.max(n * 3, 12)).map((x) => x[1]);
  const out = [];
  while (out.length < n && pool.length) out.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
  return out.sort((x, y) => x.rating - y.rating);
}
async function viewOpPuzzles(id, color, kind) {
  color = color === 'b' ? 'b' : 'w';
  kind = kind === 'theirs' ? 'theirs' : 'mine';
  const [idx, d] = await Promise.all([loadOpIndex(), loadBand('op:' + id)]);
  const meta = idx.find((x) => x.id === id) || { name: id };
  const solver = kind === 'mine' ? color : color === 'w' ? 'b' : 'w';
  const list = pickNear(d.list.filter((p) => p.solver === solver), 10, S.get().rating);
  const head = kind === 'mine' ? `⚔️ <b>${esc(meta.name)}</b> · your chances as ${color === 'w' ? 'White' : 'Black'}`
    : `🛡 <b>${esc(meta.name)}</b> · their tricks: you play ${solver === 'w' ? 'White' : 'Black'} to see what to watch out for`;
  app.innerHTML = `<div class="card slim">${head} · <span id="opz-n">1</span>/${list.length} · <span id="opz-s" class="muted small"></span></div><div id="runner"></div>`;
  let i = 0, ok = 0;
  const st = puzStat(id, color, kind);
  const go = () => {
    if (i >= list.length) {
      app.innerHTML = `<div class="card"><h2>Done ✅ ${ok}/${list.length}</h2><p>${kind === 'mine' ? 'These are the tactics you can win with in this opening.' : 'These are the tricks your opponents can use against you in this opening — now you know what to look out for.'}</p>
        <div class="row gap wrap"><button class="btn primary" id="opz-more">🔁 10 more</button>
        <a class="btn" href="#/openings/${id}/puzzles/${color}/${kind === 'mine' ? 'theirs' : 'mine'}">${kind === 'mine' ? '🛡 Their tricks' : '⚔️ Your chances'}</a><a class="btn ghost" href="#/openings/${id}">← ${esc(meta.name)}</a></div></div>`;
      $('#opz-more').onclick = () => route();
      return;
    }
    $('#opz-n').textContent = i + 1;
    runner.start(list[i++]);
  };
  const runner = new Runner($('#runner'), {
    mode: 'opening', theme: 'opening', onNext: go,
    onDone: (res) => { st.n++; if (res.ok) { st.ok++; ok++; } S.save(); $('#opz-s').textContent = `${ok}/${i} solved`; },
  });
  current = runner;
  document.onkeydown = (e) => runner.key(e);
  go();
}

// ---------------------------------------------------------------- opening workout (#/workout): 8 short mixed tasks
async function viewWorkout() {
  const o = S.op(), st = S.get();
  if (!o.workouts) o.workouts = [];
  let mine = Object.entries(o.prog).sort((x, y) => y[1].t - x[1].t).map(([k, p]) => { const [id, c] = k.split(':'); return { id, c, p }; });
  if (!mine.length) mine = [{ id: 'italian', c: 'w', p: null }, { id: 'caro', c: 'b', p: null }];
  mine = mine.slice(0, 6);
  const idx = await loadOpIndex();
  const nm = (id) => (idx.find((x) => x.id === id) || { name: id }).name;
  const rnd = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const byDue = mine.slice().sort((x, y) => dueOf(y.p) - dueOf(x.p));
  const used = new Set();
  const puzzleTask = async (kind, early) => {
    const m = rnd(mine);
    const d = await loadBand('op:' + m.id).catch(() => null);
    if (!d) return null;
    const solver = kind === 'mine' ? m.c : m.c === 'w' ? 'b' : 'w';
    let pool = d.list.filter((p) => p.solver === solver);
    if (early === 'mid') pool = pool.filter((p) => +p.fen.split(' ')[5] >= 10);
    const [p] = pickNear(pool, 1, st.rating, used);
    if (!p) return null;
    used.add(p.id);
    return { type: 'puzzle', kind, p, label: `${kind === 'mine' ? '⚔️ Your chance' : '🛡 Their trick'} · ${nm(m.id)}${early === 'mid' ? ' · early middlegame' : ''}` };
  };
  const trapTask = () => {
    const cands = mine.flatMap((m) => trapsFor(m.id).map((t) => ({ t, c: m.c })));
    const all = cands.length ? cands : TRAPS.map((t) => ({ t, c: t.side }));
    const todo = all.filter((x) => !(trapStat(x.t, x.c) || {}).last);
    const x = rnd(todo.length ? todo : all);
    return { type: 'trap', id: x.t.id, c: x.c, label: `${x.c === x.t.side ? '🪤 Spring the trap' : '🛡 Avoid the trap'} · ${x.t.name}` };
  };
  const line = (m) => ({ type: 'line', id: m.id, c: m.c, label: `🎯 Theory · ${nm(m.id)} as ${m.c === 'w' ? 'White' : 'Black'}` });
  const tasks = [line(byDue[0]), await puzzleTask('mine'), await puzzleTask('mine'), trapTask(), await puzzleTask('theirs'),
    line(byDue[1] || byDue[0]), await puzzleTask('mine', 'mid'), await puzzleTask('theirs', 'mid')].filter(Boolean);
  app.innerHTML = '<div class="card slim wk-head"><div id="wk-t"></div><div class="progress"><div id="wk-p"></div></div></div><div id="wk-body"></div>';
  let i = 0, cur = null;
  const res = [];
  const done = (ok) => { res.push(!!ok); i++; run(); };
  const run = () => {
    if (cur && cur.destroy) cur.destroy();
    cur = null;
    if (i >= tasks.length) {
      const ok = res.filter(Boolean).length;
      o.workouts.push({ t: Date.now(), ok, n: tasks.length });
      S.save();
      app.innerHTML = `<div class="card"><h2>⚡ Workout done: ${ok}/${tasks.length}</h2>
        <div class="steps">${tasks.map((t, k) => `<div class="step ${res[k] ? 'mine' : 'theirs'}"><div class="san">${res[k] ? '✓' : '✗'} ${esc(t.label)}</div></div>`).join('')}</div>
        <p class="small muted">✗ = needed a hint, a second try, or missed. Those come back: theory moves through spaced repetition, missed puzzles in Review.</p>
        <div class="row gap wrap"><button class="btn primary" id="wk-again">⚡ Another workout</button><a class="btn" href="#/openings">📖 Openings</a><a class="btn ghost" href="#/stats">📈 Stats</a></div></div>`;
      $('#wk-again').onclick = () => route();
      return;
    }
    const t = tasks[i];
    $('#wk-t').innerHTML = `⚡ <b>Workout</b> · task ${i + 1}/${tasks.length} · ${esc(t.label)}`;
    $('#wk-p').style.width = `${(i / tasks.length) * 100}%`;
    // a fresh element per task, so listeners of finished tasks can't fire again
    const wrap = $('#wk-body');
    wrap.innerHTML = '';
    const body = document.createElement('div');
    wrap.appendChild(body);
    if (t.type === 'line') cur = new OpeningTrainer(body, { SND, applyBoardSettings, id: t.id, color: t.c, mode: 'practice', depth: 's', onEnd: (r) => done(r.ok) });
    else if (t.type === 'trap') cur = new TrapTrainer(body, { SND, applyBoardSettings, id: t.id, color: t.c, onEnd: (r) => done(r.ok) });
    else {
      let ok = false;
      cur = new Runner(body, { mode: 'opening', theme: 'opening', onDone: (r) => { ok = r.ok; const s2 = puzStat(t.p.band.slice(3), t.kind === 'mine' ? t.p.solver : t.p.solver === 'w' ? 'b' : 'w', t.kind); s2.n++; if (r.ok) s2.ok++; S.save(); }, onNext: () => done(ok) });
      cur.start(t.p);
    }
  };
  current = { destroy: () => { if (cur && cur.destroy) cur.destroy(); }, key: (e) => cur && cur.key && cur.key(e) };
  document.onkeydown = (e) => current.key(e);
  run();
}

// ---------------------------------------------------------------- review (spaced repetition)
async function viewReview() {
  const due = S.dueReviews();
  const all = Object.keys(S.get().review).length;
  if (!due.length) {
    app.innerHTML = `<div class="card"><h2>🔁 Review mistakes</h2><p>Nothing to review right now. ${all ? `${all} puzzle(s) are scheduled for later.` : ''}</p>
      <p class="muted">Every puzzle you miss comes back after 1 day, then 3, 7 and 21 days once you solve it. Repetition is how patterns stick.</p><a class="btn primary" href="#/smart">Smart training</a></div>`;
    return;
  }
  app.innerHTML = `<div class="card slim"><b>Review</b> · <span id="rv-left">${due.length}</span> left · <span class="muted small">puzzles you missed before</span></div><div id="runner"></div>`;
  let i = 0;
  const go = async () => {
    if (i >= due.length) { app.innerHTML = `<div class="card"><h2>Review done ✅</h2><p>Great work. Come back tomorrow for the next batch.</p><a class="btn primary" href="#/">Home</a></div>`; return; }
    const it = due[i];
    const d = await loadBand(it.band);
    const p = d.byId[it.id];
    i++;
    $('#rv-left').textContent = due.length - i + 1;
    if (!p) return go();
    runner.opts.theme = it.theme;
    runner.start(p);
  };
  const runner = new Runner($('#runner'), { mode: 'review', rated: false, onNext: go });
  current = runner;
  document.onkeydown = (e) => runner.key(e);
  go();
}

// ---------------------------------------------------------------- tests
function viewTestMenu() {
  const st = S.get();
  const lastTest = st.tests[st.tests.length - 1];
  const myBand = bandOf(st.rating);
  app.innerHTML = `
    <div class="card"><h2>🎯 Test your skills</h2><p class="muted">Tests are separate from training: they measure, training improves. Do a placement test every few weeks to see your progress.</p></div>
    <div class="grid2">
      <div class="card"><h3>📏 Placement test</h3><p>20 mixed puzzles that adapt to you: solve one and the next is harder, miss one and it gets easier. At the end you get an estimated rating and a theme-by-theme report.</p>
        <p class="small muted">No time limit — think as in a real game. ~10–15 minutes.${lastTest ? ` Last result: <b>${lastTest.rating}</b> (${shortDate(lastTest.t)})` : ''}</p>
        <a class="btn primary" href="#/placement">Start placement test</a></div>
      <div class="card"><h3>⚡ Puzzle rush</h3><p>Solve as many as you can against the clock. Starts easy and gets harder. 3 mistakes and it's over. Trains speed and pattern recognition.</p>
        <p class="small muted">Best: 3 min <b>${st.rushBest['3'] || 0}</b> · 5 min <b>${st.rushBest['5'] || 0}</b> · survival <b>${st.rushBest.survival || 0}</b></p>
        <div class="row gap wrap"><a class="btn primary" href="#/rush/3">3 minutes</a><a class="btn" href="#/rush/5">5 minutes</a><a class="btn" href="#/rush/survival">Survival (no clock)</a></div></div>
    </div>
    <div class="card"><h3>📝 Theme exam</h3><p>10 puzzles of one theme around your level (${myBand}). Tells you whether you master that pattern (80%+) or need more training.</p>
      <div class="chips">${['mateIn1', 'mateIn2', 'mateIn3', 'fork', 'pin', 'skewer', 'discoveredAttack', 'hangingPiece', 'trappedPiece', 'backRankMate', 'deflection', 'attraction', 'sacrifice', 'defensiveMove', 'quietMove', 'pawnEndgame', 'rookEndgame', 'promotion']
        .map((k) => `<a class="chip big" href="#/exam/${k}">${esc(themeName(k))}</a>`).join('')}</div></div>`;
}

// maximum-likelihood rating from results [{pr, s}]
function estimate(results) {
  let best = 1200, bestL = -Infinity;
  for (let R = 500; R <= 2800; R += 5) {
    let L = -((R - 1200) ** 2) / (2 * 700 ** 2); // weak prior
    for (const { pr, s } of results) {
      const E = 1 / (1 + 10 ** ((pr - R) / 400));
      L += s * Math.log(E) + (1 - s) * Math.log(1 - E);
    }
    if (L > bestL) { bestL = L; best = R; }
  }
  return best;
}

async function puzzleNear(rating, exclude, theme = null) {
  const band = bandOf(rating);
  for (const b of [band, band + 100, band - 100]) {
    if (b < 800 || b > 2400) continue;
    const d = await loadBand(b);
    let pool = theme ? (d.byTheme[theme] || []).map((i) => d.list[i]) : d.list;
    pool = pool.filter((p) => !exclude.has(p.id));
    const freshPool = pool.filter((p) => statusOf(p.id) === 'new');
    const cand = freshPool.length ? freshPool : pool;
    if (cand.length) {
      cand.sort((x, y) => Math.abs(x.rating - rating) - Math.abs(y.rating - rating));
      return pick(cand.slice(0, 8));
    }
  }
  return null;
}

async function viewPlacement() {
  const N = 20;
  let est = Math.max(900, Math.min(1400, S.get().rating)), step = 250;
  const results = [], seen = new Set();
  app.innerHTML = `<div class="card slim"><div class="row between"><div><b>Placement test</b> · <span id="pt-n">1</span>/${N}</div><div class="progress thin w40"><div id="pt-bar" style="width:0"></div></div></div>
    <div class="muted small">Take your time. No hints. One try per puzzle.</div></div><div id="runner"></div>`;
  const runner = new Runner($('#runner'), { mode: 'test', rated: false, hideThemes: true, quick: true,
    onDone: async (res) => {
      results.push({ pr: runner.p.rating, s: res.ok ? 1 : 0, themes: runner.p.themes, id: runner.p.id, band: runner.p.band, ms: res.ms });
      est += res.ok ? step : -step;
      step = Math.max(50, step * 0.8);
      await sleep(res.ok ? 700 : 1600);
      if (runner.dead) return;
      if (results.length >= N) return finishPlacement(results);
      $('#pt-n').textContent = results.length + 1;
      $('#pt-bar').style.width = `${(results.length / N) * 100}%`;
      next();
    } });
  current = runner;
  const next = async () => { const p = await puzzleNear(est, seen); seen.add(p.id); runner.start(p); };
  next();
}

function finishPlacement(results) {
  cleanup();
  const rating = Math.round(estimate(results) / 10) * 10;
  const st = S.get();
  st.tests.push({ t: Date.now(), rating, n: results.length, ok: results.filter((r) => r.s).length });
  S.save();
  const byTheme = {};
  for (const r of results) for (const t of r.themes.split(' ')) {
    if (!THEMES[t] || !THEMES[t].group || THEMES[t].group === 'time' || THEMES[t].group === 'phase') continue;
    (byTheme[t] = byTheme[t] || { n: 0, ok: 0 }); byTheme[t].n++; byTheme[t].ok += r.s;
  }
  const rows = Object.entries(byTheme).sort((a, b) => a[1].ok / a[1].n - b[1].ok / b[1].n);
  const band = bandOf(rating);
  app.innerHTML = `<div class="card"><h2>Your result</h2>
    <div class="big">${rating}</div><p>Estimated puzzle rating (${levelName(band)}). You solved <b>${results.filter((r) => r.s).length}/${results.length}</b>.</p>
    <p class="muted small">Puzzle ratings run a bit higher than game ratings on most sites — compare test results with each other over time.</p>
    <div class="row gap wrap"><button class="btn primary" id="set-r">Use ${rating} as my rating</button><a class="btn" href="#/level/${band}">Train at level ${band}</a><a class="btn ghost" href="#/">Home</a></div></div>
    <div class="card"><h3>Theme report</h3><div class="tbl-wrap"><table class="tbl"><tr><th>Theme</th><th>Result</th><th></th></tr>
      ${rows.map(([k, v]) => `<tr><td>${esc(themeName(k))}</td><td>${v.ok}/${v.n}</td><td><a href="#/set/${band}/${k}">train</a> · <a href="#/learn/${k}">learn</a></td></tr>`).join('')}</table></div></div>
    <div class="card"><h3>Puzzles of the test</h3><div class="chips">${results.map((r, i) => `<a class="chip ${r.s ? 'ok' : 'bad'}" href="#/p/${r.band}/${r.id}">${i + 1}. ${r.pr} ${r.s ? '✓' : '✗'}</a>`).join('')}</div>
      <p class="small muted">Tap a puzzle to replay it with the full explanation.</p></div>`;
  $('#set-r').onclick = () => { st.rating = rating; st.rd = Math.min(st.rd, 150); S.save(); nav('#/'); };
}

async function viewRush(kind) {
  const secs = kind === '3' ? 180 : kind === '5' ? 300 : 0;
  const st = S.get();
  let lives = 3, score = 0, level = Math.max(700, Math.min(1500, st.rating - 350));
  const seen = new Set(), log = [];
  let endAt = 0, over = false;
  app.innerHTML = `<div class="card slim rush-head"><div class="row between"><div><b>${secs ? `Puzzle rush ${kind} min` : 'Survival'}</b></div>
    <div class="row gap"><span>Score <b id="r-score">0</b></span><span id="r-lives">❤️❤️❤️</span>${secs ? '<span class="timer" id="r-time"></span>' : ''}</div></div></div>
    <div id="runner"></div>`;
  const runner = new Runner($('#runner'), { mode: 'rush', rated: false, hideThemes: true, quick: true, extraHead: 'rush',
    onDone: async (res) => {
      if (over) return;
      log.push({ id: runner.p.id, band: runner.p.band, pr: runner.p.rating, ok: res.ok });
      if (res.ok) { score++; level += 60; } else { lives--; }
      $('#r-score').textContent = score;
      $('#r-lives').textContent = '❤️'.repeat(lives) + '🖤'.repeat(3 - lives);
      if (lives <= 0) return end();
      await sleep(res.ok ? 250 : 900);
      if (!over && !runner.dead) next();
    } });
  const timer = secs ? setInterval(() => {
    const left = Math.max(0, endAt - Date.now());
    const el = $('#r-time');
    if (el) el.textContent = fmtMs(left).replace('m ', ':').replace('s', '');
    if (left <= 0) end();
  }, 250) : null;
  current = { destroy() { over = true; runner.destroy(); if (timer) clearInterval(timer); } };
  const next = async () => { const p = await puzzleNear(level, seen); seen.add(p.id); runner.start(p); };
  const end = () => {
    if (over) return;
    over = true; runner.destroy(); if (timer) clearInterval(timer);
    const key = secs ? kind : 'survival';
    const best = st.rushBest[key] || 0;
    if (score > best) { st.rushBest[key] = score; S.save(); }
    app.innerHTML = `<div class="card"><h2>${secs && lives > 0 ? '⏰ Time!' : 'Game over'}</h2><div class="big">${score}</div>
      <p>${score > best ? '🏆 New personal best!' : `Personal best: ${best}`}</p>
      <div class="row gap wrap"><button class="btn primary" id="again">Play again</button><a class="btn" href="#/test">Other tests</a></div></div>
      <div class="card"><h3>Puzzles</h3><div class="chips">${log.map((r, i) => `<a class="chip ${r.ok ? 'ok' : 'bad'}" href="#/p/${r.band}/${r.id}">${i + 1}. ${r.pr} ${r.ok ? '✓' : '✗'}</a>`).join('')}</div>
      <p class="small muted">Review the red ones: tap to see the solution and the explanation.</p></div>`;
    $('#again').onclick = () => route();
  };
  endAt = Date.now() + secs * 1000 + 700;
  next();
}

async function viewExam(theme) {
  const N = 10, results = [], seen = new Set();
  const base = S.get().rating;
  app.innerHTML = `<div class="card slim"><b>Exam: ${esc(themeName(theme))}</b> · <span id="ex-n">1</span>/${N} <span class="muted small">— around ${bandOf(base)}, no hints</span></div><div id="runner"></div>`;
  const runner = new Runner($('#runner'), { mode: 'exam', rated: true, theme, quick: true,
    onDone: async (res) => {
      results.push({ ok: res.ok, id: runner.p.id, band: runner.p.band, pr: runner.p.rating });
      await sleep(res.ok ? 700 : 1600);
      if (runner.dead) return;
      if (results.length >= N) {
        cleanup();
        const ok = results.filter((r) => r.ok).length;
        const verdict = ok >= 8 ? ['✅ Mastered at this level', `Move on to level ${bandOf(base) + 100} or another theme.`]
          : ok >= 5 ? ['🟡 Getting there', 'Train this theme a bit more, then take the exam again.'] : ['🔴 Needs work', 'Read the lesson, then train this theme at your level and 100 below.'];
        app.innerHTML = `<div class="card"><h2>${esc(themeName(theme))}: ${ok}/${N}</h2><h3>${verdict[0]}</h3><p>${verdict[1]}</p>
          <div class="row gap wrap"><a class="btn primary" href="#/set/${bandOf(base)}/${theme}">Train ${esc(themeName(theme))}</a><a class="btn" href="#/learn/${theme}">Read the lesson</a><a class="btn ghost" href="#/test">Tests</a></div></div>
          <div class="card"><div class="chips">${results.map((r, i) => `<a class="chip ${r.ok ? 'ok' : 'bad'}" href="#/p/${r.band}/${r.id}">${i + 1}. ${r.pr} ${r.ok ? '✓' : '✗'}</a>`).join('')}</div></div>`;
        return;
      }
      $('#ex-n').textContent = results.length + 1;
      next();
    } });
  current = runner;
  const next = async () => {
    const r = base + (Math.random() * 200 - 100);
    const p = await puzzleNear(r, seen, theme) || await puzzleNear(r, seen);
    seen.add(p.id); runner.start(p);
  };
  next();
}

// ---------------------------------------------------------------- learn
function viewLearn() {
  const myBand = bandOf(S.get().rating);
  app.innerHTML = `
    <div class="card"><h2>📖 Learn</h2>
      <p>How to use this app to improve from ~1000–1200:</p>
      <ol>
        <li><b>Daily: 15–30 minutes.</b> Smart training or one theme set. Consistency beats marathons.</li>
        <li><b>Solve, don't guess.</b> Calculate the whole line before you move. A wrong guess teaches nothing.</li>
        <li><b>Read the explanation</b> after every puzzle — even the solved ones. Ask yourself: what was the clue?</li>
        <li><b>Do your reviews.</b> Missed puzzles come back after 1, 3, 7 and 21 days.</li>
        <li><b>Test every 2–3 weeks</b> with the placement test and theme exams.</li>
        <li><b>Play real games</b> (at least 15+10) and look for the same patterns there.</li>
      </ol></div>
    <div class="card"><h3>Habits of strong players</h3><div class="habits">${HABITS.map(([t, d]) => `<div><b>${esc(t)}</b><div class="small">${esc(d)}</div></div>`).join('')}</div></div>
    <div class="card"><h3>A 12-week plan for 1000 → 1500</h3>
      ${STUDY_PLAN.map((s) => `<div class="plan"><b>${esc(s.title)}</b><div class="small muted">${esc(s.tip)}</div>
        <div class="chips">${s.themes.map((k) => `<a class="chip" href="#/learn/${k}">${esc(themeName(k))}</a><a class="chip go" href="#/set/${myBand}/${k}">▶ ${myBand}</a>`).join('')}</div></div>`).join('')}</div>
    ${GROUPS.map((g) => `<div class="card"><h3>${g.icon} ${esc(g.name)}</h3><div class="tiles">${Object.entries(THEMES).filter(([, t]) => t.group === g.key)
      .map(([k, t]) => `<a class="tile" href="#/learn/${k}"><div class="tn">${esc(t.name)}</div><div class="small muted">${esc(t.short)}</div></a>`).join('')}</div></div>`).join('')}`;
}

function viewTheme(k) {
  if (!THEMES[k]) return viewLearn();
  app.innerHTML = `<div class="card"><a href="#/learn" class="muted">← Learn</a>${lessonHTML(k)}</div>`;
}

function lessonHTML(k) {
  const t = THEMES[k];
  const myBand = bandOf(S.get().rating);
  const s = S.themeStats()[k];
  const bands = [myBand - 100, myBand, myBand + 100, myBand + 200].filter((b) => b >= 800 && b <= 2400);
  return `<h2>${esc(t.name)}</h2><p class="lead">${esc(t.short)}</p>
    <h3>What it is</h3><p>${esc(t.what)}</p>
    <h3>How to spot it</h3><ul>${t.spot.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
    <h3>Why it works</h3><p>${esc(t.why)}</p>
    ${s ? `<p class="muted">Your record: ${s.ok}/${s.n} solved (${Math.round((s.ok / s.n) * 100)}%), average ${fmtMs(s.ms / s.n)}.</p>` : ''}
    <h3>Practice</h3><div class="row gap wrap">${bands.map((b) => `<a class="btn ${b === myBand ? 'primary' : ''}" href="#/set/${b}/${k}">Level ${b}</a>`).join('')}
    <a class="btn ghost" href="#/exam/${k}">Take the exam</a></div>`;
}

// ---------------------------------------------------------------- stats
async function viewStats() {
  const st = S.get();
  const opIdx = await loadOpIndex().catch(() => []);
  const opName = (id) => (opIdx.find((x) => x.id === id) || { name: id }).name;
  const opCard = await opStatsHTML();
  const h = st.history;
  const rated = h.filter((x) => x.d !== undefined);
  const pts = rated.slice(-300).map((x) => x.r);
  const lineChart = (pts, empty, color = 'var(--accent)') => {
    if (pts.length < 2) return `<p class="muted">${empty}</p>`;
    const min = Math.min(...pts) - 20, max = Math.max(...pts) + 20, W = 600, H = 180;
    const xy = pts.map((r, i) => `${(i / (pts.length - 1)) * W},${H - ((r - min) / (max - min)) * H}`).join(' ');
    return `<svg class="chart" viewBox="0 0 ${W} ${H + 20}" preserveAspectRatio="none"><polyline points="${xy}" fill="none" stroke="${color}" stroke-width="2.5" vector-effect="non-scaling-stroke"/>
      <text x="4" y="14" class="ct">${max}</text><text x="4" y="${H - 4}" class="ct">${min}</text></svg>`;
  };
  const chart = lineChart(pts, 'Solve some puzzles to see your rating chart.');
  const cg = st.coachGames || [];
  const gpts = cg.filter((x) => x.r != null && x.rated !== false).map((x) => x.r);
  const won = cg.filter((x) => x.res === 'win').length, drawn = cg.filter((x) => x.res === 'draw').length;
  const gAcc = cg.length ? Math.round(cg.reduce((a, x) => a + x.acc, 0) / cg.length) : 0;
  const gBl = cg.length ? (cg.reduce((a, x) => a + x.n.blunder, 0) / cg.length).toFixed(1) : '0';
  // one timeline with both: 🧩 puzzle / ♟ game, and how each changed its rating
  const lvl = (e) => (e ? e : 'Max');
  const sp = S.spar();
  const act = [...h.slice(-40).map((x) => ({ t: x.t, kind: 'p', x })), ...cg.slice(-40).map((x) => ({ t: x.t, kind: 'g', x })), ...sp.games.slice(-40).map((x) => ({ t: x.t, kind: 's', x })), ...S.op().sessions.slice(-40).map((x) => ({ t: x.t, kind: 'o', x }))].sort((a, b) => b.t - a.t).slice(0, 40);
  const actRows = act.map(({ kind, x }) => kind === 'o'
    ? `<tr><td>📖 Opening</td><td><a href="#/openings/${x.id}">${esc(opName(x.id))}</a> ${x.c === 'w' ? '♔' : '♚'} · ${x.mode === 'practice' ? '🎯 practice' : '📖 learn'} · to move ${Math.ceil(x.plies / 2)}</td><td class="${x.mode === 'practice' && x.n ? (x.ok === x.n ? 'up' : x.ok < x.n / 2 ? 'down' : '') : ''}">${x.mode === 'practice' && x.n ? `${x.ok}/${x.n} first try` : 'Learned'}</td><td>known ${Math.round((x.m1 || 0) * 100)}%${x.m1 > x.m0 ? ` <span class="up">+${Math.round((x.m1 - x.m0) * 100)}</span>` : ''}</td><td class="muted small nw">${shortDate(x.t)}</td></tr>`
    : kind === 's'
    ? `<tr><td>🥊 Sparring</td><td>vs bot ${x.level} ${x.color === 'w' ? '♔' : '♚'} · ${x.acc}%</td><td class="${x.res === 'win' ? 'up' : x.res === 'loss' ? 'down' : ''}">${x.res === 'win' ? 'Won' : x.res === 'loss' ? 'Lost' : 'Draw'}</td><td><span class="muted">unrated</span> · bot → ${x.next}</td><td class="muted small nw">${shortDate(x.t)}</td></tr>`
    : kind === 'p'
    ? `<tr><td>🧩 ${x.band === 'my' ? 'My game puzzle' : String(x.band).startsWith('op:') ? 'Opening puzzle' : 'Puzzle'}</td><td><a href="#/p/${x.band}/${x.id}">${x.pr}</a> · ${esc(themeName(x.theme))}</td><td class="${x.s === 1 ? 'up' : x.s > 0 ? '' : 'down'}">${x.s === 1 ? 'Solved' : x.s > 0 ? 'With hint' : 'Missed'}</td><td>${x.d ? `${x.r} <span class="${x.d > 0 ? 'up' : 'down'}">${x.d > 0 ? '+' : ''}${x.d}</span>` : '<span class="muted">unrated</span>'}</td><td class="muted small nw">${shortDate(x.t)}</td></tr>`
    : `<tr><td>♟ Game</td><td>vs ${lvl(x.elo)} ${x.color === 'w' ? '♔' : '♚'} · ${x.acc}%</td><td class="${x.res === 'win' ? 'up' : x.res === 'loss' ? 'down' : ''}">${x.res === 'win' ? 'Won' : x.res === 'loss' ? 'Lost' : 'Draw'}</td><td>${x.r != null && x.rated !== false ? `${x.r} <span class="${x.d > 0 ? 'up' : x.d < 0 ? 'down' : 'muted'}">${x.d > 0 ? '+' : ''}${x.d || 0}</span>` : '<span class="muted">unrated</span>'}</td><td class="muted small nw">${shortDate(x.t)}</td></tr>`).join('');
  const ts = S.themeStats();
  const rows = Object.entries(ts).filter(([k]) => THEMES[k] && THEMES[k].group).sort((a, b) => a[1].ok / a[1].n - b[1].ok / b[1].n);
  const byBand = {};
  for (const x of h) { if (typeof x.band !== 'number') continue; const o = (byBand[x.band] = byBand[x.band] || { n: 0, ok: 0, ms: 0 }); o.n++; o.ok += x.s === 1 ? 1 : 0; o.ms += x.ms || 0; }
  const solved = h.filter((x) => x.s === 1).length;
  const time = h.reduce((a, x) => a + (x.ms || 0), 0);
  app.innerHTML = `
    <div class="card"><h2>📈 Your progress</h2>
      <p class="small muted">Two ratings, like on Lichess: 🧩 <b>puzzles</b> measure how well you spot tactics, ♟ <b>games</b> (vs the coach) measure how well you play. They move separately.</p>
      <h3>🧩 Puzzles</h3>
      <div class="kpis"><div><div class="big">${st.rating}</div><div class="small muted">puzzle rating (±${Math.round(st.rd)})</div></div>
      <div><div class="big">${h.length}</div><div class="small muted">puzzles</div></div>
      <div><div class="big">${h.length ? Math.round((solved / h.length) * 100) : 0}%</div><div class="small muted">solved clean</div></div>
      <div><div class="big">${Math.round(time / 60000)}</div><div class="small muted">minutes</div></div></div>
      ${chart}
      <h3>♟ Games vs the coach</h3>
      <div class="kpis"><div><div class="big">${st.grating != null ? st.grating : '—'}</div><div class="small muted">game rating${st.grating != null ? ` (±${Math.round(st.grd)})` : ''}</div></div>
      <div><div class="big">${cg.length}</div><div class="small muted">games · ${won}W ${drawn}D ${cg.length - won - drawn}L</div></div>
      <div><div class="big">${gAcc}%</div><div class="small muted">avg accuracy</div></div>
      <div><div class="big">${gBl}</div><div class="small muted">blunders / game</div></div></div>
      ${lineChart(gpts, 'Play a game with the coach to see your game rating chart.', '#5b84c4')}
      <a class="btn" href="#/coach">🤖 Play a game</a>
      <h3>🥊 Sparring bot <span class="muted small">(adapts to you, doesn't change your ratings)</span></h3>
      <div class="kpis"><div><div class="big">${sp.level != null ? sp.level : '—'}</div><div class="small muted">bot level now</div></div>
      <div><div class="big">${sp.games.length}</div><div class="small muted">games · ${sp.games.filter((g) => g.res === 'win').length}W ${sp.games.filter((g) => g.res === 'draw').length}D ${sp.games.filter((g) => g.res === 'loss').length}L</div></div>
      <div><div class="big">${sp.quiz.n ? Math.round((sp.quiz.ok / sp.quiz.n) * 100) : 0}%</div><div class="small muted">threat checks right</div></div>
      <div><div class="big">${sp.opp.n ? Math.round((sp.opp.found / sp.opp.n) * 100) : 0}%</div><div class="small muted">chances found</div></div></div>
      ${lineChart([...sp.games.map((g) => g.level), ...(sp.level != null ? [sp.level] : [])], 'Play sparring games to see your bot level evolve.', '#e0a64a')}
      <a class="btn" href="#/spar">🥊 Sparring: level & weakness profile</a></div>
    ${opCard}
    <div class="card"><h3>History <span class="muted small">(🧩 puzzle / ♟ game / 🥊 sparring / 📖 opening — and what each changed)</span></h3>
      ${actRows ? `<div class="tbl-wrap"><table class="tbl">${actRows}</table></div>` : '<p class="muted">Nothing yet.</p>'}</div>
    <div class="card"><h3>By theme <span class="muted small">(weakest first)</span></h3>
      ${rows.length ? `<div class="tbl-wrap"><table class="tbl"><tr><th>Theme</th><th>Solved</th><th>Accuracy</th><th>Avg time</th><th></th></tr>${rows.map(([k, v]) =>
        `<tr><td><a href="#/learn/${k}">${esc(themeName(k))}</a></td><td>${v.ok}/${v.n}</td><td><div class="bar"><div style="width:${(v.ok / v.n) * 100}%"></div></div></td><td>${fmtMs(v.ms / v.n)}</td><td><a href="#/set/${bandOf(st.rating)}/${k}">train</a></td></tr>`).join('')}</table></div>`
      : '<p class="muted">No data yet.</p>'}</div>
    <div class="card"><h3>By level</h3>${Object.keys(byBand).length ? `<div class="tbl-wrap"><table class="tbl"><tr><th>Level</th><th>Solved</th><th>Accuracy</th><th>Avg time</th></tr>${Object.entries(byBand).sort((a, b) => a[0] - b[0]).map(([b, v]) =>
      `<tr><td>${b}</td><td>${v.ok}/${v.n}</td><td>${Math.round((v.ok / v.n) * 100)}%</td><td>${fmtMs(v.ms / v.n)}</td></tr>`).join('')}</table></div>` : '<p class="muted">No data yet.</p>'}</div>
    <div class="card"><h3>Tests</h3>${st.tests.length ? st.tests.map((t) => `<div>${shortDate(t.t)} — placement <b>${t.rating}</b> (${t.ok}/${t.n})</div>`).join('') : '<p class="muted">No tests yet.</p>'}
      <p class="small">Rush best: 3 min ${st.rushBest['3'] || 0} · 5 min ${st.rushBest['5'] || 0} · survival ${st.rushBest.survival || 0}</p></div>
`;
}

function openSettings() { renderSettings(openModal('', null, '⚙ Settings')); }

function renderSettings(root) {
  const st = S.get(), s = st.settings;
  const q = (sel) => root.querySelector(sel);
  const inModal = root !== app;
  const last = localStorage.getItem(LAST_KEY);
  root.innerHTML = `<div class="card">${inModal ? '<p class="small muted">Changes apply right away.</p>'
      : `<div class="row between"><h2>⚙ Settings</h2><a class="btn primary" href="${last || '#/'}">✕ Close</a></div>`}
    <h3 style="margin-top:0">Look</h3>
    <label class="set">App style <select id="s-ui">${Object.entries(UI_STYLES).map(([v, [t]]) => [v, t]).map(([v, t]) => `<option value="${v}" ${s.ui === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
    <label class="set">Pieces <select id="s-pieces"><option value="pics" ${s.pieces !== 'letters' ? 'selected' : ''}>Pictures</option><option value="letters" ${s.pieces === 'letters' ? 'selected' : ''}>Letters only (K Q R B N P)</option></select></label>
    <label class="set"><input type="checkbox" id="s-emoji" ${s.emoji !== false ? 'checked' : ''}> Emoji icons in menus and buttons</label>
    <h3>During games</h3>
    <label class="set"><input type="checkbox" id="s-sparwarn" ${s.sparWarn ? 'checked' : ''}> Sparring: warn me about threats <span class="small muted">(red arrows and a ⚠ message; off = you find them yourself)</span></label>
    <label class="set"><input type="checkbox" id="s-badges" ${s.badges ? 'checked' : ''}> Move badges on the board <span class="small muted">(!! genius · ! smart · ★ best · ✓ good · book · ?! · ? · ??)</span></label>
    <label class="set">Focus mode <select id="s-focus"><option value="button" ${s.focus !== 'auto' ? 'selected' : ''}>With the ⛶ button next to the board</option><option value="auto" ${s.focus === 'auto' ? 'selected' : ''}>Always: every board opens in focus</option></select> <span class="small muted">(just a title and the biggest board the screen allows)</span></label>
    <label class="set">Focus board <select id="s-fshape"><option value="square" ${s.focusShape !== 'fill' ? 'selected' : ''}>Square, as big as fits</option><option value="fill" ${s.focusShape === 'fill' ? 'selected' : ''}>Fill the whole screen (squares stretch)</option></select></label>
    <label class="set"><input type="checkbox" id="s-evalbar" ${s.evalBar ? 'checked' : ''}> Eval bar <span class="small muted">(Coach and Sparring; Two players has its own live score switch)</span></label>
    <h3>General</h3>
    <label class="set"><input type="checkbox" id="s-sound" ${s.sound ? 'checked' : ''}> Sounds <button class="btn small-btn" id="s-test" type="button">▶ test</button></label>
    <div class="small muted" id="s-audio"></div>
    <div class="small muted">No sound on iPhone? Turn the volume up with the side buttons while the app is open (the media volume is separate from the ringer).</div>
    <label class="set">Board side <select id="s-side"><option value="left" ${s.boardSide !== 'right' ? 'selected' : ''}>Left</option><option value="right" ${s.boardSide === 'right' ? 'selected' : ''}>Right</option></select> <span class="small muted">(buttons on the other side)</span></label>
    <label class="set"><input type="checkbox" id="s-anim" ${s.anim ? 'checked' : ''}> Animate moves</label>
    <label class="set"><input type="checkbox" id="s-coords" ${s.coords ? 'checked' : ''}> Board coordinates</label>
    <label class="set"><input type="checkbox" id="s-next" ${s.autoNext ? 'checked' : ''}> <span class="lbl">Auto next puzzle after solving</span></label>
    <label class="set">Board colours <select id="s-theme">${['green', 'brown', 'blue', 'grey'].map((t) => `<option ${t === s.boardTheme ? 'selected' : ''}>${t}</option>`).join('')}</select> <span class="small muted">(Neon and Castle have their own board)</span></label>
    <label class="set">Daily goal <input type="number" id="s-goal" min="5" max="200" value="${s.dailyGoal}"> puzzles</label>
    <label class="set">My rating <input type="number" id="s-rating" min="400" max="3000" value="${st.rating}"> <span class="small muted">(set it if you know it, e.g. from your Lichess puzzle rating)</span></label>
    </div>
    <div class="card"><h3>Your data</h3><p class="small muted">Progress is saved only in this browser. Export it to back it up or move it to another device.</p>
      <div class="row gap wrap"><button class="btn" id="exp">⬇ Export progress</button><label class="btn">⬆ Import<input type="file" id="imp" accept=".json" hidden></label><button class="btn danger" id="rst">Reset everything</button></div></div>
    <div class="card"><h3>Offline</h3><p id="off-status" class="small">Checking…</p>
      <p class="small muted">On a phone: open the menu of your browser and choose "Add to Home screen" / "Install app" to use it like an app, also without internet.</p></div>
    <div class="card small muted">Puzzles: <a href="https://database.lichess.org/#puzzles" target="_blank" rel="noopener">Lichess puzzle database</a> (CC0). Pieces: Cburnett (CC BY-SA 3.0). Move logic: chess.js (BSD-2). Engine: <a href="https://github.com/nmrugg/stockfish.js" target="_blank" rel="noopener">Stockfish 19 lite</a> (GPL-3.0).</div>`;
  const upd = () => {
    s.sound = q('#s-sound').checked; s.anim = q('#s-anim').checked; s.coords = q('#s-coords').checked; s.autoNext = q('#s-next').checked;
    s.boardTheme = q('#s-theme').value; s.dailyGoal = Math.max(5, +q('#s-goal').value || 20); s.boardSide = q('#s-side').value;
    const ui = q('#s-ui').value;
    if (ui !== s.ui) { s.emoji = ui === 'dark' || ui === 'arena'; q('#s-emoji').checked = s.emoji; } // light & minimal look cleaner without emoji (switch them back on if you like)
    s.ui = ui; s.emoji = q('#s-emoji').checked; s.badges = q('#s-badges').checked; s.sparWarn = q('#s-sparwarn').checked; s.evalBar = q('#s-evalbar').checked;
    s.pieces = q('#s-pieces').value;
    const fc = q('#s-focus').value !== s.focus; s.focus = q('#s-focus').value; s.focusShape = q('#s-fshape').value;
    applyUi();
    const r = +q('#s-rating').value;
    if (r >= 400 && r <= 3000 && r !== st.rating) { st.rating = r; st.rd = Math.min(st.rd, 150); }
    document.documentElement.dataset.board = s.boardTheme;
    S.save();
    if (current && current.applySettings) current.applySettings();
    refreshFocus(fc);
  };
  root.querySelectorAll('input,select').forEach((i) => i.addEventListener('change', upd));
  const showAudio = () => { const el = q('#s-audio'); if (el) el.textContent = 'Sound status: ' + audioStatus(); };
  q('#s-test').onclick = (e) => {
    e.preventDefault();
    if (!s.sound) { s.sound = true; q('#s-sound').checked = true; S.save(); }
    unlockAudio();
    SND.move(true); setTimeout(SND.good, 350); setTimeout(SND.bad, 900); setTimeout(SND.win, 1500);
    setTimeout(showAudio, 600);
  };
  showAudio();
  q('#exp').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([S.exportJSON()], { type: 'application/json' }));
    a.download = `chess-puzzles-progress-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
  };
  q('#imp').onchange = async (e) => {
    try { S.importJSON(await e.target.files[0].text()); alert('Progress imported.'); renderSettings(root); } catch { alert('This file is not a valid progress export.'); }
  };
  q('#rst').onclick = () => { if (confirm('Delete all your progress, rating and history?')) { S.reset(); localStorage.removeItem(LAST_KEY); closeModal(); location.hash = '#/'; route(); } };
  offlineStatus().then((t) => { const el = q('#off-status'); if (el) el.textContent = t; });
}

async function offlineStatus() {
  if (!('serviceWorker' in navigator)) return 'Your browser does not support offline mode.';
  if (!navigator.serviceWorker.controller) return 'Offline mode is being prepared — reload the page once.';
  const keys = await caches.keys();
  let n = 0;
  for (const k of keys) n += (await (await caches.open(k)).keys()).length;
  const version = await new Promise((res) => {
    navigator.serviceWorker.addEventListener('message', function on(e) { if (e.data && e.data.version) { navigator.serviceWorker.removeEventListener('message', on); res(e.data.version); } });
    navigator.serviceWorker.controller.postMessage('version');
    setTimeout(() => res('?'), 1500);
  });
  return `✅ Ready offline: ${n} files saved on this device (all puzzles included). App version: ${version.replace('cpt-', '')}.`;
}

// ---------------------------------------------------------------- app style (dark / light / minimal) and emoji icons
// Without emoji: icons are removed from text that still has words in it ("💡 Hint" → "Hint"); icon-only buttons keep theirs.
const EMOJI = /(?:\p{Extended_Pictographic}|\p{Regional_Indicator})(?:\uFE0F|\u200D\p{Extended_Pictographic}\uFE0F?)*\s?/gu;
const KEEP = new Set([...'♔♕♖♗♘♙♚♛♜♝♞♟★☆✓✔✗✘½↶↺↻⇄▶◀⏸⚠']);
function stripText(node) {
  const t = node.data;
  if (!t || !/[\u2190-\u2bff\ud83c-\ud83e]/.test(t)) return;
  const out = t.replace(EMOJI, (m) => (KEEP.has(m.trim()[0]) ? m : ''));
  if (out !== t && /\p{L}{2}/u.test(out)) node.data = out.replace(/^\s+/, (sp) => (node.previousSibling ? sp : ''));
}
function stripTree(root) {
  if (root.nodeType === 3) return stripText(root);
  if (root.nodeType !== 1 || root.closest('input,textarea,.cb')) return;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) stripText(n);
}
let emojiObs = null;
// app styles: [name, tone, shape, background]
const UI_STYLES = {
  arena: ['Arena (bold, default)', 'dark', 'arena', '#0e0f13'],
  graphite: ['Graphite (flat dark)', 'dark', 'flat', '#1b1d1f'],
  dark: ['Original (rounded)', 'dark', '', '#161b19'],
  castle: ['Castle (medieval, 3D pieces)', 'light', 'castle', '#2f1c10'],
  neon: ['Neon (extravagant, board effects)', 'dark', 'neon', '#0e0420'],
};
// once: the styles were narrowed down to four, with Graphite as the default
{ const s0 = S.get().settings; if (!s0.ui2) { if (!['castle', 'neon'].includes(s0.ui)) { s0.ui = 'graphite'; s0.emoji = false; } s0.ui2 = 1; S.save(); } }
// once: the new look (Arena) becomes the default; the other styles stay in Settings
{ const s0 = S.get().settings; if (!s0.ui3) { s0.ui = 'arena'; s0.emoji = true; s0.ui3 = 1; S.save(); } }
function applyUi() {
  const s = S.get().settings;
  const ui = UI_STYLES[s.ui] ? s.ui : 'arena', [, tone, shape, bg] = UI_STYLES[ui];
  if (s.pieces === 'letters') document.documentElement.dataset.pieces = 'letters'; else delete document.documentElement.dataset.pieces;
  const de = document.documentElement;
  de.dataset.ui = ui; de.dataset.tone = tone;
  if (shape) de.dataset.shape = shape; else delete de.dataset.shape;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = bg;
  if (s.emoji === false) {
    if (!emojiObs) {
      emojiObs = new MutationObserver((list) => { for (const m of list) { if (m.type === 'characterData') stripText(m.target); else m.addedNodes.forEach(stripTree); } });
      emojiObs.observe(document.body, { childList: true, subtree: true, characterData: true });
    }
    stripTree(document.body);
  } else if (emojiObs) { emojiObs.disconnect(); emojiObs = null; } // icons come back as pages are drawn again
}
document.addEventListener('open-lesson', (e) => openLesson(e.detail));

// ---------------------------------------------------------------- boot
document.documentElement.dataset.board = S.get().settings.boardTheme;
applyUi();
document.addEventListener('click', (e) => {
  if (e.target.closest('a[href="#/settings"]') && !e.target.closest('.modal')) { e.preventDefault(); openSettings(); }
});
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').then((reg) => {
    const check = () => reg.update().catch(() => {});
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
    setInterval(check, 30 * 60 * 1000);
  }).catch(() => {});
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || $('#update')) return;
    const b = document.createElement('button');
    b.id = 'update'; b.textContent = '✨ New version ready — tap to update';
    b.onclick = () => location.reload();
    document.body.appendChild(b);
  });
}
initFocus();
// XP: a toast for new XP, a celebration for a new level or achievement
addEventListener('cp-saved', () => checkXP(SND));
addEventListener('hashchange', () => setTimeout(() => checkXP(SND), 500));
setTimeout(() => checkXP(SND), 1500);
// match.html: straight into a game every time it is opened (or comes back after half an hour away with the last game over)
if (MATCH) {
  startMatch();
  // the move icons (genius, smart, best, mistake...) on the board: switch them on or off from the page itself
  const mb = document.createElement('button');
  mb.type = 'button'; mb.className = 'btn m-badges';
  const paint = () => { const on = !!S.get().settings.badges; mb.innerHTML = `<b>!!</b> Move icons: ${on ? 'on' : 'off'}`; mb.classList.toggle('on', on); };
  mb.onclick = () => { const s = S.get().settings; s.badges = !s.badges; S.save(); paint(); if (current && current.applySettings) current.applySettings(); };
  paint();
  document.querySelector('.top').append(mb);
  let awayAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) awayAt = Date.now();
    else if (awayAt && Date.now() - awayAt > 30 * 60 * 1000 && !matchPending()) { startMatch(); if (location.hash === '#/spar/play') route(); else location.hash = '#/spar/play'; }
  });
}
route();

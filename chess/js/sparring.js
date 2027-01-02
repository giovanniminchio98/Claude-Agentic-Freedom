// Sparring: real games against a bot whose level follows yours (it does not change your ratings).
// No takebacks, no hints, no stopping. While you play:
//  ⚠ live threat warnings (what the computer threatens) — sometimes as a "threat check" question first
//  ⚡ "there's something strong here" when the computer slips and you have a winning move
//  📖 opening name + opening-principle tips
// After the game: advantage chart, key moments, your mistakes saved as personal puzzles, weakness profile.
import { Chess } from '../vendor/chess.js';
import * as S from './store.js';
import { THEMES } from './themes.js';
import { explainMove, NAME } from './explain.js';
import { startEngine, engineAvailable, scoreFor, analyse } from './engine.js';
import { CoachGame, loadGame, saveGame, winPct, RANK, CLS, esc, shortDate, sanLabel, mvArgs, clean, kingInCheck, uciOf } from './coach.js';
import { greatMoves, badgeHTML, kindLabel, GREAT_WHY } from './report.js';

let KEY = 'chesspuzzles.spar';
// match.html: a page with sparring only, where a game can never be resigned (its own saved game, the same level)
let MATCH = false;
export function setMatchMode() { MATCH = true; KEY = 'chesspuzzles.match'; }
const $ = (sel, el = document) => el.querySelector(sel);
const V = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const GLYPH = { w: { k: '♔', q: '♕', r: '♖', b: '♗', n: '♘', p: '♙' }, b: { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' } };
const MIN_LEVEL = 600, MAX_LEVEL = 2800;
const bandOf = (r) => Math.max(800, Math.min(2400, Math.round(r / 100) * 100));
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const moveLabel = (color, num, san) => `${num}${color === 'w' ? '.' : '…'} ${san}`;

// time controls: [seconds, increment]. Bullet and blitz have a bot level of their own (fast games are another skill)
export const TCS = { '': [0, 0], '1+0': [60, 0], '2+1': [120, 1], '3+0': [180, 0], '3+2': [180, 2], '5+0': [300, 0], '5+3': [300, 3] };
const speedOf = (tc) => (!tc ? 'classic' : TCS[tc][0] < 180 ? 'bullet' : 'blitz');
const SPEED_NAME = { classic: 'No clock', bullet: 'Bullet', blitz: 'Blitz' };
function levelOf(speed) {
  const sp = S.spar(), st = S.get();
  if (sp.level == null) sp.level = Math.round(((st.grating != null ? st.grating : st.rating) + 100) / 10) * 10;
  if (speed === 'classic') return sp.level;
  sp.levels = sp.levels || {};
  // fast games start a bit below your normal level
  if (sp.levels[speed] == null) sp.levels[speed] = Math.max(MIN_LEVEL, sp.level - (speed === 'bullet' ? 200 : 100));
  return sp.levels[speed];
}
function setLevel(speed, v) { const sp = S.spar(); if (speed === 'classic') sp.level = v; else { sp.levels = sp.levels || {}; sp.levels[speed] = v; } }
const fmtClock = (ms) => {
  ms = Math.max(0, ms);
  if (ms < 20000) return `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, '0')}.${Math.floor((ms % 1000) / 100)}`;
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
// can this side still give mate? (a lone king, or king + one knight or bishop, cannot)
function canMate(c, side) {
  const p = c.board().flat().filter((x) => x && x.color === side && x.type !== 'k');
  return !(p.length === 0 || (p.length === 1 && (p[0].type === 'n' || p[0].type === 'b')));
}

// how the bot level moves after each game: aim at winning ~45% (the learning zone)
export const LEVEL_STEP = { win: 50, winGood: 70, draw: 10, loss: -40 };

// kinds of mistakes, what to do about them, and which puzzle themes train it
export const WEAK = {
  hanging: ['Left a piece hanging', 'Before you let go of a piece: can it (or anything else) be taken for free?', ['hangingPiece', 'trappedPiece']],
  ignoredThreat: ['Ignored a threat', 'After every move of your opponent ask: what does it attack now?', ['defensiveMove', 'hangingPiece']],
  missedTactic: ['Missed a tactic', 'Every move, look at checks, captures and threats — for you first.', ['fork', 'pin', 'skewer', 'discoveredAttack']],
  missedMate: ['Missed a mate', 'When the enemy king is short of squares, try every check.', ['mateIn1', 'mateIn2']],
  allowedMate: ['Allowed a mate', 'Before each move, check every check your opponent could give you.', ['backRankMate', 'mateIn2']],
  opening: ['Opening mistakes', 'Develop knights and bishops, fight for the centre, castle early.', ['opening']],
  endgame: ['Endgame mistakes', 'Activate your king, push passed pawns, put rooks behind pawns.', ['pawnEndgame', 'rookEndgame']],
  positional: ['Slow / passive moves', 'Every move should do something: develop, attack, defend, or improve your worst piece.', ['quietMove', 'defensiveMove']],
};
const TACTIC_TAGS = ['fork', 'pin', 'skewer', 'discoveredAttack', 'doubleCheck', 'hangingPiece', 'sacrifice'];

// ---------------------------------------------------------------- opening names (Lichess chess-openings, CC0)
let OPEN = null;
const openings = () => (OPEN = OPEN || fetch('data/openings.json').then((r) => r.json()).catch(() => ({})));
export async function openingOf(moves) {
  const map = await openings();
  const c = new Chess();
  let name = null;
  for (const u of moves.slice(0, 36)) {
    try { c.move(mvArgs(u)); } catch { break; }
    const n = map[c.fen().split(' ').slice(0, 4).join(' ')];
    if (n) name = n;
  }
  return name;
}

// ---------------------------------------------------------------- threats: what could the opponent do if it were its move again?
export function threatsAgainst(fen, me) {
  const c = new Chess(fen);
  if (c.turn() !== me || c.inCheck()) return [];
  const opp = me === 'w' ? 'b' : 'w';
  const f = fen.split(' '); f[1] = opp; f[3] = '-';
  let x;
  try { x = new Chess(f.join(' ')); } catch { return []; }
  const best = {};
  for (const m of x.moves({ verbose: true })) {
    let t = null;
    if (m.san.includes('#')) t = { kind: 'mate', gain: 100 };
    else if (m.captured) {
      const defended = c.attackers(m.to, me).length > 0;
      const gain = defended ? V[m.captured] - V[m.piece] : V[m.captured];
      if (gain >= 1) t = { kind: 'win', gain, defended };
    }
    if (!t) continue;
    const k = t.kind === 'mate' ? 'mate' : m.to;
    if (!best[k] || best[k].gain < t.gain) best[k] = { ...t, from: m.from, to: m.to, label: moveLabel(opp, x.moveNumber(), m.san), piece: m.piece, captured: m.captured };
  }
  return Object.values(best).sort((a, b) => b.gain - a.gain).slice(0, 2);
}
const threatText = (t) => t.kind === 'mate' ? `it threatens <b>mate</b>: ${esc(t.label)}`
  : `it threatens <b>${esc(t.label)}</b>, winning your ${NAME[t.captured]} on ${t.to}${t.defended ? ` (worth more than its ${NAME[t.piece]})` : ' (not defended)'}`;

function makeQuiz(fen, me, threats) {
  const c = new Chess(fen);
  const at = {};
  for (const row of c.board()) for (const p of row) if (p) at[p.square] = p;
  const correct = new Set(threats.map((t) => (t.kind === 'mate' ? 'mate' : t.to)));
  const opts = threats.map((t) => (t.kind === 'mate' ? { v: 'mate', label: `${GLYPH[me].k} Mate` } : { v: t.to, label: `${GLYPH[me][at[t.to].type]} ${t.to}` }));
  const others = shuffle(Object.values(at).filter((p) => p.color === me && p.type !== 'k' && !correct.has(p.square))
    .sort((a, b) => V[b.type] - V[a.type]).slice(0, 6)).slice(0, 3 - opts.length);
  for (const p of others) opts.push({ v: p.square, label: `${GLYPH[me][p.type]} ${p.square}` });
  return { opts: [...shuffle(opts), { v: 'none', label: 'Nothing' }], correct, answered: null };
}

// ---------------------------------------------------------------- opening principles (first ~12 moves)
const HOME = { w: ['b1', 'g1', 'c1', 'f1'], b: ['b8', 'g8', 'c8', 'f8'] };
function undeveloped(c, me) { return HOME[me].filter((sq) => { const p = c.get(sq); return p && p.color === me && (p.type === 'n' || p.type === 'b'); }).length; }
function openingTip(g, fen0, mv, ply, me) {
  const n = Math.floor(ply / 2) + 1;
  if (n > 12) return null;
  const before = new Chess(fen0), after = new Chess(fen0);
  after.move(mvArgs(mv.from + mv.to + (mv.promotion || '')));
  const opp = me === 'w' ? 'b' : 'w';
  const attacked = before.attackers(mv.from, opp).length > 0;
  const rights = fen0.split(' ')[2];
  const canCastle = me === 'w' ? /[KQ]/.test(rights) : /[kq]/.test(rights);
  const castles = mv.flags.includes('k') || mv.flags.includes('q');
  const movedBefore = g.moves.some((u, i) => i < ply && i % 2 === ply % 2 && u.slice(2, 4) === mv.from);
  const queens = after.board().flat().filter((p) => p && p.type === 'q').length === 2;
  const kingHome = after.get(me === 'w' ? 'e1' : 'e8');
  let k = null, txt = null;
  if (mv.piece === 'q' && n <= 6 && !mv.captured && !attacked) { k = 'queen'; txt = 'Bringing the queen out this early lets your opponent chase it while developing. Knights and bishops first.'; }
  else if (mv.piece === 'k' && !castles && canCastle && !before.inCheck()) { k = 'king'; txt = 'Moving the king loses the right to castle. Castling keeps the king safe and brings a rook into play.'; }
  else if (mv.piece !== 'p' && mv.piece !== 'k' && n <= 8 && !mv.captured && !attacked && movedBefore && undeveloped(before, me) >= 2) { k = 'twice'; txt = 'Same piece twice in the opening while others are still at home. Try to develop a new piece with each move.'; }
  else if (mv.piece === 'p' && 'ah'.includes(mv.from[0]) && n <= 6 && !mv.captured) { k = 'edge'; txt = 'Edge-pawn moves (a/h) do little in the opening. Develop pieces and fight for the centre instead.'; }
  else if (n >= 10 && canCastle && !castles && queens && kingHome && kingHome.type === 'k') { k = 'castle'; txt = `Move ${n} and your king is still in the centre — castle soon!`; }
  else if (n >= 8 && undeveloped(after, me) >= 2) { k = 'develop'; txt = `Move ${n} and ${undeveloped(after, me)} of your knights/bishops are still at home. Get them out!`; }
  g.tips = g.tips || {};
  if (!k || g.tips[k]) return null;
  g.tips[k] = { n, txt };
  return txt;
}

// what kind of mistake was it?
function weakType(m, threats, opp, ply) {
  if (m.allowsMate) return 'allowedMate';
  if (m.hadMate) return 'missedMate';
  const reply = m.reply && m.reply[0];
  if (reply && threats.some((t) => t.kind === 'win' && reply.slice(2, 4) === t.to)) return 'ignoredThreat';
  if (opp) return 'missedTactic';
  const after = new Chess(m.fen); after.move(mvArgs(m.u));
  if (reply) { try { if (after.move(mvArgs(reply)).captured) return 'hanging'; } catch { /* */ } }
  if (ply < 20) return 'opening';
  const pieces = after.board().flat().filter((p) => p && p.type !== 'p' && p.type !== 'k').length;
  if (pieces <= 6) return 'endgame';
  return 'positional';
}

function lineChart(pts, color, H = 120) {
  if (pts.length < 2) return '';
  const min = Math.min(...pts) - 30, max = Math.max(...pts) + 30, W = 600;
  const xy = pts.map((r, i) => `${(i / (pts.length - 1)) * W},${H - ((r - min) / (max - min)) * H}`).join(' ');
  return `<svg class="chart" viewBox="0 0 ${W} ${H + 16}" preserveAspectRatio="none"><polyline points="${xy}" fill="none" stroke="${color}" stroke-width="2.5" vector-effect="non-scaling-stroke"/>
    <text x="4" y="13" class="ct">${max}</text><text x="4" y="${H - 2}" class="ct">${min}</text></svg>`;
}

function newGame() {
  const sp = S.spar(), st = S.get();
  const tc = (st.settings.spar && TCS[st.settings.spar.tc] && st.settings.spar.tc) || '';
  const elo = levelOf(speedOf(tc));
  S.save();
  const pref = (st.settings.spar && st.settings.spar.color) || 'r';
  const last = sp.games[sp.games.length - 1];
  const color = pref === 'r' ? (Math.random() < 0.5 ? 'w' : 'b') : pref === 'alt' ? (last && last.color === 'w' ? 'b' : 'w') : pref;
  const clock = tc ? { w: TCS[tc][0] * 1000, b: TCS[tc][0] * 1000, inc: TCS[tc][1] * 1000, at: null } : null;
  saveGame({ id: Date.now(), mode: 'spar', tc, clock, color, elo, strict: 'normal', moves: [], marks: {}, opps: {}, tips: {}, qn: 0, qok: 0, puzzles: 0, takebacks: 0, hints: 0, result: null, t0: Date.now() }, KEY);
}

// the Play page: start a sparring game at once with this time control ('' = no clock)
export function quickSpar(tc) { const st = S.get(); st.settings.spar = { ...(st.settings.spar || {}), tc: TCS[tc] ? tc : '' }; S.save(); newGame(); }
export const sparLevel = () => levelOf('classic');
export const tcLevel = (tc) => levelOf(speedOf(tc || '')); // the sparring page: the bot level for a time control

// ---------------------------------------------------------------- match.html
// Opening it goes straight into a game (the unfinished one, or a new one at your adaptive level).
export function matchPending() { const g = loadGame(KEY); return !!(g && !g.result); }
export function startMatch() { if (!matchPending()) newGame(); }

// ---------------------------------------------------------------- setup page (#/spar)
export function viewSparSetup(app) {
  if (!engineAvailable()) { app.innerHTML = '<div class="card"><h2>🥊 Sparring</h2><p>This browser can\'t run the chess engine.</p></div>'; return; }
  startEngine();
  const st = S.get(), sp = S.spar();
  const tc = (st.settings.spar && TCS[st.settings.spar.tc] && st.settings.spar.tc) || '';
  const speed = speedOf(tc);
  const level = levelOf(speed);
  const saved = loadGame(KEY);
  const ongoing = saved && !saved.result && saved.moves.length > 0;
  const pref = (st.settings.spar && st.settings.spar.color) || 'r';
  const games = sp.games;
  const same = games.filter((g) => (g.speed || 'classic') === speed);
  const lv = [...same.map((g) => g.level), level];
  const last = same[same.length - 1];
  const recent = same.slice(-20);
  const score = recent.length ? Math.round((recent.reduce((a, g) => a + (g.res === 'win' ? 1 : g.res === 'draw' ? 0.5 : 0), 0) / recent.length) * 100) : null;
  const weak = Object.entries(sp.weak).filter(([k]) => WEAK[k]).sort((a, b) => b[1] - a[1]);
  const wMax = weak.length ? weak[0][1] : 1;
  const nMine = Object.keys(st.myPuzzles || {}).length;
  const band = bandOf(st.rating);
  app.innerHTML = `
    ${playTabs('spar')}
    <div class="card"><h2>🥊 Sparring</h2>
      <p>Real games against a bot that <b>follows your level</b>: win and it gets stronger, lose and it gets easier, so you always play in the zone where you learn most (winning about 45%). Sparring does <b>not</b> change your ratings.</p>
      <ul class="tight"><li>No takebacks, no hints, no stopping — like a real game.</li>
      <li>⚠ <b>Live threat warnings</b>: what the computer threatens after each of its moves. Sometimes it asks you first (🛡 threat check).</li>
      <li>⚡ <b>Chance alerts</b>: when the computer slips and you have a winning move, you're told to look for it.</li>
      <li>📖 Opening name and opening-principle tips.</li>
      <li>After the game: advantage chart, key moments, and <b>your mistakes become puzzles</b> in your Review.</li>
      <li>⏱ <b>Bullet and blitz</b> too: pick a clock below. Fast games have a bot level of their own; during them there are no checks or quizzes (they would cost you time) — only the threat arrows, and the full analysis after the game.</li></ul></div>
    ${ongoing ? `<div class="card"><div class="row between wrap gap"><div><b>Game in progress</b> · you play ${saved.color === 'w' ? 'White' : 'Black'} vs bot ${Math.round(saved.elo)}${saved.tc ? ` · ⏱ ${saved.tc} (the clock keeps running)` : ''} · move ${Math.ceil(saved.moves.length / 2)}</div>
      <a class="btn primary" href="#/spar/play">▶ Continue game</a></div></div>` : ''}
    <div class="card"><div class="row between wrap gap"><div><b>🔒 Sparring only, no resigning</b><div class="small muted">A separate page that opens straight into a game at your level, every time. On iPhone: open it, then Share → Add to Home Screen for its own icon.</div></div>
      <a class="btn" href="match.html">Open</a></div></div>
    <div class="grid2">
      <div class="card"><div class="muted small">🥊 Your sparring bot · ${SPEED_NAME[speed]}</div><div class="big">${level}</div>
        <div class="small muted">${last ? `Last game: ${last.res === 'win' ? 'won' : last.res === 'loss' ? 'lost' : 'draw'} → ${last.next - last.level >= 0 ? '+' : ''}${last.next - last.level}` : speed === 'classic' ? 'Starts at your rating + 100' : `Starts ${speed === 'bullet' ? 200 : 100} below your no-clock level`}${score != null ? ` · your score in the last ${recent.length}: <b>${score}%</b>` : ''}</div>
        ${lineChart(lv, '#e0a64a')}
        <p class="small muted">After each game: win <b>+${LEVEL_STEP.win}</b>${speed === 'classic' ? ` (+${LEVEL_STEP.winGood} with 80%+ accuracy)` : ''}, draw +${LEVEL_STEP.draw}, loss ${LEVEL_STEP.loss}.</p></div>
      <div class="card"><h3 style="margin-top:0">Your colour</h3>
        <div class="seg" data-k="color">${[['w', '♔ White'], ['b', '♚ Black'], ['r', '🎲 Random'], ['alt', '⇄ Alternate']].map(([v, t]) => `<button type="button" class="${v === pref ? 'on' : ''}" data-v="${v}">${t}</button>`).join('')}</div>
        <h3>Clock</h3>
        <div class="seg" data-k="tc">${Object.keys(TCS).map((v) => `<button type="button" class="${v === tc ? 'on' : ''}" data-v="${v}">${v ? `${v}<small>${speedOf(v) === 'bullet' ? 'bullet' : 'blitz'}</small>` : 'No clock<small>think freely</small>'}</button>`).join('')}</div>
        <p class="small muted">${tc ? `${TCS[tc][0] / 60} min each${TCS[tc][1] ? ` + ${TCS[tc][1]} s per move` : ''}. Run out of time and you lose (a draw if the bot can't mate).` : 'No clock: take your time, with live checks of your moves, threat checks and chance alerts.'}</p>
        <button class="btn primary big-btn" id="go">${ongoing ? 'New game (drops the current one)' : '▶ Play'}</button></div>
    </div>
    <div class="card"><h3>🧠 Your weakness profile</h3>
      ${weak.length ? `<p class="small muted">What your mistakes in sparring games were (mistakes and blunders only). Smart training gives you more puzzles of these themes.</p>
        <div class="tbl-wrap"><table class="tbl">${weak.map(([k, n]) => `<tr><td><b>${esc(WEAK[k][0])}</b><div class="small muted">${esc(WEAK[k][1])}</div></td>
          <td style="width:30%"><div class="bar"><div style="width:${(n / wMax) * 100}%"></div></div><span class="small">${n}</span></td>
          <td><a class="btn small-btn" href="#/set/${band}/${WEAK[k][2][0]}">Train ${esc(THEMES[WEAK[k][2][0]] ? THEMES[WEAK[k][2][0]].name : '')}</a></td></tr>`).join('')}</table></div>`
      : '<p class="muted">Play a few games and your profile appears here.</p>'}
      <p class="small">🛡 Threat checks right: <b>${sp.quiz.n ? Math.round((sp.quiz.ok / sp.quiz.n) * 100) : 0}%</b> (${sp.quiz.ok}/${sp.quiz.n}) · ⚡ chances found: <b>${sp.opp.n ? Math.round((sp.opp.found / sp.opp.n) * 100) : 0}%</b> (${sp.opp.found}/${sp.opp.n})</p></div>
    <div class="card"><div class="row between wrap gap"><div><h3 style="margin:0">🧩 Puzzles from your games</h3><div class="small muted">${nMine} position${nMine === 1 ? '' : 's'} where you went wrong. They come back in Review (1, 3, 7, 21 days).</div></div>
      ${nMine ? '<a class="btn" href="#/mine">Practise them</a>' : ''}</div></div>
    ${games.length ? `<div class="card"><h3>Recent sparring games</h3><div class="tbl-wrap"><table class="tbl"><tr><th>Date</th><th>Bot</th><th>Result</th><th>Accuracy</th><th>?? / ?</th><th>Bot after</th></tr>
      ${games.slice(-10).reverse().map((g) => `<tr><td class="nw">${shortDate(g.t)}${g.tc ? `<div class="small muted">⏱ ${g.tc}</div>` : ''}</td><td>${g.level} ${g.color === 'w' ? '♔' : '♚'}</td>
        <td class="${g.res === 'win' ? 'up' : g.res === 'loss' ? 'down' : ''}">${g.res === 'win' ? 'Won' : g.res === 'loss' ? 'Lost' : 'Draw'}</td><td>${g.acc != null ? `${g.acc}%` : '—'}</td>
        <td>${g.n.blunder} / ${g.n.mistake}</td><td>${g.next} <span class="${g.next > g.level ? 'up' : g.next < g.level ? 'down' : 'muted'}">${g.next >= g.level ? '+' : ''}${g.next - g.level}</span></td></tr>`).join('')}</table></div></div>` : ''}`;
  app.querySelector('.seg[data-k="color"]').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    app.querySelectorAll('.seg[data-k="color"] button').forEach((x) => x.classList.toggle('on', x === b));
    st.settings.spar = { ...(st.settings.spar || {}), color: b.dataset.v }; S.save();
  });
  app.querySelector('.seg[data-k="tc"]').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    st.settings.spar = { ...(st.settings.spar || {}), tc: b.dataset.v }; S.save();
    viewSparSetup(app); // level, chart and text follow the clock
  });
  $('#go').onclick = () => { newGame(); location.hash = '#/spar/play'; };
}

export function playTabs(cur) {
  return `<div class="seg tabs"><a class="${cur === 'coach' ? 'on' : ''}" href="#/coach">🤖 Coach<small>stops you on mistakes</small></a><a class="${cur === 'spar' ? 'on' : ''}" href="#/spar">🥊 Sparring<small>adaptive bot, real games</small></a><a class="${cur === 'duo' ? 'on' : ''}" href="#/duo">👥 2 players<small>one iPad, live score</small></a></div>`;
}

// ---------------------------------------------------------------- the game (#/spar/play)
export class SparGame extends CoachGame {
  constructor(el, ctx) { super(el, { key: KEY, home: '#/spar', ...ctx }); }
  // texts that the bot ladder (js/ladder.js) words differently
  againLabel() { const g = this.g; return `Next game (bot ${g.levelAfter != null ? g.levelAfter : Math.round(g.elo)})`; }
  levelNote() { const g = this.g, d = g.levelAfter != null ? g.levelAfter - Math.round(g.elo) : 0; return ` · bot ${Math.round(g.elo)} → <b>${g.levelAfter != null ? g.levelAfter : '?'}</b> (${d >= 0 ? '+' : ''}${d})`; }
  footNote() { const g = this.g; return `🥊 Sparring vs bot ${Math.round(g.elo)}${g.tc ? ` · ⏱ ${g.tc} ${speedOf(g.tc)}` : ''} · doesn't change your ratings · <a href="#/spar">level & profile</a>`; }
  profileLink() { return '<a class="btn" href="#/spar">🥊 Level & profile</a>'; }

  init() {
    const g = this.g;
    g.opps = g.opps || {}; g.tips = g.tips || {}; g.qn = g.qn || 0; g.qok = g.qok || 0; g.puzzles = g.puzzles || 0;
    this.threats = []; this.quiz = null; this.oppAlert = null;
    openingOf(g.moves).then((n) => { if (n && n !== g.opening) { g.opening = n; this.save(); if (!this.dead && this.chess) this.renderPanel(); } });
    if (this.timed()) this.initClock();
  }

  // ---------------------------------------------------------------- bullet / blitz: clocks
  timed() { return !!(this.g && this.g.clock); }
  initClock() {
    const side = $('.side', this.el);
    side.insertAdjacentHTML('afterbegin', '<div class="sclk" data-s="opp"></div>');
    side.insertAdjacentHTML('beforeend', '<div class="sclk" data-s="me"></div>');
    $('.play', this.el).classList.add('timed');
    this.ticker = setInterval(() => this.tick(), 100);
  }
  left(side) {
    const k = this.g.clock;
    const run = this.state !== 'over' && k.at && this.chess && this.chess.turn() === side;
    return k[side] - (run ? Date.now() - k.at : 0);
  }
  tick() {
    if (this.dead || !this.chess || !this.me) return;
    const k = this.g.clock;
    if (this.state !== 'over' && !k.at) { k.at = Date.now(); this.save(); } // the clock starts when the game is on screen
    const turn = this.chess.turn(), bot = this.me === 'w' ? 'b' : 'w';
    for (const el of this.el.querySelectorAll('.sclk')) {
      const s = el.dataset.s === 'me' ? this.me : bot;
      const ms = this.left(s);
      el.textContent = fmtClock(ms);
      el.classList.toggle('run', this.state !== 'over' && turn === s);
      el.classList.toggle('low', ms < 10000);
    }
    if (this.state !== 'over' && this.left(turn) <= 0) this.flag(turn);
  }
  // out of time: a loss, unless the other side cannot mate at all
  flag(side) {
    this.g.clock[side] = 0; this.g.clock.at = null;
    this.tok = Symbol();
    const draw = !canMate(this.chess, side === 'w' ? 'b' : 'w');
    this.finish(draw ? 'draw' : side === this.me ? 'loss' : 'win', draw ? 'timeout vs insufficient material' : 'time');
  }
  // the side that just moved: its thinking time is used, the increment added, the other clock starts
  clockMoved(side) {
    const k = this.g.clock;
    if (k.at) k[side] = Math.max(0, k[side] - (Date.now() - k.at)) + k.inc;
    k.at = Date.now();
  }
  finish(res, reason, restored = false) {
    if (this.timed() && this.g.clock.at && !restored) { const t = this.chess.turn(); this.g.clock[t] = Math.max(0, this.left(t)); this.g.clock.at = null; }
    super.finish(res, reason, restored);
    if (this.timed()) this.tick();
  }
  destroy() { clearInterval(this.ticker); super.destroy(); }

  key(e) {
    if (this.state === 'over' && this.chk != null) {
      const n = this.myPlies().length, to = { ArrowLeft: this.chk - 1, ArrowRight: this.chk + 1, Home: 0, End: n - 1 }[e.key];
      if (to != null) { if (e.preventDefault) e.preventDefault(); if (to >= 0 && to < n) this.openCheck(to); return; }
    }
    super.key(e);
  }
  onClick(e) {
    const ck = e.target.closest('[data-ck]');
    if (ck && this.state === 'over') {
      const v = ck.dataset.ck, cur = this.chk != null ? this.chk : -1, n = this.myPlies().length;
      if (v === 'report') { this.chk = null; this.viewPly = null; this.board.setArrows([]); this.show(); return; }
      const to = v === 'first' || v === 'open' ? 0 : v === 'prev' ? cur - 1 : v === 'next' ? cur + 1 : v === 'last' ? n - 1 : +v;
      if (to >= 0 && to < n) this.openCheck(to);
      return;
    }
    const mvEl = e.target.closest('[data-ply]');
    if (mvEl && this.state === 'over' && this.chk != null) { const q = this.myPlies().indexOf(+mvEl.dataset.ply); if (q >= 0) return this.openCheck(q); }
    super.onClick(e);
  }

  // timed: your move goes straight to the bot (the analysis waits for the end of the game)
  userTurnTimed() {
    this.quiz = null; this.oppAlert = null; this.threatShown = false;
    this.state = 'user';
    const fen = this.chess.fen(), ply = this.g.moves.length;
    this.threats = threatsAgainst(fen, this.me);
    const s = S.get().settings;
    if (s.evalBar) analyse(fen, { depth: 12, movetime: 800, multipv: 2 }).then((r) => { if (r && !this.dead && this.recEv(ply, fen, r.lines)) this.updateBar(); });
    this.show();
    this.showThreats();
  }
  async userMove(from, to, promo) {
    if (this.peekPly != null) return this.show(); // looking at an earlier move: back to the game first
    if (!this.timed()) return super.userMove(from, to, promo);
    if (this.state !== 'user') return;
    let mv;
    try { mv = this.chess.move({ from, to, promotion: promo || 'q' }); } catch { return; }
    this.clockMoved(this.me);
    this.g.moves.push(uciOf(mv)); this.save();
    (mv.captured ? this.SND.capture : this.SND.move)(true);
    this.board.setArrows([]);
    this.note = null;
    this.show({ from: mv.from, to: mv.to });
    if (this.gameOver()) return;
    this.pcMove();
  }
  // the bot thinks like a person with a clock: about 1/40 of its time plus most of the increment, varied
  async pcMove(known = null) {
    if (!this.timed()) return super.pcMove(known);
    this.state = 'pc';
    this.show();
    const tok = (this.tok = Symbol()), t0 = Date.now();
    const bot = this.me === 'w' ? 'b' : 'w';
    const left = this.left(bot);
    let target = Math.min(left / 40 + this.g.clock.inc * 0.6, 6000) * (0.5 + Math.random());
    if (this.g.moves.length < 10) target = Math.min(target, 1200); // opening moves come quickly
    target = Math.max(150, Math.min(target, left * 0.4));
    const u = await this.pickMove(this.chess.fen(), Math.max(80, Math.min(600, Math.round(target * 0.8))));
    if (tok !== this.tok || this.dead || this.state === 'over') return;
    const wait = target - (Date.now() - t0);
    if (wait > 0) { await new Promise((r) => setTimeout(r, wait)); if (tok !== this.tok || this.dead || this.state === 'over') return; }
    if (!u) { this.note = { cls: 'bad', html: 'The engine did not answer. Reload the page to continue.' }; return this.show(); }
    const mv = this.chess.move(mvArgs(u));
    this.clockMoved(bot);
    this.g.moves.push(u); this.save();
    (mv.captured ? this.SND.capture : this.SND.move)(false);
    this.show({ from: mv.from, to: mv.to });
    this.next();
  }

  // accuracy of a timed game is known only once the game has been analysed
  summary() { const s = super.summary(); if (this.timed() && !(this.rep && this.rep.done)) s.acc = null; return s; }

  // timed games: after the analysis, your moves get the same verdicts, weakness profile and puzzles as a slow game
  afterReport() {
    const g = this.g;
    if (!this.timed() || g.marksBuilt) return;
    const cls = this.rep.summary().cls, sp = S.spar(), me = this.me;
    const MAP = { genius: 'best', smart: 'best', best: 'best', good: 'good', book: 'good' };
    const pov = (e) => (me === 'w' ? 1 : -1);
    const txt = (e) => (!e ? '' : e.m === 0 ? '#' : e.m != null ? `${e.m * pov(e) > 0 ? '' : '-'}#${Math.abs(e.m)}` : `${e.s * pov(e) > 0 ? '+' : ''}${((e.s * pov(e)) / 100).toFixed(1)}`);
    const c = new Chess();
    g.moves.forEach((u, i) => {
      const fen = c.fen();
      try { c.move(mvArgs(u)); } catch { return; }
      const k = cls[i];
      if (!k || k.mover !== me) return;
      const a = g.ev[i], b = g.ev[i + 1];
      const mark = { cls: MAP[k.cls] || k.cls, drop: Math.round((k.drop || 0) * 10) / 10, u, fen, best: (a && a.best) || u,
        w0: k.w0, w1: k.w1, sc0: txt(a), sc1: txt(b), pv: a && a.pv ? a.pv.slice(0, 8) : [], reply: b && b.pv ? b.pv.slice(0, 8) : [] };
      if (a && a.m && a.m * pov(a) > 0) mark.hadMate = Math.abs(a.m);
      if (b && b.m && b.m * pov(b) < 0) mark.allowsMate = Math.abs(b.m);
      if (RANK[mark.cls] >= 2 && mark.best !== u) {
        const weak = weakType(mark, threatsAgainst(fen, me), null, i);
        mark.weak = weak;
        sp.weak[weak] = (sp.weak[weak] || 0) + 1;
        const tags = explainMove(fen, mark.best, true).tags.filter((t) => TACTIC_TAGS.includes(t));
        for (const th of (weak === 'missedTactic' && tags.length ? tags : WEAK[weak][2])) sp.weakThemes[th] = (sp.weakThemes[th] || 0) + 1;
        g.marks[i] = mark;
        this.addPuzzle(mark, i, weak, tags);
      }
      g.marks[i] = mark;
    });
    g.marksBuilt = true;
    const rec = sp.games.find((x) => x.t === g.recT);
    if (rec) rec.puzzles = g.puzzles;
    S.save(); this.save();
  }

  preOpts() { return { depth: 14, movetime: 2500, multipv: 2 }; }

  userTurn() {
    if (this.timed()) return this.userTurnTimed();
    this.quiz = null; this.oppAlert = null; this.threatShown = false;
    const fen = this.chess.fen(), ply = this.g.moves.length;
    this.threats = threatsAgainst(fen, this.me);
    const roll = Math.random();
    // with the warnings off the threat check comes as often with or without a threat, so it gives nothing away
    const quizOn = this.warn() ? (this.threats.length && roll < 0.5) || (!this.threats.length && roll < 0.12) : roll < 0.2;
    if (ply >= 4 && !this.chess.inCheck() && quizOn) {
      this.quiz = makeQuiz(fen, this.me, this.threats);
    }
    super.userTurn();
    if (!this.quiz) this.showThreats();
    const pre = this.pre;
    pre.promise.then((r) => { if (this.pre === pre && this.state === 'user' && !this.dead && r) this.checkChance(r, ply); });
  }

  // threat warnings (Settings, off by default): you find the threats yourself; they are shown only after a threat check
  warn() { return !!S.get().settings.sparWarn; }
  threatsShown() { return this.threats.length && (this.warn() || (this.quiz && this.quiz.answered != null)); }
  showThreats() {
    this.threatShown = true;
    this.board.setArrows(this.threatsShown() ? this.threats.map((t) => ({ from: t.from, to: t.to, color: 'r' })) : []);
  }

  // ⚡ the computer slipped: there is one clearly winning move
  checkChance(r, ply) {
    const l0 = r.lines[0], l1 = r.lines[1];
    if (!l0 || !l1 || this.g.opps[ply]) return;
    const w0 = winPct(scoreFor(l0.score, this.me, this.me).val), w1 = winPct(scoreFor(l1.score, this.me, this.me).val);
    const prev = this.g.marks[ply - 2];
    const before = prev && prev.w1 != null ? prev.w1 : 50;
    const mate = l0.score.mate > 0 && l0.score.mate <= 3 ? l0.score.mate : 0;
    if (!(mate || (w0 >= 62 && w0 - w1 >= 10 && w0 - before >= 10))) return;
    this.oppAlert = { best: r.bestmove, mate };
    this.g.opps[ply] = { best: r.bestmove, mate, found: null };
    this.save();
    const arrows = this.board.arrows;
    this.show();
    this.board.setArrows(arrows);
  }

  answerQuiz(v) {
    const q = this.quiz;
    if (!q || q.answered != null || this.state !== 'user') return;
    q.answered = v;
    q.ok = q.correct.size ? q.correct.has(v) : v === 'none';
    const sp = S.spar();
    sp.quiz.n++; this.g.qn++;
    if (q.ok) { sp.quiz.ok++; this.g.qok++; this.SND.good(); } else this.SND.bad();
    S.save(); this.save();
    this.show();
    this.showThreats();
  }

  afterUserMove(mark, post, ply) {
    const g = this.g, sp = S.spar();
    const opp = g.opps[ply];
    if (opp) { opp.found = RANK[mark.cls] === 0; sp.opp.n++; if (opp.found) sp.opp.found++; }
    let weak = null;
    if (RANK[mark.cls] >= 2 && mark.best) {
      weak = weakType(mark, this.threats, opp, ply);
      mark.weak = weak;
      sp.weak[weak] = (sp.weak[weak] || 0) + 1;
      const tags = explainMove(mark.fen, mark.best, true).tags.filter((t) => TACTIC_TAGS.includes(t));
      for (const th of (weak === 'missedTactic' && tags.length ? tags : WEAK[weak][2])) sp.weakThemes[th] = (sp.weakThemes[th] || 0) + 1;
      this.addPuzzle(mark, ply, weak, tags);
    }
    const tip = mark.fen ? openingTip(g, mark.fen, new Chess(mark.fen).move(mvArgs(mark.u)), ply, this.me) : null;
    const parts = [];
    if (opp) parts.push(opp.found ? `⚡ <b>You found it!</b> ${esc(sanLabel(mark.fen, mark.u))} was the winning move.` : `⚡ <b>Missed chance:</b> ${esc(sanLabel(mark.fen, opp.best))} was much stronger.`);
    if (RANK[mark.cls] >= 1 && mark.best) {
      const [, , sym, name] = CLS.find(([k]) => k === mark.cls);
      const after = new Chess(mark.fen); after.move(mvArgs(mark.u));
      const r = mark.reply && mark.reply[0];
      const allows = mark.allowsMate ? ` allows mate in ${mark.allowsMate}` : r && RANK[mark.cls] >= 2 ? ` allows ${esc(sanLabel(after.fen(), r))}` : '';
      const why = clean(explainMove(mark.fen, mark.best, true).text);
      parts.push(`<b>${sym} ${name}:</b> ${esc(sanLabel(mark.fen, mark.u))}${allows}. Better was <b>${esc(sanLabel(mark.fen, mark.best))}</b>${why ? ` — ${esc(why)}` : '.'}${weak ? ` <span class="small muted">(${esc(WEAK[weak][0])} · saved as a puzzle)</span>` : ''}`);
    } else if (!opp && mark.fen) parts.push(mark.cls === 'best' ? `★ ${esc(sanLabel(mark.fen || '', mark.u))} — the best move.` : `✓ ${esc(sanLabel(mark.fen || '', mark.u))} — good move.`);
    if (tip) parts.push(`📖 ${esc(tip)}`);
    this.note = { cls: RANK[mark.cls] >= 2 ? 'bad' : RANK[mark.cls] === 1 ? 'hint' : 'good', html: parts.join('<br>') };
    this.lastCls = mark.cls;
    if (RANK[mark.cls] >= 2) this.SND.bad();
    S.save(); this.save();
    if (ply < 36) openingOf(g.moves).then((n) => { if (n && n !== g.opening) { g.opening = n; this.save(); } });
    if (this.gameOver()) return;
    this.pcMove();
  }

  // a mistake becomes a puzzle: the opponent's move before it, then the better move
  addPuzzle(mark, ply, weak, tags) {
    if (ply < 1) return;
    const c = new Chess();
    for (let k = 0; k < ply - 1; k++) c.move(mvArgs(this.g.moves[k]));
    const id = `g${this.g.id}-${ply}`;
    const st = S.get();
    st.myPuzzles[id] = { fen: c.fen(), moves: `${this.g.moves[ply - 1]} ${mark.best}`, themes: ['myGame', ...tags].join(' '), rating: Math.round(this.g.elo),
      t: Date.now(), wBest: mark.w0, played: mark.u, cls: mark.cls, weak };
    st.review[id] = { due: Date.now() + 86400000, step: 0, band: 'my', theme: 'myGame' };
    this.g.puzzles++;
  }

  recordResult(res, reason, sum) {
    const g = this.g, sp = S.spar();
    const before = Math.round(g.elo), speed = speedOf(g.tc || '');
    // timed games: the accuracy bonus can't be known yet (the analysis comes after the game)
    const step = res === 'win' ? (sum.acc != null && sum.acc >= 80 ? LEVEL_STEP.winGood : LEVEL_STEP.win) : res === 'draw' ? LEVEL_STEP.draw : LEVEL_STEP.loss;
    const after = Math.max(MIN_LEVEL, Math.min(MAX_LEVEL, before + step));
    setLevel(speed, after); g.levelAfter = after;
    const opps = Object.values(g.opps);
    g.recT = Date.now();
    sp.games.push({ t: g.recT, speed, tc: g.tc || null, level: before, next: after, color: g.color, res, reason, acc: sum.acc, n: sum.n, moves: g.moves.length,
      opening: g.opening || null, puzzles: g.puzzles, quiz: { n: g.qn, ok: g.qok }, opp: { n: opps.length, found: opps.filter((o) => o.found).length } });
    if (sp.games.length > 300) sp.games.splice(0, sp.games.length - 300);
    S.save(); this.save();
  }

  newGame() { newGame(); }
  oppName() { return `Bot ${Math.round(this.g.elo)}`; }

  onAction(act, a) {
    if (act === 'quiz') this.answerQuiz(a.dataset.v);
  }

  showPop(res, reason, sum) {
    const g = this.g;
    const d = g.levelAfter - Math.round(g.elo);
    this.popEl.innerHTML = `<div class="pop-card">
      <div class="pop-icon ${res === 'win' ? '' : 'meh'}">${res === 'win' ? '✓' : res === 'loss' ? '✗' : '½'}</div>
      <div class="pop-title">${res === 'win' ? 'You won!' : res === 'loss' ? 'You lost' : 'Draw'}</div>
      <div class="pop-sub">by ${esc(reason)} · ${sum.acc != null ? `accuracy <b>${sum.acc}%</b>` : 'analysing the game…'}<br>bot ${Math.round(g.elo)} → <b class="${d >= 0 ? 'up' : 'down'}">${g.levelAfter}</b> (${d >= 0 ? '+' : ''}${d})
        ${g.puzzles ? `<br>${g.puzzles} mistake${g.puzzles > 1 ? 's' : ''} saved as puzzles` : ''}</div>
      <button class="btn primary block" data-ck="open">🔍 Review my moves</button>
      <button class="btn block" data-a="again">${this.againLabel()}</button></div>`;
    this.popEl.classList.remove('hidden');
  }

  goalText(who) {
    if (this.state === 'over') return `Game over · ${who.replace('vs computer', 'vs bot')}`;
    if (this.state === 'user') {
      if (this.oppAlert) return this.oppAlert.mate ? `⚡ You have a mate in ${this.oppAlert.mate} — find it!` : '⚡ There\'s something strong here — find it!';
      if (this.quiz && this.quiz.answered == null) return '🛡 Threat check: what does it threaten? →';
      if (this.threatsShown()) return `⚠ Threat: ${this.threats[0].kind === 'mate' ? 'mate ' : ''}${this.threats[0].label}${this.threats[0].kind === 'mate' ? '' : ` wins your ${NAME[this.threats[0].captured]}`}`;
    }
    return who.replace('vs computer', 'vs bot');
  }

  statusInfo() {
    if (this.state === 'user') {
      if (this.oppAlert) return ['hint', '⚡', 'Find it!'];
      if (this.quiz && this.quiz.answered == null) return ['', '🛡', 'Threat check'];
      if (this.threatsShown()) return ['bad', '⚠', 'Threat'];
      return ['', '?', 'Your move'];
    }
    if (this.state === 'check') return ['', '…', 'Checking'];
    return super.statusInfo();
  }

  buttonsHTML() {
    if (this.state === 'over') return '<button class="btn primary" data-a="again">Next game</button>' + (MATCH ? '<a class="btn m-keep" href="#/results">📊 Results</a>' : '<a class="btn" href="#/spar">🥊 Sparring</a>');
    let b = '';
    if (this.state === 'user' && this.quiz && this.quiz.answered == null) b += this.quiz.opts.map((o) => `<button class="btn quiz-opt" data-a="quiz" data-v="${o.v}">${esc(o.label)}</button>`).join('');
    return b + '<button class="btn ghost" data-a="resign">🏳 Resign</button>';
  }

  renderPanel() {
    const panel = $('.panel', this.el);
    const g = this.g;
    if (this.state === 'over') {
      if (this.chk != null && this.myPlies().length) { this.drawChk(); panel.innerHTML = this.chkHTML(); return; }
      return (panel.innerHTML = this.reviewHTML());
    }
    let h = '';
    const q = this.quiz;
    if (this.state === 'user' && this.oppAlert) h += `<div class="msg hint">⚡ <b>${this.oppAlert.mate ? `You have a forced mate in ${this.oppAlert.mate}!` : 'There\'s something strong here!'}</b> The computer just slipped. Look for checks, captures and threats — there is one move that wins.</div>`;
    if (this.state === 'user' && q && q.answered == null) {
      h += '<div class="msg info">🛡 <b>Threat check:</b> what does the computer threaten right now? Tap the piece in danger (buttons next to the board), or "Nothing". Or just play your move.</div>';
    } else if (this.state === 'user') {
      let fb = '';
      if (q) fb = q.ok ? '✓ <b>Right!</b> ' : '✗ <b>Not quite.</b> ';
      if (this.threatsShown()) h += `<div class="msg bad">${fb}⚠ ${this.threats.map((t) => threatText(t)).join('; and ')}. <span class="small">(red arrows)</span></div>`;
      else if (q) h += `<div class="msg ${q.ok ? 'good' : 'bad'}">${fb}Nothing is attacked for free right now — play your plan.</div>`;
    }
    if (MATCH && g.moves.length < 2) h += '<div class="msg info">🥊 Your bot level is the same as in the app\'s Sparring: win and it gets stronger. Resign with the button next to the board.</div>';
    if (this.note) h += `<div class="msg ${this.note.cls}">${this.note.html}</div>`;
    else if (this.state === 'user' && !g.moves.length) h += `<div class="msg info">Your move. No takebacks, no hints — play like a real game. ${this.warn() ? 'I warn you about threats and chances as you go.' : 'Look for the threats yourself: now and then I ask what the bot threatens.'}</div>`;
    if (this.state === 'pc') h += '<div class="small muted">The bot is thinking…</div>';
    if (g.opening) h += `<div class="small">📖 <b>${esc(g.opening)}</b></div>`;
    h += `<details class="coach" ${g.moves.length < 12 ? 'open' : ''}><summary>Before every move (blunder check)</summary>
      <ol class="cct"><li><b>What does my opponent want?</b> What does their last move attack or threaten?</li>
      <li><b>Checks, captures, threats</b> — for you first, then for them.</li>
      <li><b>Is everything safe?</b> After your move, can any of your pieces be taken for free?</li>
      <li>Then improve your worst piece: develop, castle, take the centre, connect your rooks.</li></ol></details>
      <div class="small muted">${this.footNote()}</div>`;
    panel.innerHTML = h;
  }

  resultLine() {
    const g = this.g, sum = this.summary();
    const res = g.result === 'win' ? 'You won' : g.result === 'loss' ? 'You lost' : 'Draw';
    return `<div class="msg ${g.result === 'win' ? 'good' : g.result === 'loss' ? 'bad' : 'info'}"><b>${res}</b> by ${esc(g.reason || '')}${g.tc ? ` · ⏱ ${g.tc}` : ''} · accuracy <b>${sum.acc != null ? `${sum.acc}%` : '…'}</b>${this.levelNote()}</div>`;
  }

  // ---- after the game: move check, one of your moves at a time: the arrow of your move (blue, or red when it
  // was a mistake), the better move in green, its icon (genius, smart, best, good, book, mistake...) and a comment
  myPlies() { const out = []; this.g.moves.forEach((u, i) => { if ((i % 2 === 0) === (this.me === 'w')) out.push(i); }); return out; }
  verdictOf(i) {
    const rc = this.rep ? this.rep.summary().cls : [], m = this.g.marks[i];
    return (rc[i] && rc[i].cls) || (m && m.cls) || null;
  }
  betterOf(i) {
    const m = this.g.marks[i], o = this.g.opps[i], e = this.g.ev[i], u = this.g.moves[i];
    if (o && !o.found && o.best !== u) return o.best;
    const b = (m && m.best) || (e && e.best);
    return RANK[this.verdictOf(i)] >= 1 && b && b !== u ? b : null;
  }
  openCheck(k = 0) {
    const P = this.myPlies();
    if (!P.length) return;
    this.chk = Math.max(0, Math.min(P.length - 1, k));
    this.popEl.classList.add('hidden');
    this.drawChk(); this.renderMoves(); this.renderPanel();
    const cur = this.el.querySelector('.chk-mv.cur'), box = cur && cur.parentElement; // only the list of moves scrolls, never the page
    if (box) box.scrollTop = Math.max(0, cur.offsetTop - box.offsetTop - box.clientHeight / 2);
  }
  drawChk() {
    const P = this.myPlies(), i = P[this.chk], u = this.g.moves[i];
    this.viewPly = i;
    const c = new Chess(this.fenAt(i)), last = i > 0 ? this.g.moves[i - 1] : null;
    this.board.setPosition(c.board(), { lastMove: last ? [last.slice(0, 2), last.slice(2, 4)] : null, check: kingInCheck(c) });
    const k = this.verdictOf(i), alt = this.betterOf(i);
    const arrows = [{ from: u.slice(0, 2), to: u.slice(2, 4), color: RANK[k] >= 1 ? 'r' : 'b' }];
    if (alt) arrows.push({ from: alt.slice(0, 2), to: alt.slice(2, 4), color: 'g' });
    this.board.setArrows(arrows);
    this.board.setBadges(k ? [{ sq: u.slice(2, 4), html: badgeHTML(k) }] : []);
    this.board.setMovable(null);
    this.updateBar(i);
  }
  chkHTML() {
    const g = this.g, P = this.myPlies(), i = P[this.chk], u = g.moves[i], fen = this.fenAt(i);
    const k = this.verdictOf(i), m = g.marks[i], o = g.opps[i], alt = this.betterOf(i);
    const done = !this.rep || this.rep.done;
    let c = '';
    if (k === 'genius' || k === 'smart') c = `${GREAT_WHY[k]} ${esc(clean(explainMove(fen, u, true).text))}`;
    else if (m && RANK[m.cls] >= 1 && m.best && m.best !== u) c = `${this.explain(m)}<br><b>Better: ${esc(sanLabel(fen, m.best))}</b> (green arrow). ${this.betterWhy(m)}`;
    else if (alt && !(o && !o.found)) c = `<b>Better: ${esc(sanLabel(fen, alt))}</b> (green arrow). ${esc(clean(explainMove(fen, alt, true).text))}`;
    else c = esc(clean(explainMove(fen, u, true).text));
    const best = (m && m.best) || (g.ev[i] && g.ev[i].best);
    if (k === 'book') c = `A known opening move. ${c}`;
    else if (!c && k === 'best') c = 'The engine\'s first choice here.';
    else if (!c && k === 'good') c = best && best !== u ? `A solid move. The engine's first choice was ${esc(sanLabel(fen, best))}, but this keeps the position about the same.` : 'A solid move.';
    // the evaluation after your move, from your side (+ = you are better)
    const e = g.ev[i + 1], pov = this.me === 'w' ? 1 : -1;
    if (e && !(e.m === 0) && !/Evaluation/.test(c)) c += `<div class="small muted">Evaluation after your move: <b>${e.m != null ? `${e.m * pov > 0 ? '' : '−'}mate in ${Math.abs(e.m)}` : `${e.s * pov >= 0 ? '+' : '−'}${Math.abs((e.s * pov) / 100).toFixed(1)}`}</b> ${e.m != null ? '' : '(+ = you are better)'}</div>`;
    if (o && !o.found) c += `<br>⚡ <b>Missed chance:</b> ${esc(sanLabel(fen, o.best))} was winning (green arrow). ${esc(clean(explainMove(fen, o.best, true).text))}`;
    else if (o && o.found) c += '<br>⚡ <b>You found the winning move here.</b>';
    if (m && m.weak) c += `<br><i>${esc(WEAK[m.weak][1])}</i>`;
    if (!k) c += done ? '' : ' <span class="small muted">(still analysing this move…)</span>';
    const tone = !k ? 'info' : RANK[k] >= 2 ? 'bad' : RANK[k] === 1 ? 'hint' : 'good';
    // all your moves, to jump to any of them
    const cc = new Chess();
    const chips = g.moves.map((mv, j) => { const f = cc.fen(); try { cc.move(mvArgs(mv)); } catch { return ''; }
      const q = P.indexOf(j); if (q < 0) return '';
      return `<button type="button" class="chk-mv ${q === this.chk ? 'cur' : ''}" data-ck="${q}">${esc(sanLabel(f, mv))} ${badgeHTML(this.verdictOf(j), true)}</button>`; }).join('');
    return `<div class="chk-nav"><span class="chk-t">🔍 Move check</span><button type="button" class="btn" data-ck="first" title="First move (Home)">⏮</button><button type="button" class="btn" data-ck="prev" title="Previous (←)">◀</button>
        <span class="chk-pos">${this.chk + 1} / ${P.length}</span><button type="button" class="btn" data-ck="next" title="Next (→)">▶</button><button type="button" class="btn" data-ck="last" title="Last move (End)">⏭</button></div>
      <div class="msg ${tone} chk-msg"><div class="chk-head">${badgeHTML(k)} <b>${esc(sanLabel(fen, u))}</b>${k ? ` · ${kindLabel(k)}` : ''}${m && m.weak ? ` · ${esc(WEAK[m.weak][0])}` : ''}</div>${c}</div>
      <div class="small muted">Blue arrow = your move${alt ? ', red when it was a mistake; green = the better move' : ''}.</div>
      <div class="chk-mvs">${chips}</div>
      <div class="row gap wrap"><button class="btn primary" data-a="again">${this.againLabel()}</button><button type="button" class="btn" data-ck="report">📊 Full report</button></div>
      ${this.resultLine()}`;
  }

  // after the game: advantage chart, key moments, what you learned
  reviewHTML() {
    const g = this.g, sum = this.summary();
    const plies = Object.keys(g.marks).map(Number).sort((a, b) => a - b);
    const pts = plies.map((p) => g.marks[p].w0 != null ? g.marks[p].w0 : 50);
    if (plies.length) { const lastM = g.marks[plies[plies.length - 1]]; pts.push(lastM.w1 != null ? lastM.w1 : 50); }
    if (g.result) pts.push(g.result === 'win' ? 100 : g.result === 'loss' ? 0 : 50);
    const W = 600, H = 140, n = pts.length;
    const X = (i) => (n > 1 ? (i / (n - 1)) * W : 0), Y = (w) => H - (w / 100) * H;
    const dots = plies.map((p, i) => {
      const m = g.marks[p], o = g.opps[p];
      const col = m.cls === 'blunder' ? '#e06464' : m.cls === 'mistake' ? '#f0874f' : m.cls === 'inaccuracy' ? '#e0a64a' : o && o.found ? '#6fbf73' : null;
      const ring = o && !o.found;
      return col || ring ? `<circle data-ply="${p}" cx="${X(i)}" cy="${Y(pts[i])}" r="7" fill="${col || 'none'}" stroke="${ring ? '#f5d76e' : '#000'}" stroke-width="${ring ? 3 : 1}" vector-effect="non-scaling-stroke" style="cursor:pointer"/>` : '';
    }).join('');
    const chart = n > 1 ? `<svg class="chart adv" viewBox="-8 -8 ${W + 16} ${H + 16}"><rect x="0" y="0" width="${W}" height="${H / 2}" fill="#ffffff10"/>
      <line x1="0" y1="${H / 2}" x2="${W}" y2="${H / 2}" stroke="#888" stroke-dasharray="4 4" vector-effect="non-scaling-stroke"/>
      <polyline points="${pts.map((w, i) => `${X(i)},${Y(w)}`).join(' ')}" fill="none" stroke="var(--accent)" stroke-width="2.5" vector-effect="non-scaling-stroke"/>${dots}</svg>
      <div class="small muted">Your winning chances move by move (top = winning, middle = equal). Dots: red/orange = mistakes, yellow ring = missed chance, green = chance found. Tap a dot.</div>` : '';
    // key moments: biggest drops, missed chances first
    const moments = plies.map((p) => ({ p, m: g.marks[p], o: g.opps[p] }))
      .filter((x) => RANK[x.m.cls] >= 1 || (x.o && !x.o.found))
      .sort((a, b) => (b.m.drop + (b.o && !b.o.found ? 10 : 0)) - (a.m.drop + (a.o && !a.o.found ? 10 : 0))).slice(0, 3)
      .sort((a, b) => a.p - b.p);
    // great moves (genius / smart) from the game report, next to the mistakes
    const rc = this.rep ? this.rep.summary().cls : [];
    const great = greatMoves(rc, this.me);
    const d = g.levelAfter != null ? g.levelAfter - Math.round(g.elo) : 0;
    const res = g.result === 'win' ? 'You won' : g.result === 'loss' ? 'You lost' : 'Draw';
    const opps = Object.values(g.opps);
    let h = this.resultLine();
    if (g.opening) h += `<div class="small">📖 ${esc(g.opening)}</div>`;
    if (this.rep) h += this.rep.html();
    h += chart;
    const vm = this.viewPly != null ? g.marks[this.viewPly] : null;
    if (vm && vm.best && RANK[vm.cls] >= 1) h += `<div class="msg hint">${this.explain(vm)}<br><b>Better: ${esc(sanLabel(vm.fen, vm.best))}</b> (green). ${this.betterWhy(vm)}</div>`;
    else if (this.viewPly != null && g.opps[this.viewPly]) { const o = g.opps[this.viewPly]; h += `<div class="msg ${o.found ? 'good' : 'hint'}">⚡ ${o.found ? 'You found the winning move here.' : `Missed chance: <b>${esc(sanLabel(g.marks[this.viewPly].fen, o.best))}</b> was winning.`}</div>`; }
    h += '<h3>🔑 Key moments</h3>';
    const items = [...moments.map((x) => ({ ...x, great: null })), ...great.filter(([p]) => g.marks[p]).map(([p, cls]) => ({ p, m: g.marks[p], o: null, great: cls }))]
      .sort((a, b) => a.p - b.p);
    h += items.length ? `<div class="steps">${items.map(({ p, m, o, great: gc }) => {
      if (gc) {
        return `<div class="step mine great ${p === this.viewPly ? 'cur' : ''}" data-ply="${p}"><div class="san">${badgeHTML(gc)} ${esc(sanLabel(m.fen, m.u))} · ${kindLabel(gc)}</div>
          <div class="why">${GREAT_WHY[gc]} ${esc(clean(explainMove(m.fen, m.u, true).text))}</div></div>`;
      }
      const k = rc[p] && RANK[rc[p].cls] >= 1 ? rc[p].cls : RANK[m.cls] >= 1 ? m.cls : null; // the report's verdict when it has one
      const sym = k ? `${badgeHTML(k)} ` : '⚡ ';
      const why = clean(explainMove(m.fen, (o && !o.found ? o.best : m.best), true).text);
      return `<div class="step mine ${p === this.viewPly ? 'cur' : ''}" data-ply="${p}"><div class="san">${sym}${esc(sanLabel(m.fen, m.u))}${k ? ` · ${kindLabel(k)}` : ''}${m.weak ? ` · ${esc(WEAK[m.weak][0])}` : ''}${o && !o.found ? ' · missed chance' : ''}</div>
        <div class="why">Better: <b>${esc(sanLabel(m.fen, o && !o.found ? o.best : m.best))}</b>. ${esc(why)}${m.weak ? `<br><i>${esc(WEAK[m.weak][1])}</i>` : ''}</div></div>`;
    }).join('')}</div><p class="small muted">Tap a moment to see it on the board: for a mistake, red = your move and green = the better one.</p>` : '<p>No real mistakes — great game! 🎉</p>';
    h += `<div class="kv small"><span>★ <b>${sum.n.best}</b></span><span>✓ <b>${sum.n.good}</b></span><span>?! <b>${sum.n.inaccuracy}</b></span><span>? <b>${sum.n.mistake}</b></span><span>?? <b>${sum.n.blunder}</b></span>
      <span>🛡 threat checks <b>${g.qok}/${g.qn}</b></span><span>⚡ chances found <b>${opps.filter((o) => o.found).length}/${opps.length}</b></span></div>`;
    if (g.puzzles) h += `<div class="msg info">🧩 <b>${g.puzzles}</b> ${g.puzzles === 1 ? 'mistake was' : 'of your mistakes were'} saved as puzzles. They come back in your Review tomorrow — or <a href="#/mine">practise them now</a>.</div>`;
    const tips = Object.values(g.tips || {}).filter((t) => t && t.txt);
    if (tips.length) h += `<h3>📖 Opening lessons from this game</h3><ul class="tight">${tips.map((t) => `<li><b>Move ${t.n}:</b> ${esc(t.txt)}</li>`).join('')}</ul>`;
    h += `<div class="row gap wrap"><button class="btn primary" data-a="again">${this.againLabel()}</button>${this.profileLink()}
      <button type="button" class="btn" data-ck="open">🔍 Move check</button><button class="btn" data-a="pgn">📋 Copy PGN</button>${this.viewPly != null ? '<button class="btn ghost" data-a="live">Final position</button>' : ''}</div>`;
    return h;
  }

  // review: missed chances show the winning move in green
  showPly(i) {
    this.chk = null;
    super.showPly(i);
    const o = this.g.opps[i], m = this.g.marks[i];
    if (o && !o.found && m && RANK[m.cls] < 1) {
      const c = new Chess(m.fen);
      this.board.setPosition(c.board(), { check: kingInCheck(c) });
      this.board.setArrows([{ from: m.u.slice(0, 2), to: m.u.slice(2, 4), color: 'r' }, { from: o.best.slice(0, 2), to: o.best.slice(2, 4), color: 'g' }]);
    }
  }
}

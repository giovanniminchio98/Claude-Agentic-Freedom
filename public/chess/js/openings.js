// Openings trainer: learn the main openings move by move, as White or as Black, as deep as master theory goes.
// Theory = the moves played by 2200+ rated players in ~270,000 tournament games broadcast on Lichess
// (positions are merged, so different move orders that reach the same position count together).
// 📖 Learn: the move to play is shown with an arrow and explained.
// 🎯 Practice: no help. A wrong move must be played again, with a hint (first the piece, then the arrow).
// What you know is tracked per position with spaced repetition, so the lines you forget come back first.
import { Chess } from '../vendor/chess.js';
import { Board } from './board.js';
import { NAME, VALUE, attacksFrom, boardMap, pinsAndSkewers, the } from './explain.js';
import * as S from './store.js';
import { analyse, stopEngine, startEngine, scoreFor, verdict, engineAvailable } from './engine.js';
import { dests, kingInCheck, esc, saveGame, winPct, LEVELS, shortDate } from './coach.js';
import { TRAPS, trapsFor, trapsListHTML } from './traps.js';

const $ = (sel, el = document) => el.querySelector(sel);
const DAY = 864e5;
const IVL = [0, 1, 3, 7, 16, 35, 80]; // days until the next review, by how many times in a row you knew the move
export const DEPTHS = {
  s: [12, 'Short', '6 moves past the start'],
  m: [20, 'Medium', '10 moves past the start'],
  f: [99, 'Full theory', 'until master theory runs out'],
};
const GROUPS = [
  ['e4e5', '1.e4 e5 — Open Games'],
  ['sic', '1.e4 c5 — Sicilian'],
  ['e4', '1.e4 — other defences'],
  ['d4', '1.d4 — Queen\'s pawn'],
  ['flank', 'Flank openings'],
];

// ideas and plans in plain words (side = who "chooses" the opening; you can train it from both sides)
const INFO = {
  italian: ['e4e5', 1, 'White develops the bishop to c4, aiming at Black\'s weakest point, f7. Classical chess: develop fast, castle, then prepare d4.',
    ['Develop quickly: Nf3, Bc4, castle, then c3 and d4 — or the slower d3.', 'f7 is only defended by the king: watch for Ng5 and Bxf7 ideas.', 'In the slow d3 lines, the b1-knight often travels d2–f1–g3.']],
  ruy: ['e4e5', 0, 'The bishop attacks the knight that defends e5. White builds slow, long-term pressure on Black\'s centre instead of a quick attack.',
    ['Main line: 3…a6 4.Ba4 Nf6 5.O-O — castle, then Re1, c3 and d4.', 'The target is Black\'s e5 pawn.', 'Black\'s ideas: …b5 to chase the bishop, the solid Berlin (3…Nf6), the Marshall gambit (…d5).']],
  scotch: ['e4e5', 1, 'White opens the centre at once with d4 and trades the e5 pawn. Open lines, free development, little theory.',
    ['After 3…exd4 4.Nxd4 White has a strong knight and a free centre.', 'Black\'s main answers: 4…Nf6 and 4…Bc5.', 'Good choice if you like open positions without long theory.']],
  vienna: ['e4e5', 0, 'White plays Nc3 before Nf3, keeping the option of a quick f4 push. Flexible and dangerous at club level.',
    ['Ideas: Bc4 aiming at f7, or f4 to attack e5.', 'Against 2…Nf6, 3.Bc4 and 3.f4 are the sharp tries.', 'A good surprise weapon with less theory than the Ruy Lopez.']],
  e5: ['e4e5', 1, 'Black answers 1.e4 with 1…e5: the classical reply. Black fights for the centre at once and develops naturally.',
    ['Be ready for the Italian (3.Bc4), the Ruy Lopez (3.Bb5) and the Scotch (3.d4).', 'Defend e5 with …Nc6, develop the kingside pieces, castle.', 'This drill follows what strong players play against you, so it covers the most common white systems.']],
  petrov: ['e4e5', 0, 'Black counter-attacks e4 instead of defending e5. Very solid: it\'s hard for White to get an advantage.',
    ['Careful: after 3.Nxe5 play 3…d6 first. 3…Nxe4? 4.Qe2! wins material.', 'Black aims for quick development and a stable, symmetrical centre.', 'White\'s main lines: 3.Nxe5 and 3.d4.']],
  najdorf: ['sic', 0, 'The most famous Sicilian. With 5…a6 Black controls b5 and keeps options: …e5 or …e6, then queenside play with …b5.',
    ['Main white tries: 6.Be3 (English Attack), 6.Bg5, 6.Be2, 6.h3.', 'Black counter-attacks on the queenside: …b5, …Bb7, the c-file.', 'Sharp and theory-heavy: learn the ideas, not only the moves.']],
  dragon: ['sic', 0, 'Black fianchettoes the bishop on g7, where it bites along the long diagonal. Sharp races with castling on opposite sides.',
    ['Main line: 6.Be3 Bg7 7.f3 (Yugoslav Attack): White castles long and storms with h4–h5.', 'Black attacks on the c-file: …Rc8, …Ne5–c4, the exchange sac …Rxc3.', 'Speed matters: whoever attacks first usually wins.']],
  sveshnikov: ['sic', 0, 'Black plays …e5, accepting a hole on d5 and a backward d6 pawn in return for time and active pieces.',
    ['Main line: 6.Ndb5 d6 7.Bg5 a6 8.Na3 b5.', 'White fights for the d5 square with Nd5 and c4.', 'Black aims for …f5 to break White\'s grip.']],
  alapin: ['sic', 1, '2.c3 prepares d4, so White can recapture with a pawn and keep a big centre. It avoids the huge Open Sicilian theory.',
    ['Main Black answers: 2…Nf6 (hits e4) and 2…d5.', 'After d4 and cxd4 White gets a classical pawn centre.', 'A practical choice: fewer forcing lines than the Open Sicilian.']],
  rossolimo: ['sic', 0, 'Against 2…Nc6 White pins the knight with Bb5 instead of opening the centre, often giving the bishop to double Black\'s pawns.',
    ['Common plan: Bxc6, d3, h3, Nc3, Be3 — slow but healthy.', 'Black\'s main answers: 3…g6, 3…e6, 3…d6.', 'Avoids the Sveshnikov and other open lines.']],
  french: ['e4', 0, 'Black builds a solid wall with …e6 and …d5. The price: the c8 bishop is often stuck behind its own pawns.',
    ['White\'s choices: 3.Nc3 (Winawer 3…Bb4, Classical 3…Nf6), 3.Nd2 (Tarrasch), 3.e5 (Advance).', 'Black\'s main break: …c5 against d4, sometimes …f6.', 'White usually attacks on the kingside, Black on the queenside.']],
  caro: ['e4', 1, 'Black supports …d5 with …c6 and keeps the c8 bishop free to develop. Solid and reliable — a great defence to learn at club level.',
    ['Main lines: 3.Nc3/3.Nd2 dxe4 4.Nxe4 Bf5, and the Advance 3.e5 Bf5.', 'Develop the bishop outside the pawn chain BEFORE playing …e6.', 'Middlegame plans: the …c5 or …e5 breaks, from a healthy pawn structure.']],
  scandi: ['e4', 1, 'Black attacks e4 at once with 1…d5. After 2.exd5 Qxd5 the queen comes out early, but the positions are simple to learn.',
    ['Main line: 2.exd5 Qxd5 3.Nc3 Qa5 (or Qd6): the queen steps away but stays safe.', 'Then …Nf6, …Bf5 or …Bg4, …c6, …e6 — a solid set-up.', 'Alternative: 2…Nf6, taking back with the knight later.']],
  pirc: ['e4', 0, 'Black lets White build a big centre, then attacks it with pieces: …Nf6, …g6, …Bg7 and the …e5 or …c5 breaks.',
    ['White\'s aggressive tries: Be3 + Qd2 (+ f3/h4), or the Austrian Attack with f4.', 'Black must strike the centre at the right moment, or get squeezed.', 'The hypermodern idea: control the centre from a distance.']],
  qg: ['d4', 1, 'White offers the c4 pawn to pull Black\'s d5 pawn away from the centre. Not a real gambit: White usually wins the pawn back.',
    ['Main Black answers: 2…e6 (QGD), 2…c6 (Slav), 2…dxc4 (Accepted).', 'White develops Nc3, Nf3, Bg5 or Bf4, and often plays cxd5 to fix the structure.', 'Typical plan after cxd5 exd5: the minority attack b4–b5.']],
  qgd: ['d4', 1, 'Black declines the gambit and holds d5 with …e6. One of the most solid defences; the price is a passive c8 bishop.',
    ['Develop …Nf6, …Be7, …O-O, then free the position with …c5 or …e5 (or …dxc4 and …c5).', 'Watch out for the minority attack (b4–b5) after cxd5 exd5.', 'Under pressure, simplify with …Ne4 or …dxc4.']],
  slav: ['d4', 0, 'Black holds d5 with …c6 and keeps the c8 bishop free (unlike the QGD). Solid and popular at every level.',
    ['Main line: 3.Nf3 Nf6 4.Nc3 dxc4, then …Bf5 after 5.a4.', 'The bishop on f5 or g4 is Black\'s big plus over the QGD.', 'Watch for White\'s e4 push in the centre.']],
  qga: ['d4', 0, 'Black takes the c4 pawn and gives up the centre for a while, then attacks it with …e6 and …c5.',
    ['Don\'t try to keep the pawn with …b5 — it usually goes wrong.', 'Main line: 3.Nf3 Nf6 4.e3 e6 5.Bxc4 c5.', 'White often gets an isolated d-pawn: White attacks with it, Black blockades it.']],
  london: ['d4', 1, 'White sets up the same system against almost everything: d4, Bf4, e3, Nf3, c3, Nbd2, Bd3. Easy to learn.',
    ['Get the bishop to f4 BEFORE playing e3, or it gets locked in.', 'Typical attack: Ne5, Qf3 or Qh5, pressure on the kingside.', 'Watch Black\'s …c5 and …Qb6 hitting b2.']],
  catalan: ['d4', 0, 'A Queen\'s Gambit with g3: the bishop on g2 presses along the long diagonal towards Black\'s queenside.',
    ['White often lets Black take on c4 and wins it back later with Qc2/Qa4 or Ne5.', 'The whole idea: pressure on the long diagonal (b7, a8).', 'Black\'s choices: …dxc4 (Open), …Be7 (Closed), or …Bb4+.']],
  kid: ['d4', 0, 'Black lets White take the centre, castles quickly, then strikes with …e5. Sharp: often both sides attack on opposite wings.',
    ['Classical line: 5.Nf3 O-O 6.Be2 e5 7.O-O Nc6 8.d5 Ne7 — Black attacks with …f5, White on the queenside with c5.', 'Other white tries: Sämisch (f3), Four Pawns (f4), Fianchetto (g3).', 'The g7 bishop is Black\'s best piece — keep it.']],
  nimzo: ['d4', 0, 'Black pins the c3 knight with …Bb4 and fights for e4 with pieces, often giving the bishop pair to double White\'s pawns.',
    ['Main white answers: 4.e3 (Rubinstein), 4.Qc2 (Classical), 4.f3, 4.a3.', 'Black aims for a light-square grip: …b6, …Bb7, …Ne4, …d6/…c5.', 'If White keeps the bishop pair, Black wants the position closed.']],
  qid: ['d4', 0, 'Black fianchettoes on b7 to control e4 and the long diagonal. Calm, solid and strategic.',
    ['Main lines: 4.g3 (…Ba6 or …Bb7) and 4.a3.', 'Fight for e4 and d5 with pieces, not pawns.', 'Few forced lines: ideas matter more than memory.']],
  grunfeld: ['d4', 0, 'Black lets White build a huge centre with e4, then attacks it with pieces and …c5. Very dynamic.',
    ['Exchange line: 4.cxd5 Nxd5 5.e4 Nxc3 6.bxc3 Bg7, then …c5 and …Nc6 against d4.', 'The g7 bishop is the key piece: it hits d4 along the long diagonal.', 'Other white tries: 4.Nf3, 4.Bf4, Qb3 lines.']],
  dutch: ['d4', 0, 'Black plays …f5 to control e4 and prepare a kingside attack. Unbalanced and fighting, but it loosens Black\'s king a bit.',
    ['Set-ups: Leningrad (…g6, …Bg7), Stonewall (…d5, …e6, …c6), Classical (…e6, …Be7).', 'Typical attack: …Qe8–h5, …Ng4, …f4.', 'Watch out for early Bg5, h3 and g4 tries by White.']],
  english: ['flank', 0, 'White starts with c4: a flank opening that controls d5 and often turns into Queen\'s Gambit or reversed Sicilian positions.',
    ['Common set-up: Nc3, g3, Bg2 — pressure on the light squares.', 'Against 1…e5 White plays a Sicilian with an extra move.', 'Flexible: White decides later between d4 and d3.']],
  reti: ['flank', 0, 'White develops Nf3 and plays c4 against …d5, attacking the centre from the side instead of occupying it.',
    ['Plans: g3, Bg2, O-O, b3 — hypermodern pressure on d5 and e4.', 'Black can hold with …c6/…e6, take with …dxc4, or push …d4.', 'It often turns into a Catalan, English or Queen\'s Gambit.']],
};

// ---------------------------------------------------------------- data
let INDEX = null, NAMES = null;
const GRAPHS = {};
export const loadIndex = () => (INDEX = INDEX || fetch('data/op/index.json').then((r) => { if (!r.ok) throw new Error('Openings data not found'); return r.json(); }));
const loadGraph = (id) => (GRAPHS[id] = GRAPHS[id] || fetch(`data/op/${id}.json`).then((r) => { if (!r.ok) throw new Error('Opening not found'); return r.json(); }));
const PUZ = {};
export const loadPuz = (id) => (PUZ[id] = PUZ[id] || fetch(`data/op/puz/${id}.json`).then((r) => { if (!r.ok) throw new Error('no puzzles'); return r.json(); }));
export const puzStat = (id, color, kind) => { const o = S.op(); if (!o.puz) o.puz = {}; return o.puz[`${id}:${color}:${kind}`] || (o.puz[`${id}:${color}:${kind}`] = { n: 0, ok: 0 }); };
const names = () => (NAMES = NAMES || fetch('data/openings.json').then((r) => r.json()).catch(() => ({})));
const epd = (fen) => fen.split(' ').slice(0, 4).join(' ');
const sideName = (c) => (c === 'w' ? 'White' : 'Black');
const pct = (x) => `${Math.round(x * 100)}%`;
// keep every opening on the device for offline use (1.5 MB): fetch them once in the background
let prefetched = false;
function prefetchAll(index) {
  if (prefetched) return;
  prefetched = true;
  index.forEach((o, i) => setTimeout(() => loadGraph(o.id).catch(() => { delete GRAPHS[o.id]; }), 300 + i * 120));
}

// ---------------------------------------------------------------- what you know
// k[color][epd] = [streak, due, ok, bad]: streak = times in a row you found the move without help
const know = (color) => S.op().k[color];
function grade(color, fen, ok) {
  const k = know(color), e = epd(fen);
  const r = k[e] || [0, 0, 0, 0];
  if (ok) { r[0] = Math.min(r[0] + 1, IVL.length - 1); r[2]++; } else { r[0] = 0; r[3]++; }
  r[1] = Date.now() + IVL[r[0]] * DAY;
  k[e] = r;
}
function markSeen(color, fen) { const k = know(color), e = epd(fen); if (!k[e]) k[e] = [0, Date.now(), 0, 0]; }
function status(color, fen) {
  const r = know(color)[epd(fen)];
  if (!r) return 'new';
  if (r[0] === 0) return 'learning';
  return r[1] <= Date.now() ? 'due' : 'known';
}

// Your repertoire inside an opening: the positions where it's your move, following the main theory move for you
// and every theory reply for the opponent, down to the chosen depth.
function repertoire(G, color, depth) {
  const c = new Chess();
  const pos = [];
  G.entry.forEach((san, i) => { if (c.turn() === color) pos.push({ fen: c.fen(), ply: i, node: null, san }); c.move(san); });
  const limit = G.entry.length + DEPTHS[depth][0];
  const fenOf = {};
  const walk = (id, fen, ply) => {
    if (fenOf[id]) return;
    fenOf[id] = fen;
    const edges = G.nodes[id][3];
    if (!edges.length || ply >= limit) return;
    const turn = fen.split(' ')[1];
    if (turn === color) {
      pos.push({ fen, ply, node: id, san: edges[0][0] });
      const c2 = new Chess(fen); c2.move(edges[0][0]); walk(edges[0][1], c2.fen(), ply + 1);
    } else {
      for (const [san, ch] of edges) { const c2 = new Chess(fen); c2.move(san); walk(ch, c2.fen(), ply + 1); }
    }
  };
  walk(0, c.fen(), G.entry.length);
  return { pos, fenOf, limit };
}

function mainLine(G, depth) {
  const out = [...G.entry];
  const limit = G.entry.length + DEPTHS[depth][0];
  const seen = new Set();
  let id = 0;
  while (!seen.has(id) && G.nodes[id][3].length && out.length < limit) {
    seen.add(id);
    const [san, ch] = G.nodes[id][3][0];
    out.push(san); id = ch;
  }
  return out;
}

function measure(G, color, depth) {
  const { pos } = repertoire(G, color, depth);
  const now = Date.now();
  let known = 0, seen = 0;
  const dues = [];
  for (const p of pos) {
    const r = know(color)[epd(p.fen)];
    if (!r) continue;
    seen++;
    if (r[0] >= 1) { known++; dues.push(r[1]); }
  }
  // main line: how many of your moves in a row you know from the start
  const ml = mainLine(G, depth), c = new Chess();
  let mlKnown = 0, mlTot = 0, run = true;
  for (const san of ml) {
    if (c.turn() === color) {
      mlTot++;
      const r = know(color)[epd(c.fen())];
      if (run && r && r[0] >= 1) mlKnown++; else run = false;
    }
    c.move(san);
  }
  return { tot: pos.length, known, seen, due: dues.filter((d) => d <= now).length, dues, m: pos.length ? known / pos.length : 0, ml: [mlKnown, mlTot] };
}

function saveProgress(id, color, depth, G, extra = {}) {
  const o = S.op();
  const key = `${id}:${color}`;
  const p = o.prog[key] || { ok: 0, n: 0, sessions: 0 };
  const m = measure(G, color, depth);
  Object.assign(p, { m: m.m, known: m.known, tot: m.tot, dues: m.dues, ml: m.ml, depth, t: Date.now() });
  p.ok += extra.ok || 0; p.n += extra.n || 0; p.sessions += extra.session ? 1 : 0;
  o.prog[key] = p;
  return p;
}
export const dueOf = (p) => (p && p.dues ? p.dues.filter((d) => d <= Date.now()).length : 0);

// ---------------------------------------------------------------- why a move is played (simple, reliable geometry)
const CENTER = new Set(['d4', 'e4', 'd5', 'e5']);
const NEAR_CENTER = new Set(['c3', 'd3', 'e3', 'f3', 'c4', 'f4', 'c5', 'f5', 'c6', 'd6', 'e6', 'f6']);
const LONG_DIAG = new Set(['g2', 'b2', 'g7', 'b7']);
export function whyMove(fen, san, prevMove) {
  const before = new Chess(fen);
  const me = before.turn(), opp = me === 'w' ? 'b' : 'w';
  const after = new Chess(fen);
  let mv;
  try { mv = after.move(san); } catch { return ''; }
  const mapB = boardMap(before), map = boardMap(after);
  const out = [];
  const home = me === 'w' ? '1' : '8';
  const P = NAME[mv.piece];
  if (mv.flags.includes('k') || mv.flags.includes('q')) out.push(`Castles${mv.flags.includes('q') ? ' long' : ''}: the king is safe and the rook joins the game.`);
  else if (mv.captured) {
    if (prevMove && prevMove.to === mv.to && prevMove.captured) out.push(`Takes back on ${mv.to}.`);
    else if (prevMove && prevMove.to === mv.to) out.push(`Takes the ${NAME[mv.captured]} that just came to ${mv.to}.`);
    else out.push(`Takes the ${NAME[mv.captured]} on ${mv.to}.`);
  } else if (mv.piece === 'p') {
    const f = mv.to[0], r = mv.to[1];
    const bishopHome = (sq) => mapB[sq] && mapB[sq].type === 'b' && mapB[sq].color === me;
    if (CENTER.has(mv.to)) out.push('Takes space in the centre.');
    else if ((f === 'g' && (r === '3' || r === '6') && bishopHome(me === 'w' ? 'f1' : 'f8')) || (f === 'b' && (r === '3' || r === '6') && bishopHome(me === 'w' ? 'c1' : 'c8'))) out.push(`Prepares to put the bishop on ${f === 'g' ? (me === 'w' ? 'g2' : 'g7') : (me === 'w' ? 'b2' : 'b7')}, on the long diagonal.`);
    else if (f === 'h' && (r === '3' || r === '6')) out.push(`Stops ${me === 'w' ? '…Bg4 / …Ng4' : 'Bg5 / Ng5'} and gives the king some air.`);
    else if (f === 'a' && (r === '3' || r === '6')) out.push(me === 'w' ? 'Stops …Bb4 / …Nb4 and prepares b4.' : 'Stops Bb5 / Nb5 and prepares …b5.');
    else if ((f === 'c' || f === 'f') && (r === '4' || r === '5')) out.push('Fights for the centre from the side.');
    else if (mv.from[0] === mv.to[0] && Math.abs(+mv.to[1] - +mv.from[1]) === 1 && (f === 'c' || f === 'e' || f === 'd')) {
      const opens = Object.entries(map).some(([s, pc]) => pc.color === me && pc.type === 'b' && attacksFrom(map, s).length > attacksFrom(mapB, s).length);
      out.push(opens ? 'Supports the centre and opens a diagonal for the bishop.' : 'Supports the centre.');
    } else out.push('Gains space.');
  } else if ((mv.piece === 'n' || mv.piece === 'b') && mv.from[1] === home) {
    out.push(`Develops the ${P}${NEAR_CENTER.has(mv.to) ? ' towards the centre' : ''}.`);
    if (mv.piece === 'b' && LONG_DIAG.has(mv.to)) out.push('On the long diagonal it aims at the other side of the board.');
  } else if (mv.piece === 'b' && LONG_DIAG.has(mv.to)) out.push('Puts the bishop on the long diagonal.');
  else if (mv.piece === 'r') {
    const file = mv.to[0];
    const pawns = Object.entries(map).filter(([s, pc]) => s[0] === file && pc.type === 'p');
    const own = pawns.some(([, pc]) => pc.color === me);
    out.push(`Puts the rook on the ${file}-file${!pawns.length ? ', an open file' : !own ? ', a half-open file' : ''}.`);
  } else if (mv.piece === 'q') out.push('Brings the queen into play.');
  else if (mv.piece === 'k') out.push('King move.');
  else if (before.isAttacked(mv.from, opp)) out.push(`Moves the attacked ${P} to a better square.`);
  else out.push(`Improves the ${P}.`);

  if (after.inCheck()) out.push('Check!');
  else {
    // pins made by the moved piece
    for (const p of pinsAndSkewers(map, mv.to, me)) {
      if (p.kind === 'pin') { out.push(`Pins ${the(p.front[1], p.front[0])} to ${p.back[1].type === 'k' ? 'the king' : the(p.back[1], p.back[0])}.`); break; }
    }
    // new attacks on pieces worth attacking
    const was = new Set(mapB[mv.from] ? attacksFrom(mapB, mv.from) : []);
    const tg = attacksFrom(map, mv.to).filter((s) => map[s] && map[s].color === opp && map[s].type !== 'k' && !was.has(s)
      && (VALUE[map[s].type] > VALUE[mv.piece] || (map[s].type !== 'p' && !after.isAttacked(s, opp)) || (mv.piece === 'p' && map[s].type !== 'p')));
    if (tg.length && !out.some((t) => t.startsWith('Pins'))) out.push(`Attacks ${the(map[tg[0]], tg[0])}.`);
    // defends a piece or pawn that was under attack
    const def = Object.keys(map).filter((s) => s !== mv.to && map[s].color === me && map[s].type !== 'k' && before.isAttacked(s, opp)
      && !before.attackers(s, me).length && after.attackers(s, me).includes(mv.to));
    if (def.length) out.push(`Defends ${the(map[def[0]], def[0])}.`);
  }
  return out.join(' ');
}

// ---------------------------------------------------------------- list page (#/openings)
const bar = (x, cls = '') => `<span class="mbar ${cls}"><i style="width:${Math.round(x * 100)}%"></i></span>`;
export async function viewOpenings(app) {
  const index = await loadIndex();
  prefetchAll(index);
  const o = S.op();
  const by = Object.fromEntries(index.map((x) => [x.id, x]));
  const progRows = Object.entries(o.prog).map(([k, p]) => { const [id, c] = k.split(':'); return { id, c, p }; }).filter((r) => by[r.id]);
  const totalDue = progRows.reduce((a, r) => a + dueOf(r.p), 0);
  const known = progRows.reduce((a, r) => a + (r.p.known || 0), 0);
  const mostDue = progRows.slice().sort((a, b) => dueOf(b.p) - dueOf(a.p))[0];
  const row = (x) => {
    const [, star] = INFO[x.id] || [];
    const pr = (c) => o.prog[`${x.id}:${c}`];
    const sides = ['w', 'b'].filter((c) => pr(c));
    return `<a class="op-row" href="#/openings/${x.id}">
      <div class="op-name">${esc(x.name)} ${star ? '<span class="tag star" title="good choice at club level">⭐</span>' : ''}<span class="tag ${x.side}">${x.side === 'w' ? '♔ White' : '♚ Black'}</span></div>
      <div class="op-meta small muted">${esc(x.entry.length > 6 ? '…' + x.entry.slice(-4).join(' ') : x.entry.join(' '))} · ${x.games.toLocaleString()} master games · up to move ${Math.ceil(x.deep / 2)}</div>
      ${sides.map((c) => { const p = pr(c); const d = dueOf(p); return `<div class="op-prog small">${c === 'w' ? '♔' : '♚'} ${bar(p.m)} ${pct(p.m)} known${d ? ` · <b class="due">${d} due</b>` : ''}</div>`; }).join('')}
    </a>`;
  };
  app.innerHTML = `
    <div class="card"><h2>📖 Openings</h2>
      <p>Learn the main openings <b>move by move</b>, as White or as Black, as deep as master theory goes. The moves come from <b>${'~270,000'} games between 2200+ players</b>.</p>
      <ul class="tight"><li><b>📖 Learn</b> — the move to play is shown with an arrow and explained (why it's played, how often masters play it).</li>
      <li><b>🎯 Practice</b> — no help. A wrong move is taken back: try again with a hint (first the piece, then the arrow).</li>
      <li>The app remembers every position: lines you forget come back first (spaced repetition).</li></ul>
      ${progRows.length ? `<div class="kv small"><span>Openings started <b>${progRows.length}</b></span><span>Positions known <b>${known}</b></span><span>Due for review <b>${totalDue}</b></span></div>
        ${mostDue && dueOf(mostDue.p) ? `<a class="btn primary" href="#/openings/${mostDue.id}/${mostDue.c}/practice">🔁 Review due moves · ${esc(by[mostDue.id].name)} (${dueOf(mostDue.p)})</a>` : ''}` : ''}
    </div>
    <div class="card"><h3>⚡ Opening workout <span class="small muted">~8 minutes</span></h3>
      <p class="small">8 quick tasks from <b>your</b> openings: theory moves that are due, puzzles from real games in those openings (your chances and their tricks, up to move 20), and a trap to spring or avoid.</p>
      <a class="btn primary" href="#/workout">⚡ Start a workout</a>${(o.workouts || []).length ? ` <span class="small muted">${o.workouts.length} done · last ${o.workouts[o.workouts.length - 1].ok}/${o.workouts[o.workouts.length - 1].n}</span>` : ''}</div>
    <div class="card small"><b>Not sure what to pick?</b> A simple starter repertoire at 1000–1400:
      <b>White</b> — 1.e4 with the <a href="#/openings/italian">Italian</a>, the <a href="#/openings/alapin">Alapin</a> vs the Sicilian, and the <a href="#/openings/caro">Caro-Kann</a> / <a href="#/openings/french">French</a> / <a href="#/openings/scandi">Scandinavian</a> trained as White ·
      <b>Black</b> — the <a href="#/openings/caro">Caro-Kann</a> or <a href="#/openings/e5">1…e5</a> vs 1.e4, and the <a href="#/openings/qgd">QGD</a> vs 1.d4. Every opening can be trained from both sides.</div>
    ${GROUPS.map(([g, title]) => `<div class="card"><h3>${esc(title)}</h3><div class="op-list">${index.filter((x) => (INFO[x.id] || ['flank'])[0] === g).map(row).join('')}</div></div>`).join('')}
    <div class="card"><h3>🪤 Opening traps</h3><p class="small muted">Classic traps, checked with the engine. 🪤 = spring it (you win), 🛡 = avoid it (you could fall for it). Each trap can be trained from both sides.</p>
      ${trapsListHTML(TRAPS, (t) => t.side)}</div>
    <p class="small muted">Theory: moves played by 2200+ rated players in tournament games broadcast on Lichess (CC BY-SA 4.0). Opening names: lichess-org/chess-openings (CC0).</p>`;
}

// ---------------------------------------------------------------- one opening (#/openings/<id>)
export async function viewOpening(app, id) {
  const [index, G, N, P] = await Promise.all([loadIndex(), loadGraph(id), names(), loadPuz(id).catch(() => null)]);
  const meta = index.find((x) => x.id === id);
  if (!meta) throw new Error('Unknown opening');
  const info = INFO[id] || ['flank', 0, '', []];
  const o = S.op();
  let color = o.set.color && o.set.colorFor === id ? o.set.color : meta.side;
  const puzCard = () => {
    if (!P) return '';
    const other = color === 'w' ? 'b' : 'w';
    const me = puzStat(id, color, 'mine'), th = puzStat(id, color, 'theirs');
    return `<div class="card"><h3>🧩 Puzzles from the ${esc(meta.name)}</h3>
      <p class="small muted">Real positions from games in this opening, up to move 20 — the tactics you'll actually meet. Picked around your puzzle rating (${S.get().rating}).</p>
      <div class="row gap wrap"><a class="btn primary big-btn" href="#/openings/${id}/puzzles/${color}/mine">⚔️ Your chances <small>you play ${sideName(color)} · ${P[color].length} puzzles</small></a>
        <a class="btn big-btn" href="#/openings/${id}/puzzles/${color}/theirs">🛡 Their tricks <small>you play ${sideName(other)}: see what to watch out for · ${P[other].length}</small></a></div>
      ${me.n || th.n ? `<p class="small">Solved: your chances <b>${me.ok}/${me.n}</b> · their tricks <b>${th.ok}/${th.n}</b></p>` : ''}</div>`;
  };
  const render = () => {
    const depth = o.set.depth || 'm';
    const m = measure(G, color, depth);
    const p = o.prog[`${id}:${color}`];
    const ml = mainLine(G, depth);
    const c = new Chess();
    let lastName = '';
    const mlHtml = ml.map((san, i) => {
      const num = c.moveNumber(), w = c.turn() === 'w';
      const mine = c.turn() === color;
      const st = mine ? status(color, c.fen()) : '';
      c.move(san);
      const nm = N[epd(c.fen())];
      if (nm) lastName = nm;
      return `${w ? `<b class="num">${num}.</b>` : i === 0 ? `<b class="num">${num}…</b>` : ''}<span class="ml ${mine ? 'me ' + st : ''}" title="${mine ? st : ''}">${esc(san)}</span>`;
    }).join(' ');
    const seg = (k, opts, cur) => `<div class="seg" data-k="${k}">${opts.map(([v, t, sub]) => `<button type="button" class="${v === cur ? 'on' : ''}" data-v="${v}">${esc(t)}${sub ? `<small>${esc(sub)}</small>` : ''}</button>`).join('')}</div>`;
    app.innerHTML = `
      <div class="card"><a class="small" href="#/openings">← All openings</a>
        <h2>${esc(meta.name)} ${info[1] ? '<span class="tag star">⭐ good at club level</span>' : ''}</h2>
        <p>${esc(info[2])}</p>
        <ul class="tight">${info[3].map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
        <p class="small muted">Starts with ${esc(meta.entry.join(' '))} · ${meta.games.toLocaleString()} master games · theory up to move ${Math.ceil(meta.deep / 2)} in the main lines.</p>
      </div>
      <div class="card">
        <h3>Play it as</h3>${seg('color', [['w', '♔ White'], ['b', '♚ Black']], color)}
        <h3>How deep</h3>${seg('depth', Object.entries(DEPTHS).map(([k, [, t, sub]]) => [k, t, sub]), depth)}
        <div class="kv small"><span>Known <b>${m.known}</b> / ${m.tot} positions ${bar(m.m)}</span><span>Main line <b>${m.ml[0]}</b> / ${m.ml[1]} of your moves</span>
          <span>Due now <b>${m.due}</b></span>${p && p.n ? `<span>First-try accuracy <b>${pct(p.ok / p.n)}</b></span><span>Sessions <b>${p.sessions}</b></span>` : ''}</div>
        <div class="row gap wrap">
          <a class="btn primary big-btn" href="#/openings/${id}/${color}/learn">📖 Learn <small>moves shown & explained</small></a>
          <a class="btn primary big-btn" href="#/openings/${id}/${color}/practice">🎯 Practice <small>no help · retry with hint if wrong</small></a>
        </div>
        <p class="small muted">${m.known === 0 ? 'New here? Start with Learn a few times, then Practice.' : m.due ? `${m.due} of your moves are due for review — Practice brings them back first.` : 'Practice picks the lines you know least.'}</p>
      </div>
      <div class="card"><h3>Main line ${lastName ? `<span class="small muted">→ ${esc(lastName)}</span>` : ''}</h3>
        <div class="mainline">${mlHtml}</div>
        <p class="small muted">Your moves are underlined: <span class="ml me known">green</span> = known, <span class="ml me due">orange</span> = due, <span class="ml me learning">red</span> = still learning. The opponent won't always play these: practice also covers the other common replies.</p></div>
      ${puzCard()}
      <div class="card"><h3>🪤 Traps in this opening</h3>${trapsFor(id).length ? `<p class="small muted">🪤 spring it = you are the side that wins · 🛡 avoid it = you are the side that could fall for it.</p>${trapsListHTML(trapsFor(id), () => color)}` : '<p class="small muted">No classic trap in our list for this opening — its puzzles cover the typical tactics.</p>'}</div>`;
    app.querySelectorAll('.seg').forEach((s) => s.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (s.dataset.k === 'color') { color = b.dataset.v; o.set.color = color; o.set.colorFor = id; }
      else o.set.depth = b.dataset.v;
      S.save();
      render();
    }));
  };
  render();
}

// ---------------------------------------------------------------- the trainer (#/openings/<id>/<color>/<mode>)
export class OpeningTrainer {
  constructor(el, { SND, applyBoardSettings, id, color, mode, depth, onEnd }) {
    this.SND = SND; this.applyBoard = applyBoardSettings; this.onEnd = onEnd;
    this.id = id; this.me = color === 'b' ? 'b' : 'w'; this.mode = mode === 'practice' ? 'practice' : 'learn';
    this.depth = depth || S.op().set.depth || 'm';
    el.innerHTML = `
      <div class="play coach-game op-game">
        <div class="board-col">
          <div class="goal-bar"><span class="turn-dot"></span><span class="goal-text">Loading…</span></div>
          <div class="board-area">
            <div class="board-wrap"><div class="board"></div><div class="pop hidden"></div></div>
            <div class="side"><div class="side-status"></div><div class="moves"></div><div class="side-btns"></div></div>
          </div>
        </div>
        <div class="panel"></div>
      </div>`;
    this.el = el;
    this.board = new Board($('.board', el), { onMove: (f, t, p) => this.userMove(f, t, p) });
    this.applyBoard(this.board);
    $('.board-area', el).classList.toggle('flip', S.get().settings.boardSide === 'right');
    this.board.setOrientation(this.me);
    el.addEventListener('click', (e) => this.onClick(e));
    this.start().catch((err) => { console.error(err); $('.panel', el).innerHTML = `<div class="msg bad">${esc(err.message)}</div>`; });
  }

  destroy() { this.dead = true; clearTimeout(this.timer); stopEngine(); }

  async start() {
    const [index, G, N] = await Promise.all([loadIndex(), loadGraph(this.id), names()]);
    if (this.dead) return;
    this.meta = index.find((x) => x.id === this.id);
    this.G = G; this.N = N;
    this.rep = repertoire(G, this.me, this.depth);
    this.subMemo = new Map();
    this.m0 = measure(G, this.me, S.op().set.depth || 'm').m;
    this.sess = { ok: 0, n: 0, lines: 0 };
    if (engineAvailable()) startEngine();
    this.newLine();
  }

  newLine() {
    clearTimeout(this.timer);
    this.tok = Symbol();
    this.chess = new Chess();
    this.line = []; // {san, by:'me'|'opp', res, share, why}
    this.node = null; // graph node once the entry moves are played
    this.name = '';
    this.note = null;
    this.state = 'wait';
    this.lineStats = { ok: 0, n: 0 };
    this.next();
  }

  ply() { return this.chess.history().length; }

  // the theory moves in the current position: [{san, ch, n, share}]
  expected() {
    const G = this.G, ply = this.ply();
    if (ply < G.entry.length) return [{ san: G.entry[ply], ch: ply + 1 === G.entry.length ? 0 : null, n: 1, share: 1 }];
    if (this.node == null || ply >= this.rep.limit) return [];
    const edges = G.nodes[this.node][3];
    const tot = edges.reduce((a, e) => a + e[2], 0) || 1;
    return edges.map(([san, ch, n]) => ({ san, ch, n, share: n / tot }));
  }

  // how much there is still to learn below a node (for picking the opponent's reply)
  sub(id) {
    if (this.subMemo.has(id)) return this.subMemo.get(id);
    const r = { tot: 0, todo: 0, fresh: 0 };
    this.subMemo.set(id, r);
    const fen = this.rep.fenOf[id];
    if (!fen) return r;
    const edges = this.G.nodes[id][3];
    if (fen.split(' ')[1] === this.me) {
      const st = status(this.me, fen);
      if (edges.length) { r.tot++; if (st !== 'known') r.todo++; if (st === 'new') r.fresh++; }
      if (edges.length) { const s = this.sub(edges[0][1]); r.tot += s.tot; r.todo += s.todo; r.fresh += s.fresh; }
    } else {
      for (const e of edges) { const s = this.sub(e[1]); r.tot += s.tot; r.todo += s.todo; r.fresh += s.fresh; }
    }
    return r;
  }

  pickReply(list) {
    if (list.length === 1) return list[0];
    this.subMemo = new Map();
    const w = list.map((e) => {
      if (e.ch == null) return e.share;
      const s = this.sub(e.ch);
      const f = s.tot ? (this.mode === 'practice' ? s.todo / s.tot : s.fresh / s.tot) : 0;
      return e.share * (0.15 + f);
    });
    let x = Math.random() * w.reduce((a, b) => a + b, 0);
    for (let i = 0; i < list.length; i++) { x -= w[i]; if (x <= 0) return list[i]; }
    return list[0];
  }

  next() {
    if (this.dead) return;
    const list = this.expected();
    if (!list.length) return this.end();
    if (this.chess.turn() === this.me) return this.userTurn(list);
    this.state = 'opp';
    this.show();
    const tok = this.tok;
    this.timer = setTimeout(() => { if (tok === this.tok) this.oppMove(list); }, this.line.length ? 550 : 250);
  }

  play(san, by, e) {
    const fen0 = this.chess.fen();
    const prev = this.chess.history({ verbose: true }).slice(-1)[0];
    const mv = this.chess.move(san);
    this.anim = { from: mv.from, to: mv.to };
    const why = whyMove(fen0, san, prev);
    this.line.push({ san: mv.san, by, share: e.share, n: e.n, fen0, why, res: by === 'me' ? null : 'opp' });
    if (this.ply() === this.G.entry.length) this.node = 0;
    else if (this.ply() > this.G.entry.length) this.node = e.ch;
    const nm = this.N[epd(this.chess.fen())];
    if (nm) this.name = nm;
    (mv.captured ? this.SND.capture : this.SND.move)(by === 'me');
    return mv;
  }

  oppMove(list) {
    const e = this.pickReply(list);
    this.play(e.san, 'opp', e);
    const L = this.line[this.line.length - 1];
    const inEntry = this.ply() <= this.G.entry.length;
    this.note = inEntry ? null : {
      cls: 'info',
      html: `Opponent: <b>${esc(L.san)}</b> — ${e.share >= 0.5 ? 'the main move' : e.share >= 0.2 ? 'a common reply' : 'a less common reply'} (${pct(e.share)} of master games). ${esc(L.why)}`,
    };
    this.next();
  }

  userTurn(list) {
    this.state = 'user';
    this.tries = 0; this.hintLvl = this.mode === 'learn' ? 2 : 0;
    this.show();
  }

  async userMove(from, to, promo) {
    if (this.state !== 'user') return;
    const list = this.expected();
    const fen0 = this.chess.fen();
    const c = new Chess(fen0);
    let mv;
    try { mv = c.move({ from, to, promotion: promo || 'q' }); } catch { return; }
    const hit = list.find((e) => e.san === mv.san);
    const main = list[0];
    if (hit) {
      const clean = this.tries === 0 && (this.mode === 'learn' ? true : this.hintLvl === 0);
      if (this.mode === 'practice') { grade(this.me, fen0, clean); this.lineStats.n++; if (clean) this.lineStats.ok++; }
      else markSeen(this.me, fen0);
      S.save();
      this.play(hit.san, 'me', hit);
      const L = this.line[this.line.length - 1];
      L.res = this.mode === 'learn' ? 'learn' : !clean ? 'hint' : hit === main ? 'ok' : 'alt';
      if (this.mode === 'practice' && clean) this.SND.good();
      const stat = list.length > 1 || this.ply() > this.G.entry.length ? ` Played in ${pct(hit.share)} of master games.` : '';
      let html = `✓ <b>${esc(L.san)}</b> — ${esc(L.why)}${stat}`;
      if (hit !== main) html += `<br>Also theory. The main move here is <b>${esc(main.san)}</b> (${pct(main.share)}).`;
      this.note = { cls: clean ? 'good' : 'hint', html };
      this.state = 'wait';
      return this.next();
    }
    // not theory: take it back and try again with a hint
    this.tries++;
    this.SND.bad();
    if (this.mode === 'practice') this.hintLvl = Math.min(2, Math.max(this.hintLvl, this.tries));
    const tm = new Chess(fen0).move(main.san);
    const hintTxt = this.hintLvl >= 2 ? `Play <b>${esc(main.san)}</b> (green arrow).` : `Hint: move your <b>${NAME[tm.piece]}</b> (highlighted).`;
    this.note = { cls: 'bad', html: `✗ <b>${esc(mv.san)}</b> is not the theory move here. ${hintTxt}<span class="eng"></span>` };
    this.show();
    this.engineCheck(fen0, mv.san, main.san);
  }

  // is the wrong move also bad, or just not what masters play?
  async engineCheck(fen0, wrong, right) {
    if (!engineAvailable()) return;
    const tok = this.tok, ply = this.ply();
    const ev = async (san) => {
      const c = new Chess(fen0); c.move(san);
      if (c.isCheckmate()) return 10000;
      const r = await analyse(c.fen(), { depth: 12, movetime: 700 });
      if (!r || !r.lines[0]) return null;
      return scoreFor(r.lines[0].score, c.turn(), this.me).val;
    };
    const a = await ev(wrong);
    if (a == null || this.dead || tok !== this.tok || ply !== this.ply()) return;
    const b = await ev(right);
    if (b == null || this.dead || tok !== this.tok || ply !== this.ply()) return;
    const drop = winPct(b) - winPct(a);
    const f = (v) => (Math.abs(v) >= 9000 ? (v > 0 ? 'mate' : '-mate') : (v > 0 ? '+' : '') + (v / 100).toFixed(1));
    const txt = drop >= 20 ? `Engine: ${wrong} is a real blunder (${f(a)} vs ${f(b)} after ${right}).`
      : drop >= 8 ? `Engine: ${wrong} is a mistake too (${f(a)} vs ${f(b)} after ${right}).`
        : `Engine: ${wrong} is playable (${f(a)}), but it's not the theory move — learn ${right} (${f(b)}).`;
    const span = $('.panel .eng', this.el);
    if (span) span.innerHTML = `<br><span class="small">${esc(txt)}</span>`;
    if (this.note) this.note.html = this.note.html.replace('<span class="eng"></span>', `<span class="eng"><br><span class="small">${esc(txt)}</span></span>`);
  }

  hint() {
    if (this.state !== 'user' || this.mode !== 'practice') return;
    this.hintLvl = Math.min(2, this.hintLvl + 1);
    const main = this.expected()[0];
    const tm = new Chess(this.chess.fen()).move(main.san);
    this.note = { cls: 'hint', html: this.hintLvl >= 2 ? `Play <b>${esc(main.san)}</b> (green arrow).` : `Hint: move your <b>${NAME[tm.piece]}</b> (highlighted).` };
    this.show();
  }

  end() {
    this.state = 'over';
    clearTimeout(this.timer);
    const G = this.G;
    const plies = this.ply();
    const nd = this.node != null ? G.nodes[this.node] : null;
    this.sess.ok += this.lineStats.ok; this.sess.n += this.lineStats.n; this.sess.lines++;
    const p = saveProgress(this.id, this.me, S.op().set.depth || 'm', G, { ok: this.lineStats.ok, n: this.lineStats.n, session: true });
    const o = S.op();
    o.sessions.push({ t: Date.now(), id: this.id, c: this.me, mode: this.mode, ok: this.lineStats.ok, n: this.lineStats.n, plies, m0: this.m0, m1: p.m });
    if (o.sessions.length > 2000) o.sessions.splice(0, o.sessions.length - 2000);
    this.m0 = p.m;
    S.save();
    this.summary = { plies, nd, p, moveNo: Math.ceil(plies / 2) };
    if (this.mode === 'practice' && this.lineStats.n && this.lineStats.ok === this.lineStats.n) this.SND.win();
    this.show();
    // engine verdict on the final position
    if (engineAvailable()) {
      const tok = this.tok, fen = this.chess.fen();
      analyse(fen, { depth: 16, movetime: 1500 }).then((r) => {
        if (!r || !r.lines[0] || this.dead || tok !== this.tok) return;
        const sc = scoreFor(r.lines[0].score, new Chess(fen).turn(), this.me);
        this.summary.eng = `${sc.txt} — ${verdict(sc)}`;
        this.renderPanel();
      });
    }
  }

  playOn() {
    const st = S.get();
    const cs = st.settings.coach || {};
    const rating = st.grating != null ? st.grating : st.rating;
    const elo = cs.elo != null ? cs.elo : (LEVELS.map(([v]) => v).filter((v) => v && v <= rating + 100).pop() || 1000);
    const moves = this.chess.history({ verbose: true }).map((m) => m.from + m.to + (m.promotion || ''));
    saveGame({ id: Date.now(), color: this.me, elo, strict: cs.strict || 'normal', moves, marks: {}, takebacks: 0, hints: 0, result: null, t0: Date.now(), from: this.meta.name });
    location.hash = '#/coach/play';
  }

  onClick(e) {
    if (this.dead) return;
    const a = e.target.closest('[data-a]');
    if (!a) return;
    const act = a.dataset.a;
    if (act === 'hint') this.hint();
    if (act === 'restart' || act === 'again') this.newLine();
    if (act === 'learn' || act === 'practice') { location.hash = `#/openings/${this.id}/${this.me}/${act}`; }
    if (act === 'playon') this.playOn();
    if (act === 'next' && this.onEnd) this.onEnd({ ok: this.lineStats.n > 0 && this.lineStats.ok === this.lineStats.n });
  }

  key(e) { if (e.key === 'Enter' && this.state === 'over') { if (this.onEnd) this.onEnd({ ok: this.lineStats.n > 0 && this.lineStats.ok === this.lineStats.n }); else this.newLine(); } }

  // ---- rendering
  show() {
    if (this.dead || !this.G) return;
    const c = this.chess;
    const last = c.history({ verbose: true }).slice(-1)[0];
    this.board.setPosition(c.board(), { lastMove: last ? [last.from, last.to] : null, check: kingInCheck(c), animate: this.anim || null });
    this.anim = null;
    this.board.setMovable(this.state === 'user' ? this.me : null, dests(c));
    let arrows = [], marks = {};
    if (this.state === 'user') {
      const main = this.expected()[0];
      const tm = main && new Chess(c.fen()).move(main.san);
      if (tm && this.hintLvl >= 2) arrows = [{ from: tm.from, to: tm.to, color: 'g' }];
      else if (tm && this.hintLvl === 1) marks = { [tm.from]: 'hint' };
    }
    this.board.setArrows(arrows);
    this.board.setMarks(marks);
    $('.turn-dot', this.el).className = 'turn-dot ' + c.turn();
    const modeTxt = this.mode === 'learn' ? '📖 Learn' : '🎯 Practice';
    $('.goal-text', this.el).textContent = this.state === 'over' ? `End of theory · ${this.meta.name}`
      : `${modeTxt} · ${this.meta.name} as ${sideName(this.me)}${this.state === 'user' ? ' · your move' : ''}`;
    const st = {
      user: this.note && this.note.cls === 'bad' ? ['bad', '✗', 'Try again'] : this.mode === 'learn' ? ['hint', '📖', 'Play the arrow'] : ['', '?', 'Your move'],
      opp: ['', '…', 'Opponent'],
      wait: ['', '…', ''],
      over: ['good', '📚', 'End of theory'],
    }[this.state];
    const ss = $('.side-status', this.el);
    ss.className = 'side-status ' + st[0];
    ss.innerHTML = `<div class="ss-icon">${st[1]}</div><div class="ss-text">${esc(st[2])}</div>`;
    $('.side-btns', this.el).innerHTML = this.state === 'over'
      ? (this.onEnd ? '<button class="btn primary" data-a="next">▶ Next task</button>' : '<button class="btn primary" data-a="again">🔁 Next line</button><button class="btn" data-a="playon">▶ Play on</button>')
      : `${this.mode === 'practice' ? `<button class="btn" data-a="hint" ${this.state === 'user' ? '' : 'disabled'}>💡 Hint</button>` : ''}<button class="btn ghost" data-a="restart">↺ Restart</button>`;
    this.renderMoves();
    this.renderPanel();
  }

  renderMoves() {
    const el = $('.moves', this.el);
    const c = new Chess();
    el.innerHTML = this.line.map((L) => {
      const num = c.moveNumber(), w = c.turn() === 'w';
      c.move(L.san);
      const tag = L.res === 'ok' ? '<i class="ok">✓</i>' : L.res === 'alt' ? '<i class="ok" title="also theory">✓</i>' : L.res === 'hint' ? '<i class="bad" title="needed a hint">✗</i>' : '';
      return `<div class="mv ${L.by === 'me' ? 'me' : 'opp'}">${esc(`${num}${w ? '.' : '…'} ${L.san}`)}${tag}</div>`;
    }).join('');
    el.scrollTop = el.scrollHeight;
  }

  renderPanel() {
    const panel = $('.panel', this.el);
    let h = this.name ? `<div class="op-cur small">📖 ${esc(this.name)}</div>` : '';
    if (this.state === 'over') {
      const s = this.summary;
      const nd = s.nd;
      const res = nd && nd[0] ? `Masters from here: White wins ${pct(nd[1] / nd[0])} · draws ${pct(nd[2] / nd[0])} · Black wins ${pct((nd[0] - nd[1] - nd[2]) / nd[0])} (${nd[0].toLocaleString()} games).` : '';
      const why = s.plies >= this.rep.limit ? `You reached the depth you chose (${DEPTHS[this.depth][1]}).` : 'Theory ends here: from this position strong players go their own way.';
      const ls = this.lineStats;
      h += `<div class="msg good"><b>📚 End of the line at move ${s.moveNo}.</b> ${esc(why)}</div>
        ${this.mode === 'practice' ? `<div class="kv small"><span>This line: first try <b>${ls.ok}</b> / ${ls.n}</span><span>Session: <b>${this.sess.ok}</b> / ${this.sess.n} · ${this.sess.lines} line${this.sess.lines === 1 ? '' : 's'}</span></div>` : ''}
        <div class="kv small"><span>Known <b>${s.p.known}</b> / ${s.p.tot} positions ${bar(s.p.m)}</span><span>Main line <b>${s.p.ml[0]}</b> / ${s.p.ml[1]}</span></div>
        <p class="small">${esc(res)}${s.eng ? `<br>Engine: <b>${esc(s.eng)}</b>.` : ''}</p>
        ${this.onEnd ? '<div class="row gap wrap"><button class="btn primary" data-a="next">▶ Next task</button></div>' : `<div class="row gap wrap"><button class="btn primary" data-a="again">🔁 Next line</button>
          <button class="btn" data-a="playon">▶ Play on vs the computer from here</button>
          ${this.mode === 'learn' ? '<button class="btn" data-a="practice">🎯 Practice it now</button>' : '<button class="btn" data-a="learn">📖 Learn mode</button>'}
          <a class="btn ghost" href="#/openings/${this.id}">← Opening page</a></div>
        <p class="small muted">"Play on" starts a Coach game from this position, so you also learn the plans that follow.</p>`}`;
      h += this.lineHTML();
      panel.innerHTML = h;
      return;
    }
    if (this.note) h += `<div class="msg ${this.note.cls}">${this.note.html}</div>`;
    if (this.state === 'user') {
      const list = this.expected();
      if (this.ply() < this.G.entry.length) {
        h += `<div class="msg info">${this.mode === 'learn' ? `Play <b>${esc(list[0].san)}</b>. ` : ''}These first moves define the ${esc(this.meta.name)}.</div>`;
      } else if (this.mode === 'learn') {
        h += `<div class="msg info">Play <b>${esc(list[0].san)}</b> (green arrow). ${esc(whyMove(this.chess.fen(), list[0].san, this.chess.history({ verbose: true }).slice(-1)[0]))}</div>`;
        if (list.length > 1) h += `<p class="small muted">Masters here: ${list.slice(0, 4).map((e) => `${esc(e.san)} ${pct(e.share)}`).join(' · ')}. Any of these is accepted; the arrow shows the most played.</p>`;
      } else if (!this.note) h += '<div class="msg info">Your move: what is the theory move here?</div>';
    }
    h += `<p class="small muted">${this.mode === 'learn' ? 'Learn mode: follow the arrows. When the line feels familiar, switch to Practice.' : 'Practice: a wrong move is taken back — try again with 💡 a hint. Moves you needed help for come back sooner.'}</p>
      ${this.onEnd ? '' : `<div class="row gap wrap"><a class="btn ghost" href="#/openings/${this.id}">← ${esc(this.meta.name)}</a>${this.mode === 'learn' ? '<button class="btn ghost" data-a="practice">🎯 Switch to Practice</button>' : '<button class="btn ghost" data-a="learn">📖 Switch to Learn</button>'}</div>`}`;
    panel.innerHTML = h;
  }

  lineHTML() {
    const c = new Chess();
    return `<h3>The line you played</h3><div class="steps">${this.line.map((L) => {
      const num = c.moveNumber(), w = c.turn() === 'w';
      c.move(L.san);
      const cls = L.by === "me" ? "mine" : "theirs";
      return `<div class="step ${cls}"><div class="san">${esc(`${num}${w ? '.' : '…'} ${L.san}`)} ${L.res === 'hint' ? '<span class="bad">needed a hint</span>' : ''}${L.share < 1 ? ` <span class="small muted">${pct(L.share)}</span>` : ''}</div><div class="why">${esc(L.why)}</div></div>`;
    }).join('')}</div>`;
  }
}

// ---------------------------------------------------------------- stats
export async function statsHTML() {
  const o = S.op();
  const rows = Object.entries(o.prog);
  const tr = Object.values(o.traps || {}), pz = Object.values(o.puz || {}), wk = o.workouts || [];
  const extra = `<div class="kv small"><span>🧩 Opening puzzles <b>${pz.reduce((a, x) => a + x.ok, 0)}</b> / ${pz.reduce((a, x) => a + x.n, 0)} solved</span>
    <span>🪤 Traps mastered <b>${tr.filter((x) => x.last).length}</b> / ${TRAPS.length * 2}</span><span>⚡ Workouts <b>${wk.length}</b>${wk.length ? ` · last ${wk[wk.length - 1].ok}/${wk[wk.length - 1].n}` : ''}</span></div>`;
  if (!rows.length) return `<div class="card"><h3>📖 Openings</h3>${extra}<p class="muted">No opening line practised yet. <a href="#/openings">Open the Openings trainer</a>.</p></div>`;
  let index = [];
  try { index = await loadIndex(); } catch { /* offline and never loaded */ }
  const nm = (id) => (index.find((x) => x.id === id) || { name: id }).name;
  const prac = o.sessions.filter((s) => s.mode === 'practice' && s.n);
  const ok = prac.reduce((a, s) => a + s.ok, 0), n = prac.reduce((a, s) => a + s.n, 0);
  return `<div class="card"><h3>📖 Openings</h3>
    ${extra}<div class="kv small"><span>Lines played <b>${o.sessions.length}</b></span><span>Practice first-try accuracy <b>${n ? pct(ok / n) : '—'}</b></span><span>Positions known <b>${rows.reduce((a, [, p]) => a + (p.known || 0), 0)}</b></span></div>
    <div class="tbl-wrap"><table class="tbl"><tr><th>Opening</th><th>Side</th><th>Known</th><th>Main line</th><th>First try</th><th>Due</th><th>Last</th></tr>
    ${rows.sort((a, b) => b[1].t - a[1].t).map(([k, p]) => { const [id, c] = k.split(':'); return `<tr><td><a href="#/openings/${id}">${esc(nm(id))}</a></td><td>${c === 'w' ? '♔' : '♚'}</td>
      <td>${bar(p.m)} ${pct(p.m)} <span class="muted small">${p.known}/${p.tot}</span></td><td>${p.ml ? `${p.ml[0]}/${p.ml[1]}` : ''}</td><td>${p.n ? pct(p.ok / p.n) : '—'}</td><td>${dueOf(p) || ''}</td><td class="nw">${shortDate(p.t)}</td></tr>`; }).join('')}
    </table></div></div>`;
}

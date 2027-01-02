// Generates plain-language commentary for puzzle moves using simple, reliable board geometry.
import { Chess } from '../vendor/chess.js';

export const NAME = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
export const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
const FILES = 'abcdefgh';
const DIRS = { b: [[1, 1], [1, -1], [-1, 1], [-1, -1]], r: [[1, 0], [-1, 0], [0, 1], [0, -1]] };
DIRS.q = [...DIRS.b, ...DIRS.r];

const sqName = (f, r) => FILES[f] + (r + 1);
const fr = (sq) => [FILES.indexOf(sq[0]), +sq[1] - 1];
const onBoard = (f, r) => f >= 0 && f < 8 && r >= 0 && r < 8;

function boardMap(chess) {
  const m = {};
  for (const row of chess.board()) for (const c of row) if (c) m[c.square] = c;
  return m;
}

// squares attacked by the piece on `sq`
function attacksFrom(map, sq) {
  const pc = map[sq];
  if (!pc) return [];
  const [f, r] = fr(sq);
  const out = [];
  const jump = (offs) => offs.forEach(([df, dr]) => onBoard(f + df, r + dr) && out.push(sqName(f + df, r + dr)));
  if (pc.type === 'n') jump([[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]]);
  else if (pc.type === 'k') jump([[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]);
  else if (pc.type === 'p') jump(pc.color === 'w' ? [[1, 1], [-1, 1]] : [[1, -1], [-1, -1]]);
  else {
    for (const [df, dr] of DIRS[pc.type]) {
      let x = f + df, y = r + dr;
      while (onBoard(x, y)) {
        const s = sqName(x, y);
        out.push(s);
        if (map[s]) break;
        x += df; y += dr;
      }
    }
  }
  return out;
}

const the = (pc, sq) => `the ${NAME[pc.type]} on ${sq}`;

function isDefended(chess, sq, byColor) {
  return chess.attackers(sq, byColor).length > 0;
}

function materialOf(chess) {
  const m = { w: 0, b: 0 };
  for (const row of chess.board()) for (const c of row) if (c && c.type !== 'k') m[c.color] += VALUE[c.type];
  return m;
}

function pinsAndSkewers(map, sq, me) {
  const pc = map[sq];
  const res = [];
  if (!DIRS[pc.type]) return res;
  const [f, r] = fr(sq);
  for (const [df, dr] of DIRS[pc.type]) {
    let x = f + df, y = r + dr, first = null;
    while (onBoard(x, y)) {
      const s = sqName(x, y), o = map[s];
      if (o) {
        if (o.color === me) break;
        if (!first) first = [s, o];
        else {
          const [fs, fp] = first;
          if (o.type === 'k' || VALUE[o.type] > VALUE[fp.type]) {
            if (VALUE[fp.type] < VALUE[pc.type] || o.type === 'k' || o.type === 'q')
              res.push({ kind: 'pin', front: [fs, fp], back: [s, o] });
          } else if ((fp.type === 'k' || fp.type === 'q' || VALUE[fp.type] > VALUE[o.type]) && VALUE[o.type] >= 3) {
            res.push({ kind: 'skewer', front: [fs, fp], back: [s, o] });
          }
          break;
        }
      }
      x += df; y += dr;
    }
  }
  return res;
}

// Explain the move `uci` played in position `fen`. `mine` = whether it's the solver's move.
export function explainMove(fen, uci, mine) {
  const before = new Chess(fen);
  const me = before.turn(), opp = me === 'w' ? 'b' : 'w';
  const mapBefore = boardMap(before);
  const legalCount = before.moves().length;
  const wasInCheck = before.inCheck();
  const after = new Chess(fen);
  const mv = after.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  const map = boardMap(after);
  const parts = [];
  const arrows = [{ from: mv.from, to: mv.to, color: mine ? 'g' : 'b' }];
  const tags = [];
  const piece = NAME[mv.promotion || mv.piece]; // what stands on the target square now
  const pieceVal = VALUE[mv.promotion || mv.piece];

  if (!mine) {
    if (legalCount === 1) parts.push('It is the only legal move.');
    else if (wasInCheck) parts.push('It gets out of check.');
    if (mv.captured) parts.push(`It captures ${the({ type: mv.captured }, mv.to)}.`);
    if (after.isCheckmate()) parts.push('Checkmate.');
    else if (after.inCheck()) parts.push('Check!');
    return { san: mv.san, text: parts.join(' '), arrows, tags };
  }

  // --- the solver's move ---
  if (mv.flags.includes('k') || mv.flags.includes('q')) parts.push('Castles.');
  if (mv.captured) {
    const capDefended = isDefended(before, mv.to, opp);
    if (VALUE[mv.captured] > VALUE[mv.piece]) parts.push(`The ${NAME[mv.piece]} captures a more valuable ${NAME[mv.captured]}.`);
    else if (!capDefended) { parts.push(`Takes the ${NAME[mv.captured]} on ${mv.to}, which was not defended.`); tags.push('hangingPiece'); }
    else parts.push(`The ${NAME[mv.piece]} takes the ${NAME[mv.captured]} on ${mv.to}.`);
  }
  if (mv.promotion) parts.push(`The pawn promotes to a ${NAME[mv.promotion]}!`);

  if (after.isCheckmate()) {
    parts.push('Checkmate! The king is in check, has no free square, and the check can\'t be blocked or captured.');
    tags.push('mate');
  } else if (after.isStalemate()) {
    parts.push('Stalemate: the opponent has no legal move and is not in check — a draw.');
  } else if (after.inCheck()) {
    const ksq = Object.keys(map).find((s) => map[s].type === 'k' && map[s].color === opp);
    const checkers = after.attackers(ksq, me);
    if (checkers.length >= 2) { parts.push('Double check! Two pieces give check: the king is forced to move.'); tags.push('doubleCheck'); }
    else if (checkers[0] !== mv.to) { parts.push(`Discovered check: moving the ${NAME[mv.piece]} opens the line of ${the(map[checkers[0]], checkers[0])}.`); tags.push('discoveredAttack'); }
    else parts.push('Check — the opponent must deal with it first.');
    checkers.forEach((c) => arrows.push({ from: c, to: ksq, color: 'r' }));
  }

  if (!after.isCheckmate()) {
    // fork: the moved piece attacks 2+ worthwhile targets
    const targets = attacksFrom(map, mv.to).filter((s) => map[s] && map[s].color === opp)
      .filter((s) => map[s].type === 'k' || VALUE[map[s].type] > pieceVal || !isDefended(after, s, opp));
    if (targets.length >= 2) {
      const names = targets.map((s) => (map[s].type === 'k' ? 'the king' : the(map[s], s)));
      parts.push(`Fork: the ${piece} attacks ${names.slice(0, -1).join(', ')} and ${names[names.length - 1]} at the same time. The opponent can't save everything.`);
      targets.forEach((s) => arrows.push({ from: mv.to, to: s, color: 'r' }));
      tags.push('fork');
    } else if (targets.length === 1 && !after.inCheck() && map[targets[0]].type !== 'k') {
      parts.push(`It attacks ${the(map[targets[0]], targets[0])}.`);
      arrows.push({ from: mv.to, to: targets[0], color: 'y' });
    }

    // pins and skewers by the moved piece
    for (const p of pinsAndSkewers(map, mv.to, me)) {
      const [fs, fp] = p.front, [bs, bp] = p.back;
      if (p.kind === 'pin') {
        parts.push(`Pin: ${the(fp, fs)} can't move without exposing ${bp.type === 'k' ? 'its king' : the(bp, bs)} behind it.`);
        tags.push('pin');
      } else {
        parts.push(`Skewer: ${fp.type === 'k' ? 'the king' : the(fp, fs)} must step aside, and then ${the(bp, bs)} behind it falls.`);
        tags.push('skewer');
      }
      arrows.push({ from: mv.to, to: bs, color: 'y' });
    }

    // discovered attack by another piece
    if (!after.inCheck()) {
      for (const [s, pc] of Object.entries(map)) {
        if (pc.color !== me || s === mv.to || !DIRS[pc.type]) continue;
        const was = new Set(attacksFrom(mapBefore, s));
        const nowT = attacksFrom(map, s).filter((t) => !was.has(t) && map[t] && map[t].color === opp && VALUE[map[t].type] >= 3);
        if (nowT.length) {
          parts.push(`Discovered attack: the ${NAME[mv.piece]} moved out of the way, so ${the(pc, s)} now attacks ${the(map[nowT[0]], nowT[0])}.`);
          arrows.push({ from: s, to: nowT[0], color: 'r' });
          tags.push('discoveredAttack');
          break;
        }
      }
    }

    // sacrifice: the moved piece can be taken and it is worth more than what it took
    // only legal captures count (a king in check may be unable to take)
    const takers = after.moves({ verbose: true }).filter((m) => m.to === mv.to && m.captured);
    if (takers.length) {
      const gain = mv.captured ? VALUE[mv.captured] : 0;
      const defended = isDefended(after, mv.to, me);
      const cheapest = Math.min(...takers.map((m) => VALUE[m.piece]));
      if (pieceVal > gain + 0.5 && (!defended || cheapest < pieceVal)) {
        parts.push(`The ${piece} can be captured — it's a sacrifice! What matters is what happens next.`);
        tags.push('sacrifice');
      }
    }
  }

  if (!mv.captured && !after.inCheck() && parts.length === 0) {
    parts.push('A quiet move: no check, no capture, but it prepares a threat the opponent cannot meet.');
    tags.push('quietMove');
  }
  return { san: mv.san, text: parts.join(' '), arrows, tags };
}

// Full walk-through of a puzzle line. fen = puzzle FEN, moves = UCI list (first = opponent's setup move).
export function explainLine(fen, moves) {
  const c = new Chess(fen);
  const steps = [];
  const solver = c.turn() === 'w' ? 'b' : 'w';
  let startMat = null;
  moves.forEach((uci, i) => {
    const pre = c.fen();
    const mine = i % 2 === 1;
    const ex = i === 0 ? null : explainMove(pre, uci, mine);
    const num = c.moveNumber();
    const mv = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    const label = mv.color === 'w' ? `${num}. ${mv.san}` : `${num}… ${mv.san}`;
    if (i === 0) {
      startMat = materialOf(c);
      steps.push({ i, mine: false, label, setup: true, text: 'Your opponent\'s last move — it\'s a mistake. Your task is to punish it.' });
    } else steps.push({ i, mine, label, ...ex });
  });
  const endMat = materialOf(c);
  const opp = solver === 'w' ? 'b' : 'w';
  const diff = (endMat[solver] - endMat[opp]) - (startMat[solver] - startMat[opp]);
  let summary;
  if (c.isCheckmate()) summary = 'Result: checkmate.';
  else if (c.isStalemate() || c.isDraw()) summary = 'Result: a draw is secured.';
  else if (diff > 0) summary = `Result: you win material, +${diff} (pawn = 1, knight/bishop = 3, rook = 5, queen = 9).`;
  else if (diff < 0) summary = `Result: you gave ${-diff} points of material, but got a winning position in return (attack, unstoppable pawn or mating threat).`;
  else summary = 'Result: material is equal, but your position is now clearly better (a threat that can\'t be parried, or an unstoppable pawn).';
  return { steps, summary, solver };
}

// helpers shared with the openings trainer
export { attacksFrom, boardMap, isDefended, pinsAndSkewers, the };

// Opening traps: classic traps from the openings of the trainer, each checked with Stockfish.
// 🪤 Spring it (you are the side that wins): play the line from move 1; after the opponent falls for it, finish them off.
// 🛡 Avoid it (you are the side that could fall for it): the game goes to the critical moment; find a safe move.
// Wrong moves are taken back and you try again with a hint, like in the openings trainer.
import { Chess } from '../vendor/chess.js';
import { Board } from './board.js';
import { NAME } from './explain.js';
import * as S from './store.js';
import { analyse, stopEngine, startEngine, scoreFor, engineAvailable } from './engine.js';
import { dests, kingInCheck, esc, winPct } from './coach.js';
import { whyMove } from './openings.js';

const $ = (sel, el = document) => el.querySelector(sel);

// side = who wins; bait = index (ply) of the losing move in `moves`; ops = openings where it appears
export const TRAPS = [
  { id: 'scholar', name: 'Scholar\'s Mate', side: 'w', bait: 5, ops: ['e5'], moves: 'e4 e5 Bc4 Nc6 Qh5 Nf6 Qxf7#',
    idea: 'White brings the queen and the bishop at f7 very early. 3…Nf6?? attacks the queen but forgets f7: Qxf7 is mate.',
    lesson: 'Against an early Qh5 + Bc4, cover f7 first (…g6 or …Qe7), then develop.' },
  { id: 'legal', name: 'Légal\'s Mate', side: 'w', bait: 9, ops: ['italian', 'e5'], moves: 'e4 e5 Nf3 d6 Bc4 Bg4 Nc3 g6 Nxe5 Bxd1 Bxf7+ Ke7 Nd5#',
    idea: 'Black pins the f3-knight against the queen. White ignores the pin with Nxe5!, offering the queen. If Black takes it (…Bxd1??), Bxf7+ and Nd5 is mate.',
    lesson: 'A pin against the queen is not a real pin if the other side gets mate. Before grabbing material, look at every check your opponent gets.' },
  { id: 'blackburne', name: 'Blackburne Shilling Trap', side: 'b', bait: 8, ops: ['italian', 'e5'], moves: 'e4 e5 Nf3 Nc6 Bc4 Nd4 Nxe5 Qg5 Nxf7 Qxg2 Rf1 Qxe4+ Be2 Nf3#',
    idea: 'Black plays the odd 3…Nd4 and leaves e5. After Nxe5, …Qg5! hits the knight and g2. The greedy Nxf7?? (forking queen and rook) loses to …Qxg2, …Qxe4+ and …Nf3, a smothered mate.',
    lesson: 'When a pawn is left hanging in the opening, ask why. A knight hunting on f7 leaves your own king without defenders.' },
  { id: 'petrov', name: 'Petrov: the Qe2 trick', side: 'w', bait: 7, ops: ['petrov', 'e5'], moves: 'e4 e5 Nf3 Nf6 Nxe5 Nxe4 Qe2 Nf6 Nc6+ Qe7 Nxe7',
    idea: 'Copying White with 3…Nxe4? is a mistake: 4.Qe2! pins the knight to the king. If it runs away (4…Nf6??), Nc6+ is a discovered check that also attacks the queen.',
    lesson: 'In the Petrov, play 3…d6 first and only then …Nxe4. Watch the e-file when your king is still on e8.' },
  { id: 'noah', name: 'Noah\'s Ark Trap', side: 'b', bait: 14, ops: ['ruy', 'e5'], moves: 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 d6 d4 b5 Bb3 Nxd4 Nxd4 exd4 Qxd4 c5 Qd5 Be6 Qc6+ Bd7 Qd5 c4',
    idea: 'Taking back on d4 with the queen (Qxd4??) lets Black play …c5! and …c4: the bishop on b3 is trapped behind a wall of pawns.',
    lesson: 'A bishop on b3 can be caged by …a6, …b5, …c5–c4. Always count your bishop\'s escape squares.' },
  { id: 'mortimer', name: 'Mortimer Trap', side: 'b', bait: 8, ops: ['ruy', 'e5'], moves: 'e4 e5 Nf3 Nc6 Bb5 Nf6 d3 Ne7 Nxe5 c6 Ba4 Qa5+ c3 Qxe5',
    idea: 'Black\'s …Ne7 seems to drop e5. After Nxe5?, …c6! chases the bishop and …Qa5+ forks the king and the loose knight on e5.',
    lesson: 'Before taking a "free" pawn, check which of your pieces would be left without protection — loose pieces get forked.' },
  { id: 'fishingpole', name: 'Fishing Pole Trap', side: 'b', bait: 10, ops: ['ruy', 'e5'], moves: 'e4 e5 Nf3 Nc6 Bb5 Nf6 O-O Ng4 h3 h5 hxg4 hxg4 Nh2 Qh4',
    idea: 'A gamble by Black: the knight goes to g4, supported by …h5. If White calmly ignores it Black is worse, but taking it (hxg4?) opens the h-file: Black\'s rook and queen arrive on the h-file and the white king is in a mating net.',
    lesson: 'Don\'t open a file towards your own king. "Free" pieces near your king are often bait.' },
  { id: 'elephant', name: 'Elephant Trap', side: 'b', bait: 10, ops: ['qgd', 'qg'], moves: 'd4 d5 c4 e6 Nc3 Nf6 Bg5 Nbd7 cxd5 exd5 Nxd5 Nxd5 Bxd8 Bb4+ Qd2 Bxd2+ Kxd2 Kxd8',
    idea: 'White thinks the f6-knight is pinned and grabs d5 (Nxd5??). But …Nxd5! anyway: after Bxd8, …Bb4+ wins the queen back and Black stays a piece up.',
    lesson: 'A pin is only real if breaking it loses. Look for checks (here …Bb4+) that win back what you give.' },
  { id: 'albin', name: 'Lasker Trap (Albin Countergambit)', side: 'b', bait: 10, ops: ['qg', 'qgd'], moves: 'd4 d5 c4 e5 dxe5 d4 e3 Bb4+ Bd2 dxe3 Bxb4 exf2+ Ke2 fxg1=N+ Ke1 Qh4+',
    idea: 'Against the Albin (2…e5), 6.Bxb4?? lets the pawn run: …exf2+ and …fxg1=N+! — promotion to a KNIGHT with check, winning everything.',
    lesson: 'A pawn two steps from promotion is a monster: count its moves, and take it (fxe3) while you can.' },
  { id: 'qga', name: 'QGA: holding the pawn', side: 'w', bait: 9, ops: ['qga', 'qg'], moves: 'd4 d5 c4 dxc4 e3 b5 a4 c6 axb5 cxb5 Qf3',
    idea: 'Black tries to keep the extra c4 pawn with …b5 and …c6. After axb5 cxb5??, Qf3! hits the rook on a8 along the long diagonal.',
    lesson: 'In the Queen\'s Gambit Accepted don\'t cling to the c4 pawn — develop and give it back.' },
  { id: 'carokann', name: 'Caro-Kann smothered mate', side: 'w', bait: 9, ops: ['caro'], moves: 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nd7 Qe2 Ngf6 Nd6#',
    idea: 'After 5.Qe2 the e-file is aimed at Black\'s king. The natural 5…Ngf6?? allows Nd6 mate: the king is boxed in by its own pieces.',
    lesson: 'With an enemy queen on your king\'s file, check every knight jump to d6/f6 (or d3/f3) before you move.' },
  { id: 'frenchadv', name: 'French Advance: queen trap on d4', side: 'w', bait: 13, ops: ['french'], moves: 'e4 e6 d4 d5 e5 c5 c3 Nc6 Nf3 Qb6 Bd3 cxd4 cxd4 Nxd4 Nxd4 Qxd4 Bb5+ Bd7 Bxd7+ Kxd7 Qxd4',
    idea: 'Grabbing the d4 pawn (…Nxd4??) looks free, but after Nxd4 Qxd4 Bb5+! the bishop moves with check and opens the d-file: White\'s queen takes the queen on d4.',
    lesson: 'Before taking, look for discovered attacks: a piece moving with check can open a line for the queen behind it.' },
  { id: 'dutch', name: 'Dutch: mate on g6', side: 'w', bait: 11, ops: ['dutch'], moves: 'd4 f5 Bg5 h6 Bh4 g5 Bg3 f4 e3 h5 Bd3 Rh6 Qxh5+ Rxh5 Bg6#',
    idea: 'Black chases the bishop with the kingside pawns (…h6, …g5, …f4, …h5) and opens the e8–h5 diagonal. After …Rh6??, Qxh5+! Rxh5 Bg6 is mate.',
    lesson: 'Every pawn you push in front of your king opens a line towards it. Develop before you attack.' },
  { id: 'dragon', name: 'Dragon: 6…Ng4? 7.Bb5+', side: 'w', bait: 11, ops: ['dragon'], moves: 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6 Be3 Ng4 Bb5+',
    idea: '6…Ng4? attacks the e3 bishop, but Bb5+! — after Black blocks the check, the knight on g4 is loose and White wins material (Qxg4, or Nxc6 and Bxc6+).',
    lesson: 'An early knight jump can leave it undefended. A check that gains time can win a loose piece.' },
  { id: 'london', name: 'London: the poisoned b2 pawn', side: 'w', bait: 7, ops: ['london'], moves: 'd4 d5 Bf4 c5 e3 Qb6 Nc3 Qxb2 Nxd5',
    idea: 'Black\'s queen grabs b2 (…Qxb2?), but Nxd5! threatens Nc7+ forking king and rook, and Rb1 to trap the queen.',
    lesson: 'Queen raids on b2/b7 cost time. If your queen goes pawn-hunting, check where it can get trapped.' },
  { id: 'siberian', name: 'Siberian Trap (Smith-Morra)', side: 'b', bait: 16, ops: ['najdorf', 'dragon', 'sveshnikov'], moves: 'e4 c5 d4 cxd4 c3 dxc3 Nxc3 Nc6 Nf3 e6 Bc4 Qc7 O-O Nf6 Qe2 Ng4 h3 Nd4',
    idea: 'Against the Smith-Morra gambit: after …Qc7 and …Ng4, the natural h3?? meets …Nd4!: the queen is attacked, and Nxd4 allows …Qh2 mate.',
    lesson: 'Before kicking a piece, look at what it attacks together with your other pieces (here g4 + c7 aim at h2).' },
].map((t) => ({ ...t, moves: t.moves.split(' ') }));
export const trapsFor = (opId) => TRAPS.filter((t) => t.ops.includes(opId));
export const trapKey = (t, color) => `${t.id}:${color}`;
export const trapMode = (t, color) => (t.side === color ? 'spring' : 'avoid');
const tstat = () => { const o = S.op(); if (!o.traps) o.traps = {}; return o.traps; };
export const trapStat = (t, color) => tstat()[trapKey(t, color)];

// list used on the openings page
export function trapsListHTML(list, colorFor) {
  return `<div class="op-list">${list.map((t) => {
    const cols = colorFor ? [colorFor(t)] : ['w', 'b'];
    return cols.map((c) => {
      const st = trapStat(t, c), mode = trapMode(t, c);
      return `<a class="op-row" href="#/trap/${t.id}/${c}"><div class="op-name">${mode === 'spring' ? '🪤' : '🛡'} ${esc(t.name)} ${st && st.last ? '<span class="tag star">✓</span>' : ''}</div>
        <div class="op-meta small muted">${mode === 'spring' ? 'Spring it' : 'Avoid it'} · you play ${c === 'w' ? 'White' : 'Black'}${st ? ` · ${st.ok}/${st.n} clean` : ''}</div></a>`;
    }).join('');
  }).join('')}</div>`;
}

export class TrapTrainer {
  constructor(el, { SND, applyBoardSettings, id, color, onEnd }) {
    this.SND = SND; this.onEnd = onEnd;
    this.t = TRAPS.find((x) => x.id === id);
    this.el = el;
    if (!this.t) { el.innerHTML = '<div class="card">Trap not found. <a href="#/openings">Openings</a></div>'; return; }
    this.me = color === 'b' ? 'b' : color === 'w' ? 'w' : this.t.side;
    this.mode = trapMode(this.t, this.me);
    el.innerHTML = `
      <div class="play coach-game op-game">
        <div class="board-col">
          <div class="goal-bar"><span class="turn-dot"></span><span class="goal-text"></span></div>
          <div class="board-area">
            <div class="board-wrap"><div class="board"></div><div class="pop hidden"></div></div>
            <div class="side"><div class="side-status"></div><div class="moves"></div><div class="side-btns"></div></div>
          </div>
        </div>
        <div class="panel"></div>
      </div>`;
    this.board = new Board($('.board', el), { onMove: (f, to, p) => this.userMove(f, to, p) });
    applyBoardSettings(this.board);
    $('.board-area', el).classList.toggle('flip', S.get().settings.boardSide === 'right');
    this.board.setOrientation(this.me);
    el.addEventListener('click', (e) => this.onClick(e));
    if (engineAvailable()) startEngine();
    this.clean = true; // no hint, no wrong move in this attempt
    this.reset();
  }

  destroy() { this.dead = true; clearTimeout(this.timer); stopEngine(); }

  reset(toBait = false) {
    clearTimeout(this.timer);
    this.tok = Symbol();
    this.chess = new Chess();
    this.i = 0; this.notes = []; this.note = null; this.hintLvl = 0; this.tries = 0;
    this.state = 'auto';
    this.result = null;
    if (toBait || this.mode === 'avoid') {
      for (; this.i < this.t.bait; this.i++) this.chess.move(this.t.moves[this.i]);
      if (this.mode === 'avoid') return this.atBait();
    }
    this.next();
  }

  // avoid mode: we are at the critical moment
  atBait() {
    this.state = 'user';
    this.note = { cls: 'hint', html: '⚠ <b>Trap alert!</b> One natural-looking move here loses at once. Find a <b>safe</b> move.' };
    const fen = this.chess.fen(), tok = this.tok;
    this.pre = null;
    if (engineAvailable()) analyse(fen, { depth: 14, movetime: 1500 }).then((r) => { if (tok === this.tok && r && r.lines[0]) this.pre = scoreFor(r.lines[0].score, this.me, this.me).val; });
    this.show();
  }

  next() {
    if (this.dead) return;
    if (this.i >= this.t.moves.length) return this.finish(true);
    if (this.chess.turn() === this.me && this.mode === 'spring') { this.state = 'user'; this.hintLvl = 0; this.tries = 0; return this.show(); }
    this.state = 'auto';
    this.show();
    const tok = this.tok;
    this.timer = setTimeout(() => { if (tok === this.tok) { this.play(this.t.moves[this.i]); this.next(); } }, this.i < this.t.bait ? 350 : 750);
  }

  play(san) {
    const fen0 = this.chess.fen();
    const prev = this.chess.history({ verbose: true }).slice(-1)[0];
    const mv = this.chess.move(san);
    this.anim = { from: mv.from, to: mv.to };
    const mine = mv.color === this.me;
    (mv.captured ? this.SND.capture : this.SND.move)(mine);
    if (this.i >= this.t.bait) {
      const tag = this.i === this.t.bait ? (this.mode === 'spring' ? ' — <b>they fall for it!</b>' : ' — <b>the trap move</b>') : '';
      const why = this.chess.isCheckmate() ? 'Checkmate!' : whyMove(fen0, san, prev);
      this.notes.push(`<div class="step ${mine ? 'mine' : 'theirs'}"><div class="san">${esc(this.label(fen0, mv.san))}${tag}</div><div class="why">${esc(why)}</div></div>`);
    }
    this.i++;
    return mv;
  }

  label(fen, san) { const c = new Chess(fen); return `${c.moveNumber()}${c.turn() === 'w' ? '.' : '…'} ${san}`; }

  async userMove(from, to, promo) {
    if (this.state !== 'user') return;
    const fen0 = this.chess.fen();
    let mv;
    try { mv = new Chess(fen0).move({ from, to, promotion: promo || 'q' }); } catch { return; }
    const want = this.t.moves[this.i];
    if (this.mode === 'spring') {
      if (mv.san === want) {
        this.play(want); this.note = null;
        if (this.i > this.t.bait) this.SND.good();
        return this.next();
      }
      // after the bait another winning move is fine too
      if (this.i > this.t.bait && engineAvailable()) {
        this.state = 'check'; this.note = { cls: 'info', html: 'Checking your move…' }; this.show();
        const [a, b] = [await this.evalAfter(fen0, mv.san), await this.evalAfter(fen0, want)];
        if (this.dead) return;
        if (a != null && b != null && (a >= 9000 || winPct(a) >= Math.min(winPct(b), 85) - 6)) { // still clearly winning
          this.play(mv.san);
          this.note = { cls: 'good', html: `✓ <b>${esc(mv.san)}</b> wins too! The classic finish was <b>${esc(want)}</b>.` };
          this.SND.good();
          return this.finish(true);
        }
        this.state = 'user';
      }
      return this.wrong(mv.san, want);
    }
    // avoid mode
    if (mv.san === this.t.moves[this.t.bait]) {
      this.clean = false;
      this.SND.bad();
      this.note = { cls: 'bad', html: `✗ <b>${esc(mv.san)}</b> is exactly the trap! Watch what happens…` };
      this.demo('caught');
      return;
    }
    let ok = true, txt = '';
    if (engineAvailable()) {
      this.state = 'check'; this.note = { cls: 'info', html: 'Checking your move…' }; this.show();
      const a = await this.evalAfter(fen0, mv.san);
      if (this.dead) return;
      if (this.pre == null) { const r = await analyse(fen0, { depth: 12, movetime: 800 }); if (r && r.lines[0]) this.pre = scoreFor(r.lines[0].score, this.me, this.me).val; }
      if (a != null && this.pre != null && winPct(this.pre) - winPct(a) >= 12) { ok = false; txt = `It avoids the trap, but it's a mistake too (${this.fmt(a)} vs ${this.fmt(this.pre)} with the best move).`; }
    }
    if (!ok) {
      this.clean = false; this.SND.bad();
      this.note = { cls: 'bad', html: `✗ <b>${esc(mv.san)}</b>: ${esc(txt)} Try again.` };
      this.state = 'user';
      return this.show();
    }
    this.play(mv.san);
    this.SND.good();
    this.note = { cls: 'good', html: `✓ <b>${esc(mv.san)}</b> is safe — you didn't fall for it. Now see what the trap was.` };
    this.finish(this.clean, 'safe');
  }

  wrong(san, want) {
    this.tries++; this.clean = false;
    this.SND.bad();
    this.hintLvl = Math.min(2, Math.max(this.hintLvl, this.tries));
    const tm = new Chess(this.chess.fen()).move(want);
    const after = this.i > this.t.bait;
    this.note = { cls: 'bad', html: `✗ Not <b>${esc(san)}</b>. ${after ? 'Find the move that punishes the mistake.' : 'Play the line that sets the trap.'} ${this.hintLvl >= 2 ? `Play <b>${esc(want)}</b> (green arrow).` : `Hint: move your <b>${NAME[tm.piece]}</b>.`}` };
    this.state = 'user';
    this.show();
  }

  async evalAfter(fen0, san) {
    const c = new Chess(fen0); c.move(san);
    if (c.isCheckmate()) return 10000;
    const r = await analyse(c.fen(), { depth: 12, movetime: 800 });
    if (!r || !r.lines[0]) return null;
    return scoreFor(r.lines[0].score, c.turn(), this.me).val;
  }

  fmt(v) { return Math.abs(v) >= 9000 ? (v > 0 ? 'mate' : 'getting mated') : (v > 0 ? '+' : '') + (v / 100).toFixed(1); }

  // play the trap from the bait position to the end
  demo(after) {
    clearTimeout(this.timer);
    const tok = this.tok = Symbol();
    this.chess = new Chess();
    this.i = 0; this.notes = [];
    for (; this.i < this.t.bait; this.i++) this.chess.move(this.t.moves[this.i]);
    this.state = 'demo';
    this.show();
    const step = () => {
      if (tok !== this.tok || this.dead) return;
      if (this.i >= this.t.moves.length) {
        if (after === 'caught' && !this.result) return this.finish(false, 'caught');
        this.state = after; return this.show();
      }
      this.play(this.t.moves[this.i]);
      this.show();
      this.timer = setTimeout(step, 1000);
    };
    this.timer = setTimeout(step, 600);
  }

  finish(clean, how) {
    if (this.result) return;
    const st = tstat(), k = trapKey(this.t, this.me);
    const r = st[k] || { n: 0, ok: 0 };
    r.n++; if (clean && this.clean) r.ok++;
    r.last = clean && this.clean; r.t = Date.now();
    st[k] = r;
    S.save();
    this.result = { ok: r.last };
    this.state = how === 'safe' ? 'safe' : how === 'caught' ? 'caught' : 'over';
    if (r.last && how !== 'safe' && how !== 'caught') this.SND.win();
    this.show();
  }

  hint() {
    if (this.state !== 'user') return;
    this.clean = false;
    if (this.mode === 'avoid') {
      this.hintLvl = 3;
      this.note = { cls: 'hint', html: '💡 The red arrow is the trap move. Find something else — and ask yourself why it would lose.' };
    } else {
      this.hintLvl = Math.min(2, this.hintLvl + 1);
      const want = this.t.moves[this.i], tm = new Chess(this.chess.fen()).move(want);
      this.note = { cls: 'hint', html: this.hintLvl >= 2 ? `Play <b>${esc(want)}</b> (green arrow).` : `Hint: move your <b>${NAME[tm.piece]}</b> (highlighted).` };
    }
    this.show();
  }

  onClick(e) {
    if (this.dead) return;
    const a = e.target.closest('[data-a]');
    if (!a) return;
    const act = a.dataset.a;
    if (act === 'hint') this.hint();
    if (act === 'again') { this.clean = true; this.reset(); }
    if (act === 'retry') this.reset();
    if (act === 'demo') this.demo(this.state === 'safe' ? 'safe' : 'over');
    if (act === 'other') location.hash = `#/trap/${this.t.id}/${this.me === 'w' ? 'b' : 'w'}`;
    if (act === 'next' && this.onEnd) this.onEnd(this.result || { ok: false });
  }

  key(e) { if (e.key === 'Enter' && this.onEnd && this.result) this.onEnd(this.result); }

  show() {
    if (this.dead) return;
    const c = this.chess;
    const last = c.history({ verbose: true }).slice(-1)[0];
    this.board.setPosition(c.board(), { lastMove: last ? [last.from, last.to] : null, check: kingInCheck(c), animate: this.anim || null });
    this.anim = null;
    this.board.setMovable(this.state === 'user' ? this.me : null, dests(c));
    let arrows = [], marks = {};
    if (this.state === 'user') {
      if (this.mode === 'avoid' && this.hintLvl >= 3) {
        const b = new Chess(c.fen()).move(this.t.moves[this.t.bait]);
        arrows = [{ from: b.from, to: b.to, color: 'r' }];
      } else if (this.mode === 'spring') {
        const tm = new Chess(c.fen()).move(this.t.moves[this.i]);
        if (this.hintLvl >= 2) arrows = [{ from: tm.from, to: tm.to, color: 'g' }];
        else if (this.hintLvl === 1) marks = { [tm.from]: 'hint' };
      }
    }
    this.board.setArrows(arrows);
    this.board.setMarks(marks);
    $('.turn-dot', this.el).className = 'turn-dot ' + c.turn();
    $('.goal-text', this.el).textContent = `${this.mode === 'spring' ? '🪤 Spring the trap' : '🛡 Avoid the trap'} · ${this.t.name} · you play ${this.me === 'w' ? 'White' : 'Black'}`;
    const ss = {
      user: this.note && this.note.cls === 'bad' ? ['bad', '✗', 'Try again'] : this.mode === 'avoid' ? ['hint', '⚠', 'Safe move?'] : ['', '?', this.i > this.t.bait ? 'Punish it!' : 'Your move'],
      auto: ['', '…', this.mode === 'avoid' ? 'The game goes…' : 'Opponent'],
      check: ['', '…', 'Checking'],
      demo: ['bad', '🪤', 'The trap'],
      caught: ['bad', '✗', 'Caught!'],
      safe: ['good', '✓', 'Safe'],
      over: ['good', '✓', 'Trap sprung'],
    }[this.state] || ['', '', ''];
    const sEl = $('.side-status', this.el);
    sEl.className = 'side-status ' + ss[0];
    sEl.innerHTML = `<div class="ss-icon">${ss[1]}</div><div class="ss-text">${esc(ss[2])}</div>`;
    const nextBtn = this.onEnd && this.result ? '<button class="btn primary" data-a="next">▶ Next task</button>' : '';
    let btns = '';
    if (this.state === 'user') btns = `<button class="btn" data-a="hint">💡 Hint</button><button class="btn ghost" data-a="again">↺ Restart</button>`;
    else if (this.state === 'caught') btns = `<button class="btn primary" data-a="retry">↺ Try again</button>${nextBtn}`;
    else if (this.state === 'safe') btns = `${nextBtn}<button class="btn" data-a="demo">👁 Show the trap</button>`;
    else if (this.state === 'over') btns = `${nextBtn}<button class="btn ${nextBtn ? '' : 'primary'}" data-a="again">↺ Again</button>`;
    $('.side-btns', this.el).innerHTML = btns;
    // moves list
    const h = new Chess();
    $('.moves', this.el).innerHTML = c.history().map((san, k) => {
      const num = h.moveNumber(), w = h.turn() === 'w'; h.move(san);
      return `<div class="mv ${k === this.t.bait ? 'bait' : ''} ${(k % 2 === 0) === (this.me === 'w') ? 'me' : 'opp'}">${esc(`${num}${w ? '.' : '…'} ${san}`)}${k === this.t.bait ? '<i class="bad">??</i>' : ''}</div>`;
    }).join('');
    $('.moves', this.el).scrollTop = 1e6;
    this.renderPanel();
  }

  renderPanel() {
    const t = this.t;
    let h = this.note ? `<div class="msg ${this.note.cls}">${this.note.html}</div>` : '';
    const done = ['over', 'safe', 'caught', 'demo'].includes(this.state);
    if (!done && this.mode === 'spring') h += `<div class="msg info">${this.i < t.bait ? 'Play the opening moves that set the trap. The opponent will fall for it…' : 'They fell for it! Now punish the mistake.'}</div>`;
    if (done || this.state === 'demo') {
      h += `<h3>${esc(t.name)}</h3><p>${esc(t.idea)}</p><div class="msg good"><b>Remember:</b> ${esc(t.lesson)}</div>`;
      if (this.notes.length) h += `<div class="steps">${this.notes.join('')}</div>`;
      if (this.state === 'over' || this.state === 'safe') {
        h += `<div class="row gap wrap">${this.onEnd ? '<button class="btn primary" data-a="next">▶ Next task</button>' : ''}<button class="btn" data-a="again">↺ Again</button>
          <button class="btn" data-a="other">${this.mode === 'spring' ? '🛡 Now avoid it (other side)' : '🪤 Now spring it (other side)'}</button>
          ${this.onEnd ? '' : '<a class="btn ghost" href="#/openings">← Openings</a>'}</div>`;
      }
    } else {
      h += `<p class="small muted">${this.mode === 'spring' ? 'Spring it: you play the side that wins. A wrong move is taken back — try again with a hint.' : 'Avoid it: the game reached a critical moment. Any safe move is fine — just not the trap.'}</p>`;
    }
    $('.panel', this.el).innerHTML = h;
  }
}

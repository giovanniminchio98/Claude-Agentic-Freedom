// Bots: a ladder of 30 bots from 400 to 2500, in seven worlds. Beat a bot to unlock the next one.
// The path gets darker and more aggressive the higher you climb. You can resign; only a win unlocks.
import * as S from './store.js';
import { SparGame } from './sparring.js';
import { loadGame, saveGame, esc } from './coach.js';

export const LKEY = 'chesspuzzles.ladder';

// worlds: [id, name, level, background colours (calm -> aggressive)]
export const WORLDS = [
  { id: 'meadow', name: 'The Meadow', lvl: 'Beginner', piece: 'P' },
  { id: 'village', name: 'The Village', lvl: 'Novice', piece: 'N' },
  { id: 'club', name: 'The Club', lvl: 'Club player', piece: 'B' },
  { id: 'arena', name: 'The Arena', lvl: 'Intermediate', piece: 'R' },
  { id: 'fortress', name: 'The Fortress', lvl: 'Advanced', piece: 'Q' },
  { id: 'volcano', name: 'The Volcano', lvl: 'Expert', piece: 'K' },
  { id: 'throne', name: 'The Dark Throne', lvl: 'Master', piece: 'K' },
];
// [elo, name, line, world]
const B = [
  [400, 'Pip', 'Just learned how the knight moves.', 0], [500, 'Bramble', 'Loves pushing pawns. All of them.', 0],
  [600, 'Clover', 'Grabs anything you leave hanging.', 0], [700, 'Thistle', 'Knows a quick mate. Watch f7!', 0],
  [800, 'Tobias', 'Develops his pieces… eventually.', 1], [900, 'Marla', 'Sets little traps in the opening.', 1],
  [1000, 'Old Fenwick', 'Slow, steady, and hates losing.', 1],
  [1050, 'Ada', 'Club regular. Castles early.', 2], [1100, 'Rex', 'Attacks the king at any cost.', 2],
  [1150, 'Juno', 'Solid. Trades when ahead.', 2], [1200, 'Dmitri', 'Calculates two moves deep.', 2],
  [1250, 'Lena', 'Forks. So many forks.', 2], [1300, 'Hugo', 'The club\'s quiet killer.', 2],
  [1350, 'Sable', 'Punishes every loose piece.', 3], [1400, 'Vex', 'Sharp openings, sharper tactics.', 3],
  [1450, 'Orin', 'Grinds you down in the endgame.', 3], [1500, 'Kaia', 'Pins and skewers everywhere.', 3],
  [1550, 'Brutus', 'Pure aggression.', 3], [1600, 'Nyx', 'Waits in the shadows, strikes late.', 3],
  [1650, 'Garrick', 'A wall that doesn\'t crack.', 4], [1700, 'Morrigan', 'Sees your plan before you do.', 4],
  [1750, 'Thorne', 'Every move has a purpose.', 4], [1800, 'Valka', 'Tournament-hardened.', 4],
  [1900, 'Ignis', 'Burns through weak squares.', 5], [2000, 'Pyra', 'Sacrifices for the attack.', 5],
  [2100, 'Cinder', 'Cold calculation under fire.', 5],
  [2200, 'The Warden', 'Guardian of the upper floors.', 6], [2300, 'Obsidian', 'Nothing gets past.', 6],
  [2400, 'The Duke', 'Near-flawless technique.', 6], [2500, 'The Crowned', 'The final boss. Good luck.', 6],
];
export const BOTS = B.map(([elo, name, line, w], i) => ({ i, elo, name, line, w, hue: Math.round((150 - i * 5.6 + 360) % 360) }));
export const botAt = (elo) => BOTS.find((b) => b.elo === elo) || null;

export const isBeaten = (b) => !!S.ladder().beaten[b.elo];
export const isOpen = (b) => b.i === 0 || isBeaten(BOTS[b.i - 1]);
export function nextBot() { return BOTS.find((b) => isOpen(b) && !isBeaten(b)) || null; }
export const beatenCount = () => BOTS.filter(isBeaten).length;
export function worldDone(w) { return BOTS.filter((b) => b.w === w).every(isBeaten); }

// a round token with the bot's piece on its colour (original artwork: piece + ring, no faces)
export function avatar(b, size = 56) {
  const w = WORLDS[b.w];
  const dark = b.w >= 5;
  return `<span class="bot-av w-${w.id}${dark ? ' dark' : ''}" style="--h:${b.hue};--sz:${size}px"><img src="pieces/${dark ? 'b' : 'w'}${w.piece}.svg" alt=""></span>`;
}

export function newLadderGame(elo, pref = 'r') {
  const last = S.ladder().games.slice(-1)[0];
  const color = pref === 'r' ? (Math.random() < 0.5 ? 'w' : 'b') : pref === 'alt' ? (last && last.color === 'w' ? 'b' : 'w') : pref;
  saveGame({ id: Date.now(), mode: 'ladder', tc: '', clock: null, color, pref, elo, strict: 'normal', moves: [], marks: {}, opps: {}, tips: {}, qn: 0, qok: 0,
    puzzles: 0, takebacks: 0, hints: 0, result: null, t0: Date.now() }, LKEY);
}
export const ladderGame = () => loadGame(LKEY);

// ---------------------------------------------------------------- the path (#/bots)
export function viewBots(app, { openModal, closeModal, toast }) {
  const L = S.ladder();
  const cur = nextBot();
  const g = ladderGame(), live = g && !g.result && g.moves.length ? g : null;
  const st = S.get();
  const node = (b, k) => {
    const rec = L.rec[b.elo] || { n: 0, w: 0, d: 0, l: 0 };
    const beaten = isBeaten(b), open = isOpen(b), here = cur && cur.elo === b.elo;
    const side = k % 2 ? 'r' : 'l';
    return `<button type="button" class="bn ${side} ${beaten ? 'beaten' : open ? 'open' : 'locked'}${here ? ' here' : ''}" data-elo="${b.elo}">
      <span class="bn-plat">${avatar(b, 64)}${beaten ? '<i class="bn-ok">✓</i>' : open ? '' : '<i class="bn-lock">🔒</i>'}</span>
      <span class="bn-elo">${b.elo}</span><span class="bn-name">${esc(b.name)}</span>
      <span class="bn-sub small">${here ? (live && live.elo === b.elo ? 'Game in progress' : 'Your next opponent') : beaten ? `Beaten · ${rec.n} game${rec.n === 1 ? '' : 's'}` : rec.n ? `Attempts: ${rec.n}` : open ? 'Ready' : 'Locked'}</span>
    </button>`;
  };
  // top of the page = the strongest: you climb up
  let k = 0, h = '';
  for (let w = WORLDS.length - 1; w >= 0; w--) {
    const bots = BOTS.filter((b) => b.w === w).reverse();
    const done = bots.filter(isBeaten).length;
    h += `<section class="world w-${WORLDS[w].id}"><div class="world-h"><b>${esc(WORLDS[w].name)}</b><span>${WORLDS[w].lvl} · ${bots[bots.length - 1].elo}–${bots[0].elo}</span>
      <span class="world-prog">${done}/${bots.length}${done === bots.length ? ' ★' : ''}</span></div>
      <div class="world-path">${bots.map((b) => node(b, k++)).join('')}</div></section>`;
  }
  app.innerHTML = `<div class="bots-page">
    <div class="bots-top"><div><h2>Bots</h2><div class="small muted">Beat a bot to unlock the next · ${beatenCount()}/${BOTS.length} beaten${st.grating != null ? ` · game rating ${st.grating}` : ''}</div></div>
      ${cur ? `<button type="button" class="btn primary" data-go="${cur.elo}">▶ ${live ? 'Continue' : 'Play'} ${esc(cur.name)}</button>` : '<span class="tag">👑 All beaten!</span>'}</div>
    <div class="bots-path"><svg class="bots-line" aria-hidden="true"></svg>${h}</div></div>`;
  const path = app.querySelector('.bots-path');
  const draw = () => {
    const svg = path.querySelector('.bots-line'), r0 = path.getBoundingClientRect();
    const pts = [...path.querySelectorAll('.bn')].map((n) => { const p = n.querySelector('.bn-plat').getBoundingClientRect(); return [p.left - r0.left + p.width / 2, p.top - r0.top + p.height / 2, n.classList.contains('beaten') || n.classList.contains('here')]; });
    svg.setAttribute('viewBox', `0 0 ${r0.width} ${path.scrollHeight}`);
    svg.style.height = path.scrollHeight + 'px';
    let d = '', lit = '';
    for (let i = 1; i < pts.length; i++) {
      const [x0, y0] = pts[i - 1], [x1, y1, on] = pts[i], my = (y0 + y1) / 2;
      const seg = `M${x0},${y0} C${x0},${my} ${x1},${my} ${x1},${y1} `;
      // the way you have already climbed (from the bottom) is lit
      if (on && pts[i - 1][2]) lit += seg; else d += seg;
    }
    svg.innerHTML = `<path d="${d}" class="bl-off"/><path d="${lit}" class="bl-on"/>`;
  };
  const toHere = () => { const here = path.querySelector('.bn.here') || path.querySelector('.bn.beaten'); if (here && here.isConnected) here.scrollIntoView({ block: 'center' }); };
  // after the router's own scroll to the top
  requestAnimationFrame(() => { draw(); toHere(); setTimeout(() => { if (scrollY < 40) toHere(); }, 250); });
  const onResize = () => draw();
  addEventListener('resize', onResize);
  const sheet = (b) => {
    const rec = L.rec[b.elo] || { n: 0, w: 0, d: 0, l: 0 };
    const pref = (st.settings.ladder && st.settings.ladder.color) || 'r';
    const cont = live && live.elo === b.elo;
    const root = openModal(`<div class="bot-sheet w-${WORLDS[b.w].id}">
      <div class="bs-head">${avatar(b, 84)}<div><div class="bs-name">${esc(b.name)}</div><div class="bs-elo">${b.elo} · ${WORLDS[b.w].lvl}</div></div></div>
      <p class="bs-line">“${esc(b.line)}”</p>
      <div class="bs-rec"><span><b>${rec.n}</b> games</span><span class="w"><b>${rec.w}</b> won</span><span><b>${rec.d}</b> drawn</span><span class="l"><b>${rec.l}</b> lost</span></div>
      ${cont ? '' : `<div class="seg bs-col" data-k="color">${[['w', '♔ White'], ['r', '🎲 Random'], ['b', '♚ Black']].map(([v, t]) => `<button type="button" class="${v === pref ? 'on' : ''}" data-v="${v}">${t}</button>`).join('')}</div>`}
      <button type="button" class="btn primary block bs-go">${cont ? '▶ Continue the game' : isBeaten(b) ? '▶ Play again' : '⚔ Challenge'}</button>
      <p class="small muted">No hints and no takebacks: a real game. You can resign. Win to unlock the next bot.${live && !cont ? ` <b>Your game vs ${esc(botAt(live.elo) ? botAt(live.elo).name : live.elo)} will be abandoned.</b>` : ''}</p></div>`, null, '');
    let col = pref;
    root.querySelectorAll('.bs-col button').forEach((x) => { x.onclick = () => { col = x.dataset.v; root.querySelectorAll('.bs-col button').forEach((y) => y.classList.toggle('on', y === x)); st.settings.ladder = { color: col }; S.save(); }; });
    root.querySelector('.bs-go').onclick = () => { if (!cont) newLadderGame(b.elo, col); closeModal(); location.hash = '#/bots/play'; };
  };
  app.querySelector('.bots-page').addEventListener('click', (e) => {
    const go = e.target.closest('[data-go]');
    const n = go || e.target.closest('.bn');
    if (!n) return;
    const b = botAt(+(n.dataset.go || n.dataset.elo));
    if (!isOpen(b)) return toast(`🔒 Beat ${BOTS[b.i - 1].name} (${BOTS[b.i - 1].elo}) first`);
    sheet(b);
  });
  return () => removeEventListener('resize', onResize);
}

// ---------------------------------------------------------------- a ladder game (#/bots/play)
export class LadderGame extends SparGame {
  constructor(el, ctx) { super(el, { ...ctx, key: LKEY, home: '#/bots' }); }
  init() { super.init(); this.noHelp = true; }
  bot() { return botAt(this.g.elo) || { name: `Bot ${this.g.elo}`, elo: this.g.elo, i: 0, w: 0, hue: 0 }; }
  oppName() { const b = this.bot(); return `${b.name} (${b.elo})`; }
  goalText(who) { return super.goalText(who).replace(/bot \d+|computer \d+/i, `${this.bot().name} ${this.g.elo}`); }
  won() { return this.g.result === 'win'; }
  againLabel() { const n = this.won() && BOTS[this.bot().i + 1]; return n ? `Next bot: ${n.name} (${n.elo}) ▶` : `Rematch ${this.bot().name}`; }
  levelNote() { return this.won() ? ` · <b>🔓 ${BOTS[this.bot().i + 1] ? `${esc(BOTS[this.bot().i + 1].name)} unlocked` : 'ladder complete!'}</b>` : ''; }
  footNote() { const b = this.bot(); return `🏆 Bot ladder · ${esc(b.name)} ${b.elo} · ${WORLDS[b.w].name} · <a href="#/bots">all bots</a>`; }
  profileLink() { return '<a class="btn" href="#/bots">🏆 All bots</a>'; }
  newGame() {
    const n = this.won() && BOTS[this.bot().i + 1];
    newLadderGame(n ? n.elo : this.g.elo, this.g.pref || 'r');
  }
  recordResult(res, reason, sum) {
    const g = this.g, L = S.ladder(), b = this.bot();
    const rec = (L.rec[g.elo] = L.rec[g.elo] || { n: 0, w: 0, d: 0, l: 0 });
    rec.n++; rec[res === 'win' ? 'w' : res === 'draw' ? 'd' : 'l']++;
    g.firstWin = res === 'win' && !L.beaten[g.elo];
    if (res === 'win' && !L.beaten[g.elo]) L.beaten[g.elo] = Date.now();
    g.levelAfter = res === 'win' && BOTS[b.i + 1] ? BOTS[b.i + 1].elo : g.elo;
    g.rd = S.rateGame(g.elo, res === 'win' ? 1 : res === 'draw' ? 0.5 : 0); // ladder games count for your game rating
    g.recT = Date.now();
    L.games.push({ t: g.recT, elo: g.elo, color: g.color, res, reason, acc: sum.acc, moves: g.moves.length, opening: g.opening || null });
    if (L.games.length > 500) L.games.splice(0, L.games.length - 500);
    S.save(); this.save();
  }
  showPop(res, reason, sum) {
    const g = this.g, b = this.bot(), n = BOTS[b.i + 1];
    const title = res === 'win' ? `You beat ${esc(b.name)}!` : res === 'loss' ? `${esc(b.name)} wins` : 'Draw';
    this.popEl.innerHTML = `<div class="pop-card">
      <div class="pop-av">${avatar(b, 72)}</div>
      <div class="pop-title">${title}</div>
      <div class="pop-sub">by ${esc(reason)} · ${sum.acc != null ? `accuracy <b>${sum.acc}%</b>` : 'analysing the game…'}${g.rd != null ? `<br>game rating ${g.rd >= 0 ? '+' : ''}${g.rd}` : ''}
        ${res === 'win' && g.firstWin ? `<br><b class="up">${n ? `🔓 ${esc(n.name)} (${n.elo}) unlocked!` : '👑 You beat the whole ladder!'}</b>` : res !== 'win' ? '<br>Win to unlock the next bot.' : ''}</div>
      <button class="btn primary block" data-ck="open">🔍 Review my moves</button>
      <button class="btn block" data-a="again">${this.againLabel()}</button>
      <a class="btn ghost block" href="#/bots">🏆 All bots</a></div>`;
    this.popEl.classList.remove('hidden');
  }
  buttonsHTML() {
    if (this.state === 'over') return `<button class="btn primary" data-a="again">${this.againLabel()}</button><a class="btn" href="#/bots">🏆 Bots</a>`;
    return super.buttonsHTML();
  }
}

// The sparring page (match.html) only: its Home and its Results. The main app never loads this file.
import * as S from './store.js';
import { loadGame } from './coach.js';
import { TCS, quickSpar, matchPending, tcLevel } from './sparring.js';

const MKEY = 'chesspuzzles.match';
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
const hm = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const dayKey = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
const dayName = (k) => { const today = dayKey(Date.now()); return k === today ? 'Today' : k === today - 86400000 ? 'Yesterday' : new Date(k).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'short' }); };
const tcName = (tc) => (!tc ? 'No clock' : `${tc} ${TCS[tc] && TCS[tc][0] < 180 ? 'bullet' : 'blitz'}`);
const RES = { win: ['W', 'Won'], draw: ['D', 'Draw'], loss: ['L', 'Lost'] };
const ring = (v, goal, inner, cls = '') => {
  const p = Math.max(0, Math.min(1, goal ? v / goal : 0)), R = 34, C = 2 * Math.PI * R;
  return `<svg class="ring ${cls}" viewBox="0 0 84 84"><circle cx="42" cy="42" r="${R}" class="rg-bg"/><circle cx="42" cy="42" r="${R}" class="rg-fg" stroke-dasharray="${(C * p).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 42 42)"/><text x="42" y="48" class="rg-t">${inner}</text></svg>`;
};

const games = () => (S.spar().games || []).slice().reverse(); // newest first
function streaks(list) { // list: newest first
  let cur = 0; for (const g of list) { if (g.res === 'win') cur++; else break; }
  let best = 0, run = 0; for (const g of list.slice().reverse()) { run = g.res === 'win' ? run + 1 : 0; best = Math.max(best, run); }
  return { cur, best };
}
const count = (list) => ({ w: list.filter((g) => g.res === 'win').length, d: list.filter((g) => g.res === 'draw').length, l: list.filter((g) => g.res === 'loss').length });

// one finished game, as a row
function row(g) {
  const [k, word] = RES[g.res] || ['?', g.res], d = (g.next || 0) - (g.level || 0), n = g.n || {};
  const mv = g.moves ? Math.ceil(g.moves / 2) : 0;
  const bits = [mv ? `${mv} move${mv > 1 ? 's' : ''}` : '', g.acc != null ? `<b>${g.acc}%</b>` : '',
    n.blunder ? `<span class="mr-b">??${n.blunder}</span>` : '', n.mistake ? `<span class="mr-mi">?${n.mistake}</span>` : ''].filter(Boolean);
  return `<div class="mres r-${g.res}"><span class="mr-k">${k}</span>
    <span class="mr-m1"><b>${word} · bot ${g.level}</b><span class="small">${g.color === 'b' ? '♚ Black' : '♔ White'} · ${tcName(g.tc)} · ${esc(g.reason || '—')}</span>
      ${bits.length ? `<span class="small mr-x">${bits.map((x) => `<span>${x}</span>`).join(' · ')}</span>` : ''}</span>
    <span class="mr-r"><b class="${d > 0 ? 'up' : d < 0 ? 'down' : ''}">${d > 0 ? '+' : ''}${d}</b><span class="small">→ ${g.next}</span><span class="small muted">${hm(g.t)}</span></span></div>`;
}

// the bot level over the last games, as a small line
function trend(list) {
  const pts = list.slice(0, 30).reverse().map((g) => g.next).filter((v) => v != null);
  if (pts.length < 2) return '<p class="small muted">Play a few games to see your level line.</p>';
  const lo = Math.min(...pts), hi = Math.max(...pts), span = Math.max(50, hi - lo), W = 300, H = 70;
  const xy = pts.map((v, i) => [(i / (pts.length - 1)) * W, H - 6 - ((v - lo) / span) * (H - 12)]);
  const d = xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  return `<svg class="mtrend" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><path d="${d} L${W} ${H} L0 ${H} Z" class="mt-area"/><path d="${d}" class="mt-line"/></svg>
    <div class="row between small muted"><span>${pts.length} games ago: ${pts[0]}</span><span>low ${lo} · high ${hi}</span><span>now ${pts[pts.length - 1]}</span></div>`;
}

function viewHome(app) {
  const st = S.get(), all = games(), tc = (st.settings.spar && st.settings.spar.tc) || '';
  const live = matchPending() ? loadGame(MKEY) : null;
  const today = all.filter((g) => g.t >= dayKey(Date.now())), wk = all.filter((g) => g.t >= Date.now() - 7 * 86400000);
  const c = count(wk), sk = streaks(all), lvl = live ? Math.round(live.elo) : tcLevel(tc);
  app.innerHTML = `<div class="hub mhub">
    <div class="card mbot"><span class="mbot-av">${lvl}</span><div class="mbot-m"><span class="fy-k">Your sparring bot</span><b>Bot ${lvl}</b>
      <span class="small muted">Win and it gets stronger, lose and it eases off. ${st.grating != null ? `Game rating <b>${Math.round(st.grating)}</b>.` : ''}</span></div></div>
    <div class="goals">
      <div class="goal">${ring(today.length, 3, `${today.length}/3`)}<b>Games</b><span>Today</span></div>
      <div class="goal">${ring(c.w, Math.max(1, wk.length), `${c.w}/${wk.length}`, 'g2')}<b>Wins</b><span>Last 7 days</span></div>
      <div class="goal">${ring(sk.cur, Math.max(3, sk.best), `${sk.cur}`, 'g3')}<b>Win streak</b><span>Best ${sk.best}</span></div>
      <div class="goal">${ring(all.length ? all.filter((g) => g.res === 'win').length : 0, Math.max(1, all.length), `${all.length ? Math.round((all.filter((g) => g.res === 'win').length / all.length) * 100) : 0}%`, 'g4')}<b>Win rate</b><span>${all.length} games</span></div>
    </div>
    ${live ? `<a class="btn primary big-cta" href="#/spar/play">▶ Continue your game <span>vs bot ${Math.round(live.elo)} · ${live.moves.length ? `move ${Math.ceil(live.moves.length / 2)}` : 'not started'} · ${tcName(live.tc)}</span></a>`
      : `<div class="card quick"><h3>New game</h3><div class="seg mtc">${Object.keys(TCS).map((v) => `<button type="button" data-tc="${v}" class="${v === tc ? 'on' : ''}">${v || '♾'}</button>`).join('')}</div>
        <button type="button" class="btn primary big-cta" id="m-go">▶ Play <span id="m-sub">bot ${tcLevel(tc)} · ${tcName(tc)}</span></button></div>`}
    <div class="card"><div class="row between"><h3>Your level</h3><span class="small muted">bot level after each game</span></div>${trend(all)}</div>
    <div class="card"><div class="row between"><h3>Last games</h3><a class="small" href="#/results">All results ›</a></div>
      ${all.length ? all.slice(0, 5).map(row).join('') : '<p class="muted small">No games yet. Press Play!</p>'}</div>
    <p class="small muted center">Puzzles, openings, bots and the rest: <a href="./">open the main app</a>.</p></div>`;
  let pick = tc;
  app.querySelectorAll('.mtc button').forEach((b) => (b.onclick = () => {
    pick = b.dataset.tc; app.querySelectorAll('.mtc button').forEach((x) => x.classList.toggle('on', x === b));
    app.querySelector('#m-sub').textContent = `bot ${tcLevel(pick)} · ${tcName(pick)}`;
  }));
  const go = app.querySelector('#m-go');
  if (go) go.onclick = () => { quickSpar(pick); location.hash = '#/spar/play'; };
}

function viewResults(app) {
  const all = games();
  let res = 'all', speed = 'all', shown = 40;
  const paint = () => {
    const list = all.filter((g) => (res === 'all' || g.res === res) && (speed === 'all' || g.speed === speed));
    const c = count(all), sk = streaks(all), accs = all.map((g) => g.acc).filter((a) => a != null);
    const wins = all.filter((g) => g.res === 'win'), bestWin = wins.length ? Math.max(...wins.map((g) => g.level)) : null;
    const peak = all.length ? Math.max(...all.map((g) => g.next || 0)) : null;
    let day = null, rows = '';
    for (const g of list.slice(0, shown)) { const k = dayKey(g.t); if (k !== day) { day = k; rows += `<div class="mday">${dayName(k)}</div>`; } rows += row(g); }
    app.innerHTML = `<div class="hub"><h2 class="hub-h">Results</h2>
      <div class="tiles">
        <div class="tile2"><span class="t-k">Games</span><b>${all.length}</b><span class="t-s">${c.w} W · ${c.d} D · ${c.l} L</span></div>
        <div class="tile2"><span class="t-k">Win rate</span><b>${all.length ? Math.round((c.w / all.length) * 100) : 0}%</b><span class="t-s">${all.length ? `${Math.round((c.d / all.length) * 100)}% draws` : '—'}</span></div>
        <div class="tile2"><span class="t-k">Accuracy</span><b>${accs.length ? Math.round(accs.reduce((a, b) => a + b, 0) / accs.length) : '—'}${accs.length ? '%' : ''}</b><span class="t-s">best ${accs.length ? Math.max(...accs) + '%' : '—'}</span></div>
        <div class="tile2"><span class="t-k">Best win</span><b>${bestWin ? `bot ${bestWin}` : '—'}</b><span class="t-s">highest level peak ${peak || '—'}</span></div>
        <div class="tile2"><span class="t-k">Win streak</span><b>${sk.cur}</b><span class="t-s">best ${sk.best}</span></div>
        <div class="tile2"><span class="t-k">Last 10</span><b class="mdots">${all.slice(0, 10).map((g) => `<i class="d-${g.res}"></i>`).join('') || '—'}</b><span class="t-s">newest on the left</span></div>
      </div>
      <div class="row gap wrap">
        <div class="seg" id="f-res">${[['all', 'All'], ['win', 'Wins'], ['draw', 'Draws'], ['loss', 'Losses']].map(([v, l]) => `<button type="button" data-v="${v}" class="${v === res ? 'on' : ''}">${l}</button>`).join('')}</div>
        <div class="seg" id="f-sp">${[['all', 'Any clock'], ['classic', 'No clock'], ['blitz', 'Blitz'], ['bullet', 'Bullet']].map(([v, l]) => `<button type="button" data-v="${v}" class="${v === speed ? 'on' : ''}">${l}</button>`).join('')}</div>
      </div>
      <div class="card mlist">${rows || '<p class="muted small">No games here yet.</p>'}
        ${list.length > shown ? `<button type="button" class="btn block" id="m-more">Show more (${list.length - shown})</button>` : ''}</div>
      <p class="small muted">Every sparring game on this device: this page and the app's Sparring share one bot level. Only the results are kept, not the moves.</p></div>`;
    app.querySelectorAll('#f-res button').forEach((b) => (b.onclick = () => { res = b.dataset.v; shown = 40; paint(); }));
    app.querySelectorAll('#f-sp button').forEach((b) => (b.onclick = () => { speed = b.dataset.v; shown = 40; paint(); }));
    const more = app.querySelector('#m-more'); if (more) more.onclick = () => { shown += 40; paint(); };
  };
  paint();
}

export function viewMatch(app, r) {
  if (r === 'results') return viewResults(app);
  return viewHome(app);
}

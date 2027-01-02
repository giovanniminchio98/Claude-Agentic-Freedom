// The app's front pages: Home (level, goals, your games, for you), Play (every way to play) and You (level,
// stats, activity, achievements). Everything else in the app stays reachable from here.
import * as S from './store.js';
import { loadGame } from './coach.js';
import { TCS, quickSpar, sparLevel } from './sparring.js';
import { loadDuo } from './duo.js';
import { dueOf } from './openings.js';
import { BOTS, WORLDS, avatar, nextBot, beatenCount, botAt, LKEY, isBeaten } from './ladder.js';
import { facts, xpParts, xpTotal, levelOf, ACHIEVEMENTS, unlocked } from './xp.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
// a ring: value / goal
const ring = (v, goal, inner, cls = '') => {
  const p = Math.max(0, Math.min(1, goal ? v / goal : 0)), R = 34, C = 2 * Math.PI * R;
  return `<svg class="ring ${cls}" viewBox="0 0 84 84"><circle cx="42" cy="42" r="${R}" class="rg-bg"/><circle cx="42" cy="42" r="${R}" class="rg-fg" stroke-dasharray="${(C * p).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 42 42)"/>
    ${p >= 1 ? '<path d="M30 43 l8 8 l16 -17" class="rg-ok"/>' : ''}<text x="42" y="${p >= 1 ? 70 : 48}" class="rg-t">${inner}</text></svg>`;
};
const weekStart = () => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); };

// games saved on this device: the one in progress and the last finished one, per mode
function yourGames() {
  const out = [];
  const add = (g, kind, href, who, t) => {
    if (!g || !g.moves || !g.moves.length) return;
    out.push({ kind, href, who, live: !g.result, res: g.result, t: t || g.recT || g.t0 || g.id || 0, n: g.moves.length });
  };
  const c = loadGame('chesspuzzles.coach'); add(c, 'Coach', '#/coach/play', c && `Coach · bot ${Math.round(c.elo || 0)}`);
  const sp = loadGame('chesspuzzles.spar'); add(sp, 'Sparring', '#/spar/play', sp && `Sparring · bot ${Math.round(sp.elo || 0)}${sp.tc ? ` · ${sp.tc}` : ''}`);
  const l = loadGame(LKEY); const lb = l && botAt(l.elo); add(l, 'Bots', '#/bots/play', l && `${lb ? lb.name : 'Bot'} · ${l.elo}`);
  const d = loadDuo(); add(d, 'Friends', '#/duo/play', d && `${esc((d.names && d.names.w) || 'White')} vs ${esc((d.names && d.names.b) || 'Black')}`);
  return out.sort((a, b) => (b.live - a.live) || (b.t - a.t));
}

const ICON = {
  Coach: '<svg viewBox="0 0 24 24"><path d="M4 5h16v10H9l-5 4z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
  Sparring: '<svg viewBox="0 0 24 24"><path d="M7 4l10 16M17 4L7 20" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>',
  Bots: '<svg viewBox="0 0 24 24"><rect x="5" y="7" width="14" height="12" rx="3" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="10" cy="13" r="1.6" fill="currentColor"/><circle cx="14" cy="13" r="1.6" fill="currentColor"/><path d="M12 7V4" stroke="currentColor" stroke-width="2"/></svg>',
  Friends: '<svg viewBox="0 0 24 24"><circle cx="8" cy="9" r="3" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="16" cy="9" r="3" fill="none" stroke="currentColor" stroke-width="2"/><path d="M3 19c1-3 3-4 5-4s4 1 5 4M11 19c1-3 3-4 5-4s4 1 5 4" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
};

// ---------------------------------------------------------------- Home
export function viewHome(app, { ratingBadge, bandOf, themeName, THEMES }) {
  const st = S.get(), f = facts(st), lv = levelOf(xpTotal(f));
  const today = S.todayCount(), goal = st.settings.dailyGoal;
  const wk = f.games.filter((g) => g.t >= weekStart()).length, wkGoal = st.settings.weekGames || 3;
  const nb = nextBot();
  const due = S.dueReviews().length;
  const opDue = Object.values((st.op && st.op.prog) || {}).reduce((a, p) => a + dueOf(p), 0);
  const isNew = st.games === 0 && st.tests.length === 0 && !f.games.length;
  const myBand = bandOf(st.rating);
  const stats = S.themeStats();
  const weak = Object.entries(stats).filter(([k, v]) => THEMES[k] && THEMES[k].group && THEMES[k].group !== 'time' && THEMES[k].group !== 'phase' && v.n >= 4)
    .map(([k, v]) => [k, v.ok / v.n]).sort((x, y) => x[1] - y[1]).slice(0, 2);
  const near = ACHIEVEMENTS.map((a) => ({ a, p: Math.min(1, a.val(f) / a.goal) })).filter((x) => x.p < 1).sort((x, y) => y.p - x.p)[0];
  const games = yourGames().slice(0, 4);
  const forYou = [];
  if (nb) forYou.push(`<a class="fy" href="#/bots"><span class="fy-art">${avatar(nb, 52)}</span><span><span class="fy-k">Next bot</span><b>${esc(nb.name)} · ${nb.elo}</b><span class="small muted">${esc(nb.line)}</span></span></a>`);
  if (due) forYou.push(`<a class="fy" href="#/review"><span class="fy-art ic">🔁</span><span><span class="fy-k">Review</span><b>${due} mistake${due > 1 ? 's' : ''} due</b><span class="small muted">Puzzles you missed come back</span></span></a>`);
  if (opDue) forYou.push(`<a class="fy" href="#/openings"><span class="fy-art ic">📖</span><span><span class="fy-k">Openings</span><b>${opDue} move${opDue > 1 ? 's' : ''} to review</b><span class="small muted">Keep your repertoire fresh</span></span></a>`);
  weak.forEach(([k, acc]) => forYou.push(`<a class="fy" href="#/set/${myBand}/${k}"><span class="fy-art ic">🎯</span><span><span class="fy-k">Weak spot</span><b>${esc(themeName(k))}</b><span class="small muted">${Math.round(acc * 100)}% solved · train at ${myBand}</span></span></a>`));
  if (near) forYou.push(`<a class="fy" href="#/you"><span class="fy-art ic">${near.a.ic}</span><span><span class="fy-k">Almost there</span><b>${esc(near.a.name)}</b><span class="small muted">${esc(near.a.desc)} · ${Math.round(near.p * 100)}%</span></span></a>`);
  forYou.push('<a class="fy" href="match.html"><span class="fy-art ic">🔒</span><span><span class="fy-k">No resigning</span><b>Sparring-only page</b><span class="small muted">A game every time you open it</span></span></a>');

  app.innerHTML = `<div class="hub">
    <a class="lv-strip" href="#/you"><span class="lv-badge">${lv.L}</span><span class="lv-main"><span class="lv-t"><b>Level ${lv.L} · ${lv.title}</b><span>${lv.into.toLocaleString()} / ${lv.need.toLocaleString()} XP</span></span>
      <span class="xpbar"><i style="width:${(lv.pct * 100).toFixed(1)}%"></i></span></span><span class="chip fire">🔥 ${f.streak}</span></a>
    ${isNew ? `<div class="card hero"><h2>Welcome! 👋</h2><p>Real puzzles from 800 to 2400, games against 30 bots, openings, and a coach that explains every move. Everything earns XP.</p>
      <div class="row gap wrap"><a class="btn primary" href="#/placement">Take the placement test</a><a class="btn" href="#/learn">How to use this app</a></div></div>` : ''}
    <div class="goals">
      <a class="goal" href="#/smart">${ring(today, goal, `${today}/${goal}`)}<b>Puzzle goal</b><span>Today</span></a>
      <a class="goal" href="#/play">${ring(wk, wkGoal, `${wk}/${wkGoal}`, 'g2')}<b>Game goal</b><span>This week</span></a>
      <a class="goal" href="#/bots">${ring(beatenCount(), BOTS.length, `${beatenCount()}/${BOTS.length}`, 'g3')}<b>Bots</b><span>${nb ? `Next: ${esc(nb.name)}` : 'All beaten'}</span></a>
      <a class="goal" href="#/you">${ring(lv.into, lv.need, `${Math.round(lv.pct * 100)}%`, 'g4')}<b>Level ${lv.L + 1}</b><span>${(lv.need - lv.into).toLocaleString()} XP to go</span></a>
    </div>
    <a class="btn primary big-cta" href="#/smart">▶ Smart training <span>puzzles at your level · ${ratingBadge()}</span></a>
    <div class="card yg"><div class="row between"><h3>Your games</h3><a class="small" href="#/play">Play ›</a></div>
      ${games.length ? games.map((g) => `<a class="yg-row" href="${g.href}"><span class="yg-ic k-${g.kind.toLowerCase()}">${ICON[g.kind]}</span><span class="yg-m"><b>${g.who}</b>
        <span class="small">${g.live ? '<span class="turn">Your turn</span>' : `<span class="rev">To review</span> · ${g.res === 'win' ? 'won' : g.res === 'loss' ? 'lost' : 'draw'}`} · ${g.n} moves · ${ago(g.t)}</span></span><span class="yg-go">›</span></a>`).join('')
      : '<p class="muted small">No games yet. Pick a bot and start climbing!</p>'}</div>
    <h3 class="sec">For you</h3>
    <div class="fy-row">${forYou.join('')}</div>
    <h3 class="sec">Everything</h3>
    <div class="all-grid">
      <a href="#/smart">🧩<b>Smart training</b></a><a href="#/levels">📚<b>By level & theme</b></a><a href="#/review">🔁<b>Review${due ? ` (${due})` : ''}</b></a>
      <a href="#/bots">🏆<b>Bots</b></a><a href="#/spar">🥊<b>Sparring</b></a><a href="#/coach">🤖<b>Coach</b></a><a href="#/duo">👥<b>Two players</b></a>
      <a href="#/openings">📖<b>Openings</b></a><a href="#/workout">⚡<b>Opening workout</b></a><a href="#/test">🎯<b>Tests</b></a>
      <a href="#/learn">🎓<b>Learn</b></a><a href="#/stats">📊<b>Stats</b></a><a href="#/you">🏅<b>Achievements</b></a><a href="#/settings">⚙️<b>Settings</b></a>
    </div></div>`;
}

// ---------------------------------------------------------------- Play
export function viewPlay(app, { ratingBadge }) {
  const st = S.get(), nb = nextBot();
  const tc = (st.settings.spar && st.settings.spar.tc) || '';
  const op = (st.op && st.op.prog) || {};
  const known = Object.values(op).reduce((a, p) => a + (p.known || 0), 0);
  app.innerHTML = `<div class="hub"><h2 class="hub-h">Play</h2>
    <div class="play-grid">
      <a class="pc-card c-puz" href="#/smart"><b>Puzzles</b><span>Rating: ${ratingBadge()}</span><span class="art mini-board">${'<i></i>'.repeat(16)}</span></a>
      <a class="pc-card c-coach" href="#/coach"><b>Coach</b><span>Stops you on mistakes</span><span class="art art-coach">${ICON.Coach}</span></a>
      <a class="pc-card c-bots" href="#/bots"><b>Bots</b><span>${beatenCount()}/${BOTS.length} beaten${nb ? ` · next ${nb.elo}` : ''}</span><span class="art">${avatar(nb || BOTS[BOTS.length - 1], 64)}</span></a>
      <a class="pc-card c-friends" href="#/duo"><b>Friends</b><span>Two players, one device</span><span class="art art-fr">♙♟</span></a>
      <a class="pc-card c-spar" href="#/spar"><b>Sparring</b><span>Bot follows your level · ${sparLevel()}</span><span class="art art-sp">${ICON.Sparring}</span></a>
      <a class="pc-card c-open" href="#/openings"><b>Openings</b><span>${known ? `${known} positions known` : 'Learn them move by move'}</span><span class="art art-op">📖</span></a>
    </div>
    <div class="card quick"><h3>Quick game</h3><div class="small muted">A sparring game right now, at your level (${sparLevel()})</div>
      <select id="q-tc" class="inp">${Object.keys(TCS).map((v) => `<option value="${v}" ${v === tc ? 'selected' : ''}>${v ? `⏱ ${v} ${TCS[v][0] < 180 ? 'bullet' : 'blitz'}` : '♾ No clock'}</option>`).join('')}</select>
      <button type="button" class="btn primary block" id="q-go">Start</button></div>
    <div class="row gap wrap"><a class="btn" href="#/workout">⚡ Opening workout</a><a class="btn" href="#/test">🎯 Tests</a><a class="btn" href="match.html">🔒 No-resign page</a></div></div>`;
  app.querySelector('#q-go').onclick = () => { quickSpar(app.querySelector('#q-tc').value); location.hash = '#/spar/play'; };
}

// ---------------------------------------------------------------- You: level, stats, activity, achievements
export function viewYou(app) {
  const st = S.get(), f = facts(st), parts = xpParts(f), xp = parts.reduce((a, p) => a + p.xp, 0), lv = levelOf(xp);
  const un = new Set(unlocked(f).map((a) => a.id));
  const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '—');
  const hrs = f.timeMs / 3600000;
  const tiles = [
    ['Puzzle rating', st.rating, f.peak ? `peak ${f.peak}` : 'solve puzzles to rate'], ['Game rating', st.grating != null ? Math.round(st.grating) : '—', 'vs bots & coach'],
    ['Puzzles solved', f.solved.toLocaleString(), `${pct(f.solved, f.tried)} of ${f.tried.toLocaleString()}`], ['Highest level', f.topBand || '—', `${f.bands} levels solved`],
    ['Streak', `🔥 ${f.streak}`, `best ${f.bestStreak} days`], ['Days trained', f.activeDays, `${f.goalDays} goals reached`],
    ['Games', f.games.length, `${f.wins} W · ${f.draws} D · ${f.losses} L`], ['Win rate', pct(f.wins, f.games.length), `best accuracy ${f.bestAcc || '—'}${f.bestAcc ? '%' : ''}`],
    ['Bots beaten', `${f.beaten}/${BOTS.length}`, f.topBot ? `best: ${f.topBot.name} ${f.topBot.elo}` : 'none yet'], ['Worlds cleared', `${f.worlds}/${WORLDS.length}`, f.topBot ? WORLDS[f.topBot.w].name : '—'],
    ['Openings', f.opStarted, `${f.opMastered} mastered · ${f.opKnown} positions`], ['Opening sessions', f.opSessions, `${f.workouts} workouts`],
    ['Puzzle rush', f.rushBest || '—', 'best score'], ['Time on puzzles', hrs >= 1 ? `${hrs.toFixed(1)} h` : `${Math.round(hrs * 60)} min`, `${f.tests} tests taken`],
    ['Own puzzles', f.myPuzzles, 'from your game mistakes'], ['Achievements', `${un.size}/${ACHIEVEMENTS.length}`, `${(un.size * 50).toLocaleString()} XP`],
  ];
  // activity: the last 18 weeks, one square a day
  const W = 18, d0 = new Date(); d0.setHours(0, 0, 0, 0); d0.setDate(d0.getDate() - ((d0.getDay() + 6) % 7) - (W - 1) * 7);
  let cells = '';
  for (let w = 0; w < W; w++) for (let k = 0; k < 7; k++) {
    const t = d0.getTime() + (w * 7 + k) * 86400000, n = f.days.get(t) || 0;
    const lvl = t > Date.now() ? -1 : n === 0 ? 0 : n < 5 ? 1 : n < 15 ? 2 : n < 30 ? 3 : 4;
    cells += `<i class="hm${lvl}" style="grid-column:${w + 1};grid-row:${k + 1}" title="${new Date(t).toDateString()}: ${n}"></i>`;
  }
  // bots per world
  const worlds = WORLDS.map((w, i) => { const bs = BOTS.filter((b) => b.w === i), n = bs.filter(isBeaten).length; return `<div class="wp"><span>${esc(w.name)}</span><span class="xpbar w-${w.id}"><i style="width:${(n / bs.length) * 100}%"></i></span><b>${n}/${bs.length}</b></div>`; }).join('');
  app.innerHTML = `<div class="hub">
    <div class="card you-head"><span class="you-av">${lv.L}</span><div class="you-m"><div class="you-t">Level ${lv.L} · ${lv.title}</div>
      <span class="xpbar big"><i style="width:${(lv.pct * 100).toFixed(1)}%"></i></span>
      <div class="small muted">${lv.into.toLocaleString()} / ${lv.need.toLocaleString()} XP to level ${lv.L + 1} · ${xp.toLocaleString()} XP in total</div></div></div>
    <div class="tiles">${tiles.map(([k, v, sub]) => `<div class="tile2"><span class="t-k">${k}</span><b>${v}</b><span class="t-s">${sub}</span></div>`).join('')}</div>
    <div class="card"><h3>Activity</h3><div class="heat">${cells}</div><div class="small muted">Last ${W} weeks · darker = more puzzles and games that day</div></div>
    <div class="card"><h3>Bot ladder</h3>${worlds}<a class="btn" href="#/bots">🏆 Go to the bots</a></div>
    <div class="card"><h3>Achievements <span class="small muted">${un.size}/${ACHIEVEMENTS.length}</span></h3>
      <div class="achs">${ACHIEVEMENTS.map((a) => { const on = un.has(a.id), p = Math.min(1, a.val(f) / a.goal);
        return `<div class="ach ${on ? 'on' : ''}"><span class="a-ic">${a.ic}</span><b>${esc(a.name)}</b><span class="small">${esc(a.desc)}</span>${on ? '<span class="a-ok">✓</span>' : `<span class="xpbar"><i style="width:${(p * 100).toFixed(0)}%"></i></span>`}</div>`; }).join('')}</div></div>
    <div class="card"><h3>Where your XP comes from</h3><table class="tbl xp-t">${parts.map((p) => `<tr><td>${esc(p.label)}</td><td class="n">${p.n.toLocaleString()}</td><td class="n"><b>${p.xp.toLocaleString()}</b></td></tr>`).join('')}
      <tr><td><b>Total</b></td><td></td><td class="n"><b>${xp.toLocaleString()}</b></td></tr></table>
      <p class="small muted">New things earn the most: a new puzzle level, a new bot beaten, a new opening, a new rating milestone.</p></div>
    <div class="row gap wrap"><a class="btn" href="#/stats">📊 Detailed stats</a><a class="btn" href="#/settings">⚙️ Settings</a><a class="btn" href="#/learn">🎓 Learn</a><a class="btn" href="#/test">🎯 Tests</a></div></div>`;
}

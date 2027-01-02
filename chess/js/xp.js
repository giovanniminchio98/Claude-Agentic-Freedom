// Experience, levels and achievements. XP is worked out from everything already saved (puzzles, games, bots,
// openings, tests), so nothing is lost and old progress counts too. New XP shows as a small toast, a new level
// or achievement as a celebration.
import * as S from './store.js';
import { BOTS, WORLDS, isBeaten, worldDone } from './ladder.js';

const DAY = 86400000;
const dayKey = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };

// everything the player has done, in one place
export function facts(st = S.get()) {
  const h = st.history || [];
  const solved = h.filter((x) => x.s === 1).length, partly = h.filter((x) => x.s > 0 && x.s < 1).length;
  const bands = new Set(h.filter((x) => x.s === 1).map((x) => x.band).filter((b) => typeof b === 'number'));
  const rated = h.filter((x) => x.r != null);
  // the starting rating is not earned: it counts once puzzles were solved or a test was taken
  const peak = rated.length || (st.tests || []).length ? Math.max(st.rating || 0, ...rated.map((x) => x.r)) : 0;
  const sp = st.spar || { games: [] }, L = st.ladder || { games: [], beaten: {} }, coach = st.coachGames || [];
  const games = [...coach.map((g) => ({ t: g.t, res: g.res, acc: g.acc, k: 'coach' })), ...(sp.games || []).map((g) => ({ t: g.t, res: g.res, acc: g.acc, k: 'spar' })),
    ...(L.games || []).map((g) => ({ t: g.t, res: g.res, acc: g.acc, k: 'ladder', elo: g.elo }))].sort((a, b) => a.t - b.t);
  const days = new Map();
  const add = (t, n = 1) => { const k = dayKey(t); days.set(k, (days.get(k) || 0) + n); };
  h.forEach((x) => add(x.t)); games.forEach((g) => add(g.t, 3));
  (st.op && st.op.sessions || []).forEach((x) => x && x.t && add(x.t, 2));
  const perDay = new Map(); h.forEach((x) => { const k = dayKey(x.t); perDay.set(k, (perDay.get(k) || 0) + 1); });
  const goalDays = [...perDay.values()].filter((n) => n >= (st.settings.dailyGoal || 20)).length;
  // best run of consecutive active days
  const ks = [...days.keys()].sort((a, b) => a - b);
  let best = 0, run = 0, prev = null;
  for (const k of ks) { run = prev != null && Math.round((k - prev) / DAY) === 1 ? run + 1 : 1; best = Math.max(best, run); prev = k; }
  const op = st.op || { prog: {}, sessions: [] };
  const progs = Object.values(op.prog || {});
  const beaten = BOTS.filter((b) => L.beaten && L.beaten[b.elo]);
  const rush = Object.values(st.rushBest || {}).map((v) => (typeof v === 'number' ? v : v && v.score) || 0);
  return {
    solved, partly, tried: h.length, bands: bands.size, topBand: bands.size ? Math.max(...bands) : 0, peak: isFinite(peak) ? peak : 0,
    rating: st.rating, grating: st.grating, days, activeDays: days.size, bestStreak: best, streak: S.streakDays(), goalDays,
    games, wins: games.filter((g) => g.res === 'win').length, draws: games.filter((g) => g.res === 'draw').length, losses: games.filter((g) => g.res === 'loss').length,
    bestAcc: Math.max(0, ...games.map((g) => g.acc || 0)),
    beaten: beaten.length, topBot: beaten.length ? beaten[beaten.length - 1] : null, worlds: WORLDS.filter((w, i) => worldDone(i)).length,
    opStarted: progs.length, opKnown: progs.reduce((a, p) => a + (p.known || 0), 0), opMastered: progs.filter((p) => (p.m || 0) >= 0.8).length,
    opSessions: (op.sessions || []).length, workouts: (op.workouts || []).length,
    tests: (st.tests || []).length, rushBest: Math.max(0, ...rush), myPuzzles: Object.keys(st.myPuzzles || {}).length,
    timeMs: h.reduce((a, x) => a + (x.ms || 0), 0),
  };
}

// ---------------------------------------------------------------- achievements
const A = (id, ic, name, desc, goal, val) => ({ id, ic, name, desc, goal, val });
export const ACHIEVEMENTS = [
  A('p1', '🧩', 'First blood', 'Solve your first puzzle', 1, (f) => f.solved),
  A('p50', '🧩', 'Warming up', 'Solve 50 puzzles', 50, (f) => f.solved),
  A('p250', '🧠', 'Pattern hunter', 'Solve 250 puzzles', 250, (f) => f.solved),
  A('p1000', '🧠', 'Tactics machine', 'Solve 1,000 puzzles', 1000, (f) => f.solved),
  A('p5000', '🌌', 'Puzzle legend', 'Solve 5,000 puzzles', 5000, (f) => f.solved),
  A('r1000', '📈', 'Four digits', 'Reach a 1000 puzzle rating', 1000, (f) => f.peak),
  A('r1300', '📈', 'Club strength', 'Reach a 1300 puzzle rating', 1300, (f) => f.peak),
  A('r1600', '🚀', 'Sharp eye', 'Reach a 1600 puzzle rating', 1600, (f) => f.peak),
  A('r2000', '🏔', 'Expert vision', 'Reach a 2000 puzzle rating', 2000, (f) => f.peak),
  A('b5', '🪜', 'Level climber', 'Solve puzzles at 5 different levels', 5, (f) => f.bands),
  A('b12', '🪜', 'All-rounder', 'Solve puzzles at 12 different levels', 12, (f) => f.bands),
  A('s3', '🔥', 'On fire', 'Train 3 days in a row', 3, (f) => f.bestStreak),
  A('s7', '🔥', 'One full week', 'Train 7 days in a row', 7, (f) => f.bestStreak),
  A('s30', '☄️', 'Unstoppable', 'Train 30 days in a row', 30, (f) => f.bestStreak),
  A('g1', '♟', 'First game', 'Finish a game', 1, (f) => f.games.length),
  A('g25', '♟', 'Regular', 'Finish 25 games', 25, (f) => f.games.length),
  A('g100', '🏟', 'Veteran', 'Finish 100 games', 100, (f) => f.games.length),
  A('w10', '🏅', 'Ten wins', 'Win 10 games', 10, (f) => f.wins),
  A('acc90', '🎯', 'Surgeon', 'Play a game with 90%+ accuracy', 90, (f) => f.bestAcc),
  A('bot1', '🤖', 'Bot slayer', 'Beat your first bot', 1, (f) => f.beaten),
  A('bot10', '🤖', 'Ten down', 'Beat 10 bots', 10, (f) => f.beaten),
  A('bot20', '⚔️', 'Warlord', 'Beat 20 bots', 20, (f) => f.beaten),
  A('bot30', '👑', 'The Crowned', 'Beat every bot on the ladder', 30, (f) => f.beaten),
  ...WORLDS.map((w, i) => A(`w${i}`, i < 3 ? '🗺' : i < 5 ? '🏰' : '🌋', `${w.name}`, `Beat every bot in ${w.name}`, 1, () => (worldDone(i) ? 1 : 0))),
  A('o1', '📖', 'Theory begins', 'Start learning an opening', 1, (f) => f.opStarted),
  A('o5', '📚', 'Repertoire', 'Start 5 openings', 5, (f) => f.opStarted),
  A('om1', '🎓', 'Opening master', 'Know 80% of an opening', 1, (f) => f.opMastered),
  A('om5', '🎓', 'Walking book', 'Know 80% of 5 openings', 5, (f) => f.opMastered),
  A('ok200', '🗝', 'Deep theory', 'Know 200 opening positions', 200, (f) => f.opKnown),
  A('wk5', '⚡', 'Workout fan', 'Finish 5 opening workouts', 5, (f) => f.workouts),
  A('t1', '🎯', 'Measured', 'Take the placement test', 1, (f) => f.tests),
  A('rush15', '⏱', 'Speed demon', 'Score 15+ in a puzzle rush', 15, (f) => f.rushBest),
  A('goal10', '✅', 'Goal getter', 'Reach your daily puzzle goal on 10 days', 10, (f) => f.goalDays),
];
export const unlocked = (f) => ACHIEVEMENTS.filter((a) => a.val(f) >= a.goal);

// ---------------------------------------------------------------- XP
export function xpParts(f = facts()) {
  const parts = [
    ['Puzzles solved', f.solved, 10], ['Puzzles half-solved', f.partly, 4], ['Puzzle levels reached', f.bands, 100],
    ['Rating milestones (every 100 above 800)', Math.max(0, Math.floor((f.peak - 800) / 100)), 150],
    ['Days trained', f.activeDays, 20], ['Daily goals reached', f.goalDays, 50],
    ['Games finished', f.games.length, 20], ['Games won', f.wins, 20],
    ['Bots beaten', f.beaten, 0, BOTS.filter(isBeaten).reduce((a, b) => a + 100 + Math.round(b.elo / 10), 0)],
    ['Worlds cleared', f.worlds, 400],
    ['Openings started', f.opStarted, 50], ['Opening positions known', f.opKnown, 5], ['Openings mastered', f.opMastered, 250],
    ['Opening sessions', f.opSessions, 10], ['Opening workouts', f.workouts, 30],
    ['Tests taken', f.tests, 100], ['Achievements', unlocked(f).length, 50],
  ];
  return parts.map(([label, n, each, fixed]) => ({ label, n, xp: fixed != null ? fixed : n * each })).filter((p) => p.n > 0);
}
export const xpTotal = (f = facts()) => xpParts(f).reduce((a, p) => a + p.xp, 0);

// level L needs 50·L·(L−1) XP in total: 100, 300, 600, 1000, 1500…
export function levelOf(xp) {
  let L = 1;
  while (50 * (L + 1) * L <= xp) L++;
  const base = 50 * L * (L - 1), next = 50 * (L + 1) * L;
  return { L, xp, into: xp - base, need: next - base, pct: (xp - base) / (next - base), title: titleOf(L) };
}
const TITLES = [[1, 'Pawn'], [5, 'Knight'], [10, 'Bishop'], [15, 'Rook'], [20, 'Queen'], [30, 'King'], [40, 'Grandmaster'], [60, 'Legend']];
export function titleOf(L) { let t = TITLES[0][1]; for (const [l, n] of TITLES) if (L >= l) t = n; return t; }

// ---------------------------------------------------------------- toasts: +XP, level up, achievement
const SEEN = 'chesspuzzles.xpseen';
let toastBox = null;
export function toast(html, cls = '') {
  if (!toastBox) { toastBox = document.createElement('div'); toastBox.id = 'toasts'; document.body.append(toastBox); }
  const t = document.createElement('div');
  t.className = 'toast ' + cls; t.innerHTML = html;
  toastBox.append(t);
  setTimeout(() => t.classList.add('out'), cls.includes('big') ? 3600 : 2200);
  setTimeout(() => t.remove(), cls.includes('big') ? 4200 : 2800);
}
function celebrate(html) {
  const c = document.createElement('div');
  c.className = 'celebrate';
  c.innerHTML = `<div class="cel-card">${html}<button type="button" class="btn primary block">Nice!</button></div>${'<i></i>'.repeat(24)}`;
  c.querySelectorAll('i').forEach((i, k) => { i.style.setProperty('--x', `${(k * 37) % 100}%`); i.style.setProperty('--d', `${(k % 7) * 0.12}s`); i.style.setProperty('--h', `${(k * 47) % 360}`); });
  document.body.append(c);
  const close = () => c.remove();
  c.querySelector('button').onclick = close;
  c.addEventListener('click', (e) => { if (e.target === c) close(); });
}
export function checkXP(SND) {
  const f = facts(), xp = xpTotal(f), lv = levelOf(xp), ach = unlocked(f).map((a) => a.id);
  let seen;
  try { seen = JSON.parse(localStorage.getItem(SEEN) || 'null'); } catch { seen = null; }
  const store = () => { try { localStorage.setItem(SEEN, JSON.stringify({ xp, L: lv.L, ach })); } catch { /* full */ } };
  const de = document.documentElement, busy = de.hasAttribute('data-onboard') || de.dataset.mode === 'match'; // a game on screen: nothing may cover it
  if (!seen) { store(); if (xp > 0 && !busy) celebrate(`<div class="cel-k">Your progress so far</div><div class="cel-big">Level ${lv.L}</div><div class="cel-sub">${lv.title} · ${xp.toLocaleString()} XP</div><p class="small">Everything you do earns XP: puzzles, games, bots, openings. Level up to climb the titles.</p>`); return; }
  if (xp === seen.xp && ach.length === seen.ach.length) return;
  store();
  const gained = xp - seen.xp;
  const fresh = ach.filter((a) => !seen.ach.includes(a)).map((id) => ACHIEVEMENTS.find((a) => a.id === id));
  if (lv.L > seen.L && de.dataset.mode === 'match') toast(`<span class="t-ic">⭐</span><span><b>Level ${lv.L} · ${lv.title}</b></span>`, 'big ach');
  else if (lv.L > seen.L) {
    if (SND && SND.win) SND.win();
    celebrate(`<div class="cel-k">Level up!</div><div class="cel-big">Level ${lv.L}</div><div class="cel-sub">${lv.title}</div>${fresh.length ? `<p class="small">${fresh.map((a) => `${a.ic} ${a.name}`).join(' · ')}</p>` : ''}`);
  } else fresh.forEach((a) => toast(`<span class="t-ic">${a.ic}</span><span><b>Achievement: ${a.name}</b><br><span class="small">${a.desc}</span></span>`, 'big ach'));
  if (gained > 0) toast(`<b>+${gained} XP</b> <span class="small">Lv ${lv.L} · ${Math.round(lv.pct * 100)}%</span>`, 'xp');
}

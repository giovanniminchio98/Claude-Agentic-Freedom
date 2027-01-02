// Local progress: rating, attempts, history, review queue, settings. Everything stays in this browser.
const KEY = 'chesspuzzles.v1';

const DEFAULT = () => ({
  rating: 1100,
  rd: 250, // uncertainty: high at first so the rating moves fast, shrinks with practice
  games: 0,
  history: [],   // {t, id, band, theme, pr, s, ms, mode, r}
  attempts: {},  // id -> {s: last score, n: times, ok: times solved clean, t: last time}
  review: {},    // id -> {due, step, band, theme}
  settings: { sound: true, autoNext: false, coords: true, anim: true, boardTheme: 'green', dailyGoal: 20, boardSide: 'left', engineElo: 0, ui: 'graphite', emoji: false, pieces: 'pics', badges: false, evalBar: false, focus: 'button', focusShape: 'square' },
  tests: [],     // placement test results {t, rating, details}
  rushBest: {},  // mode -> score
  // games vs the coach: a separate rating (puzzle skill and game skill are different things)
  grating: null, // starts from your puzzle rating at the first game
  grd: 250,
  coachGames: [], // {t, elo, color, res, reason, acc, n, moves, r, d}
  // sparring: the bot's level adapts to you; it does not change your ratings
  spar: null,
  // openings trainer: what you know (per colour, per position), sessions, progress per opening
  op: null,
  myPuzzles: {}, // id -> {fen, moves, themes, rating, t, wBest, played, cls, src}
  // the bot ladder: beaten bots (elo -> time), record per bot, games
  ladder: null,
});
const SPAR = () => ({ level: null, games: [], quiz: { n: 0, ok: 0 }, opp: { n: 0, found: 0 }, weak: {}, weakThemes: {} });
const OP = () => ({ k: { w: {}, b: {} }, sessions: [], prog: {}, set: { depth: 'm' } });
export function op() { if (!state.op) state.op = OP(); return state.op; }
export function spar() { if (!state.spar) state.spar = SPAR(); return state.spar; }
const LADDER = () => ({ beaten: {}, rec: {}, games: [] });
export function ladder() { if (!state.ladder) state.ladder = LADDER(); return state.ladder; }

let state;
export function load() {
  try { state = { ...DEFAULT(), ...JSON.parse(localStorage.getItem(KEY) || '{}') }; }
  catch { state = DEFAULT(); }
  state.settings = { ...DEFAULT().settings, ...state.settings };
  if (!Array.isArray(state.coachGames)) state.coachGames = [];
  if (state.spar) state.spar = { ...SPAR(), ...state.spar };
  if (!state.myPuzzles) state.myPuzzles = {};
  return state;
}
let savedEv = 0;
export function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* storage full */ }
  // progress changed: the XP counter (js/xp.js) looks again, once things settle
  clearTimeout(savedEv); savedEv = setTimeout(() => window.dispatchEvent(new Event('cp-saved')), 700);
}
export const get = () => state;
export function reset() { state = DEFAULT(); save(); }
export function exportJSON() { return JSON.stringify(state); }
export function importJSON(txt) { const s = JSON.parse(txt); if (typeof s.rating !== 'number') throw new Error('bad file'); state = { ...DEFAULT(), ...s }; save(); }

// Glicko-style update of rating r (uncertainty rd) after a result s in [0,1] vs an opponent rated `opp`.
function glicko(r, rdIn, opp, s, cap) {
  const q = Math.log(10) / 400;
  const rd = Math.max(rdIn, 50);
  const E = 1 / (1 + Math.pow(10, (opp - r) / 400));
  const d2 = 1 / (q * q * E * (1 - E));
  const newRd = Math.sqrt(1 / (1 / (rd * rd) + 1 / d2));
  const delta = Math.max(-cap, Math.min(cap, q * newRd * newRd * (s - E)));
  return { r: Math.round(Math.max(400, Math.min(3000, r + delta))), rd: Math.max(60, Math.min(350, newRd + 1)), d: Math.round(delta) };
}

// puzzle rating: score s vs a puzzle of rating pr (puzzle RD assumed small)
export function rate(pr, s) {
  const g = glicko(state.rating, state.rd, pr, s, 60);
  state.rating = g.r; state.rd = g.rd; // +1 in glicko keeps rd from freezing
  state.games++;
  return g.d;
}

// game rating: a finished game vs the computer at level `opp` (1 win, 0.5 draw, 0 loss)
export function rateGame(opp, s) {
  if (state.grating == null) state.grating = state.rating;
  const g = glicko(state.grating, state.grd, opp, s, 80);
  state.grating = g.r; state.grd = g.rd;
  return g.d;
}

const DAY = 86400000;
const STEPS = [1, 3, 7, 21]; // days between reviews

export function record({ id, band, theme, themes = '', pr, s, ms, mode, rated = true }) {
  const diff = rated ? rate(pr, s) : 0;
  state.history.push({ t: Date.now(), id, band, theme, pr, s, ms, mode, r: state.rating, d: diff, th: themes });
  if (state.history.length > 6000) state.history.splice(0, state.history.length - 6000);
  const a = state.attempts[id] || { n: 0, ok: 0 };
  a.n++; if (s === 1) a.ok++; a.s = s; a.t = Date.now();
  state.attempts[id] = a;
  // spaced repetition: failed puzzles come back; solved review items move to the next step
  const rv = state.review[id];
  if (s < 1) state.review[id] = { due: Date.now() + DAY, step: 0, band, theme };
  else if (rv) {
    if (Date.now() >= rv.due - DAY / 2) {
      rv.step++;
      if (rv.step >= STEPS.length) delete state.review[id];
      else rv.due = Date.now() + DAY * STEPS[rv.step];
    }
  }
  save();
  return diff;
}

export function dueReviews() {
  const now = Date.now();
  return Object.entries(state.review).filter(([, v]) => v.due <= now).map(([id, v]) => ({ id, ...v }));
}

export function todayCount() {
  const d0 = new Date(); d0.setHours(0, 0, 0, 0);
  return state.history.filter((h) => h.t >= d0.getTime()).length;
}

export function streakDays() {
  const days = new Set(state.history.map((h) => new Date(h.t).toDateString()));
  let n = 0; const d = new Date();
  if (!days.has(d.toDateString())) d.setDate(d.getDate() - 1);
  while (days.has(d.toDateString())) { n++; d.setDate(d.getDate() - 1); }
  return n;
}

// per-theme stats from history (themes field = all puzzle themes)
export function themeStats() {
  const st = {};
  for (const h of state.history) {
    for (const t of (h.th || h.theme || '').split(' ')) {
      if (!t) continue;
      const x = (st[t] = st[t] || { n: 0, ok: 0, ms: 0 });
      x.n++; x.ok += h.s === 1 ? 1 : 0; x.ms += h.ms || 0;
    }
  }
  return st;
}

// Stockfish in a Web Worker (lite single-threaded build: works on any static host and on iPhone, offline too).
// One search at a time: a new request stops the running one first.
let worker = null, ready = null, failed = false;
let current = null; // { resolve, onInfo, lines, multipv }
const queue = [];

function send(cmd) { worker.postMessage(cmd); }

function parseInfo(line) {
  const g = (k) => { const m = line.match(new RegExp(`\\b${k} (\\S+)`)); return m ? m[1] : null; };
  const pvIdx = line.indexOf(' pv ');
  if (pvIdx < 0) return null;
  const sc = line.match(/score (cp|mate) (-?\d+)/);
  if (!sc) return null;
  return {
    multipv: +(g('multipv') || 1), depth: +(g('depth') || 0),
    score: sc[1] === 'cp' ? { cp: +sc[2] } : { mate: +sc[2] },
    pv: line.slice(pvIdx + 4).trim().split(' '),
  };
}

function onLine(line) {
  if (!current) return;
  if (line.startsWith('info') && line.includes(' pv ')) {
    const info = parseInfo(line);
    if (!info) return;
    current.lines[info.multipv - 1] = info;
    if (current.onInfo) current.onInfo(current.lines.filter(Boolean));
  } else if (line.startsWith('bestmove')) {
    const c = current; current = null;
    c.resolve({ bestmove: line.split(' ')[1], lines: c.lines.filter(Boolean) });
    next();
  }
}

export function startEngine() {
  if (ready || failed) return ready;
  try {
    worker = new Worker(new URL('../vendor/stockfish/stockfish-19-lite-single.js', import.meta.url));
  } catch { failed = true; return null; }
  ready = new Promise((resolve, reject) => {
    const t = setTimeout(() => { failed = true; reject(new Error('engine timeout')); }, 20000);
    worker.onmessage = (e) => {
      const line = typeof e.data === 'string' ? e.data : '';
      if (line === 'uciok') { send('setoption name Hash value 16'); send('isready'); }
      else if (line === 'readyok' && t) { clearTimeout(t); worker.onmessage = (ev) => typeof ev.data === 'string' && onLine(ev.data); resolve(true); }
    };
    worker.onerror = () => { failed = true; clearTimeout(t); reject(new Error('engine failed')); };
    send('uci');
  });
  ready.catch(() => {});
  return ready;
}

export const engineAvailable = () => !failed && typeof Worker !== 'undefined' && typeof WebAssembly !== 'undefined';

function next() {
  if (current || !queue.length) return;
  const job = queue.shift();
  current = { resolve: job.resolve, onInfo: job.onInfo, lines: [] };
  send(`setoption name MultiPV value ${job.multipv}`);
  if (job.elo) { send('setoption name UCI_LimitStrength value true'); send(`setoption name UCI_Elo value ${job.elo}`); }
  else send('setoption name UCI_LimitStrength value false');
  send(`position fen ${job.fen}`);
  send(job.depth ? `go depth ${job.depth}${job.movetime ? ` movetime ${job.movetime}` : ''}` : `go movetime ${job.movetime || 1000}`);
}

// analyse(fen, {movetime, depth, multipv, elo, onInfo}) -> {bestmove, lines:[{score:{cp|mate}, pv:[uci], depth}]}
// scores are from the point of view of the side to move.
export async function analyse(fen, opts = {}) {
  try { if (!(await startEngine())) return null; } catch { return null; }
  return new Promise((resolve) => {
    // drop requests that were waiting; stop the running one — only the newest matters
    while (queue.length) queue.shift().resolve(null);
    queue.push({ fen, resolve, multipv: opts.multipv || 1, depth: opts.depth, movetime: opts.movetime, elo: opts.elo, onInfo: opts.onInfo });
    if (current) send('stop'); else next();
  });
}

export function stopEngine() {
  while (queue.length) queue.shift().resolve(null);
  if (current) send('stop');
}

// score text from the solver's point of view ("+1.5", "M3", "-M2")
export function scoreFor(score, sideToMove, solver) {
  const sgn = sideToMove === solver ? 1 : -1;
  if (score.mate != null) { const m = score.mate * sgn; return { txt: (m > 0 ? '' : '-') + 'M' + Math.abs(m), val: m > 0 ? 10000 - m : -10000 - m, mate: m }; }
  const v = score.cp * sgn;
  return { txt: (v > 0 ? '+' : '') + (v / 100).toFixed(1), val: v };
}

export function verdict(sc) {
  if (sc.mate != null) return sc.mate > 0 ? `you have mate in ${sc.mate}` : `your opponent has mate in ${-sc.mate}`;
  const v = sc.val;
  if (v >= 300) return 'you are winning';
  if (v >= 120) return 'you are clearly better';
  if (v >= 40) return 'you are slightly better';
  if (v > -40) return 'the position is about equal';
  if (v > -120) return 'you are slightly worse';
  if (v > -300) return 'you are clearly worse';
  return 'you are losing';
}

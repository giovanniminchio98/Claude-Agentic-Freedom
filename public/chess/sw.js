// Offline support: everything (app + all puzzles) is saved on first visit.
// App files (html/js/css): network first, so a new version shows up on the next open;
//   the saved copy is used when offline or when the network is too slow (3 s).
// Puzzles, pieces, icons: saved copy first (they rarely change), refreshed in the background.
const VERSION = 'cpt-v39';
const BANDS = Array.from({ length: 17 }, (_, i) => 800 + i * 100);
const PIECES = ['w', 'b'].flatMap((c) => ['K', 'Q', 'R', 'B', 'N', 'P'].map((p) => `pieces/${c}${p}.svg`));
const STYLE_FILES = [...['w', 'b'].flatMap((c) => ['K', 'Q', 'R', 'B', 'N', 'P'].map((p) => `pieces/castle/${c}${p}.webp`)), 'pieces/castle/tile-l.webp', 'pieces/castle/tile-d.webp',
  'fonts/unifraktur.woff2', 'fonts/garamond-400.woff2', 'fonts/garamond-600.woff2', 'fonts/garamond-400i.woff2', 'fonts/monoton.woff2', 'fonts/orbitron-700.woff2'];
const OPENINGS = ['italian', 'ruy', 'scotch', 'vienna', 'e5', 'petrov', 'najdorf', 'dragon', 'sveshnikov', 'alapin', 'rossolimo', 'french', 'caro', 'scandi', 'pirc', 'qg', 'qgd', 'slav', 'qga', 'london', 'catalan', 'kid', 'nimzo', 'qid', 'grunfeld', 'dutch', 'english', 'reti'];
const FILES = [
  './', 'index.html', 'match.html', 'css/app.css', 'manifest.webmanifest', 'match.webmanifest', 'icons/match-192.png', 'icons/match-512.png', 'icons/icon.svg', 'icons/brand.svg', 'icons/match.svg',
  'js/app.js', 'js/sound.js', 'js/board.js', 'js/explain.js', 'js/store.js', 'js/themes.js', 'vendor/chess.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'js/engine.js', 'js/coach.js', 'js/sparring.js', 'js/openings.js', 'js/traps.js', 'js/duo.js', 'js/report.js', 'js/focus.js', 'js/fx.js', 'js/ladder.js', 'js/xp.js', 'js/hub.js', 'js/matchpage.js', 'css/match.css', 'data/openings.json',
  'data/op/index.json', ...OPENINGS.map((o) => `data/op/${o}.json`), ...OPENINGS.map((o) => `data/op/puz/${o}.json`),
  'vendor/stockfish/stockfish-19-lite-single.js', 'vendor/stockfish/stockfish-19-lite-single.wasm',
  'data/index.json', ...BANDS.map((b) => `data/b${b}.json`), ...PIECES, ...STYLE_FILES,
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('message', (e) => { if (e.data === 'version' && e.source) e.source.postMessage({ version: VERSION }); });

const isAppFile = (url) => url.pathname.endsWith('/') || /\.(html|js|css|webmanifest)$/.test(url.pathname);

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(caches.open(VERSION).then(async (cache) => {
    const hit = await cache.match(req, { ignoreSearch: true });
    const net = fetch(req, { cache: 'no-cache' }).then((res) => { if (res.ok) cache.put(req, res.clone()); return res; }).catch(() => null);
    if (isAppFile(url)) {
      const timeout = new Promise((r) => setTimeout(() => r(null), 3000));
      const res = await Promise.race([net, hit ? timeout : net]);
      if (res) return res;
      if (hit) return hit;
      return (await net) || (req.mode === 'navigate' ? cache.match('index.html') : Response.error());
    }
    if (hit) { e.waitUntil(net); return hit; }
    return (await net) || Response.error();
  }));
});

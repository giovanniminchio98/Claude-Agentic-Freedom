// Board tools next to the title of every board: ◀ ▶ to look back at earlier moves during a game, ⛶ focus mode.
// Focus mode: on any page with a board (puzzles, games, sparring, two players, openings, traps)
// show only a slim title bar and the biggest board the screen allows.
//   settings.focus      'button' (enter with the ⛶ button) | 'auto' (every board opens in focus)
//   settings.focusShape 'square' (biggest square that fits) | 'fill' (the whole screen, squares stretch)
import * as S from './store.js';

const de = document.documentElement;
let on = false, raf = 0, last = {};
const bar = document.createElement('div');
bar.id = 'focus-bar';
bar.innerHTML = `<span class="turn-dot fb-dot"></span><span class="fb-title"></span><span class="fb-status"></span><span class="fb-clocks"></span>
  <button class="btn fb-x" type="button" aria-label="Exit focus mode" title="Exit focus mode">✕</button>`;
const tools = document.createElement('span');
tools.id = 'board-tools';
tools.innerHTML = `<span class="bt-nav"><button type="button" class="bt" data-k="ArrowLeft" title="Previous move (←)" aria-label="Previous move">◀</button><span class="bt-pos"></span><button type="button" class="bt" data-k="ArrowRight" title="Next move (→)" aria-label="Next move">▶</button><button type="button" class="bt bt-live" data-k="End" title="Back to the game" aria-label="Back to the game">⏭</button></span><button type="button" class="bt bt-focus" title="Focus: just the board, as big as the screen allows" aria-label="Focus mode">⛶</button>`;
const btn = tools.querySelector('.bt-focus');
const press = (key) => { if (typeof document.onkeydown === 'function') document.onkeydown({ key, preventDefault() {}, target: document.body }); schedule(); };
// the page's own buttons (hint, takeback, next puzzle, try again, resign...), copied under the board in focus mode
const acts = document.createElement('div');
acts.id = 'focus-acts';
let actSig = '', actSrc = [];
const ACT_H = 42;
const probe = document.createElement('div'); // reads the safe-area insets (notch, home bar)
probe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;top:0;left:0;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';

const settings = () => S.get().settings;
const schedule = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; update(); }); };
const setText = (el, t) => { if (el.textContent !== t) el.textContent = t; };

export function initFocus() {
  document.body.append(bar, tools, acts, probe);
  btn.onclick = () => { on = true; update(); };
  tools.querySelectorAll('[data-k]').forEach((b) => { b.onclick = () => press(b.dataset.k); });
  bar.querySelector('.fb-x').onclick = () => { on = false; update(); };
  acts.addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); const src = b && actSrc[+b.dataset.i]; if (src && src.isConnected && !src.disabled) src.click(); schedule(); });
  new MutationObserver((list) => { if (list.some((m) => !bar.contains(m.target) && !tools.contains(m.target) && !acts.contains(m.target))) schedule(); })
    .observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['class'] });
  addEventListener('resize', schedule);
  if (window.visualViewport) visualViewport.addEventListener('resize', schedule);
  addEventListener('hashchange', () => { on = settings().focus === 'auto'; schedule(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && on && de.hasAttribute('data-focus')) { on = false; update(); } });
  on = settings().focus === 'auto';
  schedule();
}
export function refreshFocus(changed) { if (changed) on = settings().focus === 'auto'; schedule(); }

function update() {
  const wrap = document.querySelector('#app .board-wrap');
  const active = !!wrap && on;
  if (!!wrap !== de.hasAttribute('data-onboard')) de.toggleAttribute('data-onboard', !!wrap); // a board on screen: no bottom bar
  // the tools: in the focus bar, else next to the title of the board, else floating (two players)
  const goal = document.querySelector('#app .goal-bar');
  const game = document.querySelector('#app .coach-game, #app .duo');
  const home = active ? bar : goal || document.body;
  if (tools.parentElement !== home) { if (home === bar) bar.insertBefore(tools, bar.querySelector('.fb-x')); else home.append(tools); }
  tools.classList.toggle('floating', home === document.body);
  tools.hidden = !wrap;
  btn.hidden = active;
  const nav = tools.querySelector('.bt-nav');
  nav.hidden = !game;
  const pk = game && game.closest('[data-peek]') || document.querySelector('#app [data-peek]');
  setText(tools.querySelector('.bt-pos'), pk ? pk.dataset.peek : '');
  tools.querySelector('.bt-live').classList.toggle('off', !pk); // keeps its place, so ◀ ▶ never move
  tools.classList.toggle('peeking', !!pk);
  if (active !== de.hasAttribute('data-focus')) de.toggleAttribute('data-focus', active);
  if (!active) return;
  const shape = settings().focusShape === 'fill' ? 'fill' : 'square';
  if (de.dataset.focusShape !== shape) de.dataset.focusShape = shape;

  // title: the board's own heading (goal, who plays, threat...), the turn dot, the status and any clocks
  const gt = document.querySelector('#app .goal-text');
  const duo = document.querySelector('#app .duo');
  let title = gt ? gt.textContent.trim() : '';
  if (!title && duo) { const t = duo.querySelector('.pstrip.turn .ps-name'); title = t ? `${t.textContent.trim()} to move` : 'Two players'; }
  setText(bar.querySelector('.fb-title'), title);
  const dotSrc = document.querySelector('#app .goal-bar:not(.duo-tools) .turn-dot');
  const dot = bar.querySelector('.fb-dot');
  const dc = 'turn-dot fb-dot' + (dotSrc ? [...dotSrc.classList].filter((c) => c === 'w' || c === 'b').map((c) => ' ' + c).join('') : '');
  if (dot.className !== dc) dot.className = dc;
  dot.hidden = !dotSrc;
  const ss = document.querySelector('#app .side-status');
  const msg = duo && duo.querySelector('.pstrip.turn .ps-msg');
  const st = bar.querySelector('.fb-status');
  const stText = ss ? ss.innerText.replace(/\s+/g, ' ').trim() : msg ? msg.textContent.replace(/\s+/g, ' ').trim() : '';
  const words = stText.replace(/^[^A-Za-z0-9]+/, '').toLowerCase();
  setText(st, stText); st.hidden = !stText || (words && title.toLowerCase().includes(words)); // not twice
  const sc = 'fb-status' + (ss ? ['good', 'bad', 'hint'].filter((c) => ss.classList.contains(c)).map((c) => ' ' + c).join('') : '');
  if (st.className !== sc) st.className = sc;
  const clocks = [...document.querySelectorAll('#app .sclk, #app .ps-clock')].filter((c) => c.offsetParent && c.textContent.trim());
  const ch = clocks.map((c) => `<span class="${c.classList.contains('run') ? 'run' : ''}${c.classList.contains('low') ? ' low' : ''}">${c.textContent.trim()}</span>`).join('');
  const ce = bar.querySelector('.fb-clocks');
  if (ce.innerHTML !== ch) ce.innerHTML = ch;

  // the buttons: the side buttons of the page; for two players the buttons of the player to move and the shared ones
  const sb0 = document.querySelector('#app .side-btns');
  let src = sb0 ? [...sb0.querySelectorAll('button, a.btn')]
    : duo ? [...duo.querySelectorAll('.pstrip.turn [data-a], [data-a="gtake"], [data-a="gkeep"], [data-a="undo"], [data-a="draw"], [data-a="pause"], [data-a="resume"]')] : [];
  src = src.filter((b) => b.dataset.a !== 'why' && !b.classList.contains('only-stacked') && getComputedStyle(b).display !== 'none');
  const sig = src.map((b) => b.outerHTML).join('');
  if (sig !== actSig) {
    actSig = sig; actSrc = src;
    acts.innerHTML = src.map((b, i) => `<button type="button" class="${b.className.replace(/\b(block|ps-b|small-btn)\b/g, '')}" data-i="${i}" ${b.disabled ? 'disabled' : ''}>${b.innerHTML}</button>`).join('');
  } else actSrc = src;
  const hasActs = !!(sb0 || duo);

  // board size: the biggest square (or the whole area) between the bar and the bottom edge, leaving room for the buttons
  // (below the board when the screen is tall, in a column beside it when it is wide)
  const vw = document.documentElement.clientWidth, vh = window.visualViewport ? visualViewport.height : innerHeight;
  const cs = getComputedStyle(probe), sb = parseFloat(cs.paddingBottom) || 0, sl = parseFloat(cs.paddingLeft) || 0, sr = parseFloat(cs.paddingRight) || 0;
  const pad = 6, top = bar.offsetHeight + pad;
  const side = hasActs && vw > vh * 1.15;
  acts.classList.toggle('col', side); acts.hidden = !hasActs;
  const colW = side ? Math.min(190, Math.max(130, Math.round(vw * 0.2))) : 0;
  let W = vw - 2 * pad - sl - sr - (side ? colW + pad : 0), H = vh - top - pad - sb;
  let ah = 0;
  if (hasActs && !side) { ah = ACT_H + pad; H -= ah; } // one row of fixed height: the board never changes size when buttons come and go
  let fw, fh, fx, fy;
  if (shape === 'fill') { fw = W; fh = H; fx = pad + sl; fy = top; }
  else { fw = fh = Math.floor(Math.min(W, H)); fx = Math.round(pad + sl + (W - fw) / 2); fy = Math.round(top + (H - fh) / 2); }
  if (side) Object.assign(acts.style, { width: colW + 'px', left: (fx + fw + pad) + 'px', top: fy + 'px', height: fh + 'px' });
  else if (hasActs) Object.assign(acts.style, { width: fw + 'px', left: fx + 'px', top: (fy + fh + pad) + 'px', height: '' });
  const v = { '--fw': fw + 'px', '--fh': fh + 'px', '--fx': fx + 'px', '--fy': fy + 'px' };
  for (const [k, x] of Object.entries(v)) if (last[k] !== x) { de.style.setProperty(k, x); last[k] = x; }
}

// Minimal, dependency-free chess board: tap-to-move and drag-and-drop, highlights, arrows, promotion.
const FILES = 'abcdefgh';

export class Board {
  constructor(root, { onMove } = {}) {
    this.root = root;
    this.onMove = onMove || (() => {});
    this.orientation = 'w';
    this.pieces = {}; // sq -> 'wN'
    this.movable = { color: null, dests: new Map() };
    this.selected = null;
    this.lastMove = null;
    this.check = null;
    this.marks = {}; // sq -> class
    this.arrows = [];
    this.showCoords = true;
    this.animMs = 220;
    this.rotColor = null; // pieces of this colour are drawn upside down (two players facing each other)

    root.classList.add('cb');
    root.innerHTML = `
      <div class="cb-squares"></div>
      <div class="cb-pieces"></div>
      <svg class="cb-arrows" viewBox="0 0 8 8" preserveAspectRatio="none">
        <defs>
          <marker id="ah-g" markerWidth="4" markerHeight="4" refX="2.05" refY="2" orient="auto"><path d="M0,0 V4 L3,2 Z" fill="#15781B"/></marker>
          <marker id="ah-r" markerWidth="4" markerHeight="4" refX="2.05" refY="2" orient="auto"><path d="M0,0 V4 L3,2 Z" fill="#c23030"/></marker>
          <marker id="ah-b" markerWidth="4" markerHeight="4" refX="2.05" refY="2" orient="auto"><path d="M0,0 V4 L3,2 Z" fill="#1f5fbf"/></marker>
          <marker id="ah-y" markerWidth="4" markerHeight="4" refX="2.05" refY="2" orient="auto"><path d="M0,0 V4 L3,2 Z" fill="#d18a00"/></marker>
        </defs><g></g></svg>
      <div class="cb-badges"></div>
      <div class="cb-promo hidden"></div>`;
    this.sqEl = root.querySelector('.cb-squares');
    this.pcEl = root.querySelector('.cb-pieces');
    this.arEl = root.querySelector('.cb-arrows g');
    this.promoEl = root.querySelector('.cb-promo');
    this.bdEl = root.querySelector('.cb-badges');
    this.badges = []; // [{sq, html}] move-quality badges in the corner of a square
    this.buildSquares();
    this.bindPointer();
  }

  // ---- geometry ----
  colRow(sq) {
    const f = FILES.indexOf(sq[0]), r = +sq[1] - 1;
    return this.orientation === 'w' ? [f, 7 - r] : [7 - f, r];
  }
  sqAt(col, row) {
    if (col < 0 || col > 7 || row < 0 || row > 7) return null;
    return this.orientation === 'w' ? FILES[col] + (8 - row) : FILES[7 - col] + (row + 1);
  }
  sqFromPoint(x, y) {
    const r = this.root.getBoundingClientRect();
    return this.sqAt(Math.floor(((x - r.left) / r.width) * 8), Math.floor(((y - r.top) / r.height) * 8));
  }

  buildSquares() {
    let h = '';
    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 8; col++) {
        const sq = this.sqAt(col, row);
        const light = (col + row) % 2 === 0;
        let c = '';
        if (this.showCoords && col === 0) c += `<span class="co co-r">${sq[1]}</span>`;
        if (this.showCoords && row === 7) c += `<span class="co co-f">${sq[0]}</span>`;
        h += `<div class="sq ${light ? 'l' : 'd'}" data-sq="${sq}">${c}</div>`;
      }
    }
    this.sqEl.innerHTML = h;
    this.sqDivs = {};
    this.sqEl.querySelectorAll('.sq').forEach((d) => (this.sqDivs[d.dataset.sq] = d));
  }

  setOrientation(color) {
    if (color === this.orientation) return;
    this.orientation = color;
    this.buildSquares();
    this.render();
  }

  setCoords(on) { this.showCoords = on; this.buildSquares(); this.renderMarks(); }

  // pieces: chess.js board() array
  setPosition(boardArr, { lastMove = null, check = null, animate = null } = {}) {
    const prev = this.pieces;
    const p = {};
    for (const row of boardArr) for (const c of row) if (c) p[c.square] = c.color + c.type.toUpperCase();
    this.pieces = p;
    this.badges = [];
    this.lastMove = lastMove;
    this.check = check;
    this.selected = null;
    this.render(animate);
    if (animate && Board.fx) try { Board.fx(this, prev, p, animate, check); } catch (e) { /* effects never break the board */ }
  }

  setMovable(color, dests) { this.movable = { color, dests: dests || new Map() }; this.selected = null; this.renderMarks(); }

  setMarks(marks) { this.marks = marks || {}; this.renderMarks(); }

  setArrows(arrows) {
    this.arrows = arrows || [];
    const c = (sq) => { const [x, y] = this.colRow(sq); return [x + 0.5, y + 0.5]; };
    this.arEl.innerHTML = this.arrows.map((a) => {
      const [x1, y1] = c(a.from), [x2, y2] = c(a.to);
      const len = Math.hypot(x2 - x1, y2 - y1), k = (len - 0.32) / len;
      const col = a.color || 'g';
      const stroke = { g: '#15781B', r: '#c23030', b: '#1f5fbf', y: '#d18a00' }[col];
      return `<line x1="${x1}" y1="${y1}" x2="${x1 + (x2 - x1) * k}" y2="${y1 + (y2 - y1) * k}" stroke="${stroke}" stroke-width="0.16" stroke-linecap="round" opacity="0.8" marker-end="url(#ah-${col})"/>`;
    }).join('');
  }

  render(animate) {
    let h = '';
    for (const [sq, pc] of Object.entries(this.pieces)) {
      const [x, y] = this.colRow(sq);
      h += `<div class="pc ${pc}${pc[0] === this.rotColor ? ' rot' : ''}" data-sq="${sq}" style="left:${x * 12.5}%;top:${y * 12.5}%"></div>`;
    }
    this.pcEl.innerHTML = h;
    if (animate && this.animMs > 0) {
      const el = this.pcEl.querySelector(`[data-sq="${animate.to}"]`);
      if (el) {
        const [fx, fy] = this.colRow(animate.from), [tx, ty] = this.colRow(animate.to);
        el.style.transition = 'none';
        const k = el.classList.contains('rot') ? -1 : 1; // upside-down pieces: their transform is rotated too
        el.style.transform = `translate(${(fx - tx) * 100 * k}%, ${(fy - ty) * 100 * k}%)`;
        el.getBoundingClientRect();
        el.style.transition = `transform ${this.animMs}ms ease`;
        el.style.transform = '';
      }
    }
    this.renderMarks();
    this.setArrows(this.arrows);
    this.renderBadges();
  }

  setBadges(list) { this.badges = list || []; this.renderBadges(); }
  renderBadges() {
    this.bdEl.innerHTML = this.badges.map((b) => { const [x, y] = this.colRow(b.sq); return `<div class="cb-badge" style="left:${x * 12.5}%;top:${y * 12.5}%">${b.html}</div>`; }).join('');
  }

  renderMarks() {
    for (const [sq, d] of Object.entries(this.sqDivs)) {
      d.className = d.className.split(' ').slice(0, 2).join(' ');
      if (this.lastMove && (sq === this.lastMove[0] || sq === this.lastMove[1])) d.classList.add('last');
      if (sq === this.check) d.classList.add('check');
      if (sq === this.selected) d.classList.add('sel');
      if (this.marks[sq]) d.classList.add(...this.marks[sq].split(' '));
    }
    if (this.selected) {
      for (const to of this.movable.dests.get(this.selected) || []) {
        this.sqDivs[to].classList.add(this.pieces[to] ? 'dest-cap' : 'dest');
      }
    }
  }

  // ---- interaction ----
  canPick(sq) {
    const pc = this.pieces[sq];
    return pc && this.movable.color && pc[0] === this.movable.color && this.movable.dests.has(sq);
  }

  bindPointer() {
    let drag = null;
    const root = this.root;
    root.addEventListener('contextmenu', (e) => e.preventDefault());
    root.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || !this.promoEl.classList.contains('hidden')) return;
      const sq = this.sqFromPoint(e.clientX, e.clientY);
      if (!sq) return;
      if (this.selected && sq !== this.selected && (this.movable.dests.get(this.selected) || []).includes(sq)) {
        this.tryMove(this.selected, sq);
        return;
      }
      if (this.canPick(sq)) {
        const wasSelected = this.selected === sq;
        this.selected = sq;
        this.renderMarks();
        const el = this.pcEl.querySelector(`[data-sq="${sq}"]`);
        drag = { sq, el, x: e.clientX, y: e.clientY, moved: false, wasSelected };
        root.setPointerCapture(e.pointerId);
        e.preventDefault();
      } else {
        this.selected = null;
        this.renderMarks();
      }
    });
    root.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < 5) return;
      drag.moved = true;
      if (drag.el) {
        drag.el.classList.add('dragging');
        drag.el.style.transition = 'none';
        const k = drag.el.classList.contains('rot') ? -1 : 1;
        drag.el.style.transform = `translate(${dx * k}px, ${dy * k}px) scale(1.12)`;
      }
      const over = this.sqFromPoint(e.clientX, e.clientY);
      this.sqEl.querySelectorAll('.hover').forEach((d) => d.classList.remove('hover'));
      if (over && this.sqDivs[over]) this.sqDivs[over].classList.add('hover');
    });
    const end = (e) => {
      if (!drag) return;
      const d = drag; drag = null;
      this.sqEl.querySelectorAll('.hover').forEach((x) => x.classList.remove('hover'));
      if (d.el) { d.el.classList.remove('dragging'); d.el.style.transform = ''; }
      if (!d.moved) {
        if (d.wasSelected) { this.selected = null; this.renderMarks(); }
        return;
      }
      const to = this.sqFromPoint(e.clientX, e.clientY);
      if (to && to !== d.sq && (this.movable.dests.get(d.sq) || []).includes(to)) {
        this.tryMove(d.sq, to, true);
      } else {
        this.selected = null;
        this.renderMarks();
      }
    };
    root.addEventListener('pointerup', end);
    root.addEventListener('pointercancel', end);
  }

  tryMove(from, to, dragged = false) {
    const pc = this.pieces[from];
    const isPromo = pc && pc[1] === 'P' && (to[1] === '8' || to[1] === '1');
    if (isPromo) {
      this.askPromotion(from, to, pc[0]);
      return;
    }
    this.selected = null;
    this.onMove(from, to, undefined, dragged);
  }

  askPromotion(from, to, color) {
    const [x] = this.colRow(to);
    const top = this.colRow(to)[1] === 0;
    this.promoEl.innerHTML = ['Q', 'N', 'R', 'B'].map((p, i) =>
      `<div class="pc ${color}${p} promo-opt${color === this.rotColor ? ' rot' : ''}" data-p="${p.toLowerCase()}" style="left:${x * 12.5}%;top:${(top ? i : 7 - i) * 12.5}%"></div>`).join('');
    this.promoEl.classList.remove('hidden');
    const handler = (e) => {
      e.stopPropagation();
      const opt = e.target.closest('.promo-opt');
      this.promoEl.classList.add('hidden');
      this.promoEl.removeEventListener('pointerdown', handler);
      this.selected = null;
      if (opt) this.onMove(from, to, opt.dataset.p, false);
      else this.renderMarks();
    };
    this.promoEl.addEventListener('pointerdown', handler);
  }
}

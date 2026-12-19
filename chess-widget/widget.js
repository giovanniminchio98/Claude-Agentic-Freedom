const FULL = { maxWidth: "infinity", maxHeight: "infinity" };
const system = ({ ground = { light: "#FFFFFF", dark: "#1F1F1F" }, well = { light: "#F4F4F4", dark: "#2C2C2C" }, ink = { light: "#1A1A1A", dark: "#EFEFEF" }, gray = { light: "#1A1A1AB3", dark: "#EFEFEFB3" }, accent = ink, muted = { light: "#1A1A1A9E", dark: "#EFEFEF8C" } } = {}) => {
  const t = (s, font, weight, o = {}) => Text(String(s), { font, weight, color: ink, lineLimit: 1, ...o }), pill = (label, color, { icon, font = 15, ...o }) => HStack({ spacing: 6, clip: "capsule", ...o }, icon ? Icon(icon, { font: 17, weight: "semibold", color }) : null, t(label, font, "semibold", { color, padding: { trailing: icon ? 4 : 0 } }));
  return { ground, well, ink, gray, accent, muted, t, second: (s, font = 15, o = {}) => t(s, font, "regular", { color: gray, ...o }),
    main: (label, action, args, o) => Button({ action, args, hidden: o?.hidden }, pill(label, ground, { height: 40, padding: { horizontal: 16 }, background: ink, ...o, hidden: undefined })),
    quiet: (label, action, args, o) => Button({ action, args, hidden: o?.hidden }, pill(label, ink, { height: 32, padding: { horizontal: 12 }, border: { color: { color: ink, opacity: 0.2 }, width: 1 }, ...o, hidden: undefined })),
    round: (icon, label, action, args, o) => Button({ action, args, hidden: o?.hidden }, Icon(icon, { label, font: 17, color: gray, width: 32, height: 32, ...o, hidden: undefined })),
    tile: (name, o = {}) => Icon(name, { font: 20, color: accent, width: 36, height: 36, background: well, cornerRadius: 12, ...o }),
    hero: (label, value, font = 34, o = {}) => VStack({ align: "leading", spacing: 2 }, t(label, 15, "regular", { color: gray }), t(value, font, "bold", { contentTransition: "numericText", accentable: true, ...o })),
    pair: (title, line, font = 15, o = {}) => VStack({ align: "leading", spacing: font > 13 ? 6 : 4, maxWidth: "infinity", frameAlign: "leading" }, t(title, font, "semibold", o), line ? t(line, font, "regular", { color: gray, ...o }) : null),
    chip: (value, font = 15, o = {}) => t(value, font, "bold", { color: ground, background: accent, cornerRadius: 10, height: 36, padding: { horizontal: 8 }, ...o }),
    box: (o, ...kids) => VStack({ align: "leading", spacing: 6, padding: 12, background: well, cornerRadius: 16, ...o }, kids),
    root: { containerBackground: { linear: [ground, ground] }, tint: accent, color: ink, lineGap: 3, padding: 4, ...FULL } }; };
const P = (light, dark) => ({ light, dark }), LEFT = { maxWidth: "infinity", frameAlign: "leading" };
const S = system({ ground: P("#2B2723", "#1C1A17"), well: P("#3A352F", "#2B2824"), ink: "#F6EFE4", gray: "#F6EFE4B8", accent: "#F2B04E", muted: "#F6EFE49E" });
const { t, second, main, quiet, round } = S;

// The board: classic wood squares, the same in both modes. Pieces in dark ink: white ones as outlines, black ones solid.
const LIGHT_SQ = "#F0D9B5", DARK_SQ = "#B58863", LAST_L = "#F4DD7A", LAST_D = "#D6B84E", SEL = "#A8C66C", PIECE_INK = "#1B1510";
// Each piece as 1 flat silhouette in a 0...1 box. White: a cream fill with a dark outline. Black: solid ink.
const M = (x, y) => ["M", x, y], L = (x, y) => ["L", x, y], Z = ["Z"];
const dot = (x, y, r) => [M(x + r, y), ["A", x, y, r, 0, 360], Z];
const poly = pts => [M(pts[0], pts[1]), ...Array.from({ length: pts.length / 2 - 1 }, (_, i) => L(pts[2 * i + 2], pts[2 * i + 3])), Z];
const SHAPES = {
  p: [...poly([.24, .88, .76, .88, .72, .78, .61, .72, .58, .5, .42, .5, .39, .72, .28, .78]), ...dot(.5, .38, .15)],
  r: poly([.22, .88, .78, .88, .76, .78, .67, .74, .65, .38, .74, .32, .74, .14, .64, .14, .64, .22, .56, .22, .56, .14, .44, .14, .44, .22, .36, .22, .36, .14, .26, .14, .26, .32, .35, .38, .33, .74, .24, .78]),
  b: [M(.22, .88), L(.78, .88), L(.74, .79), L(.62, .75), L(.6, .62), ["Q", .74, .48, .6, .3], L(.5, .2), L(.4, .3), ["Q", .26, .48, .4, .62], L(.38, .75), L(.26, .79), Z, ...dot(.5, .13, .065)],
  n: [M(.26, .88), L(.8, .88), L(.78, .74), ["Q", .8, .38, .58, .2], L(.53, .1), L(.47, .19), ["Q", .32, .24, .2, .46], L(.19, .54), L(.3, .6), L(.42, .52), L(.48, .54), ["Q", .36, .66, .3, .76], Z],
  k: [...poly([.2, .88, .8, .88, .76, .78, .66, .74, .73, .46, .54, .4, .54, .3, .63, .3, .63, .22, .54, .22, .54, .1, .46, .1, .46, .22, .37, .22, .37, .3, .46, .3, .46, .4, .27, .46, .34, .74, .24, .78])],
  q: [...poly([.2, .88, .8, .88, .76, .78, .68, .74, .82, .28, .64, .5, .58, .2, .5, .48, .42, .2, .36, .5, .18, .28, .32, .74, .24, .78]), ...dot(.18, .25, .05), ...dot(.42, .17, .05), ...dot(.58, .17, .05), ...dot(.82, .25, .05)],
};
const pieceArt = (piece, cell) => { const white = piece === piece.toUpperCase(), d = SHAPES[piece.toLowerCase()];
  return white ? ZStack({ width: cell, height: cell }, Path({ d, fill: "#FFFBF2", width: cell, height: cell }), Path({ d, stroke: PIECE_INK, lineWidth: Math.max(1, cell / 22), width: cell, height: cell }))
    : Path({ d, fill: PIECE_INK, width: cell, height: cell }); };
const NAMES = { k: "king", q: "queen", r: "rook", b: "bishop", n: "knight", p: "pawn" };
const FILES = "abcdefgh";

// 5 sample puzzles, each checked with a chess engine: 1 solution only. m: White's move, reply: Black's forced answer, opts: the other choices shown with it.
const PUZZLES = [
  { fen: "6k1/p4ppp/1n6/8/8/8/Pq3PPP/2BR2K1", n: 1, line: [{ m: "d1d8", san: "Rd8", opts: [["d1d7", "Rd7"], ["c1h6", "Bh6"]], at: 2 }] },
  { fen: "r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR", n: 1, line: [{ m: "h5f7", san: "Qxf7", opts: [["c4f7", "Bxf7"], ["h5e5", "Qxe5"]], at: 1 }] },
  { fen: "4r1rk/6pp/8/6N1/8/8/5PPP/3Q2K1", n: 1, line: [{ m: "g5f7", san: "Nf7", opts: [["d1d8", "Qd8"], ["g5h7", "Nxh7"]], at: 0 }] },
  { fen: "5r1k/6pp/7N/3Q4/8/8/5PPP/6K1", n: 2, line: [{ m: "d5g8", san: "Qg8", reply: "f8g8", rsan: "Rxg8", opts: [["h6f7", "Nf7"], ["d5d8", "Qd8"]], at: 1 }, { m: "h6f7", san: "Nf7", opts: [["h6g8", "Nxg8"], ["h6f5", "Nf5"]], at: 2 }] },
  { fen: "5rk1/5ppp/8/qB6/1Q6/8/5PPP/4R1K1", n: 2, line: [{ m: "b4f8", san: "Qxf8", reply: "g8f8", rsan: "Kxf8", opts: [["e1e8", "Re8"], ["b4e7", "Qe7"]], at: 0 }, { m: "e1e8", san: "Re8", opts: [["e1e7", "Re7"], ["b5d7", "Bd7"]], at: 1 }] },
];

const parse = fen => { const b = {}; fen.split("/").forEach((row, r) => { let f = 0; for (const ch of row) { if (/\d/.test(ch)) f += +ch; else { b[FILES[f] + (8 - r)] = ch; f++; } } }); return b; };
const play = (b, uci) => { const n = { ...b }; n[uci.slice(2, 4)] = n[uci.slice(0, 2)]; delete n[uci.slice(0, 2)]; return n; };
const puzzleOf = s => PUZZLES[s.order[Math.min(s.at, 4)]];
const movesOf = s => { const p = puzzleOf(s), out = []; p.line.forEach((L, k) => { if (k < s.step || s.solved) { out.push(L.m); if (L.reply) out.push(L.reply); } }); return out; };
const boardOf = s => movesOf(s).reduce(play, parse(puzzleOf(s).fen));
const choicesOf = s => { const L = puzzleOf(s).line[s.step], list = L.opts.map(([m, san]) => ({ m, san })); list.splice(L.at, 0, { m: L.m, san: L.san }); return list; };
const cleanCount = s => s.res.filter(r => r === "clean").length;
const shuffle = seed => { let x = seed % 2147483647 || 7; const a = [0, 1, 2, 3, 4]; for (let i = 4; i > 0; i--) { x = (x * 16807) % 2147483647; const j = x % (i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };

function attempt(ctx, uci) {
  const s = ctx.state, L = puzzleOf(s).line[s.step];
  s.sel = {};
  if (uci === L.m) {
    s.wrong = []; s.said = "";
    if (s.step < puzzleOf(s).line.length - 1) s.step++;
    else { s.solved = true; s.res[s.at] = s.miss || s.hint ? "solved" : "clean"; }
  } else { s.wrong.push(uci); s.miss++; s.said = "wrong"; }
}
const fresh = s => { s.step = 0; s.solved = false; s.wrong = []; s.miss = 0; s.hint = false; s.sel = {}; s.said = ""; };

widget = {
  layout: 2,
  initialState: { order: [2, 0, 3, 1, 4], at: 0, step: 0, solved: false, wrong: [], miss: 0, hint: false, sel: {}, said: "", res: [] },
  leftOut: { small: ["tap", "hint"], medium: ["tap", "hint"], large: ["pick"], extraLarge: ["pick"] },
  actions: {
    pick(ctx, args) { const s = ctx.state; if (s.solved || !args?.m) return; attempt(ctx, args.m); },
    tap(ctx, args) {
      const s = ctx.state, sq = args?.sq; if (s.solved || !sq) return;
      const piece = boardOf(s)[sq], f = ctx.family;
      if (piece && piece === piece.toUpperCase()) { s.sel = { [f]: s.sel[f] === sq ? null : sq }; s.said = ""; return; }
      if (s.sel[f]) attempt(ctx, s.sel[f] + sq);
    },
    hint(ctx) { const s = ctx.state; if (s.solved) return; s.hint = true; s.said = ""; s.sel = { [ctx.family]: puzzleOf(s).line[s.step].m.slice(0, 2) }; },
    next(ctx) { const s = ctx.state; if (!s.solved || s.at >= 4) return; s.at++; fresh(s); },
    newSet(ctx) { const s = ctx.state; s.order = shuffle(Math.floor(ctx.now / 1000)); s.at = 0; s.res = []; fresh(s); },
  },
  render(ctx) {
    const s = ctx.state, f = ctx.family, p = puzzleOf(s), b = boardOf(s), moves = movesOf(s), last = moves[moves.length - 1] || "";
    const over = s.solved && s.at >= 4, num = (s.at + 1) + " of 5", goal = "Mate in " + (p.n - s.step), sel = s.sel[f];
    const reply = s.step > 0 ? "Black played " + p.line[s.step - 1].rsan : "";
    const odd = sq => (FILES.indexOf(sq[0]) + +sq[1]) % 2 === 1;   // a1 (0 + 1) is a dark square
    const square = (sq, cell, taps) => {
      const piece = b[sq], picked = sel === sq, moved = last.includes(sq);
      const face = ZStack({ width: cell, height: cell, background: picked ? SEL : moved ? (odd(sq) ? LAST_D : LAST_L) : odd(sq) ? DARK_SQ : LIGHT_SQ, border: picked ? { color: "#2F5A14", width: 2 } : moved ? { color: "#8A6418", width: 2 } : undefined },
        piece ? pieceArt(piece, cell) : null);
      const name = sq + (piece ? ", " + (piece === piece.toUpperCase() ? "white " : "black ") + NAMES[piece.toLowerCase()] : ", empty") + (picked ? ", selected" : moved ? ", last move" : "");
      return taps ? Button({ action: "tap", args: { sq }, style: "plain", label: name }, face) : face;
    };
    const rows = (size, taps) => VStack({ spacing: 0, width: size, height: size, cornerRadius: 4 },
      [8, 7, 6, 5, 4, 3, 2, 1].map(r => HStack({ spacing: 0 }, [...FILES].map(fl => square(fl + r, size / 8, taps)))));
    const board = (size, taps, o = {}) => taps ? VStack(o, rows(size, true)) : ZStack(o, rows(size, false), Rectangle({ fill: "clear", label: "Chess board, " + (s.solved ? "checkmate" : "white to move, " + goal.toLowerCase()) }));
    const short = san => san.replace("x", "");
    const goOn = (w, h) => over ? main("New set", "newSet", undefined, { width: w, height: h, icon: "arrow-counter-clockwise" }) : main("Next", "next", undefined, { width: w, height: h, icon: "arrow-right" });
    const markOf = (i, font = 20) => s.res[i] === "clean" ? Icon("check-circle", { font, style: "fill", color: S.accent, label: "Puzzle " + (i + 1) + ", solved first try" })
      : s.res[i] === "solved" ? Icon("check-circle", { font, color: S.gray, label: "Puzzle " + (i + 1) + ", solved" })
      : i === s.at ? Icon("circle", { font, weight: "bold", color: S.ink, label: "Puzzle " + (i + 1) + ", now" })
      : Icon("circle", { font, color: S.muted, label: "Puzzle " + (i + 1) + ", to come" });
    const bars = () => ZStack({ label: s.res.filter(Boolean).length + " of 5 puzzles solved", maxWidth: "infinity" }, HStack({ spacing: 6, maxWidth: "infinity" }, [0, 1, 2, 3, 4].map(i =>
      Capsule({ fill: s.res[i] === "clean" ? S.accent : s.res[i] ? S.gray : S.ink, opacity: s.res[i] || i === s.at ? 1 : 0.2, height: 14, maxWidth: "infinity" }))));
    const restart = round("arrow-counter-clockwise", "New set", "newSet", undefined, { hidden: over });
    const root = { ...S.root, design: "rounded" };

    if (f === "small") {
      const bs = 88, colH = 122 + 4;
      const say = over ? "Score " + cleanCount(s) + "/5" : s.solved ? "Solved" : s.said === "wrong" ? "Try again" : goal;
      return HStack({ ...root, spacing: 6, align: "top" },
        VStack({ align: "leading", spacing: 8, width: bs, frameAlign: "topLeading" }, board(bs, false, { margin: { top: -4, leading: -4 } }),
          t(say, 15, "bold", { color: s.solved ? S.accent : S.ink, width: bs, frameAlign: "leading", contentTransition: "numericText" })),
        VStack({ spacing: 6, width: 32, height: colH, margin: { trailing: -4, vertical: -4 } }, s.solved
          ? Button({ action: over ? "newSet" : "next" }, Icon(over ? "arrow-counter-clockwise" : "arrow-right", { label: over ? "New set" : "Next puzzle", font: 17, weight: "bold", color: S.ground, width: 32, height: colH, background: S.ink, cornerRadius: 16 }))
          : choicesOf(s).map(c => quiet(short(c.san), "pick", { m: c.m }, { font: 13, width: 32, height: (colH - 12) / 3, padding: { horizontal: 0 }, hidden: s.wrong.includes(c.m) }))));
    }
    if (f === "medium") {
      const bs = 126, w = ctx.width - 40 - (bs - 4) - 16 + 4;
      const status = over ? "Set done" : s.solved ? "Checkmate!" : s.said === "wrong" ? "Not that one" : reply || "White to move";
      return HStack({ ...root, spacing: 16 }, board(bs, false, { margin: { vertical: -4, leading: -4 } }),
        VStack({ align: "leading", spacing: 0, ...FULL, frameAlign: "topLeading" },
          t(status, 15, "semibold", { color: s.solved ? S.accent : S.ink }),
          second(over ? cleanCount(s) + " of 5 first try" : s.solved ? "Puzzle " + num : goal, 13, { padding: { top: 6 } }),
          Spacer({ minLength: 6 }), bars(), Spacer({ minLength: 6 }),
          HStack({ spacing: 6, height: 36, margin: { trailing: -4, bottom: -4 } }, s.solved ? goOn(w, 36)
            : choicesOf(s).map(c => quiet(short(c.san), "pick", { m: c.m }, { font: 15, height: 36, width: (w - 12) / 3, padding: { horizontal: 0 }, hidden: s.wrong.includes(c.m) })))));
    }
    // large, extraLarge, extraWide: tap a piece, then its square
    const title = over ? "Set done" : s.solved ? "Checkmate!" : "White to mate in " + (p.n - s.step);
    const line = over ? cleanCount(s) + " of 5 solved first try" : s.solved ? "Puzzle " + num + " solved" : s.said === "wrong" ? "Not that one, try again" : reply || "Puzzle " + num;
    const act = HStack({ spacing: 8, margin: { trailing: -4 } }, restart, s.solved ? goOn(undefined, 40) : round("lightbulb", "Hint", "hint", undefined, { hidden: !!sel && s.hint }));
    const setRow = w => VStack({ align: "leading", spacing: 8, maxWidth: "infinity" }, second("This set", 15),
      HStack({ spacing: 0, width: w }, [0, 1, 2, 3, 4].map(i => VStack({ spacing: 4, maxWidth: "infinity" }, t(String(i + 1), 13, "semibold", { color: S.muted }), markOf(i)))));
    if (f === "large") {
      const bs = 256;
      return VStack({ ...root, spacing: 14 },
        HStack({ spacing: 0, height: bs, maxWidth: "infinity", align: "top" }, board(bs, true, { margin: { top: -4, leading: -4 } }),
          VStack({ spacing: 10, ...FULL }, [0, 1, 2, 3, 4].map(i => markOf(i)), t((s.at + 1) + "/5", 13, "semibold", { color: S.muted, monospacedDigit: true }))),
        HStack({ spacing: 12, height: 46, maxWidth: "infinity" }, VStack({ align: "leading", spacing: 6, ...LEFT }, t(title, 17, "semibold", { color: s.solved ? S.accent : S.ink }), second(line, 15)), act));
    }
    const sub = s.solved ? line : s.said === "wrong" ? "Not that one, try again" : reply || "Puzzle " + num;
    if (f === "extraWide") {
      const bs = ctx.height - 40;
      return HStack({ ...root, spacing: 32, align: "top" }, board(bs, true, { margin: { vertical: -4, leading: -4 } }),
        VStack({ align: "leading", spacing: 16, ...FULL, frameAlign: "topLeading" },
          VStack({ align: "leading", spacing: 4 }, t(title, 28, "bold", { color: s.solved ? S.accent : S.ink }), second(sub, 17)),
          act, Spacer({ minLength: 0 }), setRow(ctx.width - 40 - bs - 32)));
    }
    const bs = Math.min(ctx.width - 40, ctx.height - 40 - 228);
    return VStack({ ...root, spacing: 16 },
      VStack({ align: "leading", spacing: 2, ...LEFT }, second(over ? "Chess puzzles" : "White to move \u00B7 puzzle " + num, 15), t(over ? cleanCount(s) + " of 5 first try" : s.solved ? "Checkmate!" : goal, 28, "bold", { color: s.solved ? S.accent : S.ink })),
      board(bs, true),
      HStack({ spacing: 12, height: 40, maxWidth: "infinity" }, second(over ? "Set done" : s.solved ? "Puzzle " + num + " solved" : s.said === "wrong" ? "Not that one, try again" : reply || "Puzzle " + num, 15, LEFT), act),
      Spacer({ minLength: 0 }), setRow(ctx.width - 40));
  },
  extraWide: ctx => widget.render(ctx),
};

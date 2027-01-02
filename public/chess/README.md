# Chess Puzzle Trainer

Offline-capable puzzle trainer (plain HTML/JS, no build step). Served at `/chess/` of the site.

- **17 levels**: 800 → 2400 in steps of 100 (level 1200 = puzzles rated 1150–1249).
- **~53 themes per level**, up to 20 puzzles each (+30 mixed) — 17,071 real puzzles from the
  [Lichess puzzle database](https://database.lichess.org/#puzzles) (CC0).
- **Explanations**: every move gets a plain-language "why" (fork, pin, skewer, discovered attack,
  sacrifice, hanging piece, mate…), plus a lesson per theme and a 12-week plan for 1000 → 1500.
- **Tests**: adaptive placement test, puzzle rush (3/5 min, survival), theme exams.
- **Tracking**: personal rating, per-theme accuracy, spaced-repetition review of missed puzzles.
  All progress stays in the browser (export/import in Settings).
- **Engine (Stockfish 19 lite, runs in the browser, also offline)**: after a wrong move it shows the
  opponent's best reply and why your move fails; after a puzzle, an analysis board shows the evaluation
  and the 3 best lines, and you can play on against the computer (adjustable strength).
- **Bots ladder**: 30 bots from 400 to 2500 (100, then 50, then 100 Elo apart) in seven worlds that get
  fiercer as you climb. Beat a bot to unlock the next; you can resign, and attempts are counted.
- **Levels and XP**: everything earns XP (most for new things: a new puzzle level, a new bot, a new
  opening, a rating milestone), with titles from Pawn to Legend, ~40 achievements, goal rings and an
  activity map on the *You* page. The look is original, in the style of modern chess apps.
- **Offline**: a service worker saves the app and every puzzle on first visit; installable as an app.

Rebuild the puzzle set: `python3 scripts/build-chess-puzzles.py lichess_db_puzzle.csv.zst`
(bump `VERSION` in `sw.js` after changing any file so installed copies update).

Credits: chess.js (BSD-2, `vendor/`), Stockfish.js 19 lite (GPL-3.0, `vendor/stockfish/`), Cburnett pieces (CC BY-SA 3.0), puzzles by Lichess (CC0), opening names from lichess-org/chess-openings (CC0), opening theory (`data/op/`) derived from Lichess broadcast games (CC BY-SA 4.0, see `scripts/chess-openings/`).

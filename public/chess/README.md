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
- **Offline**: a service worker saves the app and every puzzle on first visit; installable as an app.

Rebuild the puzzle set: `python3 scripts/build-chess-puzzles.py lichess_db_puzzle.csv.zst`
(bump `VERSION` in `sw.js` after changing any file so installed copies update).

Credits: chess.js (BSD-2, `vendor/`), Cburnett pieces (CC BY-SA 3.0), puzzles by Lichess (CC0).

#!/usr/bin/env python3
"""Build the offline puzzle set for public/chess/ from the Lichess puzzle database.

Source: https://database.lichess.org/#puzzles  (lichess_db_puzzle.csv.zst, CC0 public domain)

Usage:
    pip install zstandard
    curl -LO https://database.lichess.org/lichess_db_puzzle.csv.zst
    python3 scripts/build-chess-puzzles.py lichess_db_puzzle.csv.zst

Output: public/chess/data/index.json + public/chess/data/b<rating>.json (one file per band).

Bands are centred on 800, 900, ..., 2400 (band 1200 = ratings 1150-1249).
For every band and every theme we keep up to PER_THEME of the best-rated
(most popular, most played, most stable-rated) puzzles, preferring puzzles
not already chosen for another theme of the same band so the set is varied.
"""
import csv
import heapq
import io
import json
import math
import os
import random
import sys

import zstandard

BANDS = list(range(800, 2401, 100))
PER_THEME = 20
POOL = 120  # candidates kept per (band, theme) before the final pick
MIX = 30    # extra "mixed" puzzles per band, all themes

# Theme keys used by Lichess. Order here = display order inside each group (see js/themes.js).
THEMES = [
    # length ("time")
    "oneMove", "short", "long", "veryLong",
    # checkmates
    "mateIn1", "mateIn2", "mateIn3", "mateIn4", "backRankMate", "smotheredMate",
    "anastasiaMate", "arabianMate", "hookMate", "bodenMate", "doubleBishopMate", "dovetailMate",
    # tactical motifs
    "fork", "pin", "skewer", "discoveredAttack", "doubleCheck", "hangingPiece", "trappedPiece",
    "capturingDefender", "sacrifice", "deflection", "attraction", "clearance", "interference",
    "intermezzo", "xRayAttack", "attackingF2F7", "exposedKing", "kingsideAttack", "queensideAttack",
    # calm moves and defence
    "quietMove", "defensiveMove", "zugzwang", "equality",
    # endgames
    "endgame", "pawnEndgame", "rookEndgame", "bishopEndgame", "knightEndgame", "queenEndgame",
    "queenRookEndgame", "promotion", "advancedPawn", "underPromotion", "enPassant",
    # phases
    "opening", "middlegame",
]
THEME_SET = set(THEMES)


def band_of(rating):
    b = int(math.floor((rating + 50) / 100.0)) * 100
    return b if 800 <= b <= 2400 else None


def main(src):
    rng = random.Random(42)
    pools = {}  # (band, theme) -> heap of (score, tiebreak, row)
    mixpools = {b: [] for b in BANDS}
    n = 0
    with open(src, "rb") as fh:
        reader = zstandard.ZstdDecompressor().stream_reader(fh)
        text = io.TextIOWrapper(reader, encoding="utf-8")
        for row in csv.DictReader(text):
            n += 1
            if n % 500000 == 0:
                print(f"  read {n:,} puzzles", file=sys.stderr)
            rating = int(row["Rating"])
            b = band_of(rating)
            if b is None:
                continue
            rd = int(row["RatingDeviation"])
            pop = int(row["Popularity"])
            plays = int(row["NbPlays"])
            if rd > 100 or pop < 60 or plays < 150:
                continue
            score = pop + 12 * math.log10(plays) - 0.25 * rd
            tb = rng.random()
            rec = (row["PuzzleId"], row["FEN"], row["Moves"], rating, row["Themes"], pop, plays)
            themes = row["Themes"].split()
            for t in themes:
                if t not in THEME_SET:
                    continue
                h = pools.setdefault((b, t), [])
                item = (score, tb, rec)
                if len(h) < POOL:
                    heapq.heappush(h, item)
                elif item > h[0]:
                    heapq.heapreplace(h, item)
            h = mixpools[b]
            item = (score + 20 * tb, tb, rec)  # extra randomness for the mix
            if len(h) < POOL * 2:
                heapq.heappush(h, item)
            elif item > h[0]:
                heapq.heapreplace(h, item)
    print(f"read {n:,} puzzles total", file=sys.stderr)

    out_dir = os.path.join(os.path.dirname(__file__), "..", "public", "chess", "data")
    os.makedirs(out_dir, exist_ok=True)
    index = {"source": "Lichess puzzle database (CC0)", "perTheme": PER_THEME, "bands": {}}
    total = 0
    for b in BANDS:
        used = {}
        puzzles = []
        by_theme = {}

        def take(rec):
            pid = rec[0]
            if pid not in used:
                used[pid] = len(puzzles)
                puzzles.append(list(rec[:5]))  # id, fen, moves, rating, themes
            return used[pid]

        # rarest themes first, so the scarce puzzles are reserved for them
        order = sorted((t for t in THEMES if (b, t) in pools), key=lambda t: len(pools[(b, t)]))
        for t in order:
            cands = sorted(pools[(b, t)], reverse=True)
            fresh = [c for c in cands if c[2][0] not in used]
            reuse = [c for c in cands if c[2][0] in used]
            chosen = (fresh + reuse)[:PER_THEME]
            chosen.sort(key=lambda c: c[2][3])  # easiest first inside the set
            by_theme[t] = [take(c[2]) for c in chosen]
        mix = sorted(mixpools[b], reverse=True)[:MIX]
        rng.shuffle(mix)
        by_theme["mix"] = [take(c[2]) for c in mix]

        data = {"band": b, "puzzles": puzzles, "byTheme": by_theme}
        path = os.path.join(out_dir, f"b{b}.json")
        with open(path, "w") as f:
            json.dump(data, f, separators=(",", ":"))
        index["bands"][str(b)] = {t: len(v) for t, v in by_theme.items()}
        total += len(puzzles)
        print(f"band {b}: {len(puzzles)} puzzles, {len(by_theme)} themes", file=sys.stderr)
    index["total"] = total
    with open(os.path.join(out_dir, "index.json"), "w") as f:
        json.dump(index, f, separators=(",", ":"))
    print(f"wrote {total:,} unique puzzles", file=sys.stderr)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])

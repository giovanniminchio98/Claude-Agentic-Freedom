#!/usr/bin/env python3
"""Puzzles from each opening of the trainer, taken from the Lichess puzzle database (CC0).

    curl -LO https://database.lichess.org/lichess_db_puzzle.csv.zst
    python3 scripts/chess-openings/puzzles.py lichess_db_puzzle.csv.zst

Writes public/chess/data/op/puz/<opening>.json = {"w": [...], "b": [...]}: "w" = White solves, "b" = Black solves.
Each puzzle is [id, fen, moves, rating, themes]. Only positions up to move 20 (opening and start of the middlegame).
"""
import csv, heapq, io, json, math, os, random, sys
import zstandard

MAXMOVE = 20
PER_BUCKET = 12              # per 100 rating points
BUCKETS = range(500, 2500, 100)
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../public/chess/data/op/puz')

# opening id -> (tags that select a puzzle, tags that exclude it)
E4E5 = ['Italian_Game', 'Ruy_Lopez', 'Scotch_Game', 'Vienna_Game', 'Four_Knights_Game', 'Kings_Pawn_Game', 'Ponziani_Opening',
        'Three_Knights_Opening', 'Bishops_Opening', 'Center_Game', 'Danish_Gambit', 'Kings_Knight_Opening', 'Kings_Gambit',
        'Kings_Gambit_Accepted', 'Kings_Gambit_Declined', 'Russian_Game', 'Petrovs_Defense']
MAP = {
    'italian': (['Italian_Game'], []),
    'ruy': (['Ruy_Lopez'], []),
    'scotch': (['Scotch_Game'], []),
    'vienna': (['Vienna_Game'], []),
    'e5': (E4E5, []),
    'petrov': (['Russian_Game', 'Petrovs_Defense'], []),
    'najdorf': (['Sicilian_Defense_Najdorf_Variation'], []),
    'dragon': (['Sicilian_Defense_Dragon_Variation'], []),
    'sveshnikov': (['Sicilian_Defense_Lasker-Pelikan_Variation'], []),
    'alapin': (['Sicilian_Defense_Alapin_Variation', 'Sicilian_Defense_Delayed_Alapin_Variation'], []),
    'rossolimo': (['Sicilian_Defense_Nyezhmetdinov-Rossolimo_Attack'], []),
    'french': (['French_Defense'], []),
    'caro': (['Caro-Kann_Defense'], []),
    'scandi': (['Scandinavian_Defense'], []),
    'pirc': (['Pirc_Defense'], []),
    'qg': (['Queens_Gambit_Declined', 'Queens_Gambit_Accepted', 'Slav_Defense', 'Semi-Slav_Defense', 'Tarrasch_Defense'],
           ['Queens_Gambit_Declined_Albin_Countergambit', 'Queens_Gambit_Declined_Chigorin_Defense', 'Queens_Gambit_Declined_Marshall_Defense', 'Queens_Gambit_Declined_Baltic_Defense']),
    'qgd': (['Queens_Gambit_Declined'],
            ['Queens_Gambit_Declined_Albin_Countergambit', 'Queens_Gambit_Declined_Chigorin_Defense', 'Queens_Gambit_Declined_Marshall_Defense', 'Queens_Gambit_Declined_Baltic_Defense']),
    'slav': (['Slav_Defense', 'Semi-Slav_Defense'], []),
    'qga': (['Queens_Gambit_Accepted'], []),
    'london': (['London_System', 'Queens_Pawn_Game_London_System', 'Queens_Pawn_Game_Accelerated_London_System', 'Indian_Defense_London_System'], []),
    'catalan': (['Catalan_Opening'], []),
    'kid': (['Kings_Indian_Defense'], []),
    'nimzo': (['Nimzo-Indian_Defense'], []),
    'qid': (['Queens_Indian_Defense'], []),
    'grunfeld': (['Grunfeld_Defense'], []),
    'dutch': (['Dutch_Defense'], []),
    'english': (['English_Opening'], []),
    'reti': (['Reti_Opening', 'Zukertort_Opening'], []),
}
INC = {k: set(v[0]) for k, v in MAP.items()}
EXC = {k: set(v[1]) for k, v in MAP.items()}


def main(src):
    rng = random.Random(7)
    pools = {}  # (opening, solver, bucket) -> heap
    n = 0
    with open(src, 'rb') as fh:
        text = io.TextIOWrapper(zstandard.ZstdDecompressor().stream_reader(fh), encoding='utf-8')
        for row in csv.DictReader(text):
            n += 1
            tags = set(row['OpeningTags'].split())
            if not tags:
                continue
            fen = row['FEN'].split()
            if int(fen[5]) > MAXMOVE:
                continue
            rd, pop, plays = int(row['RatingDeviation']), int(row['Popularity']), int(row['NbPlays'])
            if rd > 90 or pop < 70 or plays < 200:
                continue
            rating = int(row['Rating'])
            bucket = max(500, min(2400, rating // 100 * 100))
            solver = 'b' if fen[1] == 'w' else 'w'  # the first move of the puzzle is the opponent's
            score = pop + 12 * math.log10(plays) - 0.2 * rd + 6 * rng.random()
            rec = [row['PuzzleId'], row['FEN'], row['Moves'], rating, row['Themes']]
            for op in MAP:
                if tags & INC[op] and not tags & EXC[op]:
                    h = pools.setdefault((op, solver, bucket), [])
                    item = (score, row['PuzzleId'], rec)
                    if len(h) < PER_BUCKET:
                        heapq.heappush(h, item)
                    elif item > h[0]:
                        heapq.heapreplace(h, item)
    os.makedirs(OUT, exist_ok=True)
    print(f'read {n:,} puzzles', file=sys.stderr)
    for op in MAP:
        out = {}
        for solver in 'wb':
            lst = []
            for b in BUCKETS:
                lst += [it[2] for it in sorted(pools.get((op, solver, b), []), reverse=True)]
            lst.sort(key=lambda r: r[3])
            out[solver] = lst
        with open(os.path.join(OUT, f'{op}.json'), 'w') as f:
            json.dump(out, f, separators=(',', ':'))
        print(f'{op:12} white solves {len(out["w"]):4}  black solves {len(out["b"]):4}', file=sys.stderr)


if __name__ == '__main__':
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])

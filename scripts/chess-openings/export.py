#!/usr/bin/env python3
"""Export one theory graph per opening into public/chess/data/op/."""
import json, pickle, os, sys, chess, chess.polyglot

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../public/chess/data/op')
G, S = pickle.load(open('graph.pkl', 'rb'))
MINN, SHARE = 6, 0.05

OPENINGS = [
  # id, name, side, entry
  ('italian', 'Italian Game', 'w', 'e4 e5 Nf3 Nc6 Bc4'),
  ('ruy', 'Ruy Lopez (Spanish)', 'w', 'e4 e5 Nf3 Nc6 Bb5'),
  ('scotch', 'Scotch Game', 'w', 'e4 e5 Nf3 Nc6 d4'),
  ('vienna', 'Vienna Game', 'w', 'e4 e5 Nc3'),
  ('e5', '1…e5 (Open Games)', 'b', 'e4 e5'),
  ('petrov', 'Petrov Defence', 'b', 'e4 e5 Nf3 Nf6'),
  ('najdorf', 'Sicilian Najdorf', 'b', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6'),
  ('dragon', 'Sicilian Dragon', 'b', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6'),
  ('sveshnikov', 'Sicilian Sveshnikov', 'b', 'e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 Nf6 Nc3 e5'),
  ('alapin', 'Alapin Sicilian (2.c3)', 'w', 'e4 c5 c3'),
  ('rossolimo', 'Rossolimo (vs Sicilian)', 'w', 'e4 c5 Nf3 Nc6 Bb5'),
  ('french', 'French Defence', 'b', 'e4 e6 d4 d5'),
  ('caro', 'Caro-Kann Defence', 'b', 'e4 c6 d4 d5'),
  ('scandi', 'Scandinavian Defence', 'b', 'e4 d5'),
  ('pirc', 'Pirc Defence', 'b', 'e4 d6 d4 Nf6 Nc3 g6'),
  ('qg', "Queen's Gambit", 'w', 'd4 d5 c4'),
  ('qgd', "Queen's Gambit Declined", 'b', 'd4 d5 c4 e6'),
  ('slav', 'Slav Defence', 'b', 'd4 d5 c4 c6'),
  ('qga', "Queen's Gambit Accepted", 'b', 'd4 d5 c4 dxc4'),
  ('london', 'London System', 'w', 'd4 d5 Bf4'),
  ('catalan', 'Catalan', 'w', 'd4 Nf6 c4 e6 g3'),
  ('kid', "King's Indian Defence", 'b', 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6'),
  ('nimzo', 'Nimzo-Indian Defence', 'b', 'd4 Nf6 c4 e6 Nc3 Bb4'),
  ('qid', "Queen's Indian Defence", 'b', 'd4 Nf6 c4 e6 Nf3 b6'),
  ('grunfeld', 'Grünfeld Defence', 'b', 'd4 Nf6 c4 g6 Nc3 d5'),
  ('dutch', 'Dutch Defence', 'b', 'd4 f5'),
  ('english', 'English Opening', 'w', 'c4'),
  ('reti', 'Réti Opening', 'w', 'Nf3 d5 c4'),
]

os.makedirs(OUT, exist_ok=True)
index = []
for oid, name, side, entry in OPENINGS:
    b = chess.Board()
    for s in entry.split(): b.push_san(s)
    root = chess.polyglot.zobrist_hash(b)
    MINN = 6
    while True:
      ids, nodes, q = {root: 0}, [None], [root]
      while q:
        h = q.pop(0)
        st = S.get(h, [0, 0, 0])
        es = sorted(G.get(h, []), key=lambda e: -e[2])
        tot = sum(e[2] for e in es) or 1
        keep = []
        for san, c, n in es:
            if n < MINN or n / tot < SHARE: continue
            if c not in ids:
                ids[c] = len(nodes); nodes.append(None); q.append(c)
            keep.append([san, ids[c], n])
        nodes[ids[h]] = [st[0], st[1], st[2], keep]
      if len(nodes) <= 3000: break
      MINN += 2
    depth = 0
    # longest line (plies after entry) along any path
    memo = {}
    def d(i):
        if i in memo: return memo[i]
        memo[i] = 0
        memo[i] = 1 + max((d(e[1]) for e in nodes[i][3]), default=-1)
        return memo[i]
    sys.setrecursionlimit(10000)
    depth = d(0)
    json.dump({'id': oid, 'entry': entry.split(), 'nodes': nodes},
              open(f'{OUT}/{oid}.json', 'w'), separators=(',', ':'))
    sz = os.path.getsize(f'{OUT}/{oid}.json')
    index.append({'id': oid, 'name': name, 'side': side, 'entry': entry.split(),
                  'games': nodes[0][0], 'positions': len(nodes), 'deep': depth + len(entry.split())})
    print(f'{oid:12} minn {MINN:3} games {nodes[0][0]:6} nodes {len(nodes):6} maxply {depth+len(entry.split()):3} {sz//1024} KB')
json.dump(index, open(f'{OUT}/index.json', 'w'), separators=(',', ':'))

#!/usr/bin/env python3
"""Build per-opening theory graphs (positions merged across move orders) from uniq.txt."""
import sys, json, os, chess, chess.polyglot
from collections import Counter, defaultdict
from multiprocessing import Pool

MAXPLY = 50
KEEP = 5          # position must occur in >= KEEP games
LINES = open('uniq.txt').read().splitlines()
K = None

def walk(line):
    res, mv = line.split('\t')
    b = chess.Board()
    out = [(chess.polyglot.zobrist_hash(b), None)]
    for san in mv.split()[:MAXPLY]:
        try:
            m = b.parse_san(san)
        except Exception:
            break
        san = b.san(m)
        b.push(m)
        out.append((chess.polyglot.zobrist_hash(b), san))
    return res, out

def p1(chunk):
    c = Counter()
    for line in chunk:
        _, out = walk(line)
        for h, _ in out: c[h] += 1
    return c

def p2(chunk):
    edges, stats = Counter(), defaultdict(lambda: [0, 0, 0])
    for line in chunk:
        res, out = walk(line)
        for i, (h, san) in enumerate(out):
            if h not in K: break
            st = stats[h]; st[0] += 1
            if res == '1-0': st[1] += 1
            elif res == '1/2-1/2': st[2] += 1
            if i: edges[(out[i-1][0], san, h)] += 1
    return edges, dict(stats)

def chunks(n):
    s = len(LINES) // n + 1
    return [LINES[i:i+s] for i in range(0, len(LINES), s)]

if __name__ == '__main__':
    with Pool(4) as p:
        tot = Counter()
        for c in p.map(p1, chunks(16)): tot.update(c)
    K = {h for h, n in tot.items() if n >= KEEP}
    print('positions kept', len(K), file=sys.stderr)
    with Pool(4) as p:
        E, S = Counter(), {}
        for e, s in p.map(p2, chunks(16)):
            E.update(e)
            for h, v in s.items():
                t = S.setdefault(h, [0, 0, 0])
                for i in range(3): t[i] += v[i]
    out = defaultdict(list)
    for (a, san, b), n in E.items(): out[a].append((san, b, n))
    import pickle
    pickle.dump((dict(out), S), open('graph.pkl', 'wb'))
    print('edges', len(E), file=sys.stderr)

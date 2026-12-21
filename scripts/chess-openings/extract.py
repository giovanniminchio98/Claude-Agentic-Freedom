#!/usr/bin/env python3
"""Stream Lichess broadcast PGN dumps (.pgn.zst) and write one line per strong game:
   result<TAB>san san san ... (first MAXPLY plies)."""
import sys, re, io, zstandard

MAXPLY = 50
MINELO = 2200
CMT = re.compile(r'\{[^}]*\}|\([^)]*\)|\$\d+')
NUM = re.compile(r'^\d+\.+$')

def games(path):
    with open(path, 'rb') as f:
        r = zstandard.ZstdDecompressor().stream_reader(f)
        t = io.TextIOWrapper(r, encoding='utf-8', errors='replace')
        hdr, mv = {}, []
        for line in t:
            if line.startswith('['):
                if mv:
                    yield hdr, ' '.join(mv); hdr, mv = {}, []
                m = re.match(r'\[(\w+) "(.*)"\]', line)
                if m: hdr[m.group(1)] = m.group(2)
            elif line.strip():
                mv.append(line.strip())
        if mv: yield hdr, ' '.join(mv)

def elo(h, k):
    try: return int(h.get(k, '0'))
    except ValueError: return 0

out = sys.stdout
kept = tot = 0
for p in sys.argv[1:]:
    for h, text in games(p):
        tot += 1
        if h.get('Variant', 'Standard') != 'Standard' or 'FEN' in h: continue
        if elo(h, 'WhiteElo') < MINELO or elo(h, 'BlackElo') < MINELO: continue
        res = h.get('Result', '*')
        if res not in ('1-0', '0-1', '1/2-1/2'): continue
        text = CMT.sub(' ', text)
        sans = []
        for tok in text.split():
            if NUM.match(tok): continue
            tok = re.sub(r'^\d+\.+', '', tok)
            if tok in ('1-0', '0-1', '1/2-1/2', '*') or not tok: continue
            tok = tok.rstrip('!?')
            sans.append(tok)
            if len(sans) >= MAXPLY: break
        if len(sans) < 8: continue
        kept += 1
        out.write(res + '\t' + ' '.join(sans) + '\n')
    print(p, tot, kept, file=sys.stderr)

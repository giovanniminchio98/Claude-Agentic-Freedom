#!/usr/bin/env python3
"""Check trap lines with Stockfish: pre-bait position ok for the victim, the bait loses, the winner's moves are (near) best."""
import json, sys, chess, chess.engine

SF = '/usr/games/stockfish'
LIM = chess.engine.Limit(depth=20)
VAL = {chess.PAWN: 1, chess.KNIGHT: 3, chess.BISHOP: 3, chess.ROOK: 5, chess.QUEEN: 9, chess.KING: 0}

def cp(info, pov):
    s = info['score'].pov(pov)
    return 10000 - s.mate() * 10 if s.is_mate() and s.mate() > 0 else (-10000 - s.mate() * 10 if s.is_mate() else s.score())

def main(path):
    traps = json.load(open(path))
    eng = chess.engine.SimpleEngine.popen_uci(SF)
    eng.configure({'Threads': 4, 'Hash': 256})
    for t in traps:
        b = chess.Board()
        moves = t['moves'].split()
        bait = t['bait']
        win = chess.WHITE if t['side'] == 'w' else chess.BLACK
        ok = True
        notes = []
        for i, san in enumerate(moves):
            try:
                mv = b.parse_san(san)
            except Exception as e:
                notes.append(f'ILLEGAL {i}:{san}'); ok = False; break
            if i == bait:
                before = cp(eng.analyse(b, LIM), not win)  # victim's view, before the bait (best play)
            if i > bait and b.turn == win:
                info = eng.analyse(b, LIM, multipv=3)
                best = cp(info[0], win)
                b2 = b.copy(); b2.push(mv)
                mine = cp(eng.analyse(b2, LIM), win) if not b2.is_checkmate() else 10000
                if mine < best - 60 and mine < 900:
                    notes.append(f'winner move {i}:{san} {mine} vs best {b.san(info[0]["pv"][0])} {best}'); ok = False
            b.push(mv)
            if i == bait:
                after = cp(eng.analyse(b, LIM), not win) if not b.is_checkmate() else -10000
        final = 10000 if b.is_checkmate() else cp(eng.analyse(b, LIM), win)
        pv = ''
        if not b.is_game_over():
            info = eng.analyse(b, LIM)
            bb = b.copy(); pv = ' '.join(bb.san_and_push(m) for m in info['pv'][:6])
        drop = before - after
        status = 'OK ' if ok and drop >= 150 and final >= 150 else 'BAD'
        print(f"{status} {t['id']:14} before {before:6} after {after:6} drop {drop:6} final {final:6} | {' ; '.join(notes)} | pv {pv}")
    eng.quit()

main(sys.argv[1])

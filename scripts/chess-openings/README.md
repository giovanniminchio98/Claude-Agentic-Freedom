# Opening theory for the chess trainer

Builds `public/chess/data/op/*.json` (one theory graph per opening) from the
[Lichess broadcast database](https://database.lichess.org/#broadcasts) (CC BY-SA 4.0).

    pip install zstandard chess
    curl -s https://database.lichess.org/broadcast/list.txt | xargs -n 1 curl -s -O
    for f in *.pgn.zst; do python3 extract.py "$f" > "$f.txt"; done   # games with both players rated 2200+
    cat *.pgn.zst.txt | sort -u > uniq.txt
    python3 build.py    # position graph (move orders merged), positions seen in 5+ games -> graph.pkl
    python3 export.py   # one file per opening; moves played in 6+ games and 5%+ of the time

Each node is `[games, white wins, draws, [[san, child, games], ...]]`; node 0 is the position after the opening's first moves (`entry`).
The data files are an adaptation of the Lichess broadcast games and are shared under CC BY-SA 4.0.

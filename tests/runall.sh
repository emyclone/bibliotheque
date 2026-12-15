#!/bin/sh
# lance tous les scénarios et range leurs sorties dans le dossier $1
cd /home/claude/test && SRC=${SRC:-/home/claude/livres} sh sync.sh && mkdir -p "$1"
for f in run7 run9 run10 run11 run13 run14 run15 run16 run17 run18; do
  timeout 280 python3 $f.py 2>&1 | grep -v -E "agent-proxy|connect_rejected|If a host|Allowed domains|Use the Read|^\s*$|GET " > "$1/$f.txt"
done

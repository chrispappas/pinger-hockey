#!/usr/bin/env bash
# Grab the menu's scene pictures from the running dev server (npm run dev) with headless Chrome,
# using the game's ?ad mode (no UI) before its first auto-shot:
#   public/scenes/<scene>-<L|R>.jpg  the scene as a lefty / righty sees it: the blurred menu underlay
#   public/scenes/<scene>-card.jpg   no stick or puck, cropped around the net: the scene chooser cards
# Re-run after changing a scene's look. Needs google-chrome and ffmpeg.
# Usage: scripts/capture-scenes.sh [dev server URL, default http://localhost:5173]
set -euo pipefail
cd "$(dirname "$0")/.."
URL=${1:-http://localhost:5173}
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
mkdir -p public/scenes
shot() { # url out.png
  google-chrome --headless=new --no-sandbox --use-angle=swiftshader --enable-unsafe-swiftshader \
    --hide-scrollbars --window-size=900,1100 --virtual-time-budget=500 --screenshot="$2" "$1" 2>/dev/null
}
# card crop: 900x300 strip whose centre is the net's (y in the 900x1100 frame)
declare -A NETY=([basement]=120 [driveway]=175 [rink]=165 [locker]=340)
# scene options shown in each picture (router.ts query params)
declare -A OPTS=([basement]='targets=off&dino=on' [driveway]='targets=off&tutor=on&barrier=on'
  [rink]='targets=on' [locker]='mode=toss')
i=0
for s in basement driveway rink locker; do
  for h in L R; do
    shot "$URL/?ad=$i&hand=$h&${OPTS[$s]}" "$TMP/$s-$h.png"
    ffmpeg -loglevel error -y -i "$TMP/$s-$h.png" -vf scale=600:-1 -q:v 5 "public/scenes/$s-$h.jpg"
  done
  shot "$URL/?ad=$i&bare&${OPTS[$s]}" "$TMP/$s-bare.png"
  y=$((NETY[$s] - 150)); ((y < 0)) && y=0
  ffmpeg -loglevel error -y -i "$TMP/$s-bare.png" -vf "crop=900:300:0:$y,scale=540:-1" -q:v 4 \
    "public/scenes/$s-card.jpg"
  i=$((i + 1))
done
ls -la public/scenes

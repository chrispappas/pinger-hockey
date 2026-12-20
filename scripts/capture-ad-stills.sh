#!/usr/bin/env bash
# Grab the three 800x600 ad stills (ad/<scene>.png) from the running dev server's ?ad mode, before
# its first auto-shot. Usually run as part of npm run media (scripts/media.sh), which also rebuilds
# the ad video and the social image.
# The rink is shot at 2x and cropped so its net and the board ads fill the top half.
# Usage: scripts/capture-ad-stills.sh [dev server URL, default http://localhost:5173]
set -euo pipefail
cd "$(dirname "$0")/.."
URL=${1:-http://localhost:5173}
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
shot() {
  google-chrome --headless=new --no-sandbox --use-angle=swiftshader --enable-unsafe-swiftshader \
    --hide-scrollbars --virtual-time-budget=500 --window-size="$1" --screenshot="$2" "$3" 2>/dev/null
}
shot 800,600 ad/basement.png "$URL/?ad=0&tilt=0.1&targets=off&dino=on"
shot 800,600 ad/driveway.png "$URL/?ad=1&tilt=0.12&targets=off&tutor=on&barrier=on"
shot 1600,1200 "$TMP/rink.png" "$URL/?ad=2&tilt=0.14"
ffmpeg -loglevel error -y -i "$TMP/rink.png" -vf "crop=800:600:400:150" ad/rink.png
ls -la ad/*.png

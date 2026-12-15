#!/usr/bin/env bash
# Build public/og-image.jpg (1200x630, the link preview on social posts and chats) from the
# righty menu pictures (public/scenes/<scene>-R.jpg): three scene strips side by side, dimmed,
# with the Pinger nameplate and the Play Now button on top. Needs ffmpeg.
# The icons (icon-512, apple-touch-icon, favicon) don't show the scenes, so they aren't rebuilt here.
set -euo pipefail
cd "$(dirname "$0")/.."
S=public/scenes
ffmpeg -loglevel error -y -i $S/basement-R.jpg -i $S/driveway-R.jpg -i $S/rink-R.jpg \
  -i public/logo/pinger-nameplate.png -i ad/play-now.png -filter_complex "\
[0]scale=-2:630,crop=400:630[a];[1]scale=-2:630,crop=400:630[b];[2]scale=-2:630,crop=400:630[c];\
[a][b][c]hstack=3,eq=brightness=-0.12:saturation=0.9[bg];\
[3]scale=1040:-1[logo];[4]scale=300:-1[cta];\
[bg][logo]overlay=(W-w)/2:(H-h)/2-50[l];[l][cta]overlay=(W-w)/2:H-h-70" -q:v 3 public/og-image.jpg
echo "public/og-image.jpg"

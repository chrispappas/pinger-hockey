#!/usr/bin/env bash
# Make public/pinger-ad.webm loop seamlessly, plus an MP4 copy for Safari/iOS.
# The clip plays from F seconds in to the end, then crossfades into its own first F seconds,
# so its last frame leads straight into its first. Needs ffmpeg.
set -euo pipefail
cd "$(dirname "$0")/.."
SRC=${1:-public/pinger-ad.webm}
F=1.5
TMP=$(mktemp -d)
# re-encode once so the recorder's WebM gets a proper duration and keyframes
ffmpeg -loglevel error -y -i "$SRC" -an -r 30 -c:v libvpx-vp9 -b:v 4M "$TMP/in.webm"
D=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$TMP/in.webm")
OFF=$(echo "$D - 2*$F" | bc -l)
FILTER="[0:v]split[a][b];[a]trim=start=$F,setpts=PTS-STARTPTS[main];[b]trim=0:$F,setpts=PTS-STARTPTS[head];[main][head]xfade=transition=fade:duration=$F:offset=$OFF,format=yuv420p"
ffmpeg -loglevel error -y -i "$TMP/in.webm" -filter_complex "$FILTER" -c:v libvpx-vp9 -b:v 3M -an public/pinger-ad-loop.webm
ffmpeg -loglevel error -y -i "$TMP/in.webm" -filter_complex "$FILTER" -c:v libx264 -crf 23 -preset slow -movflags +faststart -an public/pinger-ad-loop.mp4
rm -r "$TMP"
ls -la public/pinger-ad-loop.*

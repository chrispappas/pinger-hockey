#!/usr/bin/env bash
# Build the wpghockey.ca ad: one scene at a time (basement → driveway → rink), crossfaded,
# looping seamlessly (the rink fades back into the basement's opening frames).
# Usage: scripts/loop-ad.sh basement.webm driveway.webm rink.webm   (recordings of /?ad=0,1,2)
# Writes public/pinger-ad.webm and public/pinger-ad.mp4 at 400x300. Needs ffmpeg.
set -euo pipefail
cd "$(dirname "$0")/.."
F=0.8 # crossfade seconds
TMP=$(mktemp -d)
i=0
for src in "$@"; do
  # tidy each recording: fixed size and frame rate, proper timestamps
  ffmpeg -loglevel error -y -i "$src" -an -vf "fps=30,scale=400:300:flags=lanczos,setsar=1" \
    -c:v libx264 -crf 14 -preset fast "$TMP/$i.mp4"
  i=$((i + 1))
done
dur() { ffprobe -v error -show_entries format=duration -of csv=p=0 "$1"; }
A=$(dur "$TMP/0.mp4") B=$(dur "$TMP/1.mp4") C=$(dur "$TMP/2.mp4")
o1=$(echo "$A - $F - $F" | bc -l)  # A starts F in
o2=$(echo "$o1 + $B - $F" | bc -l)
o3=$(echo "$o2 + $C - $F" | bc -l)
FILTER="[0:v]split[a][h];[a]trim=start=$F,setpts=PTS-STARTPTS[a1];[h]trim=0:$F,setpts=PTS-STARTPTS[head];\
[a1][1:v]xfade=transition=fade:duration=$F:offset=$o1[x1];\
[x1][2:v]xfade=transition=fade:duration=$F:offset=$o2[x2];\
[x2][head]xfade=transition=fade:duration=$F:offset=$o3,format=yuv420p"
IN=(-i "$TMP/0.mp4" -i "$TMP/1.mp4" -i "$TMP/2.mp4")
ffmpeg -loglevel error -y "${IN[@]}" -filter_complex "$FILTER" -c:v libvpx-vp9 -crf 34 -b:v 0 -row-mt 1 -an public/pinger-ad.webm
ffmpeg -loglevel error -y "${IN[@]}" -filter_complex "$FILTER" -c:v libx264 -crf 24 -preset slow -movflags +faststart -an public/pinger-ad.mp4
rm -r "$TMP"
ls -la public/pinger-ad.*

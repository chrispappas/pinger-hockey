#!/usr/bin/env bash
# Build the wpghockey.ca ad from three stills in ad/ (800x600 frames grabbed from the game's ?ad mode):
# each held 4 s, crossfaded 0.8 s, the last fading back into the first so it loops seamlessly.
# The Pinger nameplate sits large in the centre, over everything throughout; no audio track.
# Writes public/pinger-ad.webm and public/pinger-ad.mp4 at 400x300. Needs ffmpeg.
set -euo pipefail
cd "$(dirname "$0")/.."
HOLD=4 F=0.8
SEG=$(echo "$HOLD + $F" | bc -l)
IN=()
for s in basement driveway rink basement; do IN+=(-loop 1 -t "$SEG" -framerate 30 -i "ad/$s.png"); done
IN+=(-i public/logo/pinger-nameplate.png) # input 4: the Pinger nameplate, over every frame
IN+=(-i ad/play-now.png) # input 5: the call to action (re-render: headless Chrome on ad/play-now.html)
o1=$HOLD o2=$(echo "2*$HOLD" | bc -l) o3=$(echo "3*$HOLD" | bc -l)
S="scale=400:300:flags=lanczos,setsar=1,format=yuv420p"
FILTER="[0:v]$S[a];[1:v]$S[b];[2:v]$S[c];[3:v]$S[d];\
[a][b]xfade=transition=fade:duration=$F:offset=$o1[x];\
[x][c]xfade=transition=fade:duration=$F:offset=$o2[y];\
[y][d]xfade=transition=fade:duration=$F:offset=$o3,trim=$F:$(echo "3*$HOLD + $F" | bc -l),setpts=PTS-STARTPTS[v];\
[4:v]scale=380:-1:flags=lanczos[logo];[5:v]scale=190:-1:flags=lanczos[cta];\
[v][logo]overlay=(W-w)/2:(H-h)/2-34[l];[l][cta]overlay=(W-w)/2:150,format=yuv420p"
ffmpeg -loglevel error -y "${IN[@]}" -filter_complex "$FILTER" -c:v libvpx-vp9 -crf 32 -b:v 0 -an public/pinger-ad.webm
ffmpeg -loglevel error -y "${IN[@]}" -filter_complex "$FILTER" -c:v libx264 -crf 22 -preset slow -tune stillimage -movflags +faststart -an public/pinger-ad.mp4
ls -la public/pinger-ad.*

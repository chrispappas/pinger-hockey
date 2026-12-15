#!/usr/bin/env bash
# Re-shoot every picture of the game in one go, after changing how a scene looks:
#   1. menu pictures          public/scenes/*.jpg            (capture-scenes.sh)
#   2. ad stills               ad/*.png                       (capture-ad-stills.sh)
#   3. wpghockey.ca ad video   public/pinger-ad.{webm,mp4}    (loop-ad.sh)
#   4. social share image      public/og-image.jpg            (social-image.sh)
# Shoots a running dev server if given its URL; otherwise builds the game and serves it with
# vite preview for the duration. Then commit and push: wpghockey.ca loads the ad video from
# pinger.wpghockey.ca, so it updates on deploy. Needs google-chrome and ffmpeg.
# Usage: npm run media [-- http://localhost:5179]
set -euo pipefail
cd "$(dirname "$0")/.."
URL=${1:-}
if [ -z "$URL" ]; then
  PORT=4179
  npm run build >/dev/null
  npx vite preview --port $PORT --strictPort >/dev/null 2>&1 &
  PREVIEW=$!
  trap 'kill $PREVIEW 2>/dev/null' EXIT
  URL=http://localhost:$PORT
  for _ in $(seq 50); do curl -sf "$URL/" >/dev/null && break; sleep 0.2; done
fi
echo "Shooting $URL"
scripts/capture-scenes.sh "$URL" >/dev/null && echo "1/4 menu pictures"
scripts/capture-ad-stills.sh "$URL" >/dev/null && echo "2/4 ad stills"
scripts/loop-ad.sh >/dev/null && echo "3/4 ad video"
scripts/social-image.sh >/dev/null && echo "4/4 social image"
git status --short public ad

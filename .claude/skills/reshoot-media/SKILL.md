---
name: reshoot-media
description: Re-shoot Pinger's generated pictures (menu scene cards, ad stills, ad video, social og-image) after changing how a scene looks. Use when a scene's geometry, colours, props, camera or boards change.
---

# Re-shoot media

1. Make sure `google-chrome` and `ffmpeg` are on PATH.
2. If the dev server is running (port 5179), run `npm run media -- http://localhost:5179`;
   otherwise `npm run media` builds and serves on 4179 itself.
3. It writes `public/scenes/*.jpg`, `ad/*.png`, `public/pinger-ad.{webm,mp4}`, `public/og-image.jpg`
   and prints `git status` for them. Look at the changed images (Read them) before committing.
4. Commit them with the scene change. wpghockey.ca loads the ad video from pingerhockey.app, so
   it updates on deploy.

Single steps: `scripts/capture-scenes.sh <url>`, `scripts/capture-ad-stills.sh <url>`,
`scripts/loop-ad.sh`, `scripts/social-image.sh`. Captures use the game's `?ad`, `?hand`, `?tilt`
and `?bare` URL flags.

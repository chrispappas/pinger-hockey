# Pinger

3D browser hockey flick-shot game. Vite + TypeScript, Preact (+ signals) UI, three.js rendering,
cannon-es physics. Live at https://pingerhockey.app (Cloudflare Pages, auto-deploys from `main`).
All rights reserved (see LICENSE): never add open-source licence text.

## Commands

- `npm run dev` — dev server. `.claude/launch.json` config `dev` runs it on port 5179; use
  `preview_start {name: "dev"}` to verify changes in the browser.
- `npm run build` — `tsc --noEmit` + `vite build`. Run before committing; there are no tests.
- `npm run format` / `format:check` — Prettier (single quotes, width 100).
- `npm run media [-- http://localhost:5179]` — re-shoot every generated picture/video. See
  `.claude/skills/reshoot-media/SKILL.md`.

## Layout

- `src/game/engine.ts` (~4.7k lines, `// @ts-nocheck`) — the whole simulation: renderer, physics,
  synthesized audio, nets, the three scenes, stick, targets, speed clock, input, game loop. Split by
  `// ---------- Section ----------` banners; grep those to navigate. Tuning lives in UPPER_CASE
  constants near their section (`STEP`, `SPOT_RANGE`, `TARGET_SIZES`, `TARGET_BREAK`, `PUCK_MU`,
  `MAGNUS`, `TV_INCHES`, `RINK`, …). Prefer changing a constant over adding logic.
- `src/game/levels.ts` — scene data (basement, driveway, rink). `src/game/cards.ts` — result-card
  text; `pick()` never repeats the previous card.
- `src/store.ts` — signals shared by engine and UI; `persisted()` backs settings in localStorage.
- `src/router.ts` — URL ⇄ options. Paths `/basement`, `/driveway`, `/rink`; query params override
  saved settings. Keep `public/_redirects` in sync when adding a scene route.
- `src/ui/App.tsx` — HUD, menus, settings, result card. `src/install.ts` + `public/sw.js` — PWA
  install (the service worker deliberately caches nothing).
- `scripts/` — headless-Chrome + ffmpeg capture scripts. `ad/` — ad stills and source HTML.

## Debug URL flags

`?perf` (fps / physics ms / shot game-vs-wall time readout with Copy button), `?ad` (no UI,
auto-shot, used by captures), `?hand=L|R`, `?tilt=<deg>`, `?bare` (no stick/puck), plus scene
options from `router.ts` (`net`, `tutor`, `dino`, `props`, `mat`, `targets`, `size`).

## Physics gotchas

- The engine runs its **own fixed-step loop** (`stepWorld`, `STEP = 1/960`). Don't switch back to
  cannon's `world.step(dt, elapsed, maxSub)` catch-up: it silently dropped work and made the game
  run slow. Small steps keep a ~34 m/s puck from tunnelling through posts.
- Shots run at real time everywhere: no slow-mo. Shot speed is realistic up to ~70–80 mph then
  tapers to hard ceilings (~90 wrist/curve, ~110 slapper). Check `?perf` after physics changes.
- Units are metres / seconds; rink goal line is at z = 0.

## Conventions

- Engine code is plain JS-in-TS; new non-engine modules are strict TypeScript.
- When a scene's look changes, re-shoot menu pictures and ads (`npm run media`) in the same commit.
- Commit messages: one descriptive sentence of user-visible behaviour (see `git log`), not
  conventional-commit prefixes.

# Pinger

3D browser hockey flick-shot game. Vite + TypeScript, Preact (+ signals) UI, three.js rendering,
cannon-es physics. Live at https://pingerhockey.app (Cloudflare Pages, auto-deploys from `main`).
All rights reserved (see LICENSE): never add open-source licence text.

## Commands

- `npm run dev` — dev server. `.claude/launch.json` config `dev` runs it on port 5179; use
  `preview_start {name: "dev"}` to verify changes in the browser.
- `npm run build` — `tsc --noEmit` + `vite build`. Run it, `lint` and `format:check` before committing; there are no tests.
- `npm run format` / `format:check` — Prettier (single quotes, width 100).
- `npm run lint` — oxlint, type-aware (`.oxlintrc.json`). Not ESLint: typescript-eslint doesn't support
  TypeScript 7. CI (`.github/workflows/ci.yml`) runs format:check, lint and build on PRs and `main`.
- `npm run media [-- http://localhost:5179]` — re-shoot every generated picture/video. See
  `.claude/skills/reshoot-media/SKILL.md`.

## Layout

- `src/game/engine.ts` — public API for the UI (`start`, `setLevel`, `rebuildLevel`, `rebuildStick`)
  and `?ad` auto-play. The simulation is split into sibling modules, all strict TypeScript:
  `renderer`, `physics` (`STEP`, broadphase), `textures`, `audio`, `nets`, `level` (scene build),
  `stick`, `props` (tutor, dino), `driveway`, `basement`, `rink`, `targets`, `spot`, `input`
  (gestures), `sweet` (how wrist, snap and slap differ: gold band, speed,
  help; over-hold sway, crisp flicks), `punch` (freeze, camera kick, buzz),
  `run` (60-second run, daily challenge, basement lesson), `records` (bests per scene), `progress` (unlocks in
  order, `STAGES`: driveway, tutor, rink, locker room; the glowing post), `eggs` (easter eggs), `tires` (swinging-tires mini game), `music` (an original loop per scene, written as notes and synthesized), `mark` (last shot's ring, ghost and miss
  cue), `shot` (flight, Magnus, net containment, `PUCK_MU`), `trail`, `hud` (result card,
  hint), `loop`. Every top-level declaration is exported; import what you use from its module.
  `let`s assigned from more than one module live on `G` in `shared.ts` (importers can't reassign
  an ES binding) — put new cross-module mutable state there, typed on `Shared`. Physics bodies the
  game tags (`prop`, `isNet`, …) are `GameBody`; per-shot state is `GameState` in `level.ts`.
  Tuning lives in UPPER_CASE constants near their section. Prefer changing a constant over adding
  logic.
- `src/game/levels.ts` — scene data (basement, driveway, rink). `src/game/cards.ts` — result-card
  text; `pick()` never repeats the previous card.
- `src/store.ts` — signals shared by engine and UI; `persisted()` backs settings in localStorage.
- `src/router.ts` — URL ⇄ options. Paths `/basement`, `/driveway`, `/rink`; query params override
  saved settings. Keep `public/_redirects` in sync when adding a scene route.
- `src/ui/Runs.tsx` — run bar, results, the menu's Play tab. A run lays its own options over the player's
  (`lay()` in `run.ts`; `held` in `store.ts` keeps them from being saved): any new option that changes how
  a shot plays must be laid there too, or scores stop being comparable. Changing `dailyPlan`, the spot
  ranges or `POINTS` changes everyone's daily, so do it knowingly.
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
- Shots run at real time everywhere: no slow-mo, only `FREEZE`'s few-frame hold on a pure shot or the iron. Shot speed is realistic up to ~70–80 mph then
  tapers to hard ceilings (~90 wrist/curve, ~110 slapper). Check `?perf` after physics changes.
- Where a shot goes has no randomness: the same swipe always gives the same shot. Aim help (`ASSIST`)
  must stay monotonic, so a better aim never does worse, and a miss's cause must be visible (needle, cue).
- Units are metres / seconds; rink goal line is at z = 0.

## Conventions

- Everything is strict TypeScript; don't add `@ts-nocheck`. Canvas 2D contexts via `ctx2d()`.
- When a scene's look changes, re-shoot menu pictures and ads (`npm run media`) in the same commit.
- Commit messages: one descriptive sentence of user-visible behaviour (see `git log`), not
  conventional-commit prefixes.

# Pinger Hockey

3D browser hockey flick-shot game: Vite + TypeScript + Preact UI, three.js rendering, cannon-es physics.

Live: https://pinger.chrispappas.dev (Cloudflare Pages, deploys from `main`).

## Develop

```bash
npm install
npm run dev        # local dev server
npm run build      # type-check + production build to dist/
npm run format     # Prettier
```

## Layout

- `src/main.tsx`: entry; mounts the UI and starts the engine.
- `src/ui/App.tsx`: HUD, level/tutor/NHL toggles, result card, settings, sound buttons (Preact).
- `src/store.ts`: signals shared by engine and UI (stats, level, persisted settings).
- `src/game/engine.ts`: scene, physics, input, nets, tutor, audio, game loop.
- `src/game/levels.ts`, `src/game/cards.ts`: level data and result-card text.
- `src/assets/`: stick model, sound clips, tutor logo.

## License

All rights reserved; see [LICENSE](LICENSE). Not open source.

# Agent instructions

- Answer concisely; docs, comments and commit messages: what it is, how to use it, what to watch out for.
- Game rules live in `src/game/` (pure TypeScript, no DOM, erasable syntax only so `node --test` runs it as is).
  Change rules there and cover them in `src/game/game.test.ts`; the UI only renders.
- Do not name any reference games' names or keywords in source code nor player-facing UI.
- Verify with `npm test && npm run sync && (cd android && ./gradlew assembleDebug)` before committing.
- The UI re-renders when `game.version` changes: every change the screen must show has to go through the game's
  `changed()`. Effects (fly, burst, bumps) are played by `src/ui/bridge.ts` with Web Animations, never by re-rendering.
- An element that `bridge.bump()` or `press()` animates must have no CSS transform of its own (the animation replaces it).

# Agent instructions

- Answer concisely; docs, comments and commit messages: what it is, how to use it, what to watch out for.
- The game is the HTML prototype, copied verbatim by `Tools/sync-prototype.mjs` into `public/proto/game.js`,
  `src/proto/game.css`, `index.html` and `public/assets/`. Never edit those by hand: change the prototype and run
  `npm run proto -- <frame url>`. An app-only change to the game goes in `PATCHES` of the sync script, kept minimal.
- App-side code: `src/main.ts`, `src/platform/`, `src/platform.css`, `android/`.
- Do not name any reference games' names or keywords in source code nor player-facing UI.
- Verify with `npm test && npm run sync && (cd android && ./gradlew assembleDebug)` before committing.

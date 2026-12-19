# Agent instructions

- Answer concisely; docs, comments and commit messages: what it is, how to use it, what to watch out for.
- Game rules live in `game/` (pure Kotlin). Change rules there and cover them in `GameTest`; the UI only renders.
- Do not name any reference games' names or keywords in source code nor player-facing UI.
- Verify with `./gradlew testDebugUnitTest assembleDebug` before committing.

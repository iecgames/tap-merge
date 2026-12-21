# Tap Merge

Tap-for-coins idle game with a merge board. Built for the web (Preact + TypeScript, Vite) and shipped on Android
through Capacitor 8, package `com.tap.merge.idle`. Rebuilt from the HTML prototype; rules and numbers are ported 1:1.
Until 2026-12 the game was a native Kotlin + Jetpack Compose app: that version is in the git history (branch
`dev/android` before the Capacitor merge); this one is ported from it file by file.

## Layout

- `src/game/` - all rules, pure TypeScript (no DOM), unit-tested in `game.test.ts`.
  `content.ts` holds levels, chains and constants; `game.ts` the logic; `state.ts` what is saved.
- `src/ui/` - the UI (Preact). `bridge.ts` gives the logic screen positions and plays the effects (fly, burst,
  float text, coin shower, bumps) with the Web Animations API, outside Preact.
- `src/platform/` - save (`localStorage`) and the bridge to the native plugin (`native.ts`).
- `public/art/*.png` - game art, looked up by id (`<Art id="coin" />`). Keycaps `t1..t5` and eggs `ne1..ne4` are
  drawn as SVG (`src/ui/art.ts`).
- `android/` - the Capacitor Android project. `NativePlugin.java`: rewarded ads (AppLovin MAX) and reading the
  Kotlin app's save.

## Run

```
npm ci
npm run dev        # browser, http://localhost:5173 (ads are a 3-second fake countdown there)
npm test           # game rules (node --test, no extra packages)
npm run sync       # type-check, build dist/ and copy it into android/
cd android && ./gradlew assembleDebug     # or installDebug; open android/ in Android Studio to run it there
```

Node 22.18 or newer. Capacitor 8 needs JDK 21 (Android Studio's own JDK is 25, too new for Gradle 8.14: point
Gradle at a JDK 21, e.g. Settings > Build Tools > Gradle > Gradle JDK). `android/settings.gradle` lets Gradle fetch
a JDK 21 toolchain when the machine has none.

Debug builds allow `chrome://inspect` on the WebView; the game is on `window.tm` (`tm.game`).

## CI build

Same flow as the Unity games: run `Tools/trigger-build.bat` (merges `master` into `dev/android`
and moves `release/aab`; any `release/**` push builds), GitHub Actions builds on the shared self-hosted runners, uploads the
AAB/APK to GCS and posts the build card to Discord.

- `.github/workflows/build-android.yml`: the iecgames build template (as in idle-engine-simulator: pick-build-machine,
  BUILD_CONFIG gate) plus JDK 21 and Node 22; only the build steps call `ci/*.sh`, which replace `ci.zip` (Unity only).
  `ci/build.sh`: `npm ci`, `npm test`, `npm run build`, `cap sync`, then Gradle in `android/`.
- Needs the `BUILD_CONFIG` variable to list `release/aab` (same format as the other games),
  else the job is skipped.
- Release signing: secrets `TAPMERGE_KEYSTORE_BASE64`, `TAPMERGE_KEYSTORE_PASS`, `TAPMERGE_KEY_ALIAS`,
  `TAPMERGE_KEY_PASS`. Without them the build is signed with the debug key.
- `versionCode` = workflow run number.
- First run on a machine installs the Android SDK into `~/android-sdk` (kept for later runs).

## Watch out

- Ads: AppLovin MAX rewarded (`android/.../NativePlugin.java`), same SDK version and mediation networks as
  idle-engine-simulator. The SDK key, ad unit and AdMob app id (`android/app/build.gradle`) are **idle engine's,
  temporarily**: MAX answers "Ad Unit ID ... is invalid or disabled" for this package, so no ad loads and the game
  shows "No ad right now". Replace them with this game's own before release. In the browser and in unit tests
  (`Game.ads == null`) the prototype's 3-second countdown stands in.
- Save: key `tapmerge.v3` in `localStorage`, same JSON as the Kotlin app. On the first start after updating from the
  Kotlin app, its save (SharedPreferences `tapmerge`) is copied over (`importLegacySave`).
- Sizes are the Kotlin app's dp as CSS px. Compose's `size()` is capped by the parent box; where the Kotlin code
  asked for more (stage art 1.22x, rays 1.16x), the port uses what Compose actually drew.

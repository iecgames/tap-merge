# My Tiny Keycap (repo tap-merge)

Tap-for-coins idle game with a merge board, shipped on Android through Capacitor 8 (package `com.my.tiny.keycap`,
checklist: https://docs.google.com/spreadsheets/d/1TSOh32dDzPg2v8ZZQa5jf_DIeR08EwSxRatcZSqfGYw).
The game **is the HTML prototype** (the claude.ai artifact "Tap & Merge prototype"), copied verbatim: same script,
stylesheet, markup, art and sounds, so the app plays and looks exactly like the prototype. Only the Android shell is
ours. Earlier versions (native Kotlin + Compose, then a Preact port of it) are in the git history.

## Layout

- `public/proto/game.js`, `src/proto/game.css`, the markup in `index.html`, `public/assets/**`: **generated** from the
  prototype by `Tools/sync-prototype.mjs`. Never edit them by hand: change the prototype and sync again.
  `prototype.json` says which prototype version is in.
- `src/main.ts`: the app shell. Loads the game, real rewarded ads (`window.TMAds`), Android back button, keeps ad
  breaks out of the game's "away" timer. `src/platform.css`: local font, safe areas, touch.
- `src/platform/native.ts` + `android/.../NativePlugin.java`: rewarded ads through AppLovin MAX.
- `test/prototype.test.mjs`: the copy is whole (script parses, patches applied, every image and sound present).

## Update to the latest prototype

```
npm run proto -- https://<id>.frame.claudeusercontent.com/_f/current/
npm test && npm run sync
```

The frame URL is the artifact page itself (open the artifact in its own tab). The sync downloads the page and every
asset the game lists, applies the app patches (`PATCHES` in the script; it stops if one no longer applies) and writes
nothing unless everything was found. Check `git diff --stat`, then build.

## Run

```
npm ci
npm run dev        # browser, http://localhost:5173 (ads are the prototype's fake countdown there)
npm test           # the prototype copy is whole (node --test, no extra packages)
npm run sync       # type-check, build dist/ and copy it into android/
cd android && ./gradlew assembleDebug     # or installDebug; open android/ in Android Studio to run it there
```

Node 22.18 or newer. Capacitor 8 needs JDK 21 (Android Studio's own JDK is 25, too new for Gradle 8.14: point
Gradle at a JDK 21, e.g. Settings > Build Tools > Gradle > Gradle JDK). `android/settings.gradle` lets Gradle fetch
a JDK 21 toolchain when the machine has none.

Debug builds allow `chrome://inspect` on the WebView. The game's functions are globals there (classic script), e.g.
`startMega()`; its state `S` is not reachable from outside.

## CI build

Same flow as the Unity games: run `Tools/trigger-build.bat` (merges `master` into `dev/android`
and moves `release/aab`; any `release/**` push builds), GitHub Actions builds on the shared self-hosted runners, uploads the
AAB/APK to GCS and posts the build card to Discord.

- `.github/workflows/build-android.yml`: the iecgames build template (as in idle-engine-simulator: pick-build-machine,
  BUILD_CONFIG gate) plus JDK 21 and Node 22; only the build steps call `ci/*.sh`, which replace `ci.zip` (Unity only).
  `ci/build.sh`: `npm ci`, `npm test`, `npm run build`, `cap sync`, then Gradle in `android/` (release: R8 on).
- Needs the `BUILD_CONFIG` variable to list `release/aab` (same format as the other games),
  else the job is skipped. Its `channelName` is the Discord channel of the build card (`my_tiny_keycap`).
- Release signing, the studio convention: secret `ANDROID_KEYSTORE_BASE64` holds the keystore and `keystoreName` in
  `BUILD_CONFIG` names it (`mytinykeycap.keystore`); the name without `.keystore` is store password, alias and key
  password. Either one missing: the build is signed with the debug key.
- `versionCode` = workflow run number.
- First run on a machine installs the Android SDK into `~/android-sdk` (kept for later runs).

## Watch out

- The game script is a classic script on purpose (not a module): its inline `onerror="lyrFb(this)"` needs the
  prototype's functions as globals. `src/main.ts` adds it after setting up the platform.
- Ads: every ad in the prototype goes through `fakeAd()`. In the Android app a patch sends it to a real AppLovin MAX
  rewarded ad; with none loaded the player sees "No ad right now". Internal tests > "Cheat: ads last 3s" keeps the
  prototype's fake ad in the app too (handy while there is no working ad unit). The SDK key, ad unit and AdMob app id
  (`android/app/build.gradle`) are **idle engine's, temporarily**: MAX answers "Ad Unit ID ... is invalid or disabled"
  for this package. Replace them with this game's own before release.
- The Shop's purchases are the prototype's demo sheet: no Google Play Billing, nothing is charged.
- Save: `localStorage` key `tapmerge.v3` plus the prototype's other `tapmerge.*` keys. A save without the prototype's
  `flow` field (the Kotlin app's, the Preact port's) starts fresh, as in the prototype.
- MuMu's WebView 110 crashes its renderer (and the app) when `dumpsys meminfo` is run on the renderer process: read
  `/proc/<pid>/smaps_rollup` instead when measuring.

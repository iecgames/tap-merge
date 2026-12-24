# My Tiny Keycap (repo tap-merge)

Tap-for-coins idle game with a merge board, shipped on Android through Capacitor 8 (package `com.my.tiny.keycap`,
checklist: https://docs.google.com/spreadsheets/d/1TSOh32dDzPg2v8ZZQa5jf_DIeR08EwSxRatcZSqfGYw).
The game **is the HTML prototype** (the claude.ai artifact "Keycap Merge Test",
https://claude.ai/artifact/EJ4LSg7qDDp5ZvvvrBtxqE), copied verbatim: same script,
stylesheet, markup, art and sounds, so the app plays and looks exactly like the prototype. Only the Android shell is
ours, plus a few app patches: real ads, no internal tests or cheats. Earlier versions (native Kotlin + Compose, a
Preact port of it, then the older "Tap & Merge prototype") are in the git history.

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
asset the game lists, applies the app patches (`PATCHES` in the script) and writes nothing unless everything was
found. It stops when a patch no longer applies, or when the game builds an `assets/` path in a way `assetList` does
not know: teach it the new one, else those files would be missing in the app. Check `git diff --stat`, then build.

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

- The game script stays a classic script, as the prototype runs it (its own IIFE keeps its names private).
  `src/main.ts` adds it after setting up the platform.
- Ads: every ad in the prototype goes through `fakeAd()`. In the Android app a patch sends it to a real AppLovin MAX
  rewarded ad; with none loaded the player sees "No ad right now" (a lost boss fight gets its "You lose" dialog back).
- No tests in the app: patches take out Settings > Internal tests (cheats, 3-second ads; in the browser build too) and,
  in the app, the hold-to-auto-click cheat (on by default in the prototype) with its "Cheat mode: hold to tap" label.
- Story intro (`#intro`): plays once per device, for existing saves too (`introSeen` in the save).
- The intro's button is the app's own: a patch swaps in `public/art/btn_base.png` and `btn_cap.png` (keycap angle), and
  `.bmask` in `src/platform.css` hides the cap's foot behind the base. Art sources: `Tools/art/*.svg`, exported at
  640x640; when the base's opening moves, change the numbers in `.bmask` too.
- The keys are the app's own art, seen as a rounded rectangle (the prototype draws them as a trapezoid): `public/art/keys/<id>.png`
  replaces the prototype's picture `<id>` (patches `KEYART`). Caps and base parts: `python Tools/art/square_keys.py` straightens
  the prototype's; plain (yellow) cap, finished bases, Keys icon: `python Tools/art/draw_keys.py` draws them (sources in `Tools/art/keys/`). After a sync that
  brings or changes a cap or base, run the first one, then sync again; an id without a file there shows the prototype's art.
- WebViews before Chrome 123 paint `-webkit-text-stroke` over the letters: `src/platform.css` outlines the big texts with
  shadows instead. A new outlined text in the prototype needs adding there.
- `src/proto/frame.css` is the artifact frame's own base style (body font 14px, `img{max-width:100%}`), which the game
  is drawn on in claude.ai; the app loads it under the game's stylesheet and fixes the light theme (`data-theme`), as
  the artifact shows in Claude's light theme. Checked: the web build and the artifact page give the same pixels.
- SDKs, set up like the studio's Unity Services module in Sand Jam; all ids are in `android/app/build.gradle`, from
  the checklist: AppLovin MAX (rewarded, interstitial, banner) with Amazon APS pre-bid (banner slot only), Firebase
  Analytics + Remote Config (`android/app/google-services.json`), Adjust (attribution + ad revenue), Facebook app
  events. Events: `rev_banner_ad` / `rev_full_ad` / `rev_reward_ad`, `rev_all_ad`, `ad_impression`, `show_full_ad`,
  `sfa_position`, `show_reward_ad`, `sra_position`, `reward_N`, `ad_not_ready`, each with `count`, `Dx`, `Dy`,
  `cumulative_revenue`, `remote_ab_name`; a Facebook purchase of the ad revenue every 10 ads.
- Interstitial: after the "Boss defeated!" button, with Sand Jam's rules (`src/platform/sfa.ts`, tested in
  `test/sfa.test.mjs`): 40 min of lifetime play, 120 s between inters and after a rewarded ad, Remote Config key
  `MTK_SFA_Parameters` (same fields as Sand Jam's `SWCP_SFA_Parameters`).
- Settings has Privacy Policy (`PRIVACY_POLICY_URL`) and Contact us (a mail to `SUPPORT_EMAIL` with the app version
  and device, subject "My Tiny Keycap Android Support"), from the checklist, like Sand Jam's PopupSetting; both
  values are in `android/app/build.gradle`.
- Banner: written (bottom, white, only on the play screen) but switched off in `src/main.ts` (`BANNER_ON`): on the
  emulator MAX never answered its load.
- No paid offers: the Shop has only the free diamond (rewarded ad). The prototype's demo purchase sheet (`iapSheet`)
  is not called by this version; the sync warns if a later one calls it, so its paid offers get hidden before shipping.
- Save: `localStorage` key `keycap.v1`. Saves of the older Tap & Merge prototype (`tapmerge.v3`) are not read: the
  game starts fresh.
- MuMu's WebView 110 crashes its renderer (and the app) when `dumpsys meminfo` is run on the renderer process: read
  `/proc/<pid>/smaps_rollup` instead when measuring.

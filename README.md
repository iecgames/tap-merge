# My Tiny Keycap (repo tap-merge)

Tap-for-coins idle game with a merge board, shipped on Android through Capacitor 8 (package `com.my.tiny.keycap`,
checklist: https://docs.google.com/spreadsheets/d/1TSOh32dDzPg2v8ZZQa5jf_DIeR08EwSxRatcZSqfGYw).
It started as an HTML prototype on claude.ai; since 24/12/2026 this repo is the source and nothing syncs from there.
Earlier versions (native Kotlin + Compose, a Preact port of it, the older "Tap & Merge prototype") are in the git history.

## Layout

- `src/game/game.js` + `game.css`, the markup in `index.html`, `public/assets/**`: the game.
- `src/main.ts`: the app shell. Sets up real rewarded ads (`window.TMAds`), the Android back button, keeps ad breaks out
  of the game's "away" timer, then loads the game. `src/platform.css`: local font, safe areas, touch.
- `src/game/config.ts`: every number to tune; Remote Config key `MTK_Game_Parameters` (JSON, same names, only the fields
  to change) overrides them from the next launch on. `economy.ts`: the formulas. `drops.ts`: drops, gifts, locked rows.
  `items.ts`: every item. The simulation (`Tools/sim`) runs these same files.
- `src/game/track.ts`: what a player does in a visit, for balancing ads and purchases. Events (Firebase only) and their
  fields are listed at its top; coins, taps and bars are sent as totals per visit and per stage, never one by one.
- `Tools/sim/`: plays the first 14 days with the game's own rules, to settle the numbers. `node Tools/sim/build.mjs` writes
  the page to `Tools/sim/dist` (open it through a web server, or publish it as an artifact). A steady, attentive player,
  not a forecast.
- `src/game/paint.ts`: a cap in another colour, made from its picture on the device (no extra art). `Tools/art/draw_levels.py`
  draws the level 6 and 7 pictures and the paint jars; a new cap also needs its names in `LEVELS` (`items.ts`).
- `src/game/fx.ts`: tap effects, one per cap (level 5, 6, 7 = more and bigger), drawn on the `#fx` canvas; at most 150 pieces.
  The tap meter and the 2-minute cap trial are in `game.js`, their numbers in `config.ts` (`rage`, `trial`).
- `src/game/iap.ts`: the packs and handing each purchase over exactly once; `src/platform/store.ts` + `Billing.java`: Google Play
  Billing. What a pack gives: `grant()` in `game.js`, numbers in `config.ts` (`iap`). See "Purchases" below.
- `src/platform/native.ts` + `android/.../NativePlugin.java`: rewarded ads through AppLovin MAX.
- `Tools/art/`: scripts and painted sources (`src/`) of the key pictures.
- `test/`: every picture and sound the game names is there; the ad rules.

## Run

```
npm ci
npm run dev        # browser, http://localhost:5173 (ads are a fake countdown there)
npm test           # node --test, no extra packages
npm run sync       # type-check, build dist/ and copy it into android/
cd android && ./gradlew assembleDebug     # or installDebug; open android/ in Android Studio to run it there
```

Node 22.18 or newer. Capacitor 8 needs JDK 21 (Android Studio's own JDK is 25, too new for Gradle 8.14: point
Gradle at a JDK 21, e.g. Settings > Build Tools > Gradle > Gradle JDK). `android/settings.gradle` lets Gradle fetch
a JDK 21 toolchain when the machine has none.

Debug builds allow `chrome://inspect` on the WebView. `window.__kc` is the game's hook there: its state
(`__kc.S`), `skipToBoss()`, `collect(id)`, `renderAll()`...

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

- Ads: every rewarded ad goes through `fakeAd()`: a fake countdown in the browser, in the Android app a real AppLovin MAX
  rewarded ad; with none loaded the player sees "No ad right now" (a lost boss fight gets its "You lose" dialog back).
- No cheats in the app: Settings has no Internal tests button (`openTests()` is still in the script), and the
  hold-to-auto-click cheat with its "Cheat mode: hold to tap" label works in the browser only.
- Story intro (`#intro`): plays once per device, for existing saves too (`introSeen` in the save).
- The intro's button is `public/art/btn_base.png` and `btn_cap.png` (keycap angle), and
  `.bmask` in `src/platform.css` hides the cap's foot behind the base. Art sources: `Tools/art/*.svg`, exported at
  640x640; when the base's opening moves, change the numbers in `.bmask` too.
- Key pictures are generated, never edit the PNGs. Every key, switch and key-shaped button is seen from above at an angle, with
  a high front wall; the proportions are at the top of `draw_keys.py`. Scripts in `Tools/art/` (Pillow, numpy, scipy, Chrome), in this order:
  1. `square_keys.py` (caps and base pieces from the painted sources in `src/`), `draw_keys.py` (plain cap, finished bases,
     Keys icon; vectors in `keys/`), `draw_switches.py` (switches and their pieces);
  2. `draw_levels.py` (levels 6/7, jars, Collection and Merge icons), `draw_icon.py` (launcher icon, splash, `ic_app.png` =
     the store icon), `draw_story.py` (keys with a pet in the intro);
  3. `draw_shop.py`, and last `boxes.py`: it measures every picture, so the merge board draws each tier bigger than the one
     before (`TIER_SIZE` in `src/game/items.ts`).
- When a base changes, `.chm` in `src/platform.css` (the hanging charm) may need moving.
- WebViews before Chrome 123 paint `-webkit-text-stroke` over the letters: `src/platform.css` outlines the big texts with
  shadows instead. A new outlined text needs adding there.
- `src/game/frame.css` is the base style the game is drawn on (body font 14px, `img{max-width:100%}`); it loads under `game.css`.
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
- No paid offers yet: the Shop has only the free diamond (rewarded ad); the demo purchase sheet (`iapSheet`) is not called.
- Save: `localStorage` key `keycap.v1`. Saves of the older Tap & Merge prototype (`tapmerge.v3`) are not read: the
  game starts fresh.
- MuMu's WebView 110 crashes its renderer (and the app) when `dumpsys meminfo` is run on the renderer process: read
  `/proc/<pid>/smaps_rollup` instead when measuring.

## Purchases

- One-time products in Play Console, ids exactly as here (an id can never be changed or used again); the shop shows Play's price:

  | Id | List price | Bought |
  |---|---|---|
  | `mtk_starter_pack` | $1.99 | once |
  | `mtk_remove_ads` | $2.99 | once |
  | `mtk_x2_coins` | $4.99 | once |
  | `mtk_effect_pack` | $2.99 | once |
  | `mtk_gems_small`, `mtk_gems_medium`, `mtk_gems_large` | $0.99, $4.99, $9.99 | again and again |
  | `mtk_chest_small`, `mtk_chest_big` | $0.99, $2.99 | again and again |
  | `mtk_board_slots` | $1.99 | until the board is open |
  | `mtk_piggy_bank` | $2.99 | again and again |

- Play Console offers products only after a build with the billing permission was uploaded. Then: create and activate the products,
  add testers under License testing, and install the game from a test track with such an account.
- "Once" or "again" is decided in the app (acknowledged or consumed), not in Play Console.
- The browser, and a debug build while Play knows none of the products, sell through a demo sheet without payment. A release
  build never does: without products its shop says that packs are not available.
- `node --test test/iap.test.mjs` covers a killed app, slow payments, refunds and a reinstall. Purchases are not checked on a server.

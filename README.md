# Tap Merge

Tap-for-coins idle game with a merge board, native Android (Kotlin + Jetpack Compose).
Rebuilt from the HTML prototype; rules and numbers are ported 1:1.

## Layout

- `app/src/main/java/.../game/` - all rules, pure Kotlin (no Android), unit-tested in `app/src/test`.
  `Content.kt` holds levels, chains and constants; `Game.kt` the logic; `State.kt` what is saved.
- `app/src/main/java/.../ui/` - Compose UI. `Bridge.kt` gives the logic screen positions and draws
  effects (fly, burst, float text, coin shower).
- `app/src/main/res/drawable-nodpi/art_*.png` - game art, looked up by id (`Art("coin")`).
  Keycaps `t1..t5` and eggs `ne1..ne4` are drawn in code (`Art.kt`).

## Build locally

JDK 17 and Android SDK 35. `./gradlew testDebugUnitTest assembleDebug`
(`installDebug` to push to a device).

## CI build

Same flow as the Unity games: run `Tools/trigger-build.bat` (merges `master` into `dev/android`
and moves `release/aab`; any `release/**` push builds), GitHub Actions builds on the shared self-hosted runners, uploads the
AAB/APK to GCS and posts the build card to Discord.

- `.github/workflows/build-android.yml`: the iecgames build template (as in idle-engine-simulator: pick-build-machine, BUILD_CONFIG gate); only the build steps call `ci/*.sh`, which replace `ci.zip` (Unity only).
- Needs the `BUILD_CONFIG` variable to list `release/aab` (same format as the other games),
  else the job is skipped.
- Release signing: secrets `TAPMERGE_KEYSTORE_BASE64`, `TAPMERGE_KEYSTORE_PASS`, `TAPMERGE_KEY_ALIAS`,
  `TAPMERGE_KEY_PASS`. Without them the build is signed with the debug key.
- `versionCode` = workflow run number.
- First run on a machine installs the Android SDK into `~/android-sdk` (kept for later runs).

## Watch out

- Ads are fake (3-second countdown) as in the prototype.
- Save key `tapmerge.v3` in SharedPreferences `tapmerge`.

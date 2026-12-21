#!/usr/bin/env bash
# Builds the web bundle (Vite) and the Capacitor Android project, then the release AAB + APK with Gradle into
# Builds/Android/, the folder the notify step reads. Runs the game's unit tests first: a failing test fails the build.

set -euo pipefail

. "$(dirname "$0")/env.sh"

ccb_require "$JAVA_HOME/bin/java" "JDK 21"
java -version

# ---- Android SDK: installed once per machine, then reused ----
SDKMANAGER="$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager"
if [ ! -x "$SDKMANAGER" ]; then
    echo "Installing Android command-line tools into $ANDROID_HOME"
    mkdir -p "$ANDROID_HOME/cmdline-tools"
    TMP_ZIP="$(mktemp -d)/cmdline-tools.zip"
    if [ "$CCB_OS" = "Darwin" ]; then OS_TAG=mac; else OS_TAG=linux; fi
    curl -fsSL -o "$TMP_ZIP" "https://dl.google.com/android/repository/commandlinetools-${OS_TAG}-11076708_latest.zip"
    unzip -q -o "$TMP_ZIP" -d "$ANDROID_HOME/cmdline-tools"
    rm -rf "$ANDROID_HOME/cmdline-tools/latest"
    mv "$ANDROID_HOME/cmdline-tools/cmdline-tools" "$ANDROID_HOME/cmdline-tools/latest"
fi
# Licenses and packages: no-ops when already there.
yes | "$SDKMANAGER" --licenses > /dev/null || true
"$SDKMANAGER" --install "platforms;android-36" "build-tools;$CCB_BUILD_TOOLS" > /dev/null

# ---- release signing ----
# The studio convention (ci.zip BuildCommand.cs): the repo secret ANDROID_KEYSTORE_BASE64 holds the
# keystore, BUILD_CONFIG names it per branch (keystoreName, e.g. mytinykeycap.keystore), and the name
# without .keystore is the store password, the alias and the key password.
# Either one missing: Gradle signs with the debug key (fine for test builds; the Discord card says so).
unset ANDROID_KEYSTORE_PATH
KEYSTORE_NAME_CFG=$(branch_config keystoreName | tr -d '"')
if [ -n "${ANDROID_KEYSTORE_BASE64:-}" ] && [ -n "$KEYSTORE_NAME_CFG" ] && [ "$KEYSTORE_NAME_CFG" != null ]; then
    ANDROID_KEYSTORE_PATH="$CI_PROJECT_DIR/release.keystore"
    echo "$ANDROID_KEYSTORE_BASE64" | base64 --decode > "$ANDROID_KEYSTORE_PATH"
    ANDROID_KEYSTORE_PASS="${KEYSTORE_NAME_CFG%.keystore}"
    ANDROID_KEY_ALIAS="$ANDROID_KEYSTORE_PASS"
    ANDROID_KEY_PASS="$ANDROID_KEYSTORE_PASS"
    export ANDROID_KEYSTORE_PATH ANDROID_KEYSTORE_PASS ANDROID_KEY_ALIAS ANDROID_KEY_PASS
    echo "Release keystore written: $KEYSTORE_NAME_CFG"
else
    echo "ANDROID_KEYSTORE_BASE64 or keystoreName missing: signing with the debug key"
fi

# ---- web bundle: rules tests, type check, Vite build, copied into android/ ----
cd "$CI_PROJECT_DIR"
echo "node $(node -v), npm $(npm -v)"
npm ci --no-audit --no-fund
npm test
npm run build
npx cap sync android

# ---- Android ----
cd "$CI_PROJECT_DIR/android"
echo "sdk.dir=$ANDROID_HOME" > local.properties
chmod +x ./gradlew
./gradlew --no-daemon --stacktrace --console=plain bundleRelease assembleRelease

rm -rf "$BUILD_FOLDER"
mkdir -p "$BUILD_FOLDER"
cp app/build/outputs/bundle/release/app-release.aab "$BUILD_FOLDER/${BUILD_NAME}.aab"
cp app/build/outputs/apk/release/app-release.apk "$BUILD_FOLDER/universal.apk"
rm -f "$CI_PROJECT_DIR/release.keystore"

ls -la "$BUILD_FOLDER"
[ -s "$BUILD_FOLDER/${BUILD_NAME}.aab" ] || { echo "AAB missing"; exit 1; }

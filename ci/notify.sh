#!/usr/bin/env bash
# After a successful build: uploads the AAB / APK to GCS and posts the build card to
# Discord through the same cloud function and JSON fields the Unity pipeline uses
# (ci.zip get_manifest_info.sh), so the channel shows this game like any other.
# Unity-only fields are filled with what fits a Gradle build.

set -u

. "$(dirname "$0")/env.sh"

if [ ! -f "$BUILD_FOLDER/${BUILD_NAME}.aab" ]; then
    echo "No AAB in $BUILD_FOLDER, nothing to report"
    exit 0
fi

# Puts gsutil on PATH on the Linux runners. The Macs get it from the login shell.
# /root/.bashrc puts gsutil on PATH; it reads unset vars (PS1), so source it without -u.
if [ -f /root/.bashrc ]; then set +u; . /root/.bashrc || true; set -u; fi

AAPT2="$ANDROID_HOME/build-tools/$CCB_BUILD_TOOLS/aapt2"
BADGING=$("$AAPT2" dump badging "$BUILD_FOLDER/universal.apk" 2>/dev/null)
attr() { echo "$BADGING" | sed -n "s/.*$1='\([^']*\)'.*/\1/p" | head -1; }
VERSION_CODE=$(attr versionCode)
VERSION_NAME=$(attr versionName)
BUNDLE_ID=$(attr "package: name")
TARGET_SDK=$(echo "$BADGING" | sed -n "s/^targetSdkVersion:'\([0-9]*\)'.*/\1/p" | head -1)
IS_DEBUGGABLE=false
echo "$BADGING" | grep -q "application-debuggable" && IS_DEBUGGABLE=true
echo "$VERSION_CODE-$VERSION_NAME-$BUNDLE_ID-$TARGET_SDK"

CERT=$(keytool -printcert -jarfile "$BUILD_FOLDER/${BUILD_NAME}.aab" 2>/dev/null)
IS_DEBUGKEY=false
echo "$CERT" | grep -q "Android Debug" && IS_DEBUGKEY=true
KEYSTORE_SHA1=$(echo "$CERT" | grep -m1 "SHA1:" | awk '{for(i=2; i<=NF; ++i) printf "%s ", $i; print ""}' | sed 's/[[:space:]]*$//')
KEYSTORE_NAME=$(branch_config keystoreName | tr -d '"')
if [ "$IS_DEBUGKEY" = true ]; then KEYSTORE_NAME="debug"; elif [ -z "$KEYSTORE_NAME" ] || [ "$KEYSTORE_NAME" = null ]; then KEYSTORE_NAME="release"; fi

PROJECT_NORM=$(normalize_name "$CI_PROJECT_NAME")
PRODUCT_NORM=$(normalize_name "$APP_NAME_RAW")
BASE=${PROJECT_NORM}-${PRODUCT_NORM}-${VERSION_CODE}
URL_PREFIX=https://storage.googleapis.com/$GCS_BUCKET

upload() { # <local file> <name on GCS> -> prints the public URL, or nothing on failure
    if gsutil cp "$1" "gs://$GCS_BUCKET/$2" >&2; then echo "$URL_PREFIX/$2"; fi
}

cd "$BUILD_FOLDER"
URL_AAB=$(upload "${BUILD_NAME}.aab" "$BASE.aab")
URL_APK=$(upload "universal.apk" "$BASE.apk")
MANIFEST=$(find "$CI_PROJECT_DIR/android/app/build/intermediates" -path "*release*" -name AndroidManifest.xml 2>/dev/null | grep -i merged | head -1)
URL_MANIFEST=""
[ -n "$MANIFEST" ] && URL_MANIFEST=$(upload "$MANIFEST" "$BASE-AndroidManifest.xml")
# The Gradle build file stands in for Unity's Packages/manifest.json and mainTemplate.gradle.
URL_GRADLE=$(upload "$CI_PROJECT_DIR/android/app/build.gradle" "$BASE-build.gradle.txt")
URL_ICON=$(upload "$CI_PROJECT_DIR/android/app/src/main/res/drawable/ic_app.png" "${PROJECT_NORM}-${PRODUCT_NORM}-icon.png")

# Commit list since the previous push, at most 10, like the Unity pipeline.
CHANGES=""
if [ -n "${CI_COMMIT_BEFORE_SHA:-}" ] && git -C "$CI_PROJECT_DIR" cat-file -e "$CI_COMMIT_BEFORE_SHA" 2>/dev/null; then
    REVS=$(git -C "$CI_PROJECT_DIR" rev-list -n 10 "$CI_COMMIT_BEFORE_SHA..HEAD")
else
    REVS=$(git -C "$CI_PROJECT_DIR" rev-list -n 10 HEAD)
fi
for i in $REVS; do CHANGES+="- $(git -C "$CI_PROJECT_DIR" log --format=%s -n 1 "$i" | json_escape_line)\n"; done

CHANNEL=$(branch_config channelName); [ -z "$CHANNEL" ] && CHANNEL=null
PLATFORM=$(branch_config platform); [ -z "$PLATFORM" ] && PLATFORM=null

COMMIT_AUTHOR_FIELD="${CI_COMMIT_AUTHOR:-}"
case "$COMMIT_AUTHOR_FIELD" in
    "" | *"<"*">"*) ;;
    *) [ -n "${GITLAB_USER_EMAIL:-}" ] && COMMIT_AUTHOR_FIELD="$COMMIT_AUTHOR_FIELD <$GITLAB_USER_EMAIL>" ;;
esac

CAP_VERSION=$(sed -n 's/.*"@capacitor\/android": *"[^0-9]*\([^"]*\)".*/\1/p' "$CI_PROJECT_DIR/package.json" | head -1)

# Native libraries come from the SDKs (AppLovin, Firebase, ...): the ABI checks read the APK's lib/ folders, as
# ci.zip's get_manifest_info.sh does for Unity builds.
ABIS=$(unzip -Z1 "$BUILD_FOLDER/universal.apk" 2>/dev/null | grep '^lib/' | cut -d/ -f2 | sort -u)
has_abi() { echo "$ABIS" | grep -qx "$1" && echo true || echo false; }
IS_V7=$(has_abi armeabi-v7a); IS_64=$(has_abi arm64-v8a); IS_86=$(has_abi x86)
JSON_DATA="\"status\": \"${STATUS_SUCCESS:-success}\", "
JSON_DATA+="\"pipeline_url\": \"${CI_PIPELINE_URL:-}\", "
JSON_DATA+="\"url_aab\": \"${URL_AAB}\", "
JSON_DATA+="\"url_apk\": \"${URL_APK}\", "
JSON_DATA+="\"url_android_manifest\": \"${URL_MANIFEST}\", "
JSON_DATA+="\"app_name\": \"${APP_NAME_RAW}\", "
JSON_DATA+="\"version_code\": ${VERSION_CODE:-0}, "
JSON_DATA+="\"version_name\": \"${VERSION_NAME}\", "
JSON_DATA+="\"bundle_id\": \"${BUNDLE_ID}\", "
JSON_DATA+="\"target_sdk_version\": ${TARGET_SDK:-0}, "
JSON_DATA+="\"google_billing_version\": \"\", "
JSON_DATA+="\"debuggable\": ${IS_DEBUGGABLE}, "
JSON_DATA+="\"is_armv7\": ${IS_V7}, "
JSON_DATA+="\"is_64bit\": ${IS_64}, "
JSON_DATA+="\"is_x86\": ${IS_86}, "
JSON_DATA+="\"is_debugkey\": ${IS_DEBUGKEY}, "
JSON_DATA+="\"channel_name\": ${CHANNEL}, "
JSON_DATA+="\"icon_url\": \"${URL_ICON}\", "
JSON_DATA+="\"branch_name\": \"${CI_COMMIT_BRANCH:-}\", "
JSON_DATA+="\"email_builder\": \"${GITLAB_USER_EMAIL:-}\", "
JSON_DATA+="\"email_commit\": \"${COMMIT_AUTHOR_FIELD}\", "
JSON_DATA+="\"changes\": \"${CHANGES}\", "
JSON_DATA+="\"commit_hash\": \"${CI_COMMIT_SHORT_SHA:-}\", "
JSON_DATA+="\"pipeline_iid\": \"${CI_PIPELINE_IID:-}\", "
JSON_DATA+="\"url_packages_manifest\": \"${URL_GRADLE}\", "
JSON_DATA+="\"url_main_template\": \"${URL_GRADLE}\", "
JSON_DATA+="\"keystore_name\": \"${KEYSTORE_NAME}\", "
JSON_DATA+="\"keystore_sha1\": \"${KEYSTORE_SHA1}\", "
JSON_DATA+="\"checklist_url\": \"${CHECKLIST_URL:-}\", "
JSON_DATA+="\"platform\": ${PLATFORM}, "
JSON_DATA+="\"unity_version\": \"Capacitor ${CAP_VERSION} (no Unity)\", "
JSON_DATA+="\"encrypted_asset_file_count\": 0, "
JSON_DATA+="\"encrypted_asset_folder_count\": 0, "
JSON_DATA+="\"page_alignment_not_aligned_count\": 0, "
JSON_DATA+="\"page_alignment_log_url\": \"\""
echo "{${JSON_DATA}}"

if [ "${CCB_SKIP_NOTIFY:-}" = "true" ]; then
    echo "CCB_SKIP_NOTIFY=true: not posting to Discord"
else
    curl -sS -X POST "$CCB_NOTIFY_URL" -H "Content-Type: application/json" -d "{${JSON_DATA}}"
    echo
fi

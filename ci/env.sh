# Machine paths for the build scripts (web bundle + Capacitor Android). Sourced, never executed.
# Same layout as the Unity ci.zip env.sh, so the shared runners need nothing new:
# JDK 17 from CCB_TOOLS_DIR, everything else is fetched once and kept on the machine.
# Every CCB_* variable can be overridden from the workflow env.

CCB_OS="$(uname -s)"

if [ "$CCB_OS" = "Darwin" ]; then
    : "${CCB_TOOLS_DIR:=$HOME/Work}"
else
    : "${CCB_TOOLS_DIR:=/home/ubuntu/Work}"
fi

if [ -z "${CCB_JAVA_HOME:-}" ]; then
    CCB_JAVA_HOME="$CCB_TOOLS_DIR/jdk-17.0.12"
    [ -d "$CCB_JAVA_HOME/Contents/Home" ] && CCB_JAVA_HOME="$CCB_JAVA_HOME/Contents/Home"
fi
# Fall back to a JDK already on the machine when the shared one is missing.
if [ ! -x "$CCB_JAVA_HOME/bin/java" ] && [ -n "${JAVA_HOME:-}" ]; then
    CCB_JAVA_HOME="$JAVA_HOME"
fi

# Android SDK used by Gradle. Kept between runs; installed by build.sh on first use.
: "${CCB_ANDROID_SDK:=$HOME/android-sdk}"

export CCB_OS CCB_TOOLS_DIR CCB_JAVA_HOME CCB_ANDROID_SDK
export JAVA_HOME="$CCB_JAVA_HOME"
export PATH="$JAVA_HOME/bin:$PATH"
export ANDROID_HOME="$CCB_ANDROID_SDK"
export ANDROID_SDK_ROOT="$CCB_ANDROID_SDK"

# Where the outputs go, same names as the Unity pipeline.
BUILD_FOLDER="${CI_PROJECT_DIR:?CI_PROJECT_DIR not set}/Builds/Android"
: "${BUILD_NAME:=AndroidBuild}"
export BUILD_FOLDER BUILD_NAME

# Build-tools version that ships aapt2 for reading the built APK.
CCB_BUILD_TOOLS=35.0.0
export CCB_BUILD_TOOLS

# Stops the job with a readable message. Usage: ccb_require <path> <what it is>
ccb_require() {
    if [ ! -e "$1" ]; then
        echo "ERROR: $2 not found at $1 (machine $(hostname), CCB_TOOLS_DIR=$CCB_TOOLS_DIR)"
        return 1
    fi
}

# Lowercase, spaces to dashes, only [a-z0-9-]: the file naming the Unity pipeline uses on GCS.
normalize_name() {
    echo "$1" | tr '[:upper:]' '[:lower:]' | sed 's/ /-/g' | sed 's/[^a-z0-9-]//g'
}

# One line of text made safe inside a JSON string.
json_escape_line() {
    sed -e 's/\\/\\\\/g' -e 's/[[:space:]]$//' -e 's/"/\\"/g' -e "s/$(printf '\t')/\\\\t/g"
}

# App name and bundle id, read from the project so there is one source of truth.
APP_NAME_RAW=$(sed -n 's:.*<string name="app_name">\(.*\)</string>.*:\1:p' "$CI_PROJECT_DIR/android/app/src/main/res/values/strings.xml" | head -1)
APP_BUNDLE_ID=$(sed -n 's/.*applicationId *"\([^"]*\)".*/\1/p' "$CI_PROJECT_DIR/android/app/build.gradle" | head -1)
export APP_NAME_RAW APP_BUNDLE_ID

# Discord channel and platform for this branch, from the BUILD_CONFIG org/repo variable.
branch_config() {
    echo "${BUILD_CONFIG:-[]}" | jq --arg b "$CI_COMMIT_BRANCH" -c ".[] | select(.branchName == \$b) | .$1" 2>/dev/null | head -1
}

# Manual runs (workflow_dispatch) have no pushed commit: take the author from the checked-out
# commit so the Discord card can still mention them.
_last_author="$(git -C "$CI_PROJECT_DIR" log -1 --format='%an <%ae>' 2>/dev/null || true)"
case "${CI_COMMIT_AUTHOR:-}" in ""|" <>") CI_COMMIT_AUTHOR="$_last_author" ;; esac
[ -z "${GITLAB_USER_EMAIL:-}" ] && GITLAB_USER_EMAIL="$(git -C "$CI_PROJECT_DIR" log -1 --format='%ae' 2>/dev/null || true)"
export CI_COMMIT_AUTHOR GITLAB_USER_EMAIL

CCB_NOTIFY_URL=https://us-central1-unity-dev-2023-08-14.cloudfunctions.net/ccb-discord-notification
GCS_BUCKET=unity-build-resources
export CCB_NOTIFY_URL GCS_BUCKET

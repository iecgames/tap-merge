#!/usr/bin/env bash
# Posts the "build failed" card to Discord, same cloud function and fields as the
# Unity pipeline's build_failed_handle.sh.

set -u

. "$(dirname "$0")/env.sh"

PROJECT_NORM=$(normalize_name "$CI_PROJECT_NAME")
PRODUCT_NORM=$(normalize_name "$APP_NAME_RAW")
VERSION_NAME=$(sed -n 's/.*versionName *"\([^"]*\)".*/\1/p' "$CI_PROJECT_DIR/android/app/build.gradle" | head -1)
CHANNEL=$(branch_config channelName); [ -z "$CHANNEL" ] && CHANNEL=null
PLATFORM=$(branch_config platform); [ -z "$PLATFORM" ] && PLATFORM=null

JSON_DATA="\"status\": \"${STATUS_FAILED:-failed}\", "
JSON_DATA+="\"platform\": ${PLATFORM}, "
JSON_DATA+="\"pipeline_url\": \"${CI_PIPELINE_URL:-}\", "
JSON_DATA+="\"app_name\": \"${APP_NAME_RAW}\", "
JSON_DATA+="\"version_name\": \"${VERSION_NAME}\", "
JSON_DATA+="\"bundle_id\": \"${APP_BUNDLE_ID}\", "
JSON_DATA+="\"channel_name\": ${CHANNEL}, "
JSON_DATA+="\"icon_url\": \"https://storage.googleapis.com/$GCS_BUCKET/${PROJECT_NORM}-${PRODUCT_NORM}-icon.png\", "
JSON_DATA+="\"branch_name\": \"${CI_COMMIT_BRANCH:-}\", "
JSON_DATA+="\"email_builder\": \"${GITLAB_USER_EMAIL:-}\", "
JSON_DATA+="\"email_commit\": \"${CI_COMMIT_AUTHOR:-}\", "
JSON_DATA+="\"checklist_url\": \"${CHECKLIST_URL:-}\", "
JSON_DATA+="\"commit_hash\": \"${CI_COMMIT_SHORT_SHA:-}\" "
echo "{${JSON_DATA}}"

if [ "${CCB_SKIP_NOTIFY:-}" = "true" ]; then
    echo "CCB_SKIP_NOTIFY=true: not posting to Discord"
else
    curl -sS -X POST "$CCB_NOTIFY_URL" -H "Content-Type: application/json" -d "{${JSON_DATA}}"
    echo
fi

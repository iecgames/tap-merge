#!/bin/sh
# Single unified doc-keeper launcher (macOS):
# - Double-click (no arguments): opens the interactive fallback menu (menu.mjs) and pauses on exit.
# - With arguments (for agents & terminal): runs setup.mjs (when first arg is "setup") or cli.mjs directly with no pause.
DIR=$(dirname "$0")
NODE=node
if ! node -e "process.exit(+(+process.versions.node.split('.')[0]<22))" >/dev/null 2>&1; then
  NODE=
  BREW=$(command -v brew || { [ -x /opt/homebrew/bin/brew ] && echo /opt/homebrew/bin/brew; } || { [ -x /usr/local/bin/brew ] && echo /usr/local/bin/brew; })
  if [ -n "$BREW" ]; then
    echo "doc-keeper: installing Node.js: brew install node"
    "$BREW" install node && NODE="$("$BREW" --prefix)/bin/node"
  fi
  if [ -z "$NODE" ] || ! "$NODE" -e "process.exit(+(+process.versions.node.split('.')[0]<22))" >/dev/null 2>&1; then
    echo "Node.js 22 or newer is needed: install it from https://nodejs.org, then run this again."
    command -v open >/dev/null 2>&1 && open https://nodejs.org
    if [ "$#" -eq 0 ]; then
      printf "Press Enter to close this window. "
      read -r _ || true
    fi
    exit 2
  fi
fi
if [ "$#" -eq 0 ]; then
  "$NODE" "$DIR/menu.mjs"
  rc=$?
  printf "Press Enter to close this window. "
  read -r _ || true
  exit $rc
fi
if [ "$1" = "setup" ]; then
  shift
  exec "$NODE" "$DIR/setup.mjs" "$@"
fi
exec "$NODE" "$DIR/cli.mjs" "$@"

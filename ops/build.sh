#!/usr/bin/env bash
# Build the builder for self-hosting: one plain Remix server bundle
# (apps/builder/build/server/index.js) instead of Vercel's per-route bundles.
# Builds into build.next and swaps it in only on success, so a failed build
# leaves the running build/ untouched. The previous build is kept as build.prev.
set -euo pipefail
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib.sh"
cd "$OPS_ROOT"
rm -rf apps/builder/build.next
WEBSTUDIO_SELF_HOSTED=true WEBSTUDIO_BUILD_DIR=build.next pnpm --filter='@webstudio-is/builder...' build
if [ ! -f apps/builder/build.next/server/index.js ]; then
  echo "apps/builder/build.next/server/index.js missing; did the Vercel preset run? build/ is untouched." >&2
  exit 1
fi
rm -rf apps/builder/build.prev
if [ -d apps/builder/build ]; then
  mv apps/builder/build apps/builder/build.prev
fi
mv apps/builder/build.next apps/builder/build
echo "Build ready"

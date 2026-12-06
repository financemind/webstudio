#!/usr/bin/env bash
# Build the builder for self-hosting: one plain Remix server bundle
# (apps/builder/build/server/index.js) instead of Vercel's per-route bundles.
# Remix bakes the build directory into the server bundle, so a build is never
# renamed. Builds alternate between the real directories build.a and build.b;
# `build` is a symlink to the active one and is switched only after the new
# build succeeds, so a failed build leaves the running build untouched.
set -euo pipefail
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib.sh"
cd "$OPS_ROOT"
builder="$OPS_ROOT/apps/builder"
active="$(readlink "$builder/build" 2>/dev/null || true)"
if [ "$active" = build.a ]; then
  next=build.b
else
  next=build.a
fi
rm -rf "${builder:?}/$next"
WEBSTUDIO_SELF_HOSTED=true WEBSTUDIO_BUILD_DIR="$next" pnpm --filter='@webstudio-is/builder...' build
if [ ! -f "$builder/$next/server/index.js" ]; then
  echo "apps/builder/$next/server/index.js missing; did the Vercel preset run? The active build is untouched." >&2
  exit 1
fi
cd "$builder"
if [ -d build ] && [ ! -L build ]; then
  rm -rf build
fi
ln -sfn "$next" build
rm -rf build.next build.prev
echo "Build ready ($next)"

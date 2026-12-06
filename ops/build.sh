#!/usr/bin/env bash
# Build the builder for self-hosting: one plain Remix server bundle
# (apps/builder/build/server/index.js) instead of Vercel's per-route bundles.
set -euo pipefail
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib.sh"
cd "$OPS_ROOT"
rm -rf apps/builder/build
WEBSTUDIO_SELF_HOSTED=true pnpm --filter='@webstudio-is/builder...' build
if [ ! -f apps/builder/build/server/index.js ]; then
  echo "apps/builder/build/server/index.js missing; did the Vercel preset run?" >&2
  exit 1
fi
echo "Build ready"

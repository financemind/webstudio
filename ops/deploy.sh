#!/usr/bin/env bash
# Deploy the current fork main on the server. Run on the box:
#   cd ~/webstudio && ops/deploy.sh
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "$here/lib.sh"
cd "$OPS_ROOT"

if [ ! -f apps/builder/.env.development ]; then
  echo "apps/builder/.env.development missing; run ops/new-env.sh first" >&2
  exit 1
fi

git pull --ff-only
pnpm install --frozen-lockfile
"$here/backend-up.sh"
prev="$(readlink apps/builder/build 2>/dev/null || true)"
"$here/build.sh"
sudo systemctl restart webstudio-builder
ops_load_env
# Put the previous build back when the new one does not serve.
fail() {
  echo "$1" >&2
  if [ -n "$prev" ]; then
    ln -sfn "$prev" apps/builder/build
    sudo systemctl restart webstudio-builder
    echo "Rolled back to $prev" >&2
  fi
  exit 1
}
# Poll /login every 3 s for up to 90 s; succeed on the first 200.
for _ in $(seq 1 30); do
  code="$(curl -s -H 'Sec-Fetch-Mode: navigate' -o /dev/null -w '%{http_code}' "http://localhost:${PORT}/login" || true)"
  if [ "$code" = 200 ]; then
    # /login alone does not prove the UI works: also fetch one built asset.
    asset="$(curl -s -H 'Sec-Fetch-Mode: navigate' "http://localhost:${PORT}/login" | grep -o '/assets/[^"]*\.js' | head -n 1 || true)"
    if [ -z "$asset" ]; then
      fail "No /assets/*.js URL found in the /login HTML; see: journalctl -u webstudio-builder -n 100"
    fi
    acode="$(curl -s -o /dev/null -w '%{http_code}' "http://localhost:${PORT}${asset}" || true)"
    if [ "$acode" != 200 ]; then
      fail "Asset ${asset} returned ${acode:-none}; see: journalctl -u webstudio-builder -n 100"
    fi
    echo "Deployed $(git rev-parse --short HEAD)"
    exit 0
  fi
  sleep 3
done
fail "Builder did not answer 200 on /login within 90 s (last: ${code:-none}); see: journalctl -u webstudio-builder -n 100"

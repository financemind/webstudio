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
"$here/build.sh"
sudo systemctl restart webstudio-builder
ops_load_env
# Poll /login every 3 s for up to 90 s; succeed on the first 200.
for _ in $(seq 1 30); do
  code="$(curl -s -H 'Sec-Fetch-Mode: navigate' -o /dev/null -w '%{http_code}' "http://localhost:${PORT}/login" || true)"
  if [ "$code" = 200 ]; then
    echo "Deployed $(git rev-parse --short HEAD)"
    exit 0
  fi
  sleep 3
done
echo "Builder did not answer 200 on /login within 90 s (last: ${code:-none}); see: journalctl -u webstudio-builder -n 100" >&2
exit 1

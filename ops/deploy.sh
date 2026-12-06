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
sleep 10
ops_load_env
code="$(curl -s -H 'Sec-Fetch-Mode: navigate' -o /dev/null -w '%{http_code}' "http://localhost:${PORT}/login")"
if [ "$code" != 200 ]; then
  echo "Builder answered $code on /login; see: journalctl -u webstudio-builder -n 100" >&2
  exit 1
fi
echo "Deployed $(git rev-parse --short HEAD)"

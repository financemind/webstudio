#!/usr/bin/env bash
# Run the built builder with the env files exported. systemd entry point.
set -euo pipefail
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib.sh"
ops_load_env

# Refuse to run with upstream's placeholder secrets (values are never printed).
unsafe=""
auth_secret="${AUTH_SECRET:-}"
ws_secret="${AUTH_WS_CLIENT_SECRET:-}"
if [ "$auth_secret" = 0000 ] || [ "${#auth_secret}" -lt 32 ]; then
  unsafe="$unsafe AUTH_SECRET"
fi
if [ "$ws_secret" = 12345678 ] || [ "${#ws_secret}" -lt 32 ]; then
  unsafe="$unsafe AUTH_WS_CLIENT_SECRET"
fi
if [ -n "$unsafe" ]; then
  echo "Refusing to start: unset, default or too short (need 32+ chars):$unsafe." >&2
  echo "Set them in apps/builder/.env.development (see ops/new-env.sh)." >&2
  exit 1
fi
if [ -n "${CMS_INTERNAL_URL:-}" ] && [ -z "${CMS_API_KEY:-}" ]; then
  echo "CMS_INTERNAL_URL is set but CMS_API_KEY is missing" >&2
  exit 1
fi
export NODE_ENV=production
cd "$OPS_ROOT/apps/builder"
exec node "$OPS_ROOT/ops/serve.mjs"

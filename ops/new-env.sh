#!/usr/bin/env bash
# Write apps/builder/.env.development with fresh random secrets.
# Usage: ops/new-env.sh [path]   (refuses to overwrite an existing file)
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
target="${1:-$here/../apps/builder/.env.development}"

if [ -e "$target" ]; then
  echo "$target already exists; not overwriting" >&2
  exit 1
fi

rand() { openssl rand -hex "$1"; }
auth_secret="$(rand 32)"
db_password="$(rand 24)"
ws_client_id="$(rand 8)"
ws_client_secret="$(rand 16)"

umask 077
cat >"$target" <<EOT
# Server secrets. Gitignored. Never commit or paste these anywhere.
AUTH_SECRET=$auth_secret
POSTGRES_PASSWORD=$db_password
DATABASE_URL=postgresql://supabase_admin:$db_password@localhost:55432/webstudio?pgbouncer=true
DIRECT_URL=postgresql://supabase_admin:$db_password@localhost:55432/webstudio
AUTH_WS_CLIENT_ID=$ws_client_id
AUTH_WS_CLIENT_SECRET=$ws_client_secret
HOST=127.0.0.1
PORT=3000
DEV_LOGIN=true
EOT
chmod 600 "$target"
echo "Wrote $target"

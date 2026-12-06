#!/usr/bin/env bash
# Shared helpers for the ops scripts. Source it; don't run it.

OPS_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export OPS_ROOT

# Export apps/builder/.env, then .env.development (later values win).
# Uses bash `source`, so multi-line single-quoted values such as PLANS work.
ops_load_env() {
  local f
  set -a
  for f in "$OPS_ROOT/apps/builder/.env" "$OPS_ROOT/apps/builder/.env.development"; do
    if [ -f "$f" ]; then
      # shellcheck source=/dev/null
      source "$f"
    fi
  done
  set +a
}

# Upstream's backend helpers in persistent "development" mode
# (compose project "builder", volume "supabase-db").
ops_backend_init() {
  export ROOT_DIR="$OPS_ROOT"
  # shellcheck source=/dev/null
  source "$OPS_ROOT/apps/builder/backend/lib.sh"
  builder_backend_init development
  # Publish db and postgrest on 127.0.0.1 only.
  COMPOSE_FILES+=(-f "$OPS_ROOT/ops/compose.loopback.yaml")
}

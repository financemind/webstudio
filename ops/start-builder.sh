#!/usr/bin/env bash
# Run the built builder with the env files exported. systemd entry point.
set -euo pipefail
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib.sh"
ops_load_env
export NODE_ENV=production
cd "$OPS_ROOT/apps/builder"
exec pnpm start

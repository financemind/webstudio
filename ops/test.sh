#!/usr/bin/env bash
# Checks for the ops scripts. Run from anywhere: ops/test.sh
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
fail=0
check() { if "$@"; then echo "ok   $*"; else echo "FAIL $*"; fail=1; fi; }

for f in "$here"/*.sh; do
  check bash -n "$f"
  check shellcheck -x -e SC1091 "$f"
done

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

# new-env.sh writes a 600 file with every required key and random secrets.
check "$here/new-env.sh" "$tmp/a.env"
check test "$(stat -f %Lp "$tmp/a.env" 2>/dev/null || stat -c %a "$tmp/a.env")" = 600
for key in AUTH_SECRET POSTGRES_PASSWORD DATABASE_URL DIRECT_URL AUTH_WS_CLIENT_ID AUTH_WS_CLIENT_SECRET HOST PORT DEV_LOGIN; do
  check grep -q "^$key=" "$tmp/a.env"
done
"$here/new-env.sh" "$tmp/b.env" >/dev/null
# Compare secrets without ever printing them.
differs() {
  if [ "$(grep "^$1=" "$2")" != "$(grep "^$1=" "$3")" ]; then
    echo "ok   $1 differs between generated files"
  else
    echo "FAIL $1 is identical in two generated files"
    fail=1
  fi
}
differs AUTH_SECRET "$tmp/a.env" "$tmp/b.env"
differs AUTH_WS_CLIENT_SECRET "$tmp/a.env" "$tmp/b.env"
# It never overwrites.
if "$here/new-env.sh" "$tmp/a.env" 2>/dev/null; then echo "FAIL new-env overwrote"; fail=1; else echo "ok   new-env refuses to overwrite"; fi

# ops_load_env: .env.development wins over .env, multi-line quoted values survive.
mkdir -p "$tmp/repo/apps/builder" "$tmp/repo/ops"
cp "$here/lib.sh" "$tmp/repo/ops/lib.sh"
printf "PORT=5176\nPLANS='[\n  {\"name\": \"Pro\"}\n]'\n" >"$tmp/repo/apps/builder/.env"
printf "PORT=3000\n" >"$tmp/repo/apps/builder/.env.development"
out="$(bash -c "source '$tmp/repo/ops/lib.sh'; ops_load_env; echo \"\$PORT|\$PLANS\"")"
check test "${out%%|*}" = 3000
check grep -q '"name": "Pro"' <<<"$out"

exit "$fail"

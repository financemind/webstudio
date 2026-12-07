#!/usr/bin/env bash
# Re-render /etc/caddy/Caddyfile from the template in ops/user-data.sh and
# reload Caddy, without the package install. Run on the box as ubuntu (sudo):
#   ops/caddy-reload.sh
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ipdash="$(sed -n 's/^cms\.\([0-9-]*\)\.sslip\.io.*{$/\1/p' /etc/caddy/Caddyfile | head -n 1)"
[[ "$ipdash" =~ ^[0-9]+(-[0-9]+){3}$ ]] || { echo "Could not read the IP from /etc/caddy/Caddyfile" >&2; exit 1; }
tmp="$(mktemp)"
trap 'rm -f "$tmp"' EXIT
sed -n "/^cat >\/etc\/caddy\/Caddyfile <<'EOF'$/,/^EOF$/p" "$here/user-data.sh" | sed '1d;$d' | sed "s/__IPDASH__/$ipdash/g" >"$tmp"
[ -s "$tmp" ] || { echo "No Caddyfile template found in ops/user-data.sh" >&2; exit 1; }
sudo mkdir -p /etc/caddy/sites
sudo caddy validate --config "$tmp" --adapter caddyfile
sudo cp /etc/caddy/Caddyfile "/etc/caddy/Caddyfile.bak.$(date -u +%Y%m%dT%H%M%SZ)"
sudo install -m 644 "$tmp" /etc/caddy/Caddyfile
sudo systemctl reload caddy
echo "Caddy reloaded"

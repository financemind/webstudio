#!/usr/bin/env bash
# One-time setup for a published site: systemd unit and Caddy host.
# Run on the box as ubuntu (uses sudo):  ops/site-setup.sh senzime-test
# The site answers at https://<site>.<ip-with-dashes>.sslip.io with noindex.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "$here/lib.sh"
site="${1:?usage: ops/site-setup.sh <site>}"
[[ "$site" =~ ^[a-z0-9-]+$ ]] || { echo "Site names are lowercase letters, digits and dashes" >&2; exit 1; }
dir="$OPS_ROOT/sites/$site"
[ -f "$dir/site.env" ] || { echo "$dir/site.env missing" >&2; exit 1; }
port="$(sed -n 's/^PORT=//p' "$dir/site.env")"
[[ "$port" =~ ^[0-9]+$ ]] || { echo "PORT missing in $dir/site.env" >&2; exit 1; }
ipdash="$(sed -n 's/^cms\.\([0-9-]*\)\.sslip\.io.*{$/\1/p' /etc/caddy/Caddyfile | head -n 1)"
[ -n "$ipdash" ] || { echo "Could not read the sslip.io host from /etc/caddy/Caddyfile" >&2; exit 1; }

# Extra public names from site.env (PUBLIC_HOSTS, comma separated), on top of
# <site>.<ipdash>.sslip.io. DNS for them must point at this box.
extra="$(sed -n 's/^PUBLIC_HOSTS=//p' "$dir/site.env" | tr -d ' ')"
[[ -z "$extra" || "$extra" =~ ^[a-z0-9.,-]+$ ]] || { echo "PUBLIC_HOSTS has invalid characters" >&2; exit 1; }
hosts="$site.$ipdash.sslip.io${extra:+, ${extra//,/, }}"

sudo install -m 644 "$here/velvic-site@.service" /etc/systemd/system/velvic-site@.service
sudo systemctl daemon-reload
sudo systemctl enable "velvic-site@$site"

sudo mkdir -p /etc/caddy/sites
sudo tee "/etc/caddy/sites/$site.caddy" >/dev/null <<CADDY
$hosts {
	encode gzip
	header X-Robots-Tag "noindex, nofollow"
	reverse_proxy 127.0.0.1:$port
}
CADDY
if ! grep -q '^import /etc/caddy/sites/\*\.caddy$' /etc/caddy/Caddyfile; then
  echo 'import /etc/caddy/sites/*.caddy' | sudo tee -a /etc/caddy/Caddyfile >/dev/null
fi
sudo caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
sudo systemctl reload caddy
echo "Set up $site: $hosts (run ops/publish.sh $site next)"

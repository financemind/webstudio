#!/usr/bin/env bash
# EC2 user-data: install Caddy as the public HTTPS front for the builder.
# The launch command replaces __HOSTNAME__ with ws.<elastic-ip-with-dashes>.sslip.io.
# Caddy gets a Let's Encrypt certificate on its own once ports 80/443 reach it.
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y caddy
cat >/etc/caddy/Caddyfile <<'EOF'
__HOSTNAME__ {
	encode gzip
	reverse_proxy 127.0.0.1:3000
}
EOF
systemctl enable caddy
systemctl restart caddy

#!/usr/bin/env bash
# EC2 user-data: install Caddy as the public HTTPS front for the builder.
# The launch command replaces __IPDASH__ with the Elastic IP written with
# dashes (13-63-226-149), so the builder lives at ws.<ipdash>.sslip.io.
#
# Webstudio opens each project on its own subdomain,
# p-<project-uuid>-dot-ws.<ipdash>.sslip.io. sslip.io can't give us a wildcard
# certificate, so Caddy fetches one certificate per project name on first use
# (on-demand TLS), and only for names the local "ask" check allows.
#
# The same services also answer on webstudio.financemind.com (DNS: an A record
# for it and for *.webstudio.financemind.com). There the builder is
# webstudio.financemind.com, projects are p-<uuid>.webstudio.financemind.com,
# the CMS is cms.webstudio.financemind.com. ops/caddy-reload.sh re-renders this
# Caddyfile on a running box.
# Safe to re-run: it rewrites the Caddyfile and restarts Caddy.
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y caddy
cat >/etc/caddy/Caddyfile <<'EOF'
{
	on_demand_tls {
		ask http://127.0.0.1:5555/check
	}
}

ws.__IPDASH__.sslip.io, webstudio.financemind.com {
	encode gzip
	reverse_proxy 127.0.0.1:3000
}

cms.__IPDASH__.sslip.io, cms.webstudio.financemind.com {
	encode gzip
	@public {
		path /api/public/* /api/media/file/*
		method GET HEAD OPTIONS
	}
	handle @public {
		reverse_proxy 127.0.0.1:3001
	}
	handle {
		respond 404
	}
}

https://*.__IPDASH__.sslip.io, https://*.webstudio.financemind.com {
	tls {
		on_demand
	}
	encode gzip
	reverse_proxy 127.0.0.1:3000
}

# Published sites (ops/site-setup.sh writes one file per site).
import /etc/caddy/sites/*.caddy

# Only project names may get a certificate.
http://127.0.0.1:5555 {
	bind 127.0.0.1
	@project expression `{query.domain}.matches("^p-[0-9a-f-]{36}-dot-ws\\.__IPDASH__\\.sslip\\.io$") || {query.domain}.matches("^p-[0-9a-f-]{36}\\.webstudio\\.financemind\\.com$")`
	respond @project 200
	respond 404
}
EOF
mkdir -p /etc/caddy/sites
caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
systemctl enable caddy
systemctl restart caddy

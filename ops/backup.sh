#!/usr/bin/env bash
# Make a full backup of the Velvic box (builder, CMS, site export token, Caddy) before shutting it down.
# Run as ubuntu on the box:  ops/backup.sh [name]   (default name: velvic-backup-YYYYMMDD)
# Writes ~/<name>/ and ~/<name>.tar.gz. ops/restore.sh and RESTORE.md read this layout.
# The archive holds secrets and client content: keep it off git, copy it down through SSM (RESTORE.md step 4, reversed).
set -euo pipefail
umask 077
NAME="${1:-velvic-backup-$(date +%Y%m%d)}"
B="$HOME/$NAME"; rm -rf "$B"; mkdir -p "$B/secrets"

# Builder database: a full dump (fallback) and the public rows only (what restore.sh loads onto a fresh, migrated db).
cd ~/webstudio; source ops/lib.sh; ops_backend_init
wexec() { builder_compose exec -T db sh -c "PGPASSWORD=\"\$POSTGRES_PASSWORD\" $1"; }
wexec 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner' | gzip >"$B/webstudio-full.sql.gz"
wexec 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --schema=public --data-only --disable-triggers --no-owner' | gzip >"$B/webstudio-public-data.sql.gz"
wexec 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc "select count(*) from \"Project\" where \"isDeleted\"=false"' >"$B/webstudio-project-count.txt" || true
tar -C apps/builder/public/cgi -czf "$B/webstudio-assets.tar.gz" asset
cp apps/builder/.env.development "$B/secrets/webstudio.env.development"
[ -f apps/builder/.env ] && cp apps/builder/.env "$B/secrets/webstudio.env" || true
git rev-parse HEAD >"$B/webstudio.sha"

# CMS database, media and env.
cd ~/velvic-cms; source ops/lib.sh
cms_compose exec -T db pg_dump -U velvic -d velvic_cms --no-owner | gzip >"$B/velvic-cms.sql.gz"
tar -C /var/lib/velvic-cms -czf "$B/velvic-cms-media.tar.gz" media
cp .env "$B/secrets/velvic-cms.env"
git rev-parse HEAD >"$B/velvic-cms.sha"

# Site export token and Caddy config (for reference; the scripts recreate Caddy).
tar -C ~/.config -czf "$B/secrets/webstudio-nodejs-config.tar.gz" webstudio-nodejs
sudo cat /etc/caddy/Caddyfile >"$B/Caddyfile"
for f in /etc/caddy/sites/*.caddy; do [ -e "$f" ] && sudo cat "$f" >"$B/$(basename "$f")"; done

cd ~; tar -czf "$NAME.tar.gz" "$NAME"
for f in "$B"/*.gz "$B"/secrets/*.gz; do gzip -t "$f"; done
echo "Builder projects: $(cat "$B/webstudio-project-count.txt")"
echo "CMS tables: $(zcat "$B/velvic-cms.sql.gz" | grep -c '^COPY')"
sha256sum "$NAME.tar.gz"; ls -la "$NAME.tar.gz"

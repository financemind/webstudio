#!/usr/bin/env bash
# Load a shutdown backup (ops/RESTORE.md) into a box where both repos are set up and deployed once.
# Run as ubuntu on the box:  ops/restore.sh ~/velvic-backup-20261208
# Replaces both databases, the builder's uploaded assets and the CMS media. Env files and the
# site export token are copied by hand before deploying (RESTORE.md), not here.
set -euo pipefail
B="$(cd "$1" && pwd)"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CMS_DIR=/home/ubuntu/velvic-cms
# Saved pages that still call the CMS on the old Elastic IP's sslip.io name get the real name.
OLD_CMS='cms\.13-63-226-149\.sslip\.io'
NEW_CMS="${NEW_CMS:-cms.webstudio.financemind.com}"

for f in webstudio-public-data.sql.gz webstudio-assets.tar.gz velvic-cms.sql.gz velvic-cms-media.tar.gz; do
  [ -s "$B/$f" ] || { echo "Missing $B/$f" >&2; exit 1; }
done

sites="$(systemctl list-units --plain --no-legend --state=running 'velvic-site@*' | awk '{print $1}')"
sudo systemctl stop webstudio-builder velvic-cms $sites

# Builder database: empty the public schema the migrations made, then load the saved rows.
(
  source "$here/lib.sh"
  ops_backend_init
  wpsql() { builder_compose exec -T db sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" psql -q -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'; }
  wpsql <<'SQL'
DO $$ DECLARE r record; BEGIN
  FOR r IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('TRUNCATE public.%I CASCADE', r.tablename);
  END LOOP;
END $$;
SQL
  gunzip -c "$B/webstudio-public-data.sql.gz" | sed "s/$OLD_CMS/$NEW_CMS/g" | wpsql
  echo "Builder projects: $(echo 'select count(*) from "Project" where "isDeleted" = false' | builder_compose exec -T db sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" psql -At -U "$POSTGRES_USER" -d "$POSTGRES_DB"')"
)
mkdir -p "$here/../apps/builder/public/cgi"
rm -rf "$here/../apps/builder/public/cgi/asset"
tar -C "$here/../apps/builder/public/cgi" -xzf "$B/webstudio-assets.tar.gz"

# CMS database and media.
(
  source "$CMS_DIR/ops/lib.sh"
  cms_compose exec -T db psql -q -U velvic -d postgres -c 'DROP DATABASE IF EXISTS velvic_cms WITH (FORCE)'
  cms_compose exec -T db psql -q -U velvic -d postgres -c 'CREATE DATABASE velvic_cms'
  gunzip -c "$B/velvic-cms.sql.gz" | cms_compose exec -T db psql -q -v ON_ERROR_STOP=1 -U velvic -d velvic_cms >/dev/null
  echo "CMS items: $(cms_compose exec -T db psql -At -U velvic -d velvic_cms -c 'select count(*) from cms_items')"
)
sudo rm -rf /var/lib/velvic-cms/media
sudo tar -C /var/lib/velvic-cms -xzf "$B/velvic-cms-media.tar.gz"
sudo chown -R ubuntu:ubuntu /var/lib/velvic-cms

sudo systemctl start velvic-cms webstudio-builder
[ -z "$sites" ] || sudo systemctl start $sites
echo "Restored from $B"

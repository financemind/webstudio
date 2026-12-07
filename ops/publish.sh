#!/usr/bin/env bash
# Publish a site from the builder: export the saved project, generate and
# build the site, restart its service. Run on the box as ubuntu:
#   cd ~/webstudio && ops/publish.sh senzime-test
# Needs a one-time `link` with a view-only share link (see ops/README.md).
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "$here/lib.sh"
site="${1:?usage: ops/publish.sh <site>}"
[[ "$site" =~ ^[a-z0-9-]+$ ]] || { echo "Site names are lowercase letters, digits and dashes" >&2; exit 1; }
dir="$OPS_ROOT/sites/$site"
cli="$OPS_ROOT/packages/cli/local.js"
[ -f "$dir/.webstudio/config.json" ] || { echo "$site is not linked; see ops/README.md (Publish a site)" >&2; exit 1; }

cd "$dir"
node "$cli" sync
node "$cli" build --template docker --template .template
# The CLI rewrites package.json and .gitignore; keep the committed versions so
# git pull stays clean. Warn when the generated package.json would differ.
# Compared as JSON: the committed file is formatted by the pre-commit hook.
if ! git -C "$OPS_ROOT" show "HEAD:sites/$site/package.json" | node -e '
  const fs = require("node:fs");
  const committed = JSON.stringify(JSON.parse(fs.readFileSync(0, "utf8")));
  const generated = JSON.stringify(JSON.parse(fs.readFileSync(process.argv[1], "utf8")));
  process.exit(committed === generated ? 0 : 1);
' "$dir/package.json"; then
  echo "Warning: the CLI generated a different sites/$site/package.json; commit it from a local publish." >&2
fi
git -C "$OPS_ROOT" checkout -- "sites/$site"

cd "$OPS_ROOT"
# Braces are needed for a path selector with ^... (all workspace dependencies).
pnpm --filter="{./sites/$site}^..." build
pnpm --filter="./sites/$site" build
sudo systemctl restart "velvic-site@$site"

port="$(sed -n 's/^PORT=//p' "$dir/site.env")"
for _ in $(seq 1 20); do
  code="$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:${port}/" || true)"
  if [ "$code" = 200 ]; then
    echo "Published $site"
    exit 0
  fi
  sleep 1
done
echo "$site did not answer 200 on / within 20 s (last: ${code:-none}); see: journalctl -u velvic-site@$site -n 100" >&2
exit 1

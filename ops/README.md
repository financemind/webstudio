# Running Velvic (our Webstudio fork)

> **Parked since 2026-12-08.** The box, its disk and the Elastic IP are deleted, and the DNS records are removed. Nothing below runs until it is rebuilt: follow [`RESTORE.md`](RESTORE.md) (backup on Amin's Mac, tested restore). The instance id and IP below are the old ones.

Builder for Amin and Sonja on one EC2 (eu-north-1, instance `i-017f6d45a24954929`).
Public at **https://webstudio.financemind.com** (projects open at `p-<uuid>.webstudio.financemind.com`); the old name `https://ws.13-63-226-149.sslip.io` still works. Elastic IP `13.63.226.149`, Caddy with Let's Encrypt. DNS: A records for `webstudio.financemind.com` and `*.webstudio.financemind.com`. Caddy's config is the template in `ops/user-data.sh`; after changing it, run `ops/caddy-reload.sh` on the box.
Security group opens only 80/443. Admin access is AWS SSM only (no SSH).
Design: sweden-hq `docs/superpowers/specs/2026-12-06-webstudio-fork-design.md` (decisions 030–032).

## Sign in

"Login with Secret": the `AUTH_SECRET` from `apps/builder/.env.development` on the server, plus your own email.
The secret is the only lock on a public page. Share it only through a password manager.

Read it (in your own terminal, needs `aws login`):

```bash
cid=$(aws ssm send-command --region eu-north-1 --instance-ids i-017f6d45a24954929 --document-name AWS-RunShellScript --parameters 'commands=["grep ^AUTH_SECRET= /home/ubuntu/webstudio/apps/builder/.env.development"]' --query Command.CommandId --output text); sleep 5; aws ssm get-command-invocation --region eu-north-1 --instance-id i-017f6d45a24954929 --command-id "$cid" --query StandardOutputContent --output text
```

## Run a command on the server

```bash
aws ssm send-command --region eu-north-1 --instance-ids i-017f6d45a24954929 --document-name AWS-RunShellScript --parameters 'commands=["sudo -u ubuntu -H bash -lc \"cd ~/webstudio && git log --oneline -1\""]'
```

Then read the output with `aws ssm get-command-invocation --region eu-north-1 --instance-id i-017f6d45a24954929 --command-id <id>`.
For an interactive shell: install the Session Manager plugin (`brew install --cask session-manager-plugin`), then `aws ssm start-session --region eu-north-1 --target i-017f6d45a24954929`.

## Deploy a change

1. Push to `main` of financemind/webstudio.
2. On the server as `ubuntu`: `cd ~/webstudio && ops/deploy.sh` (through SSM as above, with an executionTimeout of about 1800 s). It prints `Deployed <sha>`.
   Before migrating, it dumps the database to `~/backups/webstudio-<UTC>.sql.gz` (newest 5 kept; skipped on a first deploy).
   If the new build does not answer `/login` or serve an asset, it rolls back by itself: points `build` at the previous directory, restarts the service, prints `Rolled back to <dir>` and exits 1.
   `ops/build.sh` builds into `apps/builder/build.a` or `build.b` and flips the `build` symlink, so a failed build leaves the running one alone. To roll back by hand, point `build` at the other directory and running `sudo systemctl restart webstudio-builder`.

If the service won't start after a deploy (for example a migration crashed and left a lock), read `journalctl -u webstudio-builder -n 100`. Restore a dump with `gunzip -c ~/backups/<file> | docker compose ... exec -T db psql` only after taking an EC2 snapshot.

## Network and secrets

- Everything listens on loopback: the builder binds `HOST=127.0.0.1` (port 3000, behind Caddy), and Postgres and PostgREST are published on `127.0.0.1` only (`ops/compose.loopback.yaml`).
- `ops/start-builder.sh` serves with `ops/serve.mjs` (remix-serve plus express `trust proxy`) so the https origin from Caddy is seen.
- `AUTH_SECRET`, `AUTH_WS_CLIENT_ID` and `AUTH_WS_CLIENT_SECRET` must be in `apps/builder/.env.development` (`ops/new-env.sh` writes them). Start refuses if `AUTH_SECRET` is `0000` or under 32 characters, or `AUTH_WS_CLIENT_SECRET` is missing, `12345678` or under 32 characters. The WS client secret signs collab tokens and OAuth codes.

## Local development

`pnpm install && pnpm --filter='@webstudio-is/builder^...' build && pnpm dev` → https://wstd.dev:5173 (secret `0000`). Don't init submodules.
On a fresh local volume, run `ops/backend-up.sh` once before `pnpm dev`: upstream's schema snapshot doesn't load on the db image, and our script creates the schema with migrations instead.

## Security

- Rotate the secret if it may have leaked: on the server, set a new `AUTH_SECRET` (for example `openssl rand -hex 32`) in `apps/builder/.env.development`, then `sudo systemctl restart webstudio-builder`.
- Take the builder off the internet: `sudo systemctl stop caddy` (back with `sudo systemctl start caddy`).

## Stop and start the server (save money)

- Stop: `aws ec2 stop-instances --region eu-north-1 --instance-ids <id>`. A stopped box still pays for its disk and Elastic IP (about $7 a month for 40 GB).
- Start: `aws ec2 start-instances --region eu-north-1 --instance-ids <id>` (the builder and Caddy come back by themselves; the Elastic IP stays).
- To pay nothing, park it instead: back up, delete, rebuild later (`RESTORE.md`).

## Snapshot before big changes or upstream merges

```bash
aws ec2 create-snapshot --region eu-north-1 --volume-id $(aws ec2 describe-instances --region eu-north-1 --instance-ids i-017f6d45a24954929 --query 'Reservations[0].Instances[0].BlockDeviceMappings[0].Ebs.VolumeId' --output text) --description "webstudio before <what>"
```

## Sync upstream (monthly)

`git fetch upstream && git merge upstream/main`, then `ops/test.sh`, `pnpm dev` locally, push, deploy.
Our changes to upstream code: `apps/builder/vite.config.ts` (`WEBSTUDIO_SELF_HOSTED`, `WEBSTUDIO_BUILD_DIR`), `pnpm-workspace.yaml` (`sites/*`), two internal operations registered in `packages/project-build/src/runtime/registry.ts` and `output-schemas.ts` (`system.createCmsTemplatePage`, `system.insertCmsList`), and the Investors group in `apps/builder/app/builder/features/components/components.tsx`. Read `apps/builder/backend/lib.sh` for changes: our `ops/` scripts call its functions.

## CMS

The builder has a CMS tab in the left sidebar. The panel calls `/rest/cms/*` on the project host. The builder server calls Payload at `CMS_INTERNAL_URL` with `CMS_API_KEY` plus the `x-velvic-project` header (the key never reaches the browser). Without `CMS_INTERNAL_URL` the routes answer 404 and the panel says "CMS is not configured". The builder refuses to start if `CMS_INTERNAL_URL` is set and `CMS_API_KEY` is empty. The backend runbook is in financemind/velvic-cms `ops/README.md`.

Permits: view reads, edit works with items (create, save, publish, schedule, media), build edits collections and fields, admin hard-deletes a collection.

Build and higher also get:

- **Add list to page** and **Create template page** in a collection's items view. Both add a Resource that reads the public CMS API (`CMS_PUBLIC_URL/api/public/<projectId>/<collection>`), so the page shows published items only. Swedish paths are `/<collection>` and English ones `/en/<collection>`; each page has a fixed `?locale=` and page language. The list goes in a grid box ("List", columns of at least 260px) through the internal `system.insertCmsList` (`cms-list.ts`), and the template page through `system.createCmsTemplatePage` (`cms-template.ts`), both in `packages/project-build/src/runtime/`, so each is one undo step. Re-read `runtime-ui.ts`, `cms-list.ts` and `cms-template.ts` on each upstream sync.
- **Import from Webflow CSV** in collection settings. Items arrive as drafts matched by slug, references are matched by slug, and images are copied into the CMS only from the four Webflow CDN hosts (`apps/builder/app/services/cms/webflow.ts`), through `cms-image-fetch.server.ts`, which pins connections to public addresses. Import one language at a time, and import reference targets (e.g. authors) before the collections that point at them.
  - **Image hosts:** the import view also lists up to 5 extra hosts (pre-filled from the image columns, https only). They go through the same checks: https on 443, public addresses only, pinned connections, redirects re-checked.
- **Publish all drafts** in a collection's items view, in batches of 50, oldest first. Items with a pending scheduled publish are skipped and listed, so an embargo holds. Items that fail validation are listed with the reason; required fields are checked for the default locale only, as with a single publish.
- **Lists** (Add list): the order defaults to the first date field, newest first ("Recently added" and "First added" are the CMS creation times). A list can filter on one option or switch field (`where[<key>]=<value>`) and show only upcoming dates (`where[<key>][gte]=today`, Stockholm date). Cards offer an image shape (wide 16:9, square, portrait 4:5) and link text in the page language ("Läs mer" / "Read more").
- **Dates** come pre-formatted from the CMS per locale (`_formatted.<key>`, e.g. "1 december 2026"); cards and template pages fall back to the raw value.

- **Investors blocks** (Components panel, group "Investors"): shown when the project's CMS has the IR collections (velvic-cms `irSettings`, see its `ops/README.md`). Insider transactions, Share facts, Largest shareholders and Financial calendar each insert on click, at the selection, in the page's language, through `system.insertCmsList` (`ir-blocks.ts`, `ir-insert.ts`). Dragging them onto the canvas is not supported. Collections the IR jobs fill (`source` `fi-insider`, `mfn-shares`) are read-only in the CMS panel ("Synced from FI/MFN"); velvic-cms refuses edits too.

Not product gaps, found in the Senzime test build:

- **Shared header and footer:** use the Slot component, not a copy per page.
- **Fonts:** an upload makes one family per font file's name table, so Medium and SemiBold can become separate families. Prefer a variable font, or one file per family. Setting the font once on Global root covers every page (checked 2026-12-07), so there is no need to set it per page.
- **Pasted HTML** has no mobile styles; set them in the builder.

## Publish a site

The builder's own Publish button needs Webstudio's cloud and does nothing here. Sites are published from the box instead, one folder per site in `sites/` (a pnpm workspace package, like upstream's `fixtures/`):

- `sites/<site>/` keeps only `package.json`, `site.env` (port and image hosts, no secrets) and `.template/` (points the runtime packages at this repo, `workspace:*`). The exported project, generated app and build are git-ignored.
- Each site runs as `velvic-site@<site>` (`ops/velvic-site@.service`, react-router-serve on 127.0.0.1) behind Caddy at `https://<site>.13-63-226-149.sslip.io` plus any `PUBLIC_HOSTS` in its `site.env` (e.g. `senzime.webstudio.financemind.com`), with `X-Robots-Tag: noindex, nofollow`. CMS lists and template pages read the public CMS API on each request, so publishing in the CMS shows up without a rebuild.
- **New site** (once): add `sites/<site>/` with those three files, run `pnpm install` and commit the lockfile, deploy. Then on the box, in `sites/<site>`, run `node ../../packages/cli/local.js link --link '<share link>'` with a **view-only** share link from the builder's Share dialog (the token lands in `~/.config/webstudio-nodejs/`, never in git; revoke it in Share). Last, `ops/site-setup.sh <site>` installs the unit and the Caddy host.
- **Publish** after changes in the builder: `cd ~/webstudio && ops/publish.sh <site>` through SSM (a few minutes). It exports the saved project, generates and builds the site, restarts the service and prints `Published <site>`. The site is down for a few seconds during the restart.
- Root `pnpm build` and `pnpm -r typecheck` now include `sites/*`; our scripts don't use them.

## Not set up on purpose

CI, S3, email, offsite backups (only the local dumps above and EBS snapshots), client access. Client access would need OAuth with an allowlist and publishing this fork's source (AGPL §13).

## Commit quirk

Commits that only touch `docs/` or `fixtures/*/.webstudio/data.json` fail the pre-commit hook: oxfmt ignores those paths, so nano-staged finds no target file. Run `oxfmt` by hand if needed, then commit with `SKIP_SIMPLE_GIT_HOOKS=1`.

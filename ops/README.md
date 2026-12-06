# Running our Webstudio fork

Builder for Amin and Sonja on one EC2 (eu-north-1, instance `i-017f6d45a24954929`).
Public at **https://ws.13-63-226-149.sslip.io** (Elastic IP `13.63.226.149`, Caddy with Let's Encrypt).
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
   `ops/build.sh` builds into `apps/builder/build.a` or `build.b` and flips the `build` symlink, so a failed build leaves the running one alone. Roll back by pointing `build` at the other directory and running `sudo systemctl restart webstudio-builder`.

## Local development

`pnpm install && pnpm --filter='@webstudio-is/builder^...' build && pnpm dev` → https://wstd.dev:5173 (secret `0000`). Don't init submodules.
On a fresh local volume, run `ops/backend-up.sh` once before `pnpm dev`: upstream's schema snapshot doesn't load on the db image, and our script creates the schema with migrations instead.

## Security

- Rotate the secret if it may have leaked: on the server, set a new `AUTH_SECRET` (for example `openssl rand -hex 32`) in `apps/builder/.env.development`, then `sudo systemctl restart webstudio-builder`.
- Take the builder off the internet: `sudo systemctl stop caddy` (back with `sudo systemctl start caddy`).

## Stop and start the server (save money)

- Stop: `aws ec2 stop-instances --region eu-north-1 --instance-ids i-017f6d45a24954929`
- Start: `aws ec2 start-instances --region eu-north-1 --instance-ids i-017f6d45a24954929` (the builder and Caddy come back by themselves; the Elastic IP stays)

## Snapshot before big changes or upstream merges

```bash
aws ec2 create-snapshot --region eu-north-1 --volume-id $(aws ec2 describe-instances --region eu-north-1 --instance-ids i-017f6d45a24954929 --query 'Reservations[0].Instances[0].BlockDeviceMappings[0].Ebs.VolumeId' --output text) --description "webstudio before <what>"
```

## Sync upstream (monthly)

`git fetch upstream && git merge upstream/main`, then `ops/test.sh`, `pnpm dev` locally, push, deploy.
Our changes to upstream code: `apps/builder/vite.config.ts` (`WEBSTUDIO_SELF_HOSTED`, `WEBSTUDIO_BUILD_DIR`). Read `apps/builder/backend/lib.sh` for changes: our `ops/` scripts call its functions.

## Not set up on purpose

Publishing, CI, S3, email, backups beyond snapshots, client access. Client access would need OAuth with an allowlist and publishing this fork's source (AGPL §13).

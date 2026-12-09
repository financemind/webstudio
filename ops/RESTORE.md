# Velvic is parked: how to bring it back

On 2026-12-08 the Velvic box (builder, CMS, published Senzime test site) was shut down so nothing costs money.
Decision: sweden-hq `context/decisions.md` 039.

## What was removed and what is kept

Removed (they cost money):

- EC2 `i-017f6d45a24954929` (`webstudio-builder`, t3.large) and its 40 GB gp3 disk.
- Elastic IP `13.63.226.149`. A new box gets a **new** IP.
- DNS A records `webstudio` and `*.webstudio` in the `financemind.com` zone at DigitalOcean (removed so nobody who later gets the old IP can serve on our names).
- The GitHub deploy key `ec2-velvic-cms` on financemind/velvic-cms (its private key was on the box).

Kept (free), all in eu-north-1, account `154458646379`:

- Security group `sg-06c32330c036c2597` (`webstudio-builder`, 80 and 443 open).
- Instance profile and role `webstudio-builder-ssm` (AmazonSSMManagedInstanceCore).
- Both repos on GitHub: financemind/webstudio (this fork) and financemind/velvic-cms.

The account is shared with FinanceMind. Everything named `financemind-*` belongs to FinanceMind: don't touch it.

## The backup

On Amin's Mac: `~/Documents/Backups/velvic-2026-12-08/velvic-backup-20261208.tar.gz`
(6.8 MB, sha256 `d04789041afe8fe68ddff8097caae3e135e0c33235fce7d0e69bf1cd99ca9795`), also unpacked next to it. Not in git: it holds secrets and client content. One copy only, on purpose: if it is lost, rebuild empty (`ops/new-env.sh` instead of the saved env) and redo the Senzime test build.

| File                                     | What                                                                       |
| ---------------------------------------- | -------------------------------------------------------------------------- |
| `webstudio-public-data.sql.gz`           | Builder database, `public` schema rows only (what `ops/restore.sh` loads)  |
| `webstudio-full.sql.gz`                  | Builder database, full dump (fallback)                                     |
| `webstudio-assets.tar.gz`                | Builder uploads (`apps/builder/public/cgi/asset`)                          |
| `velvic-cms.sql.gz`                      | CMS database `velvic_cms` (full)                                           |
| `velvic-cms-media.tar.gz`                | CMS media (`/var/lib/velvic-cms/media`)                                    |
| `secrets/webstudio.env.development`      | Builder env (`AUTH_SECRET`, db passwords, `CMS_API_KEY`, …)                |
| `secrets/webstudio.env`                  | Copy of the tracked `apps/builder/.env` (upstream defaults, for reference) |
| `secrets/velvic-cms.env`                 | CMS env (`PAYLOAD_SECRET`, db password, …)                                 |
| `secrets/webstudio-nodejs-config.tar.gz` | The site export's view-only share token (`~/.config/webstudio-nodejs`)     |
| `Caddyfile`, `senzime-test.caddy`        | Caddy config as it ran (for reference; scripts recreate it)                |
| `webstudio.sha`, `velvic-cms.sha`        | Commits that ran: webstudio `89a6b2b60`, velvic-cms `00dc9eb`              |

Contents at shutdown: 2 builder projects ("Senzime (test)" and "test"), 9 CMS collections, 114 items, 34 media files, IR settings for Senzime.

The full restore path (upload through SSM, `ops/restore.sh`, `ops/publish.sh`) was tested on the live box before shutdown: same counts, and the Senzime pages served the restored data.

## Bring it back (about an hour)

Needs `aws login` on the Mac and the Session Manager plugin (`brew install --cask session-manager-plugin`).

1. **IP.** `aws ec2 allocate-address --region eu-north-1 --tag-specifications 'ResourceType=elastic-ip,Tags=[{Key=Name,Value=webstudio-builder}]'`. Note the IP and the allocation id. `IPDASH` is the IP with dashes (e.g. `13-63-226-149`).
2. **DNS** at DigitalOcean (`financemind.com`): A records `webstudio` and `*.webstudio` to the new IP.
3. **Box.** Ubuntu 24.04, same size as before:
   ```bash
   ami=$(aws ssm get-parameter --region eu-north-1 --name /aws/service/canonical/ubuntu/server/24.04/stable/current/amd64/hvm/ebs-gp3/ami-id --query Parameter.Value --output text)
   ud=$(mktemp); sed "s/__IPDASH__/$IPDASH/g" ops/user-data.sh >"$ud"
   iid=$(aws ec2 run-instances --region eu-north-1 --image-id "$ami" --instance-type t3.large \
     --security-group-ids sg-06c32330c036c2597 --iam-instance-profile Name=webstudio-builder-ssm \
     --block-device-mappings 'DeviceName=/dev/sda1,Ebs={VolumeSize=40,VolumeType=gp3,DeleteOnTermination=true}' \
     --user-data "file://$ud" --metadata-options HttpTokens=required \
     --tag-specifications 'ResourceType=instance,Tags=[{Key=Name,Value=webstudio-builder}]' \
     --query 'Instances[0].InstanceId' --output text)
   aws ec2 wait instance-running --region eu-north-1 --instance-ids "$iid"
   aws ec2 associate-address --region eu-north-1 --instance-id "$iid" --allocation-id <allocation id>
   ```
   Then replace `i-017f6d45a24954929` with the new id in both repos' `ops/README.md` and in this file.
4. **Copy the backup up.** On the box (through SSM, as `ubuntu`), get the receiver and start it:
   `curl -fsSLo /tmp/receive-file.py https://raw.githubusercontent.com/financemind/webstudio/main/ops/receive-file.py && timeout 900 python3 /tmp/receive-file.py /home/ubuntu/velvic-backup.tar.gz`
   (run it in the background, e.g. `nohup … &`). On the Mac:
   ```bash
   aws ssm start-session --region eu-north-1 --target "$iid" --document-name AWS-StartPortForwardingSession --parameters 'portNumber=["8765"],localPortNumber=["58765"]'
   ```
   and in another terminal `curl -fT ~/Documents/Backups/velvic-2026-12-08/velvic-backup-20261208.tar.gz http://127.0.0.1:58765/` (prints nothing, exit 0). Check the sha256 on the box, then `mkdir -m 700 ~/restore && tar -C ~/restore -xzf ~/velvic-backup.tar.gz`.
5. **Builder.** On the box: `sudo -u ubuntu -H bash -c 'curl -fsSL https://raw.githubusercontent.com/financemind/webstudio/main/ops/setup-server.sh | bash'`. Then, as `ubuntu`, copy `~/restore/velvic-backup-20261208/secrets/webstudio.env.development` to `~/webstudio/apps/builder/.env.development` (instead of `ops/new-env.sh`, so the sign-in secret and the CMS key stay the same), and run `cd ~/webstudio && ops/deploy.sh`.
6. **CMS.** New deploy key: on the box `ssh-keygen -t ed25519 -N '' -f ~/.ssh/velvic-cms-deploy && ssh-keyscan github.com >> ~/.ssh/known_hosts`, write `~/.ssh/config` (`Host github.com` / `IdentityFile ~/.ssh/velvic-cms-deploy` / `IdentitiesOnly yes`), and add the `.pub` as a read-only deploy key: `gh repo deploy-key add <file> -R financemind/velvic-cms -t ec2-velvic-cms`. Then run velvic-cms `ops/setup-server.sh`, copy `secrets/velvic-cms.env` to `~/velvic-cms/.env`, and `cd ~/velvic-cms && ops/deploy.sh`.
7. **Data.** `cd ~/webstudio && ops/restore.sh ~/restore/velvic-backup-20261208`. It prints the project and item counts (2 and 114). It also rewrites saved pages that still call `cms.13-63-226-149.sslip.io` to `cms.webstudio.financemind.com`.
8. **Site.** `tar -C ~/.config -xzf ~/restore/velvic-backup-20261208/secrets/webstudio-nodejs-config.tar.gz`, then `ops/site-setup.sh senzime-test` and `ops/publish.sh senzime-test`.
9. **Check.** Sign in at https://webstudio.financemind.com with the same secret, open "Senzime (test)", and open https://senzime.webstudio.financemind.com/en/investors. The IR jobs run by themselves (insiders at 06:00 and 18:00 UTC, share facts every 30 minutes).
10. **Clean up.** `rm -rf ~/restore ~/velvic-backup.tar.gz` on the box.

## Tools and things learned while parking

- `ops/ssm-run.sh` runs a command on the box from the Mac through SSM (`INSTANCE_ID=i-… ops/ssm-run.sh '<cmd>'`). Send multi-line scripts base64-encoded (example in the script); zsh quoting breaks them otherwise.
- `ops/backup.sh` made this backup. Run it again before the next shutdown, then copy the archive down the same way it goes up (port forward, reversed).
- The full builder dump does not load into the stock postgres image (it references Supabase roles). That is why `restore.sh` truncates the migrated tables and loads the `public` rows only. The pg_dump warnings about circular foreign keys are harmless with `--disable-triggers`.
- `curl` to the builder's `/login` gets 403 without `-H 'Sec-Fetch-Mode: navigate'` (cross-origin protection). Not a fault.
- A port forward fails if something on the box already listens on 8765: kill it first.

The old sslip.io names follow the IP (`ws.<IPDASH>.sslip.io`), so they change with it. Only the `financemind.com` names stay the same.

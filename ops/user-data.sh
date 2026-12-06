#!/usr/bin/env bash
# EC2 user-data: join the tailnet with Tailscale SSH. The launch command
# replaces __TS_AUTHKEY__ with a one-off, expiring auth key.
set -euo pipefail
curl -fsSL https://tailscale.com/install.sh | sh
tailscale up --authkey "__TS_AUTHKEY__" --ssh --hostname webstudio-builder

#!/usr/bin/env bash
# One-off setup of a fresh Ubuntu 24.04 box. Idempotent. Run as user ubuntu, for example through SSM:
#   sudo -u ubuntu -H bash -c 'curl -fsSL https://raw.githubusercontent.com/financemind/webstudio/main/ops/setup-server.sh | bash'
set -euo pipefail

main() {
  repo_url="https://github.com/financemind/webstudio.git"
  dir="/home/ubuntu/webstudio"

  if ! command -v docker >/dev/null; then
    curl -fsSL https://get.docker.com | sudo sh
  fi
  sudo usermod -aG docker ubuntu

  if ! grep -q '^v22\.' <<<"$(node --version 2>/dev/null || true)"; then
    nodesource="$(mktemp)"
    curl -fsSL https://deb.nodesource.com/setup_22.x -o "$nodesource"
    sudo -E bash "$nodesource" </dev/null
    rm -f "$nodesource"
    sudo DEBIAN_FRONTEND=noninteractive apt-get install -y nodejs </dev/null
  fi
  sudo corepack enable
  corepack prepare pnpm@9.14.4 --activate

  if ! grep -q /swapfile <<<"$(swapon --show)"; then
    sudo fallocate -l 4G /swapfile
    sudo chmod 600 /swapfile
    sudo mkswap /swapfile
    sudo swapon /swapfile
    echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
  fi

  if [ ! -d "$dir/.git" ]; then
    git clone "$repo_url" "$dir"
  fi

  sudo cp "$dir/ops/webstudio-builder.service" /etc/systemd/system/
  sudo systemctl daemon-reload
  sudo systemctl enable webstudio-builder
  echo "Setup done. Next: ops/new-env.sh, then ops/deploy.sh (as ubuntu)"
}

main "$@"

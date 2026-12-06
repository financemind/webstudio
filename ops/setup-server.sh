#!/usr/bin/env bash
# One-off setup of a fresh Ubuntu 24.04 box. Idempotent. Run as ubuntu:
#   curl -fsSL https://raw.githubusercontent.com/financemind/webstudio/main/ops/setup-server.sh | bash
set -euo pipefail
repo_url="https://github.com/financemind/webstudio.git"
dir="/home/ubuntu/webstudio"

if ! command -v docker >/dev/null; then
  curl -fsSL https://get.docker.com | sudo sh
  sudo usermod -aG docker ubuntu
fi

if ! grep -q '^v22\.' <<<"$(node --version 2>/dev/null || true)"; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
  sudo apt-get install -y nodejs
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
echo "Setup done. Log out and back in (docker group), then run ops/new-env.sh and ops/deploy.sh"

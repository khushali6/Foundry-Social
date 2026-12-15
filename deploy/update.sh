#!/usr/bin/env bash
# Pull the latest code, rebuild and restart. Run as root on the server.
set -euo pipefail
cd /srv/foundry/app
sudo -u foundry git pull --ff-only
sudo -u foundry npm ci
sudo -u foundry npm run build
systemctl restart foundry
systemctl --no-pager status foundry | head -5

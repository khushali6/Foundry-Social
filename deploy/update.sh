#!/usr/bin/env bash
# Pull the latest code, rebuild and restart. Run as root on the server.
# Servers set up before the rename to Ovelle live in /srv/foundry with a "foundry" user and service; both layouts work.
set -euo pipefail
if [ -d /srv/ovelle/app ]; then N=ovelle; elif [ -d /srv/foundry/app ]; then N=foundry; else echo "No install found in /srv/ovelle or /srv/foundry" >&2; exit 1; fi
cd "/srv/$N/app"
sudo -u "$N" git pull --ff-only
sudo -u "$N" npm ci
sudo -u "$N" npm run build
systemctl restart "$N"
systemctl --no-pager status "$N" | head -5

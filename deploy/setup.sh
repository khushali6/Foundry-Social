#!/usr/bin/env bash
# One-time setup on a fresh Ubuntu 24.04 server (Hetzner CAX21/CAX31). Run as root:
#   curl -fsSL https://raw.githubusercontent.com/<you>/<repo>/<branch>/deploy/setup.sh | bash -s -- <git-url> <branch> <domain>
set -euo pipefail
REPO="${1:?git url}"; BRANCH="${2:-main}"; DOMAIN="${3:?domain}"

apt-get update
apt-get install -y ca-certificates curl gnupg git ffmpeg ufw debian-keyring debian-archive-keyring apt-transport-https
# Node.js 22 LTS
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt-get install -y nodejs
# Caddy (HTTPS)
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
apt-get update && apt-get install -y caddy

# Firewall: SSH and web only. The app itself listens on 127.0.0.1.
ufw allow OpenSSH && ufw allow 80 && ufw allow 443 && ufw --force enable

id foundry >/dev/null 2>&1 || useradd --system --create-home --home-dir /srv/foundry --shell /usr/sbin/nologin foundry
mkdir -p /srv/foundry/data /srv/foundry/backups
[ -d /srv/foundry/app ] || git clone -b "$BRANCH" "$REPO" /srv/foundry/app
cd /srv/foundry/app && npm ci && npm run build
[ -f /srv/foundry/foundry.env ] || { cp deploy/foundry.env.example /srv/foundry/foundry.env; sed -i "s/foundry.example.com/$DOMAIN/g" /srv/foundry/foundry.env; sed -i "s|^FOUNDRY_MASTER_KEY=$|FOUNDRY_MASTER_KEY=$(openssl rand -base64 36 | tr -d '\n/+=')|" /srv/foundry/foundry.env; }
chown -R foundry:foundry /srv/foundry && chmod 600 /srv/foundry/foundry.env

cp deploy/foundry.service /etc/systemd/system/foundry.service
sed "s/foundry.example.com/$DOMAIN/g" deploy/Caddyfile > /etc/caddy/Caddyfile
# Nightly backup at 03:17
echo "17 3 * * * foundry cd /srv/foundry/app && FOUNDRY_DATA_DIR=/srv/foundry/data /usr/bin/node scripts/backup-all.mjs /srv/foundry/backups >> /srv/foundry/backups/backup.log 2>&1" > /etc/cron.d/foundry-backup

systemctl daemon-reload && systemctl enable foundry && systemctl reload caddy || systemctl restart caddy
echo
echo "Done. Next: put your Clerk keys in /srv/foundry/foundry.env, then: systemctl start foundry"

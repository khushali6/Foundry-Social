#!/usr/bin/env bash
# One-time setup on a fresh Ubuntu 24.04 server (any VPS, e.g. Contabo Cloud VPS 4: 4 vCPU, 8 GB; see docs/CONTABO.md). Run as root:
#   curl -fsSL https://raw.githubusercontent.com/<you>/<repo>/<branch>/deploy/setup.sh | bash -s -- <git-url> <branch> <domain>
set -euo pipefail
REPO="${1:?git url}"; BRANCH="${2:-main}"; DOMAIN="${3:?domain}"

apt-get update
apt-get install -y ca-certificates curl gnupg git ffmpeg ufw debian-keyring debian-archive-keyring apt-transport-https build-essential python3 make openssl
# Node.js 22 LTS
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt-get install -y nodejs
# Caddy (HTTPS)
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
apt-get update && apt-get install -y caddy

# Firewall: SSH and web only. The app itself listens on 127.0.0.1.
ufw allow OpenSSH && ufw allow 80 && ufw allow 443 && ufw --force enable

id ovelle >/dev/null 2>&1 || useradd --system --create-home --home-dir /srv/ovelle --shell /usr/sbin/nologin ovelle
mkdir -p /srv/ovelle/data /srv/ovelle/backups
[ -d /srv/ovelle/app ] || git clone -b "$BRANCH" "$REPO" /srv/ovelle/app
cd /srv/ovelle/app && npm ci && npm run build
[ -f /srv/ovelle/ovelle.env ] || { cp deploy/ovelle.env.example /srv/ovelle/ovelle.env; sed -i "s/ovelle.example.com/$DOMAIN/g" /srv/ovelle/ovelle.env; sed -i "s|^OVELLE_MASTER_KEY=$|OVELLE_MASTER_KEY=$(openssl rand -base64 36 | tr -d '\n/+=')|" /srv/ovelle/ovelle.env; }
chown -R ovelle:ovelle /srv/ovelle && chmod 600 /srv/ovelle/ovelle.env

cp deploy/ovelle.service /etc/systemd/system/ovelle.service
sed "s/ovelle.example.com/$DOMAIN/g" deploy/Caddyfile > /etc/caddy/Caddyfile
# Nightly backup at 03:17
echo "17 3 * * * ovelle cd /srv/ovelle/app && OVELLE_DATA_DIR=/srv/ovelle/data /usr/bin/node scripts/backup-all.mjs /srv/ovelle/backups >> /srv/ovelle/backups/backup.log 2>&1" > /etc/cron.d/ovelle-backup

systemctl daemon-reload && systemctl enable ovelle && systemctl reload caddy || systemctl restart caddy
echo
echo "Done. Next: put your Clerk keys in /srv/ovelle/ovelle.env, then: systemctl start ovelle"

# Running the Ovelle server on a Contabo VPS

This is the server half of `docs/PUBLISHING.md`: one small VPS runs the Ovelle backend, and Vercel serves the web pages and forwards `/api`, `/auth` and `/admin/api` to it. Nothing here has been run on a real Contabo server yet. Treat the first run as a test, and fix anything that fails before you invite people.

## What to buy

- **Cloud VPS 4** (4 vCPU, 8 GB RAM, 100 GB SSD). Check the price and the one-time setup fee at checkout: the setup fee applies to monthly terms on this plan, and its amount is not published on the plan page.
- Choose a **1-month term**, so you can leave if it does not work out.
- Add **Auto Backup** (about 1.65 EUR a month on the order page) and leave the other add-ons off.
- Image: **Ubuntu 24.04**. Region: the one closest to your users; check for a surcharge at checkout.
- Set the root password when you order. Do not share it in chat or in any file in this repo.

## 1. A web address for the server

Vercel can only forward to an `https://` address with a valid certificate, so the server needs a host name.

- With a domain: add an `A` record such as `api.yourdomain.com` that points to the server's IPv4 address.
- Without one: a service like sslip.io turns an IP into a name (for example `203-0-113-5.sslip.io`). Caddy can usually get a certificate for these. I have not tested that, and it is a stopgap, not a long-term address.

Wait until the name resolves to your server before step 3, or the certificate request fails.

## 2. Let the server read the repository

The repository is private. Deploy keys are read-only and limited to one repository.

On the server, as root:

```bash
ssh-keygen -t ed25519 -N "" -f /root/.ssh/ovelle_deploy
cat /root/.ssh/ovelle_deploy.pub
```

Paste the printed public line into GitHub: the repository's Settings, then Deploy keys, then Add deploy key, with write access off. Then tell SSH to use it:

```bash
printf 'Host github.com\n  IdentityFile /root/.ssh/ovelle_deploy\n  IdentitiesOnly yes\n' >> /root/.ssh/config
ssh -o StrictHostKeyChecking=accept-new -T git@github.com
```

The last line should greet you by the repository name. The `deploy/update.sh` script runs `git pull` as the `ovelle` user, so after setup copy the key there too (`/srv/ovelle/.ssh/`, with the same `config`, owned by `ovelle`).

## 3. Install

As root, with your branch and server host name:

```bash
git clone -b studio-transformation git@github.com:khushali6/foundry-social.git /tmp/ovelle-src
bash /tmp/ovelle-src/deploy/setup.sh git@github.com:khushali6/foundry-social.git studio-transformation api.yourdomain.com
```

It installs Node 22, FFmpeg, Caddy and a firewall (SSH, 80 and 443 only), builds the app, creates a locked-down `ovelle` user, a systemd service and a nightly backup at 03:17, and generates `OVELLE_MASTER_KEY` for you.

## 4. Fill in the settings

Edit `/srv/ovelle/ovelle.env` (for example with `nano`). Set these yourself; never paste them into chat:

| Setting | Value |
|---|---|
| `OVELLE_PUBLIC_URL` | the **Vercel** address, e.g. `https://your-app.vercel.app` (no trailing slash) |
| `OVELLE_ALLOWED_HOSTS` | the server host name from step 1, e.g. `api.yourdomain.com` (setup already fills in the host name you gave it) |
| `CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` | from the Clerk dashboard, API keys (development keys for the first test) |
| `OVELLE_ADMIN_USERS` | your own Clerk user id, so you can admit people |
| `OVELLE_ACCESS_SLOTS`, `OVELLE_ACCESS_DAYS` | 20 and 7 (already set), change if you like |
| `OVELLE_MAX_RENDERS` | leave unset. The default on 4 cores is 2 renders at once |

**Back up `OVELLE_MASTER_KEY` somewhere safe, such as a password manager.** Without it, every user's saved keys become unreadable.

Then start it:

```bash
systemctl start ovelle
systemctl status ovelle --no-pager | head
curl -s https://api.yourdomain.com/healthz
```

`/healthz` should answer `ok`. If you get a certificate error, the name from step 1 is not pointing at the server yet. Watch logs with `journalctl -u ovelle -f`.

## 5. Connect Vercel and Clerk

Follow `docs/PUBLISHING.md`: set `OVELLE_BACKEND_URL=https://api.yourdomain.com` (a bare origin) in the Vercel project, deploy, add the Vercel address as an allowed origin in Clerk, and turn on Google in Clerk's social connections.

## 6. First test, before inviting anyone

1. Open the Vercel address and sign in. You should land on the waiting page, as you are not an admin until `OVELLE_ADMIN_USERS` has your id and the service has restarted.
2. Make a brand and write a script. This needs a model key, which you add in the app settings.
3. Stop before any paid video. When everything above works, approve one short clip (about 28 credits for 4 seconds).

Let people in from the server:

```bash
sudo -u ovelle env $(cat /srv/ovelle/ovelle.env | xargs) node /srv/ovelle/app/apps/runtime/dist/auth/accessCli.js list
sudo -u ovelle env $(cat /srv/ovelle/ovelle.env | xargs) node /srv/ovelle/app/apps/runtime/dist/auth/accessCli.js admit-next
```

If the `env` line gives you trouble, the admin API in `docs/PUBLISHING.md` does the same thing.

## 7. Keep it healthy

- Update: `bash /srv/ovelle/app/deploy/update.sh`
- Backups: nightly files in `/srv/ovelle/backups`. Contabo's Auto Backup also covers the whole disk. Do a test restore before you trust either.
- Disk: each user is capped at 2 GB by default, so 20 users could use up to 40 GB of the 100 GB disk. Watch it with `df -h /`.
- A load test of 20 workspaces plus renders on a similar-size machine used about 1 GB of memory. Re-run it on this server for real numbers.

## What is still unproven

The Vercel-to-server proxy (including live progress streams), Clerk on a real domain, the real Higgsfield reply shapes, and this setup script on Contabo's image. If a step fails, send me the error text, not any key or password.

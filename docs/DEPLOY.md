# Deploying Foundry for many users (Hetzner + Clerk)

Every user brings their own AI keys. Your server only runs Foundry: projects, workflows, scheduling, rendering and publishing.

**Recommended server:** Hetzner Cloud **CAX21** (4 cores, 8 GB, ~€6.50/month) to start, **CAX31** (8 cores, 16 GB, ~€13/month) for around 1,000 weekly users. Turn on Hetzner **Backups** (+20%). You can resize later in a minute.

## 1. Before you start
- A domain (e.g. `foundry.yourname.com`).
- A Clerk **production** instance with your domain added (Clerk dashboard → Domains). Copy the `pk_live_…` and `sk_live_…` keys.
- Your code in a GitHub repository the server can clone (public, or add a deploy key for private).

## 2. Create the server
1. Hetzner Cloud → New server → **Ubuntu 24.04**, type **CAX21** (Arm), add your SSH key, enable **Backups**.
2. In your DNS, point an `A` record for your domain at the server's IP.

## 3. Install (one command)
SSH in as root and run:
```bash
git clone -b studio-transformation https://github.com/<you>/<repo>.git /tmp/foundry && bash /tmp/foundry/deploy/setup.sh https://github.com/<you>/<repo>.git studio-transformation foundry.yourname.com
```
It installs Node 22, ffmpeg and Caddy, opens only ports 22/80/443, creates a `foundry` system user, builds the app, sets up HTTPS, auto-restart and a nightly backup, and generates a master key.

## 4. Add your Clerk keys and start
```bash
nano /srv/foundry/foundry.env
```
Fill in `CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY`, then:
```bash
systemctl start foundry
```
Open `https://foundry.yourname.com`.

**Copy `FOUNDRY_MASTER_KEY` from that file to your password manager.** Without it, saved user keys cannot be decrypted after a restore.

## Updating
```bash
bash /srv/foundry/app/deploy/update.sh
```

## Staying up
- **Auto-restart:** systemd restarts Foundry if it crashes and starts it after a reboot.
- **Monitoring:** add a free monitor at UptimeRobot or Better Stack for `https://foundry.yourname.com/login`; you get an email within minutes if it goes down.
- **Backups:** Hetzner snapshots the whole server daily. In addition, `scripts/backup-all.mjs` writes a consistent archive of every workspace to `/srv/foundry/backups` each night at 03:17 and keeps 14. To copy them off the server too, install `rclone`, configure a remote (e.g. Cloudflare R2, free up to 10 GB), and add a cron line: `rclone copy /srv/foundry/backups r2:foundry-backups`.
- **Logs:** `journalctl -u foundry -f`.

## How it handles many users
- Each user's workspace opens when they sign in and closes after 30 idle minutes, so memory follows active users, not total users. Workspaces with queued jobs or research watches due are reopened automatically every 5 minutes, so schedules keep running while people are away.
- Video rendering goes through one shared queue (default: CPU cores minus two at once). Others wait their turn instead of slowing the whole server.
- Each user gets 600 requests a minute (120 writes). Tune with `FOUNDRY_RATE_PER_MIN`.

## Restoring
Stop Foundry, unpack an archive from `/srv/foundry/backups` over `/srv/foundry/data` (`tar -xzf foundry-….tar.gz` then move its contents), make sure `FOUNDRY_MASTER_KEY` is the same, and start Foundry again.

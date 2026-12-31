# Deploying to your Linux VPS (Hostinger or any other)

This guide puts Telecalling CRM on a Linux VPS you already have, next to the applications already running there. Everything runs in Docker Compose: PostgreSQL 16, Redis 7, the API, the background worker, the web app and Nginx. Files stay on the VPS disk. You don't need AWS or any paid service.

Follow the steps in order. Every command runs **on the VPS** unless it says otherwise. Nothing is deployed until you run step 7 yourself.

## Contents

1. [What you get](#1-what-you-get)
2. [Prepare the server](#2-prepare-the-server)
3. [Copy the project to the server](#3-copy-the-project-to-the-server)
4. [Choose how the CRM reaches the internet](#4-choose-how-the-crm-reaches-the-internet)
5. [Write the settings file](#5-write-the-settings-file)
6. [Check the server](#6-check-the-server)
7. [Deploy](#7-deploy)
8. [HTTPS certificate](#8-https-certificate)
9. [Backups: daily and encrypted off-site](#9-backups-daily-and-encrypted-off-site)
10. [First sign-in and settings](#10-first-sign-in-and-settings)
11. [Verify the installation](#11-verify-the-installation)
12. [Storage planning for 50 GB](#12-storage-planning-for-50-gb)
13. [Updating](#13-updating)
14. [Rollback](#14-rollback)
15. [Restore from a backup](#15-restore-from-a-backup)
16. [Day-to-day operations](#16-day-to-day-operations)
17. [Troubleshooting](#17-troubleshooting)

---

## 1. What you get

| Part | Details |
|---|---|
| Containers | `postgres`, `redis`, `migrate` (runs database migrations, then exits), `api`, `worker`, `web`, `nginx`, and `certbot` in standalone mode |
| Restart | Every service has `restart: unless-stopped`, so it comes back after a crash or a reboot |
| Health checks | PostgreSQL, Redis, API, worker, web and Nginx each have a check. Deployments wait for all of them |
| Privacy | PostgreSQL and Redis are on an internal Docker network: no published ports, no internet access, password-protected |
| Data | Plain folders under `/srv/nexzware-crm` (you can change this): `postgres/`, `redis/`, `storage/` (documents, call recordings), `backups/`, `letsencrypt/` |
| Limits | Memory limits per container, so the CRM cannot starve your other applications. Logs are capped at 50 MB per container |
| Scripts | `infrastructure/scripts/`: `preflight.sh`, `deploy.sh`, `ssl-init.sh`, `backup.sh`, `install-cron.sh`, `restore.sh`, `rollback.sh`, `status.sh` |

**What the scripts never do:**
- Touch other containers, images, networks or volumes.
- Run `docker system prune`.
- Change your firewall.
- Edit other cron jobs.
- Delete data folders.

Restores move the current files aside and never delete them.

**Load:** 1,000 new client records a day is light work for this setup. That's about 365,000 leads a year, a few gigabytes of database. Disk space is set by call recordings, not by leads. See [section 12](#12-storage-planning-for-50-gb).

## 2. Prepare the server

**Requirements:**
- Ubuntu 22.04/24.04 or Debian 12 (other Linux distributions work with the matching Docker install)
- 2 or more vCPU
- 4 GB RAM. 2 GB works with swap.
- 50 GB free disk

**On a Hostinger VPS.** These are the Hostinger-specific steps. Everything after them is the same on any VPS.
- **Operating system:** in hPanel, open the VPS. If you are installing fresh, choose a plain Ubuntu 24.04 template. Changing the OS on a VPS that already runs applications wipes it, so don't do that on yours.
- **SSH:** connect with the root password or SSH key shown in hPanel: `ssh root@your-vps-ip`.
- **Firewall:** if you use the hPanel firewall, allow TCP 22, 80 and 443 only. Do not open 5432 (PostgreSQL) or 6379 (Redis); the CRM keeps them inside Docker.
- **Domain:** in the DNS settings of your domain, add an `A` record such as `crm` pointing to the VPS IP. Check that it resolves before requesting a certificate in step 8: `dig +short crm.your-domain.com` should print the VPS IP.
- **Off-site backups:** Hostinger's VPS snapshots are kept by Hostinger, next to the server. Keep the encrypted off-site copy from step 9 as well.
- **Size:** check CPU, RAM and disk with the commands in 2.1 before choosing memory limits. The plan's figures are a ceiling shared with your other applications, not a guarantee.

**2.1 Look at what is already running.** Note the results. The CRM must not disturb any of it.

```bash
sudo ss -ltnp                         # programs listening on ports (80/443 matter, see step 4)
docker ps 2>/dev/null                 # existing containers, if Docker is installed
df -h /                               # free disk
free -h                               # memory and swap
```

**2.2 Docker Engine and the Compose plugin.** Skip this if `docker compose version` already prints version 2.20 or newer.

```bash
sudo apt update && sudo apt install -y ca-certificates curl openssl
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo $VERSION_CODENAME) stable" | sudo tee /etc/apt/sources.list.d/docker.list
sudo apt update && sudo apt install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo systemctl enable --now docker
```

On Debian, replace `ubuntu` with `debian` in both URLs.

**2.3 Swap.** Recommended with 4 GB RAM or less. Building the web app needs memory for a few minutes.

```bash
swapon --show                          # if this prints a line, swap already exists: skip the rest
sudo fallocate -l 4G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

**2.4 Clock.** Reminders and alerts depend on it.

```bash
sudo timedatectl set-ntp true
```

The CRM always uses Asia/Kolkata for business times, whatever the server's time zone.

**2.5 Firewall.**
- Check first: `sudo ufw status`.
- **If it is already active,** only add what the CRM needs:

  ```bash
  sudo ufw allow 80/tcp && sudo ufw allow 443/tcp
  ```

- **If it is inactive,** be careful. Enabling it blocks every port you don't allow, including your other applications. Allow SSH and every port from step 2.1 first, then enable it:

  ```bash
  sudo ufw allow OpenSSH && sudo ufw allow 80/tcp && sudo ufw allow 443/tcp   # plus your other apps' ports
  sudo ufw enable
  ```

- Docker-published ports bypass UFW. The CRM publishes only 80/443 (standalone) or `127.0.0.1:8088` (behind-proxy, reachable only from the server itself). PostgreSQL and Redis are never published.

**2.6 DNS.** Create an **A record** for your CRM address, for example `crm.nexzware.com`, pointing to the VPS's public IP. Check it with `getent hosts crm.nexzware.com`.

## 3. Copy the project to the server

**From Windows** (PowerShell, in the project folder on your PC):

```powershell
powershell -ExecutionPolicy Bypass -File infrastructure\scripts\make-bundle.ps1
scp ..\nexzware-crm-YYYYMMDD-HHMM-<commit>.tar.gz youruser@your-vps-ip:/tmp/
```

The bundle leaves out `node_modules`, build output, local data and every `.env` file. Secrets are created on the server instead.

**On the VPS:**

```bash
sudo mkdir -p /opt/nexzware-crm && cd /opt/nexzware-crm
sudo tar -xzf /tmp/nexzware-crm-*.tar.gz
sudo chmod +x infrastructure/scripts/*.sh infrastructure/nginx/*.sh infrastructure/backup.sh
```

If you put the code in a private Git repository later, use `sudo git clone YOUR-REPOSITORY /opt/nexzware-crm` instead.

## 4. Choose how the CRM reaches the internet

Look at the output of `sudo ss -ltnp` from step 2.1:

| Ports 80 and 443 are… | Use | Who handles HTTPS |
|---|---|---|
| **Free** | `EDGE_MODE=standalone` | The CRM's own Nginx, plus a certbot container that renews the Let's Encrypt certificate automatically |
| **Used by an existing Nginx, Apache or Caddy** (for example, your other websites) | `EDGE_MODE=behind-proxy` | Your existing web server. The CRM listens only on `127.0.0.1:8088`, and you add one site for the CRM domain |

Behind-proxy mode keeps your existing websites exactly as they are. It only adds a new site file.

## 5. Write the settings file

```bash
cd /opt/nexzware-crm
sudo cp .env.production.example .env.production
sudo chmod 600 .env.production
openssl rand -base64 48    # paste as SESSION_SECRET
openssl rand -hex 24       # paste as POSTGRES_PASSWORD
openssl rand -hex 24       # paste as REDIS_PASSWORD (a different value)
sudo nano .env.production
```

Replace every `CHANGE_ME`:
- `DOMAIN`, `APP_URL`, `API_URL`: the same address, with `https://` on the two URLs.
- `EDGE_MODE` from step 4. If you use `behind-proxy` and port 8088 is taken, also change `PROXY_PORT`.
- `LETSENCRYPT_EMAIL`: certificate expiry warnings go here.
- `VAPID_SUBJECT`.

Push notifications need the VAPID keys. Generate them on any machine with Node.js (`npx web-push generate-vapid-keys`) and paste both. Use new keys, not the development ones. Browsers then have to turn on notifications again.

Keep a copy of `SESSION_SECRET` and the two passwords in your password manager. Without `SESSION_SECRET`, stored integration keys and two-step sign-in secrets cannot be read after a restore.

Leave `TELEPHONY_PROVIDER=mock` and `MESSAGING_LIVE=false` until your Exotel and WhatsApp accounts are ready. In production that means: calling from the CRM is switched off (no simulated calls, recordings or call figures are created); the Call Desk shows **Dial on your phone**, and staff record the outcome on the follow-up. WhatsApp and Telegram messages are kept in the CRM marked Sandbox and are never sent.

## 6. Check the server

```bash
sudo infrastructure/scripts/preflight.sh
```

This check only reads; it changes nothing. It covers:
- The OS, CPU, RAM, swap and free disk for the data and for Docker images
- The Docker and Compose versions
- The settings file: placeholders, secret strength, and that the URLs match the domain
- Ports 80/443 (or the proxy port)
- That PostgreSQL and Redis will not be exposed
- That DNS points to the server
- Which other containers will keep running

Fix every **FAIL** line. Read the **WARN** lines, which don't block.

To run it before DNS is ready, add `--skip-dns`.

## 7. Deploy

```bash
sudo infrastructure/scripts/deploy.sh
```

It runs the server check again, shows what it will do, and asks you to type `DEPLOY`. Then it:
1. Creates `/srv/nexzware-crm/{postgres,redis,storage,backups,letsencrypt}`.
2. Backs up the database first if the CRM is already running.
3. Builds the images, tagged with a release name such as `20270105-103000`. This takes 10 to 20 minutes the first time.
4. Starts everything. Database migrations run before the API.
5. Waits for every health check, then calls `/api/v1/health/ready` through Nginx.
6. If the new release isn't healthy, switches back to the previous release automatically.

In standalone mode the first deployment uses a temporary self-signed certificate. Browsers will warn until you finish step 8.

**Behind-proxy mode: add the site to your existing Nginx.**

```bash
sudo cp infrastructure/nginx/host-site.conf.example /etc/nginx/sites-available/crm.nexzware.com
sudo nano /etc/nginx/sites-available/crm.nexzware.com      # replace crm.example.com, and 8088 if you changed PROXY_PORT
sudo ln -s /etc/nginx/sites-available/crm.nexzware.com /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx                # nginx -t checks before anything changes
```

For Apache or Caddy, forward the domain to `http://127.0.0.1:8088` with WebSocket support, and set `X-Forwarded-For` to the visitor address (replace it, don't append).

**Create the first administrator** (all modes):

```bash
cd /opt/nexzware-crm
sudo docker compose --env-file .env.production -f docker-compose.prod.yml -f infrastructure/compose/standalone.yml \
  run --rm -it -e ADMIN_EMAIL=you@nexzware.com -e ADMIN_NAME="Your Name" \
  api node packages/domain/dist/seed/create-admin.js
```

In behind-proxy mode, use `infrastructure/compose/behind-proxy.yml` in that command. The command asks for the password twice and hides what you type, so it never lands in the shell history. It refuses to run if an organization already exists.

## 8. HTTPS certificate

**Standalone mode:**

```bash
sudo infrastructure/scripts/ssl-init.sh --staging   # optional practice run, no rate limits
sudo infrastructure/scripts/ssl-init.sh             # the real certificate
```

It needs the DNS record from step 2.6 and port 80 open.

**Renewal is automatic:**
- The `certbot` container checks twice a day and renews within 30 days of expiry.
- Nginx reloads every 6 hours to pick up the new certificate, with no downtime.

To check: `sudo infrastructure/scripts/status.sh` shows the expiry date.

**Behind-proxy mode:**

```bash
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d crm.nexzware.com
```

Certbot's systemd timer renews it automatically. Check with `systemctl list-timers | grep certbot`.

## 9. Backups: daily and encrypted off-site

**9.1 Daily backups on the server:**

```bash
sudo infrastructure/scripts/install-cron.sh 01:30          # writes /etc/cron.d/nexzware-crm only
sudo infrastructure/scripts/backup.sh --label manual       # test it now
ls -lh /srv/nexzware-crm/backups/*/
```

**Every night:**
1. `pg_dump` makes a compressed dump.
2. The dump is checked with `pg_restore --list` and given a SHA-256 checksum.
3. It is kept for `BACKUP_KEEP_DAYS` (14 days by default).

**Before every deployment** a separate backup goes to `backups/pre-deploy/` and is kept twice as long.

**The CRM sees the result.** **Settings → Alerts → Server health** shows the last backup. Super Admins get an alert if a backup fails, or if none has succeeded for 26 hours.

**9.2 Encrypted off-site copy.** A copy on the same server won't survive losing the server.

`rclone` encrypts on the VPS before anything leaves it, with a password only you know. The destination can be any storage you already have: Google Drive (15 GB free), another server over SFTP, Backblaze B2, Wasabi, an S3-compatible bucket, and so on.

```bash
sudo apt install -y rclone
sudo rclone config
```

1. `n`, name it `offsite-raw`, and choose your storage type (for example `drive` or `sftp`). Follow the prompts.
2. `n` again, name it `offsite`, type `crypt`, remote `offsite-raw:nexzware-crm-backups`.
   - Filename encryption: `standard`.
   - Choose **two strong passwords**.
3. **Store both passwords in your password manager.** Without them the backups cannot be decrypted, by anyone.

Then set these in `.env.production`:

```bash
OFFSITE_REMOTE=offsite:
OFFSITE_KEEP_DAYS=30
```

Test it:

```bash
sudo infrastructure/scripts/backup.sh --label manual
sudo rclone ls offsite:database/manual/      # decrypted listing; offsite-raw: shows only scrambled names
```

**What goes off-site every night:**
- The database dump.
- A mirror of `storage/` (documents and recordings). Files that change or are deleted are kept in `storage-history/<date>` for `OFFSITE_KEEP_DAYS`.

`backup.sh` refuses to send anything to a remote that isn't a `crypt` remote.

**Also keep a copy of `/opt/nexzware-crm/.env.production`** in your password manager. It is deliberately not part of the backups.

## 10. First sign-in and settings

Open `https://crm.nexzware.com`, sign in, and then:

1. **Profile:** turn on two-step sign-in and push notifications.
2. **Settings → Data retention:**
   - Set **Keep call recordings** to **30 days** on a 50 GB disk (see section 12).
   - Leave "Save a copy of each provider recording on our server" on.
3. **Settings → Modules:** switch off what you don't use.
4. **Settings → Alerts:** check the thresholds and report times. The disk warnings at 70/85/95% are already on.
5. **Settings → Leave and holidays:** add the year's holidays.
6. **Employees:** create teams, employees and targets.

## 11. Verify the installation

```bash
sudo infrastructure/scripts/status.sh
```

| Check | Expected |
|---|---|
| Containers | All `running`, and all with a health check `healthy` (certbot has none) |
| `curl -s https://crm.nexzware.com/api/v1/health/ready` | `{"status":"ready"}` |
| Database is private | `sudo ss -ltn \| grep -E ':5432\|:6379'` shows nothing new from the CRM |
| Certificate | status.sh shows an expiry date about 90 days ahead, and no "TEMPORARY" |
| Restart after reboot | `sudo reboot`, wait 2 minutes, run status.sh: everything healthy again |
| Backups | Settings → Alerts → Server health shows "Succeeded" |
| Disk monitoring | The same panel shows the disk percentage |
| Push | Profile → Notifications → "Send test" arrives |
| Other applications | The containers and sites from step 2.1 still work |

**Test a restore once before you depend on it.** Ideally on a spare VPS; see section 15.

## 12. Storage planning for 50 GB

| Item | Estimate |
|---|---|
| Docker images (3 releases kept) and build cache | 6–8 GB |
| Database: 1,000 leads a day with calls, follow-ups and history | about 2–5 GB a year |
| Local database backups (14 days) | about 14 × the dump size: 0.5–3 GB in the first year |
| Logs | at most about 400 MB (capped) |
| Documents (lead attachments) | small, depends on use |
| **Call recordings** | **the largest item, see below** |

Quotation and invoice PDFs are generated from the database when opened, so they take no disk space. Imported lead rows live in the database.

**Recordings:** daily space = connected calls a day × average minutes × MB per minute.

Example:
- 1,000 new leads a day gives about 600 connected calls.
- At 3 minutes each and 0.5 MB per minute, that's about **0.9 GB a day**.
- Exotel recordings are typically MP3. Measure your own figure in the first week with `status.sh`.

| Keep recordings | Disk for recordings |
|---|---|
| 15 days | about 14 GB |
| **30 days (recommended for 50 GB)** | **about 27 GB** |
| 60 days | about 54 GB (does not fit) |
| 90 days | about 81 GB (does not fit) |

**How the CRM protects the disk:**
- **Retention:** nothing is deleted until an administrator switches on **Delete call recordings automatically** in **Settings → Data retention** and sets the period (default 90 days). Then recordings older than the period are deleted every night at 02:30 IST, including recordings made before you shortened it. Approve a period before launch: with 600 connected calls a day, 50 GB fills in about six weeks without it.
- **Disk warnings:** Super Admins are alerted at 70%, 80% and 90% full (Settings → Alerts). `sudo infrastructure/scripts/status.sh` shows the disk at any time.

**If you need longer:**
- Keep recordings longer off-site (`OFFSITE_KEEP_DAYS`).
- Or turn off "Save a copy of each provider recording on our server". Recordings then play from Exotel for as long as Exotel keeps them.
- Or add a disk or move to S3 later (`STORAGE_PROVIDER=s3`, see ENVIRONMENT.md). No data model change is needed.

## 13. Updating

Copy the new version over the old one (step 3), keeping `.env.production`, then:

```bash
sudo infrastructure/scripts/deploy.sh
```

It backs up the database, builds a new release, migrates the database, switches over, and checks health. If the new release fails its checks, it returns to the previous release automatically.

Users see at most a few seconds of interruption while the containers swap.

## 14. Rollback

```bash
sudo infrastructure/scripts/status.sh                    # shows the current and previous release
sudo infrastructure/scripts/rollback.sh                  # back to the previous release (asks you to type ROLLBACK)
sudo infrastructure/scripts/rollback.sh 20270105-103000  # or a specific one (the last 3 are kept)
```

This switches the code back and leaves the database as it is. That is enough in almost every case, because migrations only add columns and tables.

If the release you're undoing changed the database in a way the old code can't read, also restore the backup taken just before that deployment:

```bash
sudo infrastructure/scripts/rollback.sh --restore-db
```

Anything entered since that deployment then leaves the live system. It is kept in the automatic `pre-restore` backup.

## 15. Restore from a backup

```bash
ls -lh /srv/nexzware-crm/backups/*/
sudo infrastructure/scripts/restore.sh /srv/nexzware-crm/backups/daily/database-2027-01-05-013000.dump
```

What it does:
1. Verifies the checksum and the dump.
2. Asks you to type `RESTORE`.
3. Takes a fresh `pre-restore` backup.
4. Stops the app and restores the database in one transaction.
5. Starts the app and checks health.

**To restore files as well,** add a `files-*.tar.gz`. The current `storage/` folder is moved aside, never deleted.

**From off-site:**

```bash
sudo rclone copy offsite:database/daily/database-2027-01-05-013000.dump /tmp/restore/
sudo rclone copy offsite:database/daily/database-2027-01-05-013000.dump.sha256 /tmp/restore/
sudo infrastructure/scripts/restore.sh /tmp/restore/database-2027-01-05-013000.dump
sudo rclone copy offsite:storage /srv/nexzware-crm/storage    # documents and recordings, if the disk was lost
sudo chown -R 1000:1000 /srv/nexzware-crm/storage
```

**Rebuilding on a new server:** do steps 2–7 with the same `.env.production`, then the restore above.

## 16. Day-to-day operations

| Task | Command |
|---|---|
| Status, disk, last backup, certificate | `sudo infrastructure/scripts/status.sh` |
| Logs | `cd /opt/nexzware-crm && sudo docker compose --env-file .env.production -f docker-compose.prod.yml -f infrastructure/compose/standalone.yml logs -f --tail 100 api worker` |
| Restart one service | the same prefix, then `restart api` |
| Manual backup | `sudo infrastructure/scripts/backup.sh --label manual` |
| Backup log | `/var/log/nexzware-crm/backup.log` |
| Release history | `/srv/nexzware-crm/releases.log` |

**Also do these:**
- Add an outside uptime check of `https://crm.nexzware.com/api/v1/health/ready` (for example UptimeRobot's free plan). The CRM can alert about disk, backups and integrations, but not about the whole server being down.
- Apply OS security updates monthly: `sudo apt update && sudo apt upgrade`, then `sudo reboot`. Everything restarts on its own.

## 17. Troubleshooting

| Symptom | What to do |
|---|---|
| preflight: port 80/443 used by another program | Use `EDGE_MODE=behind-proxy` (step 4). Don't stop the other program. |
| Build stops with "killed" or out of memory | Add swap (step 2.3) and run deploy.sh again |
| `migrate` fails | Look at `logs migrate`. The database is unchanged if the migration failed. Fix it, then deploy again. |
| ssl-init: Let's Encrypt refused | Check that DNS points to this server and that port 80 is open in the firewall and at your VPS provider. Try `--staging`. |
| Browser shows a certificate warning | The temporary certificate is still in place: run ssl-init.sh |
| Push notifications don't arrive | Check that the VAPID keys are set, the site is on HTTPS, and Profile → Notifications is on |
| "No recent database backup" alert | Read `/var/log/nexzware-crm/backup.log` and run backup.sh by hand to see the error |
| Disk alert at 85% or 95% | Shorten recording retention (section 12), then check `du -sh /srv/nexzware-crm/*`. Clear old images with `docker image prune` for this project only (install-cron does it weekly). |
| A container keeps restarting | `status.sh`, then `logs <service>`. A deploy that fails health checks rolls back automatically. |

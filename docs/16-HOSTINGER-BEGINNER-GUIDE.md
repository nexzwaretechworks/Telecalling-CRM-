# 16 · Hostinger VPS: beginner deployment guide

Put Telecalling CRM on your Hostinger VPS (Ubuntu 24.04, 50 GB) step by step. Copy each command exactly. Lines starting with `#` are explanations, not commands.

This guide takes the simplest path: **the VPS runs only the CRM** (nothing else uses ports 80 and 443). If the VPS already hosts websites, follow [VPS_DEPLOYMENT.md](VPS_DEPLOYMENT.md) step 4 ("behind-proxy") instead of step 9 here.

Plan about 1½ hours. The first build alone takes 10–20 minutes.

## What you need before starting

| Item | Where to find it |
|---|---|
| VPS IP address and root password | Hostinger hPanel → **VPS** → your server → Overview |
| Access to your domain's DNS | Hostinger hPanel → **Domains** → your domain → DNS / Nameservers |
| The address the CRM will use | for example `crm.nexzware.com` (written as `crm.example.com` below: replace it everywhere) |
| An email address | for certificate warnings and the first administrator account |
| A password manager | to keep the secrets you create in step 9 |

## On your Windows PC

### 1. Commit and pack the code

Open PowerShell in the project folder (`nexzware-connect-crm`).

```powershell
git status                     # should say "nothing to commit"; if not: git add -A ; git commit -m "Release"
powershell -ExecutionPolicy Bypass -File infrastructure\scripts\make-bundle.ps1
```

It prints the file it created, for example `..\nexzware-crm-20270105-1030-32bc519.tar.gz`. Only committed files go in: no `.env`, no backups, no `node_modules`.

### 2. Point the domain at the VPS

In hPanel → Domains → your domain → **DNS records**, add:

| Type | Name | Points to | TTL |
|---|---|---|---|
| A | `crm` | your VPS IP | 300 |

Check it after a few minutes (it can take up to an hour):

```powershell
nslookup crm.example.com       # must show your VPS IP
```

### 3. Copy the bundle to the VPS

```powershell
scp ..\nexzware-crm-20270105-1030-32bc519.tar.gz root@YOUR_VPS_IP:/tmp/
```

Type `yes` if asked about the fingerprint, then the root password.

## On the VPS

### 4. Connect

```powershell
ssh root@YOUR_VPS_IP
```

Everything from here runs on the VPS. The prompt changes to something like `root@srv123:~#`.

### 5. Update Ubuntu

```bash
apt update && apt upgrade -y
apt install -y ca-certificates curl openssl ufw
timedatectl set-ntp true       # keeps the clock right; reminders depend on it
```

If it asks about restarting services, press Enter. If it says a reboot is required: `reboot`, wait a minute, and `ssh` in again.

### 6. Firewall

```bash
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw enable                     # answer y
ufw status                     # shows 22, 80 and 443 allowed
```

In hPanel → VPS → **Firewall**, make sure ports 22, 80 and 443 are allowed too (or that no firewall rules are set). Never open 5432 (PostgreSQL) or 6379 (Redis).

### 7. Install Docker

```bash
install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo $VERSION_CODENAME) stable" > /etc/apt/sources.list.d/docker.list
apt update && apt install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
systemctl enable --now docker
docker compose version         # prints a version: Docker is ready
```

Docker restarts the CRM automatically after a crash or a server reboot.

### 8. Add swap (needed for the build on a 4 GB VPS)

```bash
swapon --show                  # if this prints a line, swap exists: skip the next two commands
fallocate -l 4G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
echo '/swapfile none swap sw 0 0' >> /etc/fstab
```

### 9. Unpack and write the settings file

```bash
mkdir -p /opt/nexzware-crm && cd /opt/nexzware-crm
tar -xzf /tmp/nexzware-crm-*.tar.gz
cp .env.production.example .env.production
chmod 600 .env.production
openssl rand -base64 48        # copy the output: SESSION_SECRET
openssl rand -hex 24           # copy the output: POSTGRES_PASSWORD
openssl rand -hex 24           # copy the output (a different one): REDIS_PASSWORD
```

Save those three values in your password manager now. You need `SESSION_SECRET` to read stored integration keys and two-step sign-in after a restore.

Optional, for browser push notifications:

```bash
docker run --rm node:22-alpine npx -y web-push generate-vapid-keys    # copy both keys
```

Now edit the file:

```bash
nano .env.production
```

Change these lines (use the arrow keys; `Ctrl+O`, Enter to save; `Ctrl+X` to leave):

| Setting | Value |
|---|---|
| `DOMAIN` | `crm.example.com` |
| `APP_URL` and `API_URL` | `https://crm.example.com` (both the same) |
| `EDGE_MODE` | leave `standalone` |
| `LETSENCRYPT_EMAIL` | your email |
| `SESSION_SECRET`, `POSTGRES_PASSWORD`, `REDIS_PASSWORD` | the three values from above |
| `VAPID_SUBJECT` | `mailto:` + your email |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | the two keys, or leave empty (push notifications stay off) |
| `DEMO_LOGIN` | leave `false` |
| `TELEPHONY_PROVIDER`, `MESSAGING_LIVE` | leave `mock` and `false` until Exotel / WhatsApp are bought and tested |

No line may still contain `CHANGE_ME`; the CRM refuses to start if one does.

### 10. Check the server

```bash
infrastructure/scripts/preflight.sh
```

It only reads. Every line says PASS, WARN or FAIL. Fix each **FAIL** and run it again. One WARN is expected: "no telephony provider" (staff dial from their phones until Exotel is added). If DNS is not ready yet, run it with `--skip-dns`.

### 11. Deploy

```bash
infrastructure/scripts/deploy.sh
```

Type `DEPLOY` when asked. It builds the CRM, creates the database, starts everything and waits for the health checks. At the end it says `release … is live`. If anything fails it prints the logs and changes nothing that was running before.

### 12. HTTPS certificate

```bash
infrastructure/scripts/ssl-init.sh
```

This gets a free Let's Encrypt certificate. It renews itself. Open `https://crm.example.com`: you should see the sign-in page with a padlock.

### 13. Create the first administrator

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml -f infrastructure/compose/standalone.yml \
  run --rm -it -e ADMIN_EMAIL=you@example.com -e ADMIN_NAME="Your Name" \
  api node packages/domain/dist/seed/create-admin.js
```

It asks for a password twice (at least 10 characters with letters and a number). Nothing shows while you type; that is normal. It works only once, on the empty database. Sign in at `https://crm.example.com`.

### 14. Nightly backups

```bash
infrastructure/scripts/install-cron.sh 01:30
infrastructure/scripts/backup.sh --label manual      # a first backup now
ls -lh /srv/nexzware-crm/backups/*/                  # the file is there
```

Backups are kept 14 days on the VPS. A copy off the VPS (encrypted, with rclone) is strongly recommended: [VPS_DEPLOYMENT.md](VPS_DEPLOYMENT.md) step 9.

## Check that everything works

### 15. Health and data checks

```bash
infrastructure/scripts/status.sh                     # containers, release, disk, last backup
docker compose --env-file .env.production -f docker-compose.prod.yml -f infrastructure/compose/standalone.yml \
  run --rm api node scripts/db-tools.mjs verify      # database integrity: "All integrity checks passed."
```

From your PC (PowerShell, in the project folder):

```powershell
node scripts/smoke.mjs https://crm.example.com       # every line "ok", ending with "All smoke checks passed."
```

### 16. Practise a restore (before staff start)

```bash
ls /srv/nexzware-crm/backups/manual/                 # pick the newest database-….dump
infrastructure/scripts/restore.sh /srv/nexzware-crm/backups/manual/database-XXXX.dump
```

Type `RESTORE` when asked. It first takes a safety backup, then restores, then starts the CRM again. Sign in to confirm it works.

### 17. Practise a rollback

```bash
infrastructure/scripts/deploy.sh                     # a second release of the same code
infrastructure/scripts/status.sh                     # shows current and previous release
infrastructure/scripts/rollback.sh                   # type ROLLBACK; back to the first release
```

### 18. Before inviting staff

- Settings → **Alerts**: disk warnings at 70 / 80 / 90 %.
- Employees: add your team and roles (no demo accounts exist in production).
- Run the role checklist in [14-USER-ACCEPTANCE-CHECKLIST.md](14-USER-ACCEPTANCE-CHECKLIST.md).
- Recording retention stays off until you approve a policy (Settings → Data retention).

## Everyday tasks

| Task | Command (in `/opt/nexzware-crm`) |
|---|---|
| See status, disk and last backup | `infrastructure/scripts/status.sh` |
| See recent errors | `docker compose --env-file .env.production -f docker-compose.prod.yml -f infrastructure/compose/standalone.yml logs --tail 100 api worker` |
| Install a new version | steps 1 and 3 on the PC, then `tar -xzf /tmp/nexzware-crm-NEW.tar.gz` here and `infrastructure/scripts/deploy.sh` |
| Undo a bad update | `infrastructure/scripts/rollback.sh` |
| Restart everything | `docker compose --env-file .env.production -f docker-compose.prod.yml -f infrastructure/compose/standalone.yml restart` |

## If something goes wrong

| Problem | What to do |
|---|---|
| preflight: "port 80/443 in use" | Another web server runs on the VPS. Use behind-proxy mode ([VPS_DEPLOYMENT.md](VPS_DEPLOYMENT.md) step 4). Don't stop the other program. |
| preflight: DNS does not point here | Wait for DNS (step 2), or run with `--skip-dns` and get the certificate later |
| The build stops with "killed" | Not enough memory: check swap (step 8) |
| ssl-init fails | DNS must point to this VPS and ports 80/443 must be open (step 6, and the hPanel firewall) |
| The CRM says "Invalid environment configuration" | The message names the setting; fix it in `.env.production` and run `deploy.sh` again |
| Anything else | [VPS_DEPLOYMENT.md](VPS_DEPLOYMENT.md) section 17, Troubleshooting |

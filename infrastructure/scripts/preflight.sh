#!/bin/sh
# Checks the VPS before a deployment. READ-ONLY: it changes nothing, stops nothing and installs nothing.
# Usage: sudo infrastructure/scripts/preflight.sh [--skip-dns]
# Exit code 0 when there is no FAIL. WARN lines are worth reading but do not block.
. "$(dirname "$0")/lib.sh"
SKIP_DNS=no; for a in "$@"; do [ "$a" = --skip-dns ] && SKIP_DNS=yes; done
fails=0; warns=0
f() { bad "$*"; fails=$((fails + 1)); }
w() { warn "$*"; warns=$((warns + 1)); }
have() { command -v "$1" >/dev/null 2>&1; }
gb() { awk -v k="$1" 'BEGIN { printf "%.1f", k / 1048576 }'; } # KiB -> GiB

say "Telecalling CRM — server check ($(date '+%Y-%m-%d %H:%M %Z'))"
say "Project folder: $ROOT"
say "Env file:       $ENV_FILE"
say "Data folder:    $DATA_DIR"
say "Edge mode:      $EDGE_MODE"
say ""
say "System"
[ "$(id -u)" -eq 0 ] && ok "running as root" || { docker info >/dev/null 2>&1 && ok "user can run Docker" || f "run with sudo (Docker and $DATA_DIR need root)"; }
if [ -r /etc/os-release ]; then . /etc/os-release; ok "OS: ${PRETTY_NAME:-unknown}"; else w "unknown operating system"; fi
case $(uname -m) in x86_64|aarch64|arm64) ok "CPU architecture $(uname -m)";; *) f "unsupported CPU architecture $(uname -m)";; esac
cores=$(nproc 2>/dev/null || echo 1)
[ "$cores" -ge 2 ] && ok "$cores CPU cores" || w "$cores CPU core: builds will be slow; 2 or more recommended"
mem=$(awk '/^MemTotal/ {print $2}' /proc/meminfo); avail=$(awk '/^MemAvailable/ {print $2}' /proc/meminfo); swap=$(awk '/^SwapTotal/ {print $2}' /proc/meminfo)
mem=${mem:-0}; avail=${avail:-$mem}; swap=${swap:-0}
if [ "$mem" -ge 3600000 ]; then ok "RAM $(gb "$mem") GB total, $(gb "$avail") GB available now"
elif [ "$mem" -ge 1800000 ]; then w "RAM $(gb "$mem") GB: works for the CRM, but add 4 GB swap before the first build (see the guide)"
else f "RAM $(gb "$mem") GB: at least 2 GB is needed, 4 GB recommended"; fi
[ "$avail" -ge 2000000 ] || w "only $(gb "$avail") GB RAM free now: the CRM needs about 2.5 GB at its limits (other applications keep running, but check memory after deploying)"
[ "$swap" -gt 0 ] && ok "swap $(gb "$swap") GB" || w "no swap: recommended so a build cannot run the server out of memory"

say ""
say "Disk"
probe=$DATA_DIR; while [ ! -d "$probe" ]; do probe=$(dirname "$probe"); done
free_k=$(df -Pk "$probe" | awk 'NR==2 {print $4}'); size_k=$(df -Pk "$probe" | awk 'NR==2 {print $2}'); used_pct=$(df -Pk "$probe" | awk 'NR==2 {print $5}' | tr -d %)
if [ "$free_k" -ge 20971520 ]; then ok "$(gb "$free_k") GB free on the disk for $DATA_DIR ($used_pct% used of $(gb "$size_k") GB)"
elif [ "$free_k" -ge 10485760 ]; then w "$(gb "$free_k") GB free for $DATA_DIR: enough to start, plan recording retention carefully"
else f "$(gb "$free_k") GB free for $DATA_DIR: at least 10 GB needed"; fi
[ "$used_pct" -lt 70 ] || w "the disk is already $used_pct% used; the CRM will warn admins at 70/80/90%"
if have docker; then
  droot=$(docker info -f '{{.DockerRootDir}}' 2>/dev/null || echo /var/lib/docker); dprobe=$droot; while [ ! -d "$dprobe" ]; do dprobe=$(dirname "$dprobe"); done
  dfree=$(df -Pk "$dprobe" | awk 'NR==2 {print $4}')
  [ "$dfree" -ge 8388608 ] && ok "$(gb "$dfree") GB free for Docker images ($droot)" || f "$(gb "$dfree") GB free for Docker images ($droot): about 8 GB is needed for the build"
fi

say ""
say "Software"
if have docker; then
  dv=$(docker version -f '{{.Server.Version}}' 2>/dev/null || echo 0); dmaj=${dv%%.*}
  [ "${dmaj:-0}" -ge 24 ] && ok "Docker Engine $dv" || f "Docker Engine $dv: version 24 or newer needed"
  if docker compose version >/dev/null 2>&1; then cv=$(docker compose version --short 2>/dev/null | sed 's/^v//'); ok "Docker Compose $cv"
    cmaj=${cv%%.*}; cmin=$(echo "$cv" | cut -d. -f2); { [ "$cmaj" -gt 2 ] || { [ "$cmaj" -eq 2 ] && [ "$cmin" -ge 20 ]; }; } || f "Docker Compose 2.20 or newer needed"
  else f "Docker Compose plugin missing (apt install docker-compose-plugin)"; fi
  systemctl is-enabled docker >/dev/null 2>&1 && ok "Docker starts at boot" || w "Docker is not enabled at boot: sudo systemctl enable docker"
else f "Docker is not installed (see the guide, step 2)"; fi
for t in curl openssl; do have "$t" && ok "$t installed" || f "$t missing: sudo apt install $t"; done
offsite=$(envget OFFSITE_REMOTE)
if [ -n "$offsite" ]; then have rclone && ok "rclone installed for off-site backups" || f "OFFSITE_REMOTE is set but rclone is missing: sudo apt install rclone"
else w "OFFSITE_REMOTE is empty: backups stay on this server only"; fi
if have timedatectl; then [ "$(timedatectl show -p NTPSynchronized --value 2>/dev/null)" = yes ] && ok "clock synchronised" || w "clock not synchronised (sudo timedatectl set-ntp true): reminders depend on the time"; fi

say ""
say "Configuration ($ENV_FILE)"
if [ ! -f "$ENV_FILE" ]; then f "missing: cp .env.production.example .env.production and edit it"
else
  perm=$(stat -c %a "$ENV_FILE" 2>/dev/null || echo 600); [ "$perm" = 600 ] || [ "$perm" = 400 ] && ok "file permissions $perm" || w "file permissions $perm: run chmod 600 $ENV_FILE (it holds secrets)"
  grep -v '^[[:space:]]*#' "$ENV_FILE" | grep -q 'CHANGE_ME' && f "some values still say CHANGE_ME" || ok "no CHANGE_ME placeholders left"
  [ -n "$DOMAIN" ] && ok "DOMAIN=$DOMAIN" || f "DOMAIN is empty"
  [ "$(envget APP_URL)" = "https://$DOMAIN" ] && ok "APP_URL matches the domain" || f "APP_URL must be https://$DOMAIN"
  [ "$(envget API_URL)" = "https://$DOMAIN" ] && ok "API_URL matches the domain" || f "API_URL must be https://$DOMAIN"
  sec=$(envget SESSION_SECRET); [ "${#sec}" -ge 32 ] && ! printf '%s' "$sec" | grep -q 'change-me' && ok "SESSION_SECRET set (${#sec} characters)" || f "SESSION_SECRET must be 32+ random characters (openssl rand -base64 48)"
  for k in POSTGRES_PASSWORD REDIS_PASSWORD; do v=$(envget "$k"); if [ "${#v}" -lt 24 ]; then f "$k must be 24+ characters (openssl rand -hex 24)"; elif printf '%s' "$v" | grep -q '[^A-Za-z0-9]'; then f "$k: use letters and digits only (it goes into a connection address)"; else ok "$k set"; fi; done
  [ "$(envget DEMO_LOGIN)" = true ] && f "DEMO_LOGIN must be false in production" || ok "demo sign-in off"
  [ "$(envget TELEPHONY_PROVIDER)" = exotel ] && ok "calling through Exotel" || w "no telephony provider: calling from the CRM is switched off; staff dial from their phones (add Exotel later)"
  [ "$(envget MESSAGING_LIVE)" = true ] && ok "WhatsApp/Telegram sending is live" || ok "WhatsApp/Telegram in sandbox: nothing is sent to customers"
  case $EDGE_MODE in standalone) case $(envget LETSENCRYPT_EMAIL) in *@*.*) ok "LETSENCRYPT_EMAIL set";; *) f "LETSENCRYPT_EMAIL must be an email address (certificate expiry warnings go there)";; esac;; behind-proxy) ok "behind-proxy: HTTPS is handled by the existing web server";; *) f "EDGE_MODE must be standalone or behind-proxy";; esac
  [ -n "$(envget VAPID_PUBLIC_KEY)" ] && [ -n "$(envget VAPID_PRIVATE_KEY)" ] && ok "push notification keys set" || w "VAPID keys empty: push notifications will be off (npx web-push generate-vapid-keys)"
  [ "$(envget TELEPHONY_PROVIDER)" = exotel ] && ok "telephony: Exotel" || w "telephony is simulated (DEMO MODE) until TELEPHONY_PROVIDER=exotel"
  [ "$(envget DEFAULT_TIMEZONE)" = Asia/Kolkata ] || w "DEFAULT_TIMEZONE is not Asia/Kolkata"
fi

say ""
say "Network and ports"
listening() { ss -Hltnp "sport = :$1" 2>/dev/null | head -n 1; }
ours() { docker ps --filter "label=com.docker.compose.project=nexzware-crm" --filter "publish=$1" -q 2>/dev/null | grep -q .; }
if [ "$EDGE_MODE" = standalone ]; then
  for p in 80 443; do l=$(listening "$p"); if [ -z "$l" ]; then ok "port $p is free"; elif ours "$p"; then ok "port $p is used by this CRM (redeploy)"; else f "port $p is used by another program: $(printf '%s' "$l" | grep -o 'users:(("[^"]*"' | cut -d'"' -f2). Keep it and set EDGE_MODE=behind-proxy"; fi; done
else
  l=$(listening "$PROXY_PORT"); if [ -z "$l" ]; then ok "port 127.0.0.1:$PROXY_PORT is free"; elif ours "$PROXY_PORT"; then ok "port $PROXY_PORT is used by this CRM (redeploy)"; else f "port $PROXY_PORT is taken: choose another PROXY_PORT"; fi
  have nginx || have apache2 || have caddy || w "no Nginx, Apache or Caddy found on the host to forward the domain"
fi
for p in 5432 6379; do l=$(ss -Hltn "sport = :$p" 2>/dev/null | awk '{print $4}' | head -n 1); [ -z "$l" ] && ok "port $p not exposed (CRM database stays private)" || w "something already listens on $l (another application). The CRM uses its own private PostgreSQL/Redis and does not touch it"; done
if have ufw; then st=$(ufw status 2>/dev/null | head -n 1); ok "firewall: ${st:-unknown}"; fi
if [ "$SKIP_DNS" = no ] && [ -n "$DOMAIN" ]; then
  dns=$(getent ahostsv4 "$DOMAIN" 2>/dev/null | awk 'NR==1 {print $1}'); pub=$(curl -4 -fsS --max-time 5 https://ifconfig.me 2>/dev/null || true)
  if [ -z "$dns" ]; then f "$DOMAIN does not resolve yet: add an A record pointing to ${pub:-this server}"
  elif [ -n "$pub" ] && [ "$dns" != "$pub" ]; then w "$DOMAIN points to $dns but this server is $pub (fine only if a proxy or CDN sits in front)"
  else ok "$DOMAIN points to this server ($dns)"; fi
fi

say ""
say "Existing applications (never touched by these scripts)"
if have docker; then
  others=$(docker ps --format '{{.Names}}\t{{.Label "com.docker.compose.project"}}' 2>/dev/null | awk -F'\t' '$2 != "nexzware-crm" {print $1}' | tr '\n' ' ')
  [ -n "$others" ] && ok "other containers keep running: $others" || ok "no other containers"
  mine=$(docker ps -a --filter label=com.docker.compose.project=nexzware-crm --format '{{.Names}}' | tr '\n' ' ')
  [ -n "$mine" ] && ok "CRM containers already present (this is an update): $mine" || ok "first installation of the CRM"
fi
if [ -d "$DATA_DIR/postgres" ] && [ -n "$(ls -A "$DATA_DIR/postgres" 2>/dev/null)" ]; then ok "existing CRM database found in $DATA_DIR/postgres (kept)"; fi
if [ -f "$RELEASE_FILE" ]; then ok "current release $(cat "$RELEASE_FILE")"; fi

say ""
if [ "$fails" -gt 0 ]; then say "Result: $fails FAIL, $warns WARN. Fix the FAIL lines before deploying."; exit 1; fi
say "Result: ready to deploy ($warns warning(s))."

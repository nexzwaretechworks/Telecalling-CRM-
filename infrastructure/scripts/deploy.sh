#!/bin/sh
# Builds and starts a new release of the CRM, then checks it. Run from the project folder on the VPS.
# Usage: sudo infrastructure/scripts/deploy.sh [--yes] [--skip-dns]
#
# What it does, in order:
#   1. preflight.sh (stops on any FAIL)
#   2. asks you to type DEPLOY
#   3. creates the data folders under DATA_DIR (existing data is never removed)
#   4. backs up the database if the CRM is already running (backups/pre-deploy/)
#   5. builds images tagged with a new release name, so the previous release stays available for rollback
#   6. starts the stack (database migrations run first) and waits for every health check
#   7. if the new release does not become healthy, switches back to the previous release automatically
#   8. removes this project's images older than the last 3 releases (other images on the server are not touched)
. "$(dirname "$0")/lib.sh"
PRE_ARGS=""
for a in "$@"; do case $a in --yes) ASSUME_YES=yes;; --skip-dns) PRE_ARGS=--skip-dns;; *) die "unknown option $a";; esac; done
export ASSUME_YES=${ASSUME_YES:-no}

say "== 1. Server check"
"$ROOT/infrastructure/scripts/preflight.sh" $PRE_ARGS || die "Fix the FAIL lines above, then run deploy.sh again."

CURRENT=$(cat "$RELEASE_FILE" 2>/dev/null || true)
SHA=$(git -C "$ROOT" rev-parse --short HEAD 2>/dev/null || true)
RELEASE=$(date +%Y%m%d-%H%M%S)${SHA:+-$SHA}
say ""
say "== 2. Confirm"
say "New release:      $RELEASE"
say "Running release:  ${CURRENT:-none (first installation)}"
say "Mode:             $EDGE_MODE   Domain: $DOMAIN   Data: $DATA_DIR"
confirm DEPLOY "This builds and starts the CRM containers. Other applications on this server are not touched."

say ""
say "== 3. Data folders"
for d in postgres redis storage backups letsencrypt certbot-www; do mkdir -p "$DATA_DIR/$d"; done
chown 1000:1000 "$DATA_DIR/storage"          # the app runs as user 1000 ("node") inside its containers
chmod 700 "$DATA_DIR/backups"
mkdir -p "$LOG_DIR"
ok "folders ready in $DATA_DIR"
if [ "$EDGE_MODE" = standalone ] && [ ! -f "$DATA_DIR/letsencrypt/live/$DOMAIN/fullchain.pem" ]; then
  # Nginx needs some certificate to start. This placeholder is replaced by ssl-init.sh.
  mkdir -p "$DATA_DIR/letsencrypt/live/$DOMAIN"
  openssl req -x509 -nodes -newkey rsa:2048 -days 2 -subj "/CN=$DOMAIN" -keyout "$DATA_DIR/letsencrypt/live/$DOMAIN/privkey.pem" -out "$DATA_DIR/letsencrypt/live/$DOMAIN/fullchain.pem" 2>/dev/null
  echo placeholder > "$DATA_DIR/letsencrypt/live/$DOMAIN/.placeholder"
  warn "temporary self-signed certificate created; run ssl-init.sh after this deployment"
fi
chmod +x "$ROOT"/infrastructure/scripts/*.sh "$ROOT"/infrastructure/nginx/*.sh "$ROOT"/infrastructure/backup.sh

say ""
say "== 4. Backup before the update"
if compose ps --status running --services 2>/dev/null | grep -qx postgres; then
  "$ROOT/infrastructure/scripts/backup.sh" --label pre-deploy --name "before-$RELEASE"
else ok "first installation: nothing to back up"; fi

say ""
say "== 5. Build release $RELEASE (10 to 20 minutes the first time)"
export APP_TAG=$RELEASE   # every compose command below uses the new image tag
compose build --pull
ok "images built"

say ""
say "== 6. Start"
compose up -d --remove-orphans
if wait_healthy 420 && smoke_test; then
  [ -n "$CURRENT" ] && echo "$CURRENT" > "$PREVIOUS_FILE"
  echo "$RELEASE" > "$RELEASE_FILE"
  printf '%s %s deployed\n' "$(date '+%F %T')" "$RELEASE" >> "$DATA_DIR/releases.log"
  ok "release $RELEASE is live"
else
  bad "release $RELEASE did not become healthy"
  compose logs --tail 80 api worker migrate web nginx || true
  printf '%s %s failed\n' "$(date '+%F %T')" "$RELEASE" >> "$DATA_DIR/releases.log"
  if [ -n "$CURRENT" ]; then
    say "Switching back to $CURRENT..."
    export APP_TAG=$CURRENT
    compose up -d --remove-orphans
    wait_healthy 300 && say "Back on $CURRENT. If the failed release changed the database, see 'Rollback' in docs/VPS_DEPLOYMENT.md." || say "The previous release is not healthy either. See docs/VPS_DEPLOYMENT.md, Troubleshooting."
  fi
  exit 1
fi

say ""
say "== 7. Tidy up old images of this project"
for svc in api worker web migrate; do
  docker images "nexzware-crm-$svc" --format '{{.Tag}}' | grep -v '^latest$' | sort -r | tail -n +4 | while read -r tag; do
    [ "$tag" = "$CURRENT" ] || [ "$tag" = "$RELEASE" ] || docker rmi "nexzware-crm-$svc:$tag" >/dev/null 2>&1 || true
  done
done
ok "kept the last 3 releases"

say ""
say "Done. Open https://$DOMAIN"
if [ "$EDGE_MODE" = standalone ] && [ -f "$DATA_DIR/letsencrypt/live/$DOMAIN/.placeholder" ]; then say "Next: sudo infrastructure/scripts/ssl-init.sh   (real HTTPS certificate)"; fi
[ -f /etc/cron.d/nexzware-crm ] || say "Next: sudo infrastructure/scripts/install-cron.sh   (nightly backups)"

#!/bin/sh
# Backs up the CRM. Runs every night from /etc/cron.d/nexzware-crm (install-cron.sh), and before every deployment.
# Usage: sudo infrastructure/scripts/backup.sh [--label daily|pre-deploy|manual] [--name NAME]
#
# 1. Database: pg_dump (compressed custom format), checked with pg_restore --list, with a SHA-256 checksum.
#    Kept on this server in DATA_DIR/backups/<label>/ for BACKUP_KEEP_DAYS days (default 14).
# 2. Off-site (optional, OFFSITE_REMOTE): the dump is copied, and the storage folder (documents, recordings) is synced,
#    to an rclone remote. The remote must be an rclone "crypt" remote, so everything is encrypted on this server before
#    it leaves. Kept there for OFFSITE_KEEP_DAYS days (default 30).
# 3. The result goes to the CRM (Settings → Alerts → Server health). Super Admins are alerted when a backup fails.
. "$(dirname "$0")/lib.sh"
LABEL=daily; NAME=""
while [ $# -gt 0 ]; do case $1 in --label) LABEL=$2; shift 2;; --name) NAME=$2; shift 2;; *) die "unknown option $1";; esac; done
KEEP=$(envget BACKUP_KEEP_DAYS); KEEP=${KEEP:-14}
OKEEP=$(envget OFFSITE_KEEP_DAYS); OKEEP=${OKEEP:-30}
REMOTE=$(envget OFFSITE_REMOTE)
STAMP=$(date +%F-%H%M%S); NAME=${NAME:-$STAMP}
DIR="$DATA_DIR/backups/$LABEL"; OUT="$DIR/database-$NAME.dump"
STATUS="$DATA_DIR/storage/.system/backup-status.json"

report() { # status message
  mkdir -p "$(dirname "$STATUS")"
  printf '{"status":"%s","at":"%s","label":"%s","message":"%s"}\n' "$1" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$LABEL" "$(printf '%s' "$2" | tr '"\\' "''")" > "$STATUS.tmp"
  mv "$STATUS.tmp" "$STATUS"; chown 1000:1000 "$STATUS" "$(dirname "$STATUS")" 2>/dev/null || true; chmod 644 "$STATUS"
}
trap 'rm -f "$OUT.partial"; report failed "Backup ($LABEL) stopped at $(date +%H:%M). See /var/log/nexzware-crm/backup.log on the server."' EXIT

umask 077; mkdir -p "$DIR"
say "[$(date '+%F %T')] Backup $LABEL/$NAME"
compose ps --status running --services 2>/dev/null | grep -qx postgres || die "PostgreSQL is not running."

# 1. Database
compose exec -T postgres pg_dump -U nexzware -Fc -Z 6 nexzware_crm > "$OUT.partial"
[ -s "$OUT.partial" ] || die "The database dump is empty."
compose exec -T postgres pg_restore --list < "$OUT.partial" > /dev/null || die "The dump failed its check (pg_restore --list)."
mv "$OUT.partial" "$OUT"
(cd "$DIR" && sha256sum "$(basename "$OUT")" > "$(basename "$OUT").sha256")
size=$(du -h "$OUT" | cut -f1)
say "  database: $OUT ($size)"

# Optional local copy of the files. Off by default: recordings can be large and would double the disk use.
if [ "$(envget BACKUP_FILES_LOCAL)" = yes ]; then
  tar -C "$DATA_DIR" --exclude=storage/.system -czf "$DIR/files-$NAME.tar.gz" storage
  say "  files:    $DIR/files-$NAME.tar.gz ($(du -h "$DIR/files-$NAME.tar.gz" | cut -f1))"
fi

# Local retention. Pre-deploy backups are kept longer, because they are the way back from a failed release.
case $LABEL in pre-deploy) days=$((KEEP * 2));; *) days=$KEEP;; esac
find "$DIR" -maxdepth 1 -type f \( -name 'database-*' -o -name 'files-*' \) -mtime +"$days" -print -delete | sed 's/^/  removed old: /'

# 2. Off-site, encrypted
offsite=""
if [ -n "$REMOTE" ]; then
  command -v rclone >/dev/null 2>&1 || die "OFFSITE_REMOTE is set but rclone is not installed."
  rtype=$(rclone config show "${REMOTE%%:*}" 2>/dev/null | awk -F' = ' '$1 == "type" {print $2}')
  [ "$rtype" = crypt ] || [ "$(envget OFFSITE_ALLOW_UNENCRYPTED)" = yes ] || die "Off-site remote ${REMOTE%%:*} is not an rclone crypt remote, so backups would leave unencrypted. See the guide (step 9)."
  rclone copy "$OUT" "$REMOTE/database/$LABEL/" --retries 5
  rclone copy "$OUT.sha256" "$REMOTE/database/$LABEL/" --retries 5
  # Files: a mirror of the storage folder. Anything changed or deleted here is first moved to storage-history/<date>.
  rclone sync "$DATA_DIR/storage" "$REMOTE/storage" --exclude '/.system/**' --backup-dir "$REMOTE/storage-history/$(date +%F)" --retries 5 --transfers 4
  rclone delete "$REMOTE/database" --min-age "${OKEEP}d" --retries 3 || true
  cutoff=$(date -d "-$OKEEP days" +%F 2>/dev/null || echo 0000-00-00)
  rclone lsf --dirs-only "$REMOTE/storage-history" 2>/dev/null | tr -d / | while read -r d; do [ "$d" \< "$cutoff" ] && rclone purge "$REMOTE/storage-history/$d" && say "  off-site removed old history $d"; done || true
  offsite=" and off-site (${REMOTE%%:*})"
  say "  off-site: copied to $REMOTE"
fi

trap - EXIT
report ok "database-$NAME.dump ($size) saved on the server$offsite"
say "[$(date '+%F %T')] Backup finished."

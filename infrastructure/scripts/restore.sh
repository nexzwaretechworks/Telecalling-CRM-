#!/bin/sh
# Restores the CRM database (and optionally the files) from a backup. Use it to recover, or after a rollback across a migration.
# Usage: sudo infrastructure/scripts/restore.sh <database-*.dump> [files-*.tar.gz] [--yes]
#
# Safety: it first takes a fresh "pre-restore" backup of the current database, and the current storage folder is moved
# aside (storage.before-restore-<time>), never deleted. The app is stopped during the restore and started afterwards.
# To restore from off-site: rclone copy <remote>:database/daily/database-<date>.dump /tmp/  (rclone decrypts it), then run this.
. "$(dirname "$0")/lib.sh"
DUMP=""; FILES=""
for a in "$@"; do case $a in --yes) ASSUME_YES=yes;; *.dump) DUMP=$a;; *.tar.gz) FILES=$a;; *) die "unknown argument $a";; esac; done
[ -n "$DUMP" ] && [ -f "$DUMP" ] || die "Give the path of a database-*.dump file. Local backups: ls $DATA_DIR/backups/*/"
if [ -f "$DUMP.sha256" ]; then (cd "$(dirname "$DUMP")" && sha256sum -c "$(basename "$DUMP").sha256" >/dev/null) || die "Checksum mismatch: $DUMP is damaged."; say "Checksum OK."; fi
compose ps --status running --services | grep -qx postgres || die "PostgreSQL is not running. Start it: docker compose ... up -d postgres"
compose exec -T postgres pg_restore --list < "$DUMP" > /dev/null || die "$DUMP is not a valid database dump."

say "This replaces the CRM database with: $DUMP"
[ -n "$FILES" ] && say "and the uploaded files and recordings with: $FILES"
say "Everything entered in the CRM after that backup will be gone from the live system (it stays in the safety backup)."
confirm RESTORE "The CRM will be offline for a few minutes."

ASSUME_YES=yes "$ROOT/infrastructure/scripts/backup.sh" --label pre-restore
compose stop nginx web api worker
cleanup() { compose up -d; }
trap cleanup EXIT

# --clean drops each object before it is recreated; --single-transaction makes it all-or-nothing.
compose exec -T postgres pg_restore -U nexzware -d nexzware_crm --clean --if-exists --no-owner --single-transaction < "$DUMP"
say "Database restored."

if [ -n "$FILES" ]; then
  aside="$DATA_DIR/storage.before-restore-$(date +%F-%H%M%S)"
  mv "$DATA_DIR/storage" "$aside"; mkdir -p "$DATA_DIR/storage"
  tar -C "$DATA_DIR" -xzf "$FILES"
  [ -d "$aside/.system" ] && cp -a "$aside/.system" "$DATA_DIR/storage/" || true
  chown -R 1000:1000 "$DATA_DIR/storage"
  say "Files restored. The previous files are kept in $aside (delete it yourself once you are satisfied)."
fi

trap - EXIT
compose up -d
wait_healthy 300 && smoke_test && say "The CRM is back online." || die "Started, but the health check fails. See: docker compose logs api"

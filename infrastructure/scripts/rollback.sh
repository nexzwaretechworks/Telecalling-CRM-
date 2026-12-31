#!/bin/sh
# Switches the CRM back to an earlier release (its images are kept by deploy.sh: the last 3).
# Usage: sudo infrastructure/scripts/rollback.sh [RELEASE] [--restore-db] [--yes]
#   RELEASE       defaults to the previous release (see: sudo infrastructure/scripts/status.sh)
#   --restore-db  also restores the database backup taken just before the release being undone.
#                 Needed only when that release's migration changed the database in a way the old code cannot read.
#                 Data entered since that deployment is then removed from the live system (kept in a safety backup).
. "$(dirname "$0")/lib.sh"
TARGET=""; RESTORE=no
for a in "$@"; do case $a in --yes) ASSUME_YES=yes;; --restore-db) RESTORE=yes;; -*) die "unknown option $a";; *) TARGET=$a;; esac; done
export ASSUME_YES=${ASSUME_YES:-no}
CURRENT=$(cat "$RELEASE_FILE" 2>/dev/null || true)
TARGET=${TARGET:-$(cat "$PREVIOUS_FILE" 2>/dev/null || true)}
[ -n "$TARGET" ] || die "No previous release recorded. Releases with images: $(docker images nexzware-crm-api --format '{{.Tag}}' | tr '\n' ' ')"
[ "$TARGET" != "$CURRENT" ] || die "$TARGET is already running."
for svc in api worker web migrate; do docker image inspect "nexzware-crm-$svc:$TARGET" >/dev/null 2>&1 || die "Image nexzware-crm-$svc:$TARGET no longer exists. Check out that version of the code and run deploy.sh instead."; done
DUMP="$DATA_DIR/backups/pre-deploy/database-before-$CURRENT.dump"
[ "$RESTORE" = no ] || [ -f "$DUMP" ] || die "No pre-deploy backup for $CURRENT ($DUMP). Pick one manually with restore.sh."

say "Running release: ${CURRENT:-unknown}"
say "Switch back to:  $TARGET"
[ "$RESTORE" = yes ] && say "Database:        restore $DUMP" || say "Database:        unchanged"
confirm ROLLBACK "Users may see a short interruption."

export APP_TAG=$TARGET
compose up -d --remove-orphans
wait_healthy 300 && smoke_test || die "Release $TARGET is not healthy. See: docker compose logs api. To return: rollback.sh $CURRENT"
[ "$RESTORE" = yes ] && "$ROOT/infrastructure/scripts/restore.sh" "$DUMP" --yes
echo "$TARGET" > "$RELEASE_FILE"; echo "$CURRENT" > "$PREVIOUS_FILE"
printf '%s %s rolled back to %s\n' "$(date '+%F %T')" "$CURRENT" "$TARGET" >> "$DATA_DIR/releases.log"
say "Now running $TARGET. To go forward again: rollback.sh $CURRENT"

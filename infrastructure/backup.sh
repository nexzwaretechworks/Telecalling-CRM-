#!/bin/sh
# Kept for older instructions. The backup script now lives in infrastructure/scripts/backup.sh.
exec "$(dirname "$0")/scripts/backup.sh" "$@"

#!/bin/sh
# Shows the state of the CRM: release, containers, health, disk, memory, last backup and certificate. Changes nothing.
# Usage: sudo infrastructure/scripts/status.sh
. "$(dirname "$0")/lib.sh"
say "Release:  $(cat "$RELEASE_FILE" 2>/dev/null || echo none)   previous: $(cat "$PREVIOUS_FILE" 2>/dev/null || echo none)"
say "Mode:     $EDGE_MODE   Domain: $DOMAIN"
say ""
compose ps --format 'table {{.Service}}\t{{.State}}\t{{.Health}}\t{{.Status}}'
say ""
docker stats --no-stream --format 'table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}' $(compose ps -q) 2>/dev/null || true
say ""
df -h "$DATA_DIR" | awk 'NR==1 || NR==2'
du -sh "$DATA_DIR"/postgres "$DATA_DIR"/storage "$DATA_DIR"/backups 2>/dev/null || true
[ -d "$DATA_DIR/storage" ] && say "Recordings: $(find "$DATA_DIR/storage" -path '*/recordings/*' -type f 2>/dev/null | wc -l) files"
say ""
say "Last backup: $(cat "$DATA_DIR/storage/.system/backup-status.json" 2>/dev/null || echo 'none yet')"
ls -1t "$DATA_DIR"/backups/*/database-*.dump 2>/dev/null | head -n 3 | sed 's/^/  /'
if [ "$EDGE_MODE" = standalone ] && [ -f "$DATA_DIR/letsencrypt/live/$DOMAIN/fullchain.pem" ]; then
  say ""; say "Certificate: $(openssl x509 -enddate -noout -in "$DATA_DIR/letsencrypt/live/$DOMAIN/fullchain.pem" | cut -d= -f2)$( [ -f "$DATA_DIR/letsencrypt/live/$DOMAIN/.placeholder" ] && echo ' (TEMPORARY — run ssl-init.sh)')"
fi
say ""
smoke_test && say "Health check through Nginx: OK" || say "Health check through Nginx: FAILING"

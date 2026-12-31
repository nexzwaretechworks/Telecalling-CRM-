#!/bin/sh
# Installs the scheduled jobs for the CRM in its own file, /etc/cron.d/nexzware-crm, plus log rotation.
# Existing crontabs and other cron files are not touched. Run again any time; it rewrites only its own files.
# Usage: sudo infrastructure/scripts/install-cron.sh [HH:MM]   (backup time, server clock, default 01:30)
. "$(dirname "$0")/lib.sh"
[ "$(id -u)" -eq 0 ] || die "Run with sudo."
AT=${1:-01:30}; H=${AT%%:*}; M=${AT##*:}
mkdir -p /var/log/nexzware-crm
cat > /etc/cron.d/nexzware-crm <<CRON
# Nexzware Connect CRM — managed by infrastructure/scripts/install-cron.sh
SHELL=/bin/sh
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
# Nightly database backup (and encrypted off-site copy when OFFSITE_REMOTE is set)
$M $H * * * root ENV_FILE=$ENV_FILE $ROOT/infrastructure/scripts/backup.sh >> /var/log/nexzware-crm/backup.log 2>&1
# Weekly: remove this project's dangling build layers only (other images are not touched)
15 4 * * 0 root docker image prune -f --filter label=com.docker.compose.project=nexzware-crm >> /var/log/nexzware-crm/maintenance.log 2>&1
CRON
chmod 644 /etc/cron.d/nexzware-crm
cat > /etc/logrotate.d/nexzware-crm <<'ROT'
/var/log/nexzware-crm/*.log {
  weekly
  rotate 8
  compress
  missingok
  notifempty
}
ROT
ok "backup scheduled daily at $AT (server time: $(date +%Z)). Log: /var/log/nexzware-crm/backup.log"
ok "log rotation installed"
say "Test it now: sudo infrastructure/scripts/backup.sh --label manual"

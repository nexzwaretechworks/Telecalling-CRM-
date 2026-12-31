#!/bin/sh
# Shared by the deployment scripts. Source it: . "$(dirname "$0")/lib.sh"
# Every command here is limited to the "nexzware-crm" Compose project and DATA_DIR. Nothing else on the server is touched.
set -eu

ROOT=$(cd "$(dirname "$0")/../.." && pwd)
cd "$ROOT"
ENV_FILE=${ENV_FILE:-$ROOT/.env.production}
export ENV_FILE

# Reads KEY=value from the env file without running it as shell code (passwords may contain shell characters).
envget() {
  [ -f "$ENV_FILE" ] || { echo ""; return; }
  grep -E "^$1=" "$ENV_FILE" | tail -n 1 | cut -d= -f2- | sed -e 's/[[:space:]]\{1,\}#.*$//' -e 's/^"\(.*\)"$/\1/' -e "s/^'\(.*\)'$/\1/"
}

DATA_DIR=$(envget DATA_DIR); DATA_DIR=${DATA_DIR:-/srv/nexzware-crm}
EDGE_MODE=$(envget EDGE_MODE); EDGE_MODE=${EDGE_MODE:-standalone}
DOMAIN=$(envget DOMAIN)
PROXY_PORT=$(envget PROXY_PORT); PROXY_PORT=${PROXY_PORT:-8088}
export DATA_DIR
LOG_DIR=${LOG_DIR:-/var/log/nexzware-crm}

# The release that is running now (an image tag). Set by deploy.sh and rollback.sh.
RELEASE_FILE="$DATA_DIR/release.current"
PREVIOUS_FILE="$DATA_DIR/release.previous"
if [ -z "${APP_TAG:-}" ] && [ -f "$RELEASE_FILE" ]; then APP_TAG=$(cat "$RELEASE_FILE"); fi
APP_TAG=${APP_TAG:-latest}
export APP_TAG

compose() {
  docker compose --env-file "$ENV_FILE" -f "$ROOT/docker-compose.prod.yml" -f "$ROOT/infrastructure/compose/$EDGE_MODE.yml" "$@"
}

say()  { printf '%s\n' "$*"; }
ok()   { printf '  \033[32mPASS\033[0m  %s\n' "$*"; }
warn() { printf '  \033[33mWARN\033[0m  %s\n' "$*"; }
bad()  { printf '  \033[31mFAIL\033[0m  %s\n' "$*"; }
die()  { printf '\033[31mError:\033[0m %s\n' "$*" >&2; exit 1; }

# Asks the operator to type a word. Skipped with --yes.
confirm() { # word message
  [ "${ASSUME_YES:-no}" = yes ] && return 0
  printf '%s\nType %s to continue: ' "$2" "$1"; read -r answer
  [ "$answer" = "$1" ] || die "Stopped. Nothing was changed by this step."
}

# Waits until every running service of the project reports healthy (or has no health check).
wait_healthy() { # seconds
  limit=${1:-300}; waited=0
  while [ "$waited" -lt "$limit" ]; do
    states=$(compose ps --format '{{.Service}} {{.State}} {{.Health}}' 2>/dev/null | grep -v '^migrate ' || true)
    if [ -n "$states" ] && ! printf '%s\n' "$states" | grep -Eq 'starting|unhealthy|restarting|exited|created'; then return 0; fi
    sleep 5; waited=$((waited + 5))
  done
  say "Services not healthy after ${limit}s:"; printf '%s\n' "$states"; return 1
}

# Calls the API health check through Nginx, the way a browser reaches it.
smoke_test() {
  if [ "$EDGE_MODE" = standalone ]; then
    curl -fsS -k --max-time 10 --resolve "$DOMAIN:443:127.0.0.1" "https://$DOMAIN/api/v1/health/ready" >/dev/null
  else
    curl -fsS --max-time 10 "http://127.0.0.1:$PROXY_PORT/api/v1/health/ready" >/dev/null
  fi
}

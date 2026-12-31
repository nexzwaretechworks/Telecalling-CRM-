#!/bin/sh
# Standalone mode only: gets the first Let's Encrypt certificate. Renewal is automatic afterwards (the certbot service).
# Usage: sudo infrastructure/scripts/ssl-init.sh [--staging]
#   --staging  practise against Let's Encrypt's test server first (no rate limits; browsers will not trust it)
# Needs: DOMAIN pointing to this server, port 80 reachable from the internet, the stack started by deploy.sh.
. "$(dirname "$0")/lib.sh"
[ "$EDGE_MODE" = standalone ] || die "EDGE_MODE is $EDGE_MODE. In behind-proxy mode run certbot for the existing web server instead (see the guide)."
[ -n "$DOMAIN" ] || die "DOMAIN is empty in $ENV_FILE"
EMAIL=$(envget LETSENCRYPT_EMAIL); [ -n "$EMAIL" ] || die "LETSENCRYPT_EMAIL is empty in $ENV_FILE"
STAGING=""; for a in "$@"; do [ "$a" = --staging ] && STAGING=--staging; done
LIVE="$DATA_DIR/letsencrypt/live/$DOMAIN"

RENEWAL="$DATA_DIR/letsencrypt/renewal/$DOMAIN.conf"
if [ -f "$RENEWAL" ]; then
  if grep -q acme-staging "$RENEWAL" && [ -z "$STAGING" ]; then
    say "Replacing the staging certificate with a real one..."
    compose run --rm --entrypoint certbot certbot certonly --webroot -w /var/www/certbot -d "$DOMAIN" --email "$EMAIL" --agree-tos --no-eff-email \
      --rsa-key-size 4096 --non-interactive --force-renewal --break-my-certs --server https://acme-v02.api.letsencrypt.org/directory
    compose exec nginx nginx -s reload; compose up -d certbot
    say "Real certificate installed."; exit 0
  fi
  say "A certificate for $DOMAIN already exists and renews automatically:"
  compose run --rm --entrypoint certbot certbot certificates -d "$DOMAIN" || true
  exit 0
fi

# Nginx cannot start without a certificate file, so deploy.sh leaves a temporary self-signed one. Make sure it is there.
ensure_placeholder() {
  if [ ! -f "$LIVE/fullchain.pem" ]; then
    mkdir -p "$LIVE"
    openssl req -x509 -nodes -newkey rsa:2048 -days 2 -subj "/CN=$DOMAIN" -keyout "$LIVE/privkey.pem" -out "$LIVE/fullchain.pem" 2>/dev/null
    echo placeholder > "$LIVE/.placeholder"
  fi
}
ensure_placeholder
compose up -d nginx
wait_healthy 120 || die "Nginx did not start. See: docker compose logs nginx"
curl -fsS --max-time 5 "http://127.0.0.1/nginx-health" >/dev/null || die "Nginx is not answering on port 80"

say "Requesting a certificate for $DOMAIN ${STAGING:+(staging)}..."
# certbot refuses to write into a folder it did not create, so the placeholder steps aside first and comes back on failure.
mv "$LIVE" "$LIVE.placeholder-$$"
if compose run --rm --entrypoint certbot certbot certonly --webroot -w /var/www/certbot -d "$DOMAIN" \
     --email "$EMAIL" --agree-tos --no-eff-email --rsa-key-size 4096 --non-interactive $STAGING; then
  rm -rf "$LIVE.placeholder-$$"
  compose exec nginx nginx -s reload
  compose up -d certbot
  say "Certificate installed. Renewal runs automatically twice a day (certbot service)."
  if [ -n "$STAGING" ]; then say "This was a STAGING certificate. Run this script again without --staging for the real one."; fi
else
  rm -rf "$LIVE"; mv "$LIVE.placeholder-$$" "$LIVE"
  die "Let's Encrypt refused. Check that $DOMAIN points to this server and port 80 is open (sudo ufw allow 80/tcp). The site keeps the temporary certificate."
fi

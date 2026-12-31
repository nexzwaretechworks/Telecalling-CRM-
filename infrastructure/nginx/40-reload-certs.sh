#!/bin/sh
# Runs once when the Nginx container starts: reloads Nginx every 6 hours so a renewed certificate is used without downtime.
(while :; do sleep 21600; nginx -s reload 2>/dev/null || true; done) &

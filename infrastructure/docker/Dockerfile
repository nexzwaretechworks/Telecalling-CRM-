# One file, four images: migrate, api, worker and web.  docker build --target api -f infrastructure/docker/Dockerfile .
# The full image has the OpenSSL that Prisma needs for migrations. The app itself runs on the slim one.
FROM node:22-bookworm AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY . .
RUN npm ci --no-audit --no-fund
# The web server forwards /api only when it runs without Nginx. The address is fixed at build time.
ARG API_INTERNAL_URL=http://api:4000
RUN npm run build:libs && NEXT_STANDALONE=1 API_INTERNAL_URL=$API_INTERNAL_URL npm run build -w @nexzware/web

FROM build AS server-deps
RUN npm prune --omit=dev --no-audit --no-fund --ignore-scripts && rm -rf apps/web/.next tests

FROM node:22-bookworm AS migrate
WORKDIR /app/packages/database
ENV NODE_ENV=production
COPY --from=server-deps --chown=node:node /app /app
USER node
CMD ["npx", "--no-install", "prisma", "migrate", "deploy"]

FROM node:22-bookworm-slim AS server
WORKDIR /app
ENV NODE_ENV=production STORAGE_LOCAL_PATH=/data/storage
COPY --from=server-deps --chown=node:node /app /app
RUN mkdir -p /data/storage && chown -R node:node /data
USER node

FROM server AS api
EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s CMD node -e "fetch('http://127.0.0.1:4000/api/v1/health/ready').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "apps/api/dist/main.js"]

FROM server AS worker
# Healthy while the worker refreshed its heartbeat in the last 90 seconds (it does so only when Redis and PostgreSQL answer).
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 CMD node -e "const s=require('fs').statSync('/tmp/nx-worker-heartbeat');process.exit(Date.now()-s.mtimeMs<90000?0:1)"
CMD ["node", "apps/worker/dist/main.js"]

FROM node:22-bookworm-slim AS web
WORKDIR /app
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
COPY --from=build --chown=node:node /app/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=build --chown=node:node /app/apps/web/public ./apps/web/public
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=10s CMD node -e "fetch('http://127.0.0.1:3000/login').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "apps/web/server.js"]

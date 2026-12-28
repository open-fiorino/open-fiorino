FROM node:26-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY integrations/package.json integrations/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci
COPY integrations integrations
COPY apps apps
COPY scripts/compress-web.mjs scripts/
RUN npm run build

FROM node:26-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY integrations/package.json integrations/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci --omit=dev -w api && npm cache clean --force

FROM node:26-alpine
# The client of PostgreSQL is for `openfiorino backup` and `openfiorino restore`; its version is the one of the database.
RUN apk upgrade --no-cache \
  && apk add --no-cache postgresql18-client \
  && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
    /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4400 NODE_OPTIONS=--max-old-space-size=256 BACKUP_DIR=/backups
COPY --from=deps /app/node_modules node_modules
COPY package.json LICENSE ./
COPY --from=build /app/integrations/package.json integrations/
COPY --from=build /app/integrations/dist integrations/dist
COPY --from=build /app/apps/api/package.json apps/api/
COPY --from=build /app/apps/api/dist apps/api/dist
COPY apps/api/migrations apps/api/migrations
COPY --from=build /app/apps/web/dist apps/web/dist
# Administration of the server: `docker compose exec app openfiorino help`.
RUN printf '#!/bin/sh\nexec node /app/apps/api/dist/cli/main.js "$@"\n' > /usr/local/bin/openfiorino \
  && chmod 755 /usr/local/bin/openfiorino
# Daily copies of the database; a volume mounted here takes this owner. Without one the app makes none and says so.
RUN mkdir -m 700 /backups && chown node:node /backups
# Only `npm run image` knows it; the last thing, as it changes with every commit.
ARG COMMIT=
ENV OPENFIORINO_COMMIT=$COMMIT
USER node
EXPOSE 4400
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD wget -qO- http://127.0.0.1:4400/api/health || exit 1
CMD ["node", "apps/api/dist/main.js"]

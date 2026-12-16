# Debian with OpenSSL for Prisma's native engines. Build from the repository root.
FROM node:24-bookworm@sha256:2eff7bfe375e165896a9398f15ec98647a1882909c9fb31fca16dd3e1dfe3624 AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1 CHECKPOINT_DISABLE=1

FROM base AS workspace
# Mirror the tracked linker setting without ever accepting a local npmrc.
ENV npm_config_node_linker=hoisted TURBO_TELEMETRY_DISABLED=1
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/worker/package.json apps/worker/
COPY apps/storefront/package.json apps/storefront/
COPY apps/erp/package.json apps/erp/
COPY packages/config/package.json packages/config/
COPY packages/contracts/package.json packages/contracts/
COPY packages/shared/package.json packages/shared/
COPY packages/ui/package.json packages/ui/
COPY packages/validation/package.json packages/validation/
RUN corepack enable && pnpm --version

FROM workspace AS build
RUN pnpm install --frozen-lockfile --store-dir=/store
COPY . .
RUN --network=none pnpm db:generate && pnpm build --concurrency=2 \
    && rm -rf /app/apps/erp/.next/cache /app/apps/storefront/.next/cache

FROM workspace AS dependencies
RUN --network=none --mount=from=build,source=/store,target=/store,rw \
    pnpm install --prod --offline --frozen-lockfile --ignore-scripts --store-dir=/store

FROM base AS release
ENV NODE_ENV=production
COPY --from=dependencies /app ./
COPY --from=build /app/node_modules/.prisma node_modules/.prisma/
COPY --from=build /app/node_modules/@prisma/engines node_modules/@prisma/engines/
COPY --from=build /app/apps/api/dist apps/api/dist/
COPY --from=build /app/apps/worker/dist apps/worker/dist/
COPY --from=build /app/apps/erp/.next apps/erp/.next/
COPY --from=build /app/apps/storefront/.next apps/storefront/.next/
COPY apps/erp/next.config.mjs apps/erp/
COPY apps/storefront/next.config.mjs apps/storefront/
COPY apps/storefront/public apps/storefront/public/
COPY apps/erp/public apps/erp/public/
COPY packages/config/index.js packages/config/
COPY packages/shared/index.js packages/shared/option-revision.js packages/shared/
COPY packages/validation/index.ts packages/validation/
COPY prisma/schema prisma/schema/
COPY infra/release/probe.mjs ./
USER node
RUN --network=none test -f node_modules/prisma/build/index.js \
    && test -x node_modules/@prisma/engines/schema-engine-debian-openssl-3.0.x \
    && test ! -d node_modules/embedded-postgres \
    && node -e "require('./apps/api/dist/application')" \
    && cd apps/worker && node -e "require('@hair/api/dist/worker')"
CMD ["node", "apps/api/dist/main.js"]

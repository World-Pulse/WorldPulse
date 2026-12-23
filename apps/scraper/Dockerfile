# Debian, not Alpine (Dec 6, 2026): the meaning model's runtime (onnxruntime-node, src/lib/meaning-worker.ts) is
# built for glibc, which Alpine doesn't have
FROM node:24-bookworm-slim AS base
# ...and its install script would otherwise fetch GPU libraries this server has no use for
ENV ONNXRUNTIME_NODE_INSTALL_CUDA=skip
RUN npm install -g pnpm@9

FROM base AS deps
WORKDIR /app
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml turbo.json ./
COPY packages/types/package.json packages/types/
COPY apps/scraper/package.json apps/scraper/
RUN pnpm install --frozen-lockfile

FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/packages/types/node_modules ./packages/types/node_modules
COPY --from=deps /app/apps/scraper/node_modules ./apps/scraper/node_modules
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml turbo.json ./
COPY packages/types/ packages/types/
COPY apps/scraper/ apps/scraper/
RUN pnpm --filter @worldpulse/types build
RUN pnpm --filter @worldpulse/scraper build || true
RUN pnpm deploy --filter @worldpulse/scraper --prod /prod/scraper
# The runtime for Linux only (the package also carries Windows's and macOS's: 117 MB)
RUN find /prod/scraper/node_modules -type d \( -path '*/onnxruntime-node/bin/napi-v3/darwin' -o -path '*/onnxruntime-node/bin/napi-v3/win32' \) -prune -exec rm -rf {} +

FROM node:24-bookworm-slim AS runner
WORKDIR /app
RUN groupadd --system --gid 1001 nodejs && useradd --system --uid 1001 --gid nodejs --no-create-home scraper
# The in-house fingerprint model and the meaning model are kept here (a volume
# shared with the API; the volume takes this folder's owner when it is first created)
RUN mkdir -p /app/models && chown scraper:nodejs /app/models
ARG BUILD_TIME
RUN echo "Build: $BUILD_TIME"
COPY --from=builder --chown=scraper:nodejs /prod/scraper/dist ./dist
COPY --from=builder --chown=scraper:nodejs /prod/scraper/node_modules ./node_modules
COPY --from=builder --chown=scraper:nodejs /prod/scraper/package.json .
USER scraper
ENV NODE_ENV=production
# The heap ceiling it had under the old 1,400 MB memory ceiling (796 MB, as the status file showed; Node sets it from
# the container's memory, and 2.4 GB would have made it 1,392 MB), kept when the ceiling rose for the meaning model's
# process (docker-compose.prod.yml, Dec 6, 2026), which has its own (meaning.ts). 604 MB of old space and Node 24's
# young space make 796 MB (measured in this image).
CMD ["node", "--max-old-space-size=604", "dist/index.js"]

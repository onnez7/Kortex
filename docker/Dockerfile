# syntax=docker/dockerfile:1.7
# ==============================================================================
# Kortex — Multi-stage Production Dockerfile (API + Sync + .apkg + React PWA)
# Uses Node 24 Bookworm Slim (includes native built-in node:sqlite)
# ==============================================================================
FROM node:24-bookworm-slim AS builder

RUN npm install -g pnpm@12.21.0
WORKDIR /app

COPY pnpm-workspace.yaml pnpm-lock.yaml package.json tsconfig.base.json ./
COPY packages/shared/package.json ./packages/shared/package.json
COPY apps/server/package.json ./apps/server/package.json
COPY apps/web/package.json ./apps/web/package.json

RUN --mount=type=cache,id=kortex-pnpm,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile \
    --filter @kortex/shared... \
    --filter @kortex/web... \
    --filter @kortex/server...

COPY packages/shared ./packages/shared
COPY apps/web ./apps/web
COPY apps/server ./apps/server

RUN pnpm --filter @kortex/shared build && \
    pnpm --filter @kortex/web build && \
    pnpm --filter @kortex/server build && \
    rm -rf packages/shared/dist/__tests__ apps/server/dist/__tests__ && \
    find packages/shared/dist apps/server/dist -type f \( -name "*.map" -o -name "*.tsbuildinfo" \) -delete

# --- Production-only node_modules stage (strips Vite, Tailwind, TypeScript, etc.) ---
FROM node:24-bookworm-slim AS prod-deps

RUN npm install -g pnpm@12.21.0
WORKDIR /app

COPY pnpm-workspace.yaml pnpm-lock.yaml package.json ./
COPY packages/shared/package.json ./packages/shared/package.json
COPY apps/server/package.json ./apps/server/package.json

RUN --mount=type=cache,id=kortex-pnpm,target=/root/.local/share/pnpm/store \
    pnpm install --prod --frozen-lockfile \
    --filter @kortex/shared... \
    --filter @kortex/server...

# --- Runtime Stage ---
FROM node:24-bookworm-slim AS runner

RUN apt-get update && apt-get install -y --no-install-recommends \
    tzdata sqlite3 zstd tar curl ca-certificates python3 python3-venv && \
    python3 -m venv /opt/anki-venv && \
    /opt/anki-venv/bin/pip install --no-cache-dir --upgrade pip && \
    /opt/anki-venv/bin/pip install --no-cache-dir anki==26.9.5 && \
    rm -rf /var/lib/apt/lists/* /root/.cache

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3080
ENV HOST=0.0.0.0
ENV KORTEX_DATA_DIR=/data
ENV KORTEX_WEB_DIST=/app/apps/web/dist
ENV KORTEX_ANKI_PYTHON=/opt/anki-venv/bin/python

# Create empty directories and set ownership BEFORE copying node_modules to avoid slow recursive chown
RUN mkdir -p /app /data/media /data/backups /data/chunks /data/downloads && \
    chown -R node:node /app /data

COPY --chown=node:node --from=prod-deps /app/package.json /app/pnpm-workspace.yaml ./
COPY --chown=node:node --from=prod-deps /app/node_modules ./node_modules
COPY --chown=node:node --from=prod-deps /app/packages/shared/package.json ./packages/shared/package.json
COPY --chown=node:node --from=prod-deps /app/packages/shared/node_modules ./packages/shared/node_modules
COPY --chown=node:node --from=prod-deps /app/apps/server/package.json ./apps/server/package.json
COPY --chown=node:node --from=prod-deps /app/apps/server/node_modules ./apps/server/node_modules

COPY --chown=node:node --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --chown=node:node --from=builder /app/apps/server/dist ./apps/server/dist
COPY --chown=node:node --from=builder /app/apps/server/scripts ./apps/server/scripts
COPY --chown=node:node --from=builder /app/apps/web/dist ./apps/web/dist

COPY docker/backup.sh /usr/local/bin/kortex-backup
COPY docker/restore.sh /usr/local/bin/kortex-restore
RUN sed -i 's/\r$//' /usr/local/bin/kortex-backup /usr/local/bin/kortex-restore && \
    chmod +x /usr/local/bin/kortex-backup /usr/local/bin/kortex-restore && \
    ln -sf /usr/local/bin/kortex-backup /usr/local/bin/omusubi-backup

USER node

VOLUME ["/data"]
EXPOSE 3080

HEALTHCHECK --interval=30s --timeout=8s --start-period=15s --retries=3 \
  CMD curl -fsS http://127.0.0.1:3080/api/health || exit 1

CMD ["node", "apps/server/dist/index.js"]

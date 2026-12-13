# -----------------------------------------------------------------------------
# 1. Base image with Node 20, Bun & OpenSSL
# -----------------------------------------------------------------------------
FROM node:20-bookworm-slim AS base
WORKDIR /app
RUN apt-get update -y && apt-get install -y openssl ca-certificates && rm -rf /var/lib/apt/lists/*
COPY --from=oven/bun:1.2 /usr/local/bin/bun /usr/local/bin/bun
COPY --from=oven/bun:1.2 /usr/local/bin/bunx /usr/local/bin/bunx

# -----------------------------------------------------------------------------
# 2. Dependencies stage
# -----------------------------------------------------------------------------
FROM base AS deps
COPY package.json bun.lock ./
# Copy workspace manifests so bun install can resolve monorepo workspaces
COPY bosmobile/package.json ./bosmobile/
COPY bgosmobile/package.json ./bgosmobile/
COPY mobile-customer/package.json ./mobile-customer/
COPY mobile-pro/package.json ./mobile-pro/
COPY mobile-employee/package.json ./mobile-employee/
COPY apps/bos/package.json ./apps/bos/
COPY apps/bgos/package.json ./apps/bgos/
COPY apps/chatbotly/package.json ./apps/chatbotly/
COPY apps/quoteflow/package.json ./apps/quoteflow/
COPY apps/marketplace/package.json ./apps/marketplace/
RUN bun install --frozen-lockfile --ignore-scripts || bun install --ignore-scripts

# -----------------------------------------------------------------------------
# 3. Builder stage
# -----------------------------------------------------------------------------
FROM base AS builder
COPY --from=deps /app/node_modules ./node_modules
COPY . .

# Generate Prisma Client & Build Next.js app
ENV NEXT_TELEMETRY_DISABLED=1
ENV NODE_ENV=production
ENV CI=1
ENV BUILDING=1
ENV NODE_OPTIONS="--expose-gc --max-old-space-size=4096 --no-warnings"

ARG NEXT_PUBLIC_SUPABASE_URL
ARG SUPABASE_SERVICE_ROLE_KEY
ARG USE_SUPABASE_DB=true
ARG NEXT_PUBLIC_META_APP_ID=2180370786060435
ARG NEXT_PUBLIC_WHATSAPP_EMBEDDED_CONFIG_ID=1726144922272991
# NEXT_PUBLIC_APP_URL is NOT defaulted here — set it in Coolify's build env UI
# so the already-working fieseros.com value is preserved
ARG NEXT_PUBLIC_APP_URL

ENV NEXT_PUBLIC_SUPABASE_URL=${NEXT_PUBLIC_SUPABASE_URL}
ENV SUPABASE_SERVICE_ROLE_KEY=${SUPABASE_SERVICE_ROLE_KEY}
ENV USE_SUPABASE_DB=${USE_SUPABASE_DB}
ENV NEXT_PUBLIC_META_APP_ID=${NEXT_PUBLIC_META_APP_ID}
ENV NEXT_PUBLIC_WHATSAPP_EMBEDDED_CONFIG_ID=${NEXT_PUBLIC_WHATSAPP_EMBEDDED_CONFIG_ID}
ENV NEXT_PUBLIC_APP_URL=${NEXT_PUBLIC_APP_URL}

RUN node node_modules/.bin/prisma generate
RUN SKIP_STANDALONE_PUBLIC_SYNC=1 bun run build && rm -rf .next/cache

# -----------------------------------------------------------------------------
# 4. Runner stage (Production)
# -----------------------------------------------------------------------------
FROM node:20-bookworm-slim AS runner
WORKDIR /app

# Headless Chromium + playwright-core for >#60 center-pin Maps deep scans (enabled by default; override --build-arg INSTALL_CHROMIUM=false if needed)
ARG INSTALL_CHROMIUM=true
RUN apt-get update -y && \
    apt-get install -y --no-install-recommends openssl ca-certificates \
      $(if [ "$INSTALL_CHROMIUM" = "true" ]; then echo "chromium fonts-liberation"; fi) && \
    apt-get clean && \
    rm -rf /var/lib/apt/lists/* && \
    if [ "$INSTALL_CHROMIUM" = "true" ]; then \
      PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 npm install --no-save --omit=dev --prefix /opt/playwright playwright-core; \
    fi
ENV PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/usr/bin/chromium

ENV NODE_ENV=production
ENV PORT=3000
ENV HOSTNAME="0.0.0.0"
ENV USE_SUPABASE_DB=true
# Limit Node.js heap to 1GB — prevents the container from consuming all VPS RAM
# when in-memory caches grow. The app normally uses ~500MB; this leaves headroom.
ENV NODE_OPTIONS="--max-old-space-size=1024"

# Copy built standalone application, scripts & public static assets
COPY --from=builder /app/public ./public
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/scripts ./scripts
COPY --from=builder /app/cache-handler.js ./cache-handler.js
COPY --from=builder /app/outreach_sent_history.json ./outreach_sent_history.json

EXPOSE 3000

CMD ["node", "server.js"]


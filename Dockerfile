FROM node:24-alpine AS base
WORKDIR /app

FROM base AS deps
COPY package.json package-lock.json* ./
RUN npm ci

FROM base AS builder
ENV NEXT_TELEMETRY_DISABLED=1
# next.config.ts reads these two while building: APP_URL (https turns on upgrade-insecure-requests) and MEDIA_PUBLIC_BASE_URL (the photo bucket
# address allowed in the Content-Security-Policy img-src). Pass them as build args: docker build --build-arg APP_URL=... --build-arg MEDIA_PUBLIC_BASE_URL=...
# (Render passes a service's environment variables as build args automatically). They are public addresses, not secrets.
ARG APP_URL=""
ARG MEDIA_PUBLIC_BASE_URL=""
ENV APP_URL=$APP_URL MEDIA_PUBLIC_BASE_URL=$MEDIA_PUBLIC_BASE_URL
# prisma generate does not connect to the database; this placeholder only satisfies prisma.config.ts.
# The real DATABASE_URL is supplied at runtime (docker run -e / compose env).
ENV DATABASE_URL="postgresql://placeholder:placeholder@localhost:5432/placeholder"
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM base AS runner
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
COPY --from=builder --chown=node:node /app/public ./public
COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static
COPY --from=builder --chown=node:node /app/src/generated ./src/generated
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/health > /dev/null || exit 1
CMD ["node", "server.js"]

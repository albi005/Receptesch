FROM oven/bun:1-alpine AS builder
WORKDIR /app

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

COPY . .
RUN bun run build

FROM oven/bun:1-alpine
LABEL org.opencontainers.image.authors="kir-dev@sch.bme.hu" \
      org.opencontainers.image.source="https://github.com/kir-dev/Receptesch"

WORKDIR /app
ENV NODE_ENV=production \
    PORT=8080 \
    TZ=Europe/Budapest \
    RECEPTESCH_UPLOAD_DIR=/data/uploads

RUN mkdir -p /data/uploads && chown -R bun:bun /app /data/uploads

COPY --from=builder --chown=bun:bun /app/.output ./.output
COPY --from=builder --chown=bun:bun /app/drizzle ./drizzle
COPY --from=builder --chown=bun:bun /app/config ./config
COPY --from=builder --chown=bun:bun /app/package.json ./package.json

USER bun
EXPOSE 8080
CMD ["bun", "run", ".output/server/index.mjs"]

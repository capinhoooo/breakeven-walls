# Bun runtime (the app runs TypeScript directly with `bun index.ts`).
FROM oven/bun:1.3 AS base
WORKDIR /app

FROM base AS deps
COPY package.json bun.lockb ./
RUN bun install --frozen-lockfile

FROM base AS release
ENV NODE_ENV=production
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Client generation needs a URL shape only, not a live database.
RUN DATABASE_URL="postgresql://build@localhost:5432/build" bunx prisma generate --config prisma/prisma.config.ts
USER bun
EXPOSE 3700
# Creates tables if missing (never with --accept-data-loss), seeds an empty database from the bundle, then starts.
CMD ["bun", "run", "start:deploy"]

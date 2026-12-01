# API image. Build context = the repo root (it needs the workspace packages):
#   docker build -f apps/api/Dockerfile .
FROM node:24-alpine
WORKDIR /app
RUN npm install -g pnpm@12.4.2 && npm cache clean --force

# Manifests first: dependencies stay cached until a package.json or the lockfile changes.
# mobile's manifest only keeps the lockfile consistent; --filter installs just the API's deps.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/mobile/package.json apps/mobile/
COPY packages/game-core/package.json packages/game-core/
COPY packages/levels/package.json packages/levels/
COPY packages/meta/package.json packages/meta/
RUN pnpm install --frozen-lockfile --prod --filter "api..." && pnpm store prune

COPY packages/game-core/src packages/game-core/src
COPY packages/levels/src packages/levels/src
COPY apps/api/src apps/api/src

ENV NODE_ENV=production PORT=8788 HOST=0.0.0.0
USER node
EXPOSE 8788
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s CMD wget -qO- http://127.0.0.1:8788/health || exit 1
CMD ["node", "--experimental-strip-types", "--no-warnings", "apps/api/src/main.ts"]

#!/usr/bin/env bash
# Deploys the API to the homelab: copies the sources it needs, builds the image there and
# restarts the stack. Usage: deploy/deploy.sh [ssh-target]   (default franciscodlx@nitro-lab)
# The first run creates ~/match3/.env on the server with a random database password.
set -euo pipefail
TARGET="${1:-franciscodlx@nitro-lab}"
cd "$(dirname "$0")/.."

echo "→ copiando fuentes a $TARGET:~/match3/src"
tar czf - --exclude=node_modules --exclude='*.test.ts' \
  package.json pnpm-lock.yaml pnpm-workspace.yaml \
  apps/api/package.json apps/api/Dockerfile apps/api/src \
  apps/mobile/package.json \
  packages/game-core/package.json packages/game-core/src \
  packages/levels/package.json packages/levels/src \
  packages/meta/package.json \
  deploy/compose.yaml |
  ssh "$TARGET" 'rm -rf ~/match3/src && mkdir -p ~/match3/src && tar xzf - -C ~/match3/src'

echo "→ construyendo y levantando"
ssh "$TARGET" bash -s <<'REMOTE'
set -euo pipefail
cd ~/match3
if [ ! -f .env ]; then
  umask 077
  echo "POSTGRES_PASSWORD=$(openssl rand -hex 24)" > .env
  echo "  .env creado con una contraseña nueva"
fi
docker compose -f src/deploy/compose.yaml --env-file .env up -d --build
for i in $(seq 1 30); do
  if curl -sf http://127.0.0.1:8790/health >/dev/null; then echo "  API arriba: $(curl -s http://127.0.0.1:8790/health)"; exit 0; fi
  sleep 2
done
echo "  la API no respondió; últimos logs:"; docker compose -f src/deploy/compose.yaml logs --tail 40 api; exit 1
REMOTE

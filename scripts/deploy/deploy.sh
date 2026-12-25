#!/usr/bin/env bash
# Deploys one release on the server. Called by .github/workflows/deploy.yml over SSH after it copied
# compose.yaml, docker/ and scripts/deploy/ to the deploy directory; can also be run by hand.
#
#   IMAGE_TAG=<commit sha> [REGISTRY_USER=<github user>] bash scripts/deploy/deploy.sh
#
# With REGISTRY_USER the GHCR token is read from stdin and used only by this run (a temporary docker
# config): the host is shared, other projects keep their own registry logins.
#
# Order: pull images -> migrations -> infrastructure -> API replicas without downtime -> worker.
# IMAGE_TAG is saved to .env only after a successful deploy, so manual `docker compose` commands
# and scripts/deploy/rollout.sh use the released images.
set -euo pipefail

cd "$(dirname "$0")/../.."

: "${IMAGE_TAG:?IMAGE_TAG (commit sha) is required}"
test -f .env || { echo 'deploy: .env is missing' >&2; exit 1; }
CORE_IMAGE="$(grep -E '^CORE_IMAGE=' .env | tail -n 1 | cut -d= -f2-)"
test -n "$CORE_IMAGE" || { echo 'deploy: CORE_IMAGE is not set in .env' >&2; exit 1; }
export IMAGE_TAG
mkdir -p secrets

if [ -n "${REGISTRY_USER:-}" ]; then
  DOCKER_CONFIG="$(mktemp -d)"
  export DOCKER_CONFIG
  trap 'rm -rf "$DOCKER_CONFIG"' EXIT
  docker login ghcr.io -u "$REGISTRY_USER" --password-stdin >/dev/null
fi

docker pull --quiet "$CORE_IMAGE:$IMAGE_TAG"
docker pull --quiet "$CORE_IMAGE:$IMAGE_TAG-migrate"

docker compose run --rm --no-deps migrate

docker compose up -d --no-deps redis loki alloy prometheus postgres-exporter redis-exporter grafana lb

# Server and container metrics for the disk and memory alerts: only where enabled (COMPOSE_PROFILES=host-metrics in .env).
if docker compose config --services | grep -qx node-exporter; then
  docker compose up -d --no-deps node-exporter cadvisor
fi

# These services read their config files at start, and compose recreates a container only when its own definition
# changed, not when a mounted file did: restart a service when its config changed since the last deploy (or on the
# first deploy). The hashes live outside the directories that rsync replaces.
mkdir -p .deploy-state
restart_if_config_changed() {
  local service="$1"; shift
  local hash
  hash="$(find "$@" -type f -exec sha256sum {} + | sort -k2 | sha256sum | cut -d' ' -f1)"
  if [ "$(cat ".deploy-state/$service" 2>/dev/null || true)" != "$hash" ]; then
    docker compose restart "$service"
    echo "$hash" > ".deploy-state/$service"
  fi
}
restart_if_config_changed loki docker/loki
restart_if_config_changed alloy docker/alloy
restart_if_config_changed prometheus docker/prometheus
restart_if_config_changed grafana docker/grafana

# lb is not recreated when only docker/nginx/lb.conf changed: reload it. A broken config fails the
# deploy here, and nginx keeps serving with the previous one.
docker compose exec -T lb nginx -t
docker compose exec -T lb nginx -s reload

# API: new replicas start next to the old ones and take over once healthy (no downtime).
bash scripts/deploy/rollout.sh api 180

# Daily database backups: only where enabled (COMPOSE_PROFILES=backup in .env).
if docker compose config --services | grep -qx backup; then
  docker compose up -d --no-deps --build backup
fi

# Crons run in a single worker: a short gap on restart is fine.
if ! docker compose up -d --no-deps --wait --wait-timeout 180 worker; then
  docker compose logs --tail 100 worker
  exit 1
fi

# Not from .env: the workflow has just replaced the whole file.
LIVE_TAG="$(cat .deploy-state/live-tag 2>/dev/null || true)"
if [ -n "$LIVE_TAG" ] && [ "$LIVE_TAG" != "$IMAGE_TAG" ]; then
  echo "$LIVE_TAG" > .deploy-state/previous-tag
fi
echo "$IMAGE_TAG" > .deploy-state/live-tag
sed -i '/^IMAGE_TAG=/d' .env
printf 'IMAGE_TAG=%s\n' "$IMAGE_TAG" >> .env

# The disk keeps two releases (runtime and migrate images): this one and the previous one for a rollback.
# Only this project's images: never prune globally, the host is shared.
PREVIOUS_TAG="$(cat .deploy-state/previous-tag 2>/dev/null || true)"
docker images "$CORE_IMAGE" --format '{{.Tag}}' | while read -r tag; do
  case "$tag" in
    "$IMAGE_TAG" | "$IMAGE_TAG-migrate" | "$PREVIOUS_TAG" | "$PREVIOUS_TAG-migrate" | '<none>') ;;
    *) docker rmi "$CORE_IMAGE:$tag" >/dev/null || echo "deploy: could not remove $CORE_IMAGE:$tag" >&2 ;;
  esac
done

echo "deploy: $IMAGE_TAG is live"

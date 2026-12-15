#!/usr/bin/env bash
set -euo pipefail

if (( $# < 1 || $# > 2 )) || [[ ${1:-} == "${2:-}" ]]; then
  echo "Expected candidate and optionally a distinct previous image ID" >&2
  exit 2
fi
for image in "$@"; do
  if [[ ! $image =~ ^sha256:[0-9a-f]{64}$ ]]; then
    echo "Expected a full local image ID" >&2
    exit 2
  fi
done
export RELEASE_IMAGE="${2:-$1}" RELEASE_ENV=staging
project="hi-smoke-$(openssl rand -hex 12)"
export PRIVATE_DB_NETWORK="${project}-unused"
RELEASE_SECRETS=$(mktemp -d)
export RELEASE_SECRETS
compose() {
  docker compose --env-file /dev/null -p "$project" \
    -f infra/release/compose.yaml -f infra/release/compose.smoke.yaml "$@"
}
cleanup() {
  compose down --volumes --timeout 10
  rm -f "$RELEASE_SECRETS"/{api,worker,migration}.env
  rmdir "$RELEASE_SECRETS"
}
trap cleanup EXIT
for role in api worker migration; do
  echo 'DATABASE_URL=postgresql://postgres@db:5432/release_smoke' > "$RELEASE_SECRETS/$role.env"
  chmod 444 "$RELEASE_SECRETS/$role.env"
done

sql() {
  compose exec -T db psql -XAtq -U postgres -d release_smoke -v ON_ERROR_STOP=1 -c "$1"
}

fail() {
  echo "$1" >&2
  exit 1
}

scans() {
  sql "SELECT seq_scan + coalesce(idx_scan, 0) FROM pg_stat_user_tables WHERE relname = 'StockReservation'"
}

history() {
  sql "SELECT string_agg(id || checksum, ',' ORDER BY id) FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL"
}

check_apps() {
  local before after service revision
  revision=$(docker image inspect -f '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$RELEASE_IMAGE")
  echo "$1: $revision ($RELEASE_IMAGE)"
  compose up --wait --wait-timeout 120 api storefront erp
  compose exec -T storefront node probe.mjs smoke
  compose exec -T erp node probe.mjs erp

  # Only the worker polls reservations on this otherwise idle database.
  before=$(scans)
  compose up --wait --wait-timeout 30 worker
  sleep 13
  after=$(scans)
  [[ $before =~ ^[0-9]+$ && $after =~ ^[0-9]+$ && $after -gt $before ]] ||
    fail "$1: no worker reservation sweep detected"
  compose exec -T worker node -e 'if (process.getuid() === 0) process.exit(1)'
  for service in api storefront erp worker; do
    [[ $(docker inspect -f '{{.Image}}' "$(compose ps -q "$service")") == "$RELEASE_IMAGE" ]] ||
      fail "$1: $service is not running the requested image"
  done
  [[ $(compose ps -q db) == "$database" && $(sql "$read_sentinel") == "$sentinel" ]] ||
    fail "$1: database replaced or sentinel lost"
  echo "$1: all four roles verified, worker sweep observed, sentinel retained"
}

compose --profile migration config --quiet
compose up --wait --wait-timeout 60 db
database=$(compose ps -q db)
compose run --rm --no-deps migrate
sentinel=$(sql "INSERT INTO \"Organisation\" (id, code, name) VALUES (gen_random_uuid(), 'SMOKE', 'Release smoke') RETURNING id")
read_sentinel="SELECT id FROM \"Organisation\" WHERE code = 'SMOKE' AND name = 'Release smoke'"
[[ -n $database && -n $sentinel ]] || fail "Missing initial database or sentinel"

if (( $# == 2 )); then
  check_apps previous
  compose stop storefront erp worker api
  RELEASE_IMAGE=$1
  echo "Applying candidate migrations"
  compose run --rm --no-deps migrate
fi
check_apps candidate
if (( $# == 2 )); then
  migrated=$(history)
  compose stop storefront erp worker api
  RELEASE_IMAGE=$2
  check_apps rollback
  [[ -n $migrated && $(history) == "$migrated" ]] || fail "Migration history changed during rollback"
  echo "Application rollback passed with candidate migrations intact"
fi

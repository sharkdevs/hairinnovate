#!/usr/bin/env bash
set -euo pipefail

if [[ ! ${1:-} =~ ^sha256:[0-9a-f]{64}$ ]]; then
  echo "Expected a full local image ID" >&2
  exit 2
fi
export RELEASE_IMAGE="$1" RELEASE_ENV=staging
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

compose --profile migration config --quiet
compose up --wait --wait-timeout 60 db
compose run --rm --no-deps migrate
compose up --wait --wait-timeout 120 api storefront erp
compose exec -T storefront node probe.mjs smoke
compose exec -T erp node probe.mjs erp

# Only the worker polls reservations on this empty, otherwise idle database.
scans() {
  compose exec -T db psql -XAt -U postgres -d release_smoke -v ON_ERROR_STOP=1 \
    -c "SELECT seq_scan + coalesce(idx_scan, 0) FROM pg_stat_user_tables WHERE relname = 'StockReservation'"
}
before=$(scans)
compose up --wait --wait-timeout 30 worker
sleep 13
after=$(scans)
if ! [[ $before =~ ^[0-9]+$ && $after =~ ^[0-9]+$ && $after -gt $before ]]; then
  echo "No worker reservation sweep detected" >&2
  exit 1
fi
compose exec -T worker node -e 'if (process.getuid() === 0) process.exit(1)'
echo "Worker sweep observed; isolated release smoke passed"

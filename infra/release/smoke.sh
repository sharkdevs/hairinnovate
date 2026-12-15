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

# A synthetic, unpaid online order whose two-unit hold is already overdue. The
# hidden product and inactive variant keep the public catalogue empty.
stock_sql="WITH b AS (INSERT INTO \"Branch\" (id, code, name, \"organisationId\")
    SELECT gen_random_uuid(), 'SMOKE', 'Release smoke', id FROM \"Organisation\" WHERE code = 'SMOKE' RETURNING id),
  l AS (INSERT INTO \"Location\" (id, code, name, \"branchId\") SELECT gen_random_uuid(), 'SMOKE', 'Release smoke', id FROM b RETURNING id),
  c AS (INSERT INTO \"Category\" (id, slug, name, archived) VALUES (gen_random_uuid(), 'release-smoke', 'Release smoke', true) RETURNING id),
  p AS (INSERT INTO \"Product\" (id, slug, name, description, \"categoryId\", published, archived, \"updatedAt\")
    SELECT gen_random_uuid(), 'release-smoke', 'Release smoke', 'Synthetic release check', id, false, true, now() FROM c RETURNING id),
  v AS (INSERT INTO \"ProductVariant\" (id, \"productId\", sku, price, active)
    SELECT gen_random_uuid(), id, 'RELEASE-SMOKE', 0, false FROM p RETURNING id)
INSERT INTO \"InventoryBalance\" (id, \"variantId\", \"locationId\", \"onHand\", \"updatedAt\")
SELECT gen_random_uuid(), v.id, l.id, 5, now() FROM v, l RETURNING \"onHand\""

hold_sql() {
  cat <<SQL
WITH o AS (INSERT INTO "Order" (id, "orderNumber", "branchId", "locationId", channel, status, "paymentStatus", currency, subtotal, total, "expiresAt")
    SELECT gen_random_uuid(), 'SMOKE-$1', "branchId", id, 'ONLINE', 'PENDING_PAYMENT', 'PENDING', 'KES', 1000, 1000, clock_timestamp() - interval '1 minute'
    FROM "Location" WHERE code = 'SMOKE' RETURNING id, "locationId", "expiresAt"),
  oh AS (INSERT INTO "OrderStatusHistory" (id, "orderId", "toStatus", reason) SELECT gen_random_uuid(), id, 'PENDING_PAYMENT', 'Release smoke' FROM o),
  p AS (INSERT INTO "Payment" (id, "orderId", method, amount, currency, status) SELECT gen_random_uuid(), id, 'TEST', 1000, 'KES', 'PENDING' FROM o RETURNING id),
  ph AS (INSERT INTO "PaymentHistory" (id, "paymentId", "fromStatus", "toStatus") SELECT gen_random_uuid(), id, 'UNPAID', 'PENDING' FROM p),
  pa AS (INSERT INTO "PaymentAttempt" (id, "paymentId", provider, "providerReference") SELECT gen_random_uuid(), id, 'release-smoke', 'SMOKE-$1' FROM p),
  r AS (INSERT INTO "StockReservation" (id, "variantId", "locationId", "orderId", quantity, "expiresAt")
    SELECT gen_random_uuid(), v.id, o."locationId", o.id, 2, o."expiresAt" FROM o, "ProductVariant" v WHERE v.sku = 'RELEASE-SMOKE'
    RETURNING id, "variantId", "locationId"),
  rh AS (INSERT INTO "StockReservationHistory" (id, "reservationId", status) SELECT gen_random_uuid(), id, 'ACTIVE' FROM r),
  bal AS (UPDATE "InventoryBalance" b SET reserved = reserved + 2, "updatedAt" = now() FROM r
    WHERE b."variantId" = r."variantId" AND b."locationId" = r."locationId" RETURNING b.id)
SELECT o.id FROM o, bal
SQL
}

# True only after the worker's real expiry effect: no scan or log line counts.
expired_sql() {
  cat <<SQL
SELECT coalesce(o.status = 'CANCELLED' AND o."paymentStatus" = 'CANCELLED' AND o.paid = 0
  AND (SELECT string_agg(coalesce("fromStatus"::text, '') || '>' || "toStatus", ',' ORDER BY "createdAt", id)
    FROM "OrderStatusHistory" WHERE "orderId" = o.id) = '>PENDING_PAYMENT,PENDING_PAYMENT>CANCELLED'
  AND (SELECT string_agg(p.status || ':' || p.captured || ':' || a.status || ':' || (a."resolvedAt" IS NOT NULL), ',')
    FROM "Payment" p JOIN "PaymentAttempt" a ON a."paymentId" = p.id WHERE p."orderId" = o.id) = 'CANCELLED:0.00:CANCELLED:true'
  AND (SELECT string_agg(h."fromStatus" || '>' || h."toStatus", ',' ORDER BY h."createdAt", h.id)
    FROM "PaymentHistory" h JOIN "Payment" p ON p.id = h."paymentId" WHERE p."orderId" = o.id) = 'UNPAID>PENDING,PENDING>CANCELLED'
  AND (SELECT string_agg(r.status || ':' || (SELECT string_agg(h.status::text, '>' ORDER BY h."createdAt", h.id)
      FROM "StockReservationHistory" h WHERE h."reservationId" = r.id), ',')
    FROM "StockReservation" r WHERE r."orderId" = o.id) = 'EXPIRED:ACTIVE>EXPIRED'
  AND (SELECT count(*) FROM "OutboxEvent" e WHERE e.type = 'OrderCancelled' AND e."aggregateId" = o.id) = 1
  AND (SELECT count(*) FROM "OutboxEvent" e JOIN "StockReservation" r ON r.id = e."aggregateId"
    WHERE e.type = 'StockReservationExpired' AND r."orderId" = o.id) = 1
  AND NOT EXISTS (SELECT 1 FROM "InventoryMovement" m JOIN "ProductVariant" v ON v.id = m."variantId" WHERE v.sku = 'RELEASE-SMOKE')
  AND (SELECT b."onHand" || ':' || b.reserved || ':' || b.unavailable FROM "InventoryBalance" b
    JOIN "ProductVariant" v ON v.id = b."variantId" WHERE v.sku = 'RELEASE-SMOKE') = '5:0:0', false)
FROM "Order" o WHERE o.id = '$1'
SQL
}

expiry_state() {
  sql "SELECT o.status || '/' || o.\"paymentStatus\" || ' hold=' || coalesce(r.status::text, 'missing')
    || ' balance=' || b.\"onHand\" || ':' || b.reserved FROM \"Order\" o
    LEFT JOIN \"StockReservation\" r ON r.\"orderId\" = o.id
    LEFT JOIN \"InventoryBalance\" b ON b.\"variantId\" = r.\"variantId\" AND b.\"locationId\" = r.\"locationId\"
    WHERE o.id = '$1'"
}

orders=()
check_apps() {
  local before deadline order service revision
  revision=$(docker image inspect -f '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$RELEASE_IMAGE")
  echo "$1: $revision ($RELEASE_IMAGE)"
  compose up --wait --wait-timeout 120 api storefront erp
  compose exec -T storefront node probe.mjs smoke
  compose exec -T erp node probe.mjs erp

  # The worker is stopped here, so this fresh overdue hold can only expire through it.
  order=$(sql "$(hold_sql "$1")")
  [[ $order =~ ^[0-9a-f-]{36}$ ]] || fail "$1: synthetic overdue hold was not created"
  [[ $(sql "$(expired_sql "$order")") == f ]] || fail "$1: overdue hold already looked expired"

  # Negative control: an observed read-only reservation scan is not expiry.
  before=$(scans)
  sql "SELECT count(*) FROM \"StockReservation\" WHERE status = 'ACTIVE' AND \"expiresAt\" <= now()" >/dev/null
  deadline=$((SECONDS + 15))
  until [[ $(scans) -gt $before ]]; do
    ((SECONDS < deadline)) || fail "$1: read-only negative-control scan was not observed"
    sleep 1
  done
  [[ $(sql "$(expired_sql "$order")") == f ]] ||
    fail "$1: a read-only reservation scan was accepted as expiry"
  echo "$1: negative control held ($(expiry_state "$order") after a read-only scan)"

  compose up --wait --wait-timeout 30 worker
  deadline=$((SECONDS + 60))
  until [[ $(sql "$(expired_sql "$order")") == t ]]; do
    if ((SECONDS >= deadline)); then
      compose logs --no-color --tail 20 worker >&2 || true
      fail "$1: worker did not expire the overdue hold ($(expiry_state "$order"))"
    fi
    sleep 2
  done
  orders+=("$order")
  compose exec -T worker node -e 'if (process.getuid() === 0) process.exit(1)'
  for service in api storefront erp worker; do
    [[ $(docker inspect -f '{{.Image}}' "$(compose ps -q "$service")") == "$RELEASE_IMAGE" ]] ||
      fail "$1: $service is not running the requested image"
  done
  [[ $(compose ps -q db) == "$database" && $(sql "$read_sentinel") == "$sentinel" ]] ||
    fail "$1: database replaced or sentinel lost"
  for order in "${orders[@]}"; do
    [[ $(sql "$(expired_sql "$order")") == t ]] || fail "$1: an earlier expiry was not retained"
  done
  echo "$1: all four roles verified, overdue hold expired by the worker ($(expiry_state "$order")), sentinel retained"
}

compose --profile migration config --quiet
compose up --wait --wait-timeout 60 db
database=$(compose ps -q db)
compose run --rm --no-deps migrate
sentinel=$(sql "INSERT INTO \"Organisation\" (id, code, name) VALUES (gen_random_uuid(), 'SMOKE', 'Release smoke') RETURNING id")
read_sentinel="SELECT id FROM \"Organisation\" WHERE code = 'SMOKE' AND name = 'Release smoke'"
[[ -n $database && -n $sentinel && $(sql "$stock_sql") == 5 ]] ||
  fail "Missing initial database, sentinel or synthetic stock"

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

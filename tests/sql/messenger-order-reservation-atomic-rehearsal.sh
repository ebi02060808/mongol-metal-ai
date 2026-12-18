#!/usr/bin/env bash
set -euo pipefail

: "${PGHOST:=127.0.0.1}"
: "${PGUSER:=postgres}"
: "${PGDATABASE:=postgres}"
: "${PGPASSWORD:=postgres}"
export PGHOST PGUSER PGDATABASE PGPASSWORD

# This database is created by the CI job and contains synthetic fixtures only.
psql -v ON_ERROR_STOP=1 -f tests/sql/messenger-order-reservation-atomic-setup.sql

COMPANY='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
PAGE='11111111-1111-4111-8111-111111111111'
DRAFT_ONE='dddddddd-dddd-4ddd-8ddd-dddddddddd01'
DRAFT_RACE='dddddddd-dddd-4ddd-8ddd-dddddddddd02'
SNAPSHOT_ONE='{"version":1,"item":"window","amount":420000}'
SNAPSHOT_RACE='{"version":1,"item":"door","amount":840000}'
CHANGED_SNAPSHOT='{"version":2,"item":"door","amount":999999}'

first="$(psql -v ON_ERROR_STOP=1 -Atqc "SET ROLE reservation_test_server; SELECT reservation_test.reserve_order('$COMPANY','$PAGE','$DRAFT_ONE','$SNAPSHOT_ONE'::jsonb);")"
retry="$(psql -v ON_ERROR_STOP=1 -Atqc "SET ROLE reservation_test_server; SELECT reservation_test.reserve_order('$COMPANY','$PAGE','$DRAFT_ONE','$SNAPSHOT_ONE'::jsonb);")"
[[ "$first" == *'"status": "created"'* ]]
[[ "$retry" == *'"status": "existing"'* ]]

# Two independent PostgreSQL sessions race on the same immutable draft tuple.
tmpdir="$(mktemp -d)"
trap 'rm -rf "$tmpdir"' EXIT
psql -v ON_ERROR_STOP=1 -Atqc "SET ROLE reservation_test_server; SELECT reservation_test.reserve_order('$COMPANY','$PAGE','$DRAFT_RACE','$SNAPSHOT_RACE'::jsonb);" >"$tmpdir/a.out" &
pid_a=$!
psql -v ON_ERROR_STOP=1 -Atqc "SET ROLE reservation_test_server; SELECT reservation_test.reserve_order('$COMPANY','$PAGE','$DRAFT_RACE','$SNAPSHOT_RACE'::jsonb);" >"$tmpdir/b.out" &
pid_b=$!
wait "$pid_a"
wait "$pid_b"
cat "$tmpdir/a.out" "$tmpdir/b.out"
grep -q '"status": "created"' "$tmpdir/a.out" "$tmpdir/b.out"
grep -q '"status": "existing"' "$tmpdir/a.out" "$tmpdir/b.out"

# Changed commercial terms must conflict; no new order may be created.
if psql -v ON_ERROR_STOP=1 -Atqc "SET ROLE reservation_test_server; SELECT reservation_test.reserve_order('$COMPANY','$PAGE','$DRAFT_RACE','{"version":2,"item":"door","amount":999999}'::jsonb);" >"$tmpdir/conflict.out" 2>&1; then
  echo "ERROR: changed snapshot was accepted" >&2
  exit 1
fi
grep -q 'snapshot_mismatch' "$tmpdir/conflict.out"

# Cross-tenant Page forgery and revoked Page must fail closed.
if psql -v ON_ERROR_STOP=1 -Atqc "SET ROLE reservation_test_server; SELECT reservation_test.reserve_order('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','$PAGE','$DRAFT_ONE','$SNAPSHOT_ONE'::jsonb);" >"$tmpdir/tenant.out" 2>&1; then
  echo "ERROR: cross-tenant forged Page was accepted" >&2
  exit 1
fi
grep -q 'page_not_active' "$tmpdir/tenant.out"
if psql -v ON_ERROR_STOP=1 -Atqc "SET ROLE reservation_test_server; SELECT reservation_test.reserve_order('$COMPANY','33333333-3333-4333-8333-333333333333','$DRAFT_ONE','$SNAPSHOT_ONE'::jsonb);" >"$tmpdir/revoked.out" 2>&1; then
  echo "ERROR: revoked Page was accepted" >&2
  exit 1
fi
grep -q 'page_not_active' "$tmpdir/revoked.out"

# A test-only failure after reservation/order/outbox writes must roll back the full transaction.
if psql -v ON_ERROR_STOP=1 -Atqc "SET ROLE reservation_test_server; SELECT reservation_test.reserve_order('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','22222222-2222-4222-8222-222222222222','dddddddd-dddd-4ddd-8ddd-dddddddddd03','{\"version\":1,\"item\":\"sample\",\"amount\":1000}'::jsonb,true);" >"$tmpdir/fault.out" 2>&1; then
  echo "ERROR: injected transaction failure did not abort" >&2
  exit 1
fi
grep -q 'injected_failure_after_outbox' "$tmpdir/fault.out"

# Browser roles cannot execute the RPC or read reservation/outbox tables.
psql -v ON_ERROR_STOP=1 <<'SQL'
DO $$
BEGIN
  IF has_function_privilege('anon','reservation_test.reserve_order(uuid,uuid,uuid,jsonb,boolean)','EXECUTE')
     OR has_function_privilege('authenticated','reservation_test.reserve_order(uuid,uuid,uuid,jsonb,boolean)','EXECUTE') THEN
    RAISE EXCEPTION 'browser role can execute reservation RPC';
  END IF;
  IF has_table_privilege('anon','reservation_test.reservations','SELECT')
     OR has_table_privilege('authenticated','reservation_test.reservations','SELECT')
     OR has_table_privilege('anon','reservation_test.outbox','SELECT')
     OR has_table_privilege('authenticated','reservation_test.outbox','SELECT') THEN
    RAISE EXCEPTION 'browser role can read reservation/outbox';
  END IF;
END $$;
DO $$
DECLARE n_orders integer; n_reservations integer; n_outbox integer; n_links integer;
BEGIN
  SELECT count(*) INTO n_orders FROM reservation_test.orders;
  SELECT count(*) INTO n_reservations FROM reservation_test.reservations;
  SELECT count(*) INTO n_outbox FROM reservation_test.outbox;
  SELECT count(*) INTO n_links FROM reservation_test.reservations WHERE order_id IS NOT NULL;
  IF n_orders <> 2 OR n_reservations <> 2 OR n_outbox <> 4 OR n_links <> 2 THEN
    RAISE EXCEPTION 'atomic/idempotency invariant failed: orders %, reservations %, outbox %, links %',
      n_orders,n_reservations,n_outbox,n_links;
  END IF;
  IF EXISTS (SELECT 1 FROM reservation_test.drafts WHERE id IN
      ('dddddddd-dddd-4ddd-8ddd-dddddddddd01','dddddddd-dddd-4ddd-8ddd-dddddddddd02')
      AND state <> 'confirmed') THEN
    RAISE EXCEPTION 'draft state did not transition to confirmed';
  END IF;
END $$;
SQL

echo "PASS: Messenger reservation sequential retry, two-session race, immutable snapshot, tenant/Page rejection and browser grants"

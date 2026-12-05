#!/usr/bin/env bash
set -euo pipefail
PSQL=(psql -h 127.0.0.1 -U "\${PGUSER:-postgres}" -d qpay_reservation_concurrency_rehearsal -v ON_ERROR_STOP=1 -X)
"\${PSQL[@]}" -f tests/sql/qpay-reservation-concurrency-setup.sql

worker_sql="$(mktemp)"
trap 'rm -f "$worker_sql"' EXIT
cat > "$worker_sql" <<'SQL'
select public.create_qpay_invoice_intent_reserved(
 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',777,
 :'request_id'::uuid, :'fingerprint', :'sender_invoice_no',200000
) as result;
SQL

"\${PSQL[@]}" -v request_id=11111111-1111-4111-8111-111111111111 -v fingerprint=fingerprint-a -v sender_invoice_no=MM-777-A -f "$worker_sql" > /tmp/qpay-reservation-worker-a.log &
pid_a=$!
"\${PSQL[@]}" -v request_id=22222222-2222-4222-8222-222222222222 -v fingerprint=fingerprint-b -v sender_invoice_no=MM-777-B -f "$worker_sql" > /tmp/qpay-reservation-worker-b.log &
pid_b=$!
wait "$pid_a"
wait "$pid_b"

"\${PSQL[@]}" <<'SQL'
do $qpay_check$
declare
  created_count integer;
  active_count integer;
  rejected_count integer;
  active_amount bigint;
begin
  select count(*) into created_count from public.qpay_invoice_intents where status='creating';
  select count(*) into active_count from public.qpay_invoice_intents where status in ('creating','pending','review_required');
  select coalesce(sum(amount_mnt),0) into active_amount from public.qpay_invoice_intents where status in ('creating','pending','review_required');
  select count(*) into rejected_count from (
    select pg_read_file('/tmp/qpay-reservation-worker-a.log') as content
    union all
    select pg_read_file('/tmp/qpay-reservation-worker-b.log')
  ) logs where content like '%insufficient_available_balance%';
  if created_count <> 1 or active_count <> 1 or active_amount <> 200000 or rejected_count <> 1 then
    raise exception 'Concurrent reservation invariant failed: created %, active %, amount %, rejected %',
      created_count, active_count, active_amount, rejected_count;
  end if;
end
$qpay_check$;
SQL
echo "QPay multi-process outstanding-balance reservation rehearsal passed."

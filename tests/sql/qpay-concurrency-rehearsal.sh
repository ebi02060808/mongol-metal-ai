#!/usr/bin/env bash
set -euo pipefail

PSQL=(psql -h 127.0.0.1 -U "${PGUSER:-postgres}" -d "${PGDATABASE:-privilege_rehearsal}" -v ON_ERROR_STOP=1)

"${PSQL[@]}" <<'SQL'
drop schema if exists qpay_concurrency_rehearsal cascade;
create schema qpay_concurrency_rehearsal;
create table qpay_concurrency_rehearsal.invoice (
  id integer primary key,
  status text not null check (status in ('pending','paid'))
);
create table qpay_concurrency_rehearsal.callback_receipt (
  event_key text primary key,
  received_at timestamptz not null default now()
);
create table qpay_concurrency_rehearsal.finance_entry (
  event_key text primary key,
  invoice_id integer not null references qpay_concurrency_rehearsal.invoice(id),
  amount_mnt bigint not null check (amount_mnt > 0)
);
insert into qpay_concurrency_rehearsal.invoice(id,status) values (1,'pending');
SQL

worker_sql="$(mktemp)"
trap 'rm -f "$worker_sql"; "${PSQL[@]}" -c "drop schema if exists qpay_concurrency_rehearsal cascade" >/dev/null' EXIT

cat > "$worker_sql" <<'SQL'
begin;
insert into qpay_concurrency_rehearsal.callback_receipt(event_key)
values ('same-qpay-event')
on conflict (event_key) do nothing;

-- Keep the first transaction open long enough for the second independent
-- psql connection to contend on the same unique key.
select pg_sleep(1);

with claimed as (
  update qpay_concurrency_rehearsal.invoice
  set status = 'paid'
  where id = 1 and status = 'pending'
  returning id
)
insert into qpay_concurrency_rehearsal.finance_entry(event_key,invoice_id,amount_mnt)
select 'same-qpay-event', id, 250000 from claimed
on conflict (event_key) do nothing;
commit;
SQL

"${PSQL[@]}" -f "$worker_sql" > /tmp/qpay-concurrency-worker-a.log &
pid_a=$!
"${PSQL[@]}" -f "$worker_sql" > /tmp/qpay-concurrency-worker-b.log &
pid_b=$!
wait "$pid_a"
wait "$pid_b"

"${PSQL[@]}" <<'SQL'
do $$
begin
  if (select count(*) from qpay_concurrency_rehearsal.callback_receipt) <> 1 then
    raise exception 'concurrent duplicate callbacks created more than one receipt';
  end if;
  if (select count(*) from qpay_concurrency_rehearsal.finance_entry) <> 1 then
    raise exception 'concurrent verification created more than one finance entry';
  end if;
  if (select status from qpay_concurrency_rehearsal.invoice where id=1) <> 'paid' then
    raise exception 'invoice did not reach paid state exactly once';
  end if;
  if (select sum(amount_mnt) from qpay_concurrency_rehearsal.finance_entry) <> 250000 then
    raise exception 'concurrent duplicate changed the financial amount';
  end if;
end $$;
SQL

echo "QPay concurrent duplicate callback/payment verification rehearsal passed."

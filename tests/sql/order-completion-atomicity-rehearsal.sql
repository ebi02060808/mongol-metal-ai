-- Synthetic order-completion atomicity rehearsal.
-- Temporary tables only; transaction is rolled back. No production schema/data is touched.
begin;

create temporary table completion_orders_rehearsal (
  id bigint primary key,
  owner_user_id uuid not null,
  status text not null,
  production_status text not null,
  installation_status text not null,
  price numeric(14,2) not null,
  unpaid_balance numeric(14,2) not null
) on commit drop;

create temporary table completion_finance_rehearsal (
  id bigint generated always as identity primary key,
  owner_user_id uuid not null,
  order_id bigint not null,
  entry_type text not null,
  amount numeric(14,2) not null,
  category text not null,
  entry_date date not null,
  payment_method text not null
) on commit drop;

create temporary table completion_history_rehearsal (
  id bigint generated always as identity primary key,
  owner_user_id uuid not null,
  order_id bigint not null,
  actor_user_id uuid not null,
  event_type text not null,
  new_values jsonb not null
) on commit drop;

insert into pg_temp.completion_orders_rehearsal
  (id, owner_user_id, status, production_status, installation_status, price, unpaid_balance)
values
  (101, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Баталгаажсан',
   'Дууссан', 'Дууссан', 500000.00, 500000.00),
  (102, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Баталгаажсан',
   'Дууссан', 'Дууссан', 300000.00, 300000.00);

insert into pg_temp.completion_finance_rehearsal
  (owner_user_id, order_id, entry_type, amount, category, entry_date, payment_method)
values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 101, 'income', 300000.00,
   'Урьдчилгаа орлого', date '2026-12-01', 'Банк'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 102, 'income', 100000.00,
   'Урьдчилгаа орлого', date '2026-12-01', 'Банк'),
  -- Synthetic orphan row: order 102 is not completed but already has remaining income.
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 102, 'income', 100000.00,
   'Үлдэгдэл орлого', date '2026-12-02', 'Банк');

create or replace function pg_temp.complete_order_rehearsal(
  p_order_id bigint,
  p_owner uuid,
  p_actor uuid,
  p_received numeric,
  p_unpaid numeric,
  p_entry_date date,
  p_method text,
  p_fail_after_finance boolean default false,
  p_fail_after_order boolean default false
) returns text
language plpgsql
as $$
declare
  v_order pg_temp.completion_orders_rehearsal%rowtype;
  v_prior_income numeric(14,2);
  v_expected numeric(14,2);
begin
  select * into v_order
    from pg_temp.completion_orders_rehearsal
   where id = p_order_id and owner_user_id = p_owner
   for update;

  if not found then raise exception 'order_not_found_or_wrong_owner'; end if;
  if v_order.status = 'Дууссан' then raise exception 'already_completed'; end if;
  if v_order.production_status <> 'Дууссан'
     or v_order.installation_status <> 'Дууссан' then
    raise exception 'work_stages_incomplete';
  end if;
  if p_received < 0 or p_unpaid < 0 or p_received > 100000000000
     or p_unpaid > 100000000000 then
    raise exception 'invalid_amount';
  end if;
  if p_method not in ('Бэлэн', 'Банк', 'Карт', 'Бусад') then
    raise exception 'invalid_payment_method';
  end if;

  select coalesce(sum(amount), 0) into v_prior_income
    from pg_temp.completion_finance_rehearsal
   where owner_user_id = p_owner and order_id = p_order_id and entry_type = 'income';

  if v_prior_income > v_order.price then raise exception 'prior_income_exceeds_order_price'; end if;
  v_expected := greatest(v_order.price - v_prior_income, 0);
  if abs((p_received + p_unpaid) - v_expected) > 0.01 then
    raise exception 'outstanding_amount_mismatch';
  end if;

  if exists (
    select 1 from pg_temp.completion_finance_rehearsal
     where owner_user_id = p_owner and order_id = p_order_id
       and entry_type = 'income' and category = 'Үлдэгдэл орлого'
  ) then
    raise exception 'orphan_or_duplicate_remaining_income_requires_review';
  end if;

  if p_received > 0 then
    insert into pg_temp.completion_finance_rehearsal
      (owner_user_id, order_id, entry_type, amount, category, entry_date, payment_method)
    values
      (p_owner, p_order_id, 'income', p_received, 'Үлдэгдэл орлого',
       p_entry_date, p_method);
  end if;

  if p_fail_after_finance then raise exception 'injected_failure_after_finance'; end if;

  update pg_temp.completion_orders_rehearsal
     set status = 'Дууссан', unpaid_balance = p_unpaid
   where id = p_order_id and owner_user_id = p_owner;

  if p_fail_after_order then raise exception 'injected_failure_after_order'; end if;

  if p_received > 0 then
    insert into pg_temp.completion_history_rehearsal
      (owner_user_id, order_id, actor_user_id, event_type, new_values)
    values
      (p_owner, p_order_id, p_actor, 'payment_received',
       jsonb_build_object(
         'amount', p_received,
         'category', 'Үлдэгдэл орлого',
         'entry_date', p_entry_date,
         'payment_method', p_method
       ));
  end if;

  return 'completed';
end;
$$;

do $$
declare
  v_owner uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  v_actor uuid := '11111111-1111-4111-8111-111111111111';
  v_finance_count integer;
  v_history_count integer;
begin
  -- Inject failure after finance insert. The enclosing exception subtransaction
  -- must roll back all writes made by the function call.
  begin
    perform pg_temp.complete_order_rehearsal(
      101, v_owner, v_actor, 100000.00, 100000.00,
      date '2026-12-18', 'Банк', true, false
    );
    raise exception 'expected injected failure was not raised';
  exception when others then
    if sqlerrm not like 'injected_failure_after_finance%' then raise; end if;
  end;

  if exists (select 1 from pg_temp.completion_finance_rehearsal
              where order_id=101 and category='Үлдэгдэл орлого')
     or (select status from pg_temp.completion_orders_rehearsal where id=101) = 'Дууссан'
     or exists (select 1 from pg_temp.completion_history_rehearsal where order_id=101) then
    raise exception 'rollback after finance failure left partial state';
  end if;

  -- Inject failure after order update; finance and order update must both roll back.
  begin
    perform pg_temp.complete_order_rehearsal(
      101, v_owner, v_actor, 100000.00, 100000.00,
      date '2026-12-18', 'Банк', false, true
    );
    raise exception 'expected injected failure was not raised';
  exception when others then
    if sqlerrm not like 'injected_failure_after_order%' then raise; end if;
  end;

  if exists (select 1 from pg_temp.completion_finance_rehearsal
              where order_id=101 and category='Үлдэгдэл орлого')
     or (select status from pg_temp.completion_orders_rehearsal where id=101) = 'Дууссан'
     or exists (select 1 from pg_temp.completion_history_rehearsal where order_id=101) then
    raise exception 'rollback after order failure left partial state';
  end if;

  -- Successful completion: one remaining-income row, completed order and one payment event.
  if pg_temp.complete_order_rehearsal(
       101, v_owner, v_actor, 100000.00, 100000.00,
       date '2026-12-18', 'Банк', false, false
     ) <> 'completed' then
    raise exception 'successful completion returned unexpected result';
  end if;

  if (select status from pg_temp.completion_orders_rehearsal where id=101) <> 'Дууссан'
     or (select unpaid_balance from pg_temp.completion_orders_rehearsal where id=101) <> 100000.00
     or (select count(*) from pg_temp.completion_finance_rehearsal
          where order_id=101 and category='Үлдэгдэл орлого') <> 1
     or (select count(*) from pg_temp.completion_history_rehearsal where order_id=101) <> 1 then
    raise exception 'successful completion did not persist all expected state';
  end if;

  -- An existing orphan/duplicate remaining-income row fails closed.
  begin
    perform pg_temp.complete_order_rehearsal(
      102, v_owner, v_actor, 100000.00, 100000.00,
      date '2026-12-18', 'Банк', false, false
    );
    raise exception 'expected outstanding mismatch or conflict was not raised';
  exception when others then
    if sqlerrm not like 'outstanding_amount_mismatch%'
       and sqlerrm not like 'orphan_or_duplicate_remaining_income_requires_review%' then
      raise;
    end if;
  end;

  select count(*) into v_finance_count from pg_temp.completion_finance_rehearsal where order_id=101;
  select count(*) into v_history_count from pg_temp.completion_history_rehearsal where order_id=101;
  if v_finance_count <> 2 or v_history_count <> 1 then
    raise exception 'unexpected finance/history counts after completion';
  end if;
end;
$$;

rollback;

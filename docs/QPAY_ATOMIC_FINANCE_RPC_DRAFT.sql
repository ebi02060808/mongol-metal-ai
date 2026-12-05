-- DESIGN DRAFT ONLY. DO NOT RUN AGAINST PRODUCTION.
-- Mongol Metal QPay atomic finance boundary.
-- Requires a reviewed migration and explicit approval before any database execution.
--
-- Caller contract:
-- * Only the trusted server-side QPay verifier may call this RPC.
-- * The server must derive p_actor_user_id from a verified Supabase Auth session.
-- * The server must call QPay payment-check and pass only the verified fields.
-- * This function re-checks current company membership, role, payment permission,
--   order ownership/assignment, invoice identity, amount, currency and idempotency.
-- * service_role is the only database role granted EXECUTE. Never expose its key.
--
-- Important: SECURITY INVOKER + service_role means table access is evaluated as
-- service_role. The explicit admin_users / orders checks below are therefore
-- mandatory. A service_role caller can supply actor UUIDs; the trusted server
-- route is responsible for binding that UUID to the authenticated session.

create or replace function public.record_qpay_verified_payment(
  p_invoice_intent_id uuid,
  p_actor_user_id uuid,
  p_verified_invoice_id text,
  p_verified_payment_id text,
  p_verified_amount_mnt bigint,
  p_currency text,
  p_verified_payment_date date
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_intent public.qpay_invoice_intents%rowtype;
  v_order public.orders%rowtype;
  v_member public.admin_users%rowtype;
  v_prior_income numeric := 0;
  v_remaining numeric := 0;
  v_balance_before numeric := 0;
  v_total_received numeric := 0;
  v_qpay_prior numeric := 0;
  v_qpay_category text;
  v_qpay_entry_id bigint;
  v_qpay_entry_count integer := 0;
  v_new_result jsonb;
  v_existing_payment_intent uuid;
begin
  if p_invoice_intent_id is null
     or p_actor_user_id is null
     or nullif(btrim(p_verified_invoice_id), '') is null
     or nullif(btrim(p_verified_payment_id), '') is null
     or p_verified_amount_mnt is null
     or p_verified_amount_mnt <= 0
     or p_verified_amount_mnt > 100000000000
     or p_currency is distinct from 'MNT'
     or p_verified_payment_date is null then
    raise exception 'QPay баталгаажсан төлбөрийн мэдээлэл буруу байна.';
  end if;

  -- Serialize retries for one invoice intent before inspecting its state.
  select *
    into v_intent
    from public.qpay_invoice_intents
   where id = p_invoice_intent_id
   for update;

  if not found then
    raise exception 'QPay нэхэмжлэхийн бүртгэл олдсонгүй.';
  end if;

  if v_intent.actor_user_id is distinct from p_actor_user_id then
    raise exception 'Төлбөр баталгаажуулсан ажилтан нэхэмжлэх үүсгэсэн ажилтантай таарахгүй байна.';
  end if;

  -- Exact replay returns the original persisted result. A changed provider
  -- payment ID or amount is never treated as a successful replay.
  if v_intent.status = 'paid' then
    if v_intent.verified_payment_id = p_verified_payment_id
       and v_intent.paid_amount_mnt = p_verified_amount_mnt
       and v_intent.qpay_invoice_id = p_verified_invoice_id
       and v_intent.verified_payment_date = p_verified_payment_date then
      return coalesce(v_intent.payment_result, jsonb_build_object(
        'success', true, 'replayed', true,
        'invoice_intent_id', v_intent.id,
        'provider_payment_id', v_intent.verified_payment_id
      )) || jsonb_build_object('replayed', true);
    end if;
    raise exception 'Өмнө баталгаажсан нэхэмжлэхийн мэдээлэл өөр байна.';
  end if;

  if v_intent.status <> 'pending' then
    raise exception 'Зөвхөн хүлээгдэж буй QPay нэхэмжлэхийг баталгаажуулна.';
  end if;

  if v_intent.qpay_invoice_id is distinct from p_verified_invoice_id
     or v_intent.amount_mnt is distinct from p_verified_amount_mnt
     or v_intent.currency is distinct from p_currency then
    update public.qpay_invoice_intents
       set status = 'review_required',
           review_reason_code = 'verified_payment_mismatch',
           updated_at = now()
     where id = v_intent.id;
    return jsonb_build_object(
      'success', false,
      'status', 'review_required',
      'reason_code', 'verified_payment_mismatch'
    );
  end if;

  -- Current authorization is re-checked at payment time. An admin must belong
  -- to this owner; an employee must still be assigned and permitted to receive
  -- payments. The trusted server binds this actor to its authenticated session.
  select *
    into v_member
    from public.admin_users
   where user_id = p_actor_user_id
     and owner_user_id = v_intent.owner_user_id;

  if not found then
    raise exception 'Энэ компанийн ажилтан/админы эрх олдсонгүй.';
  end if;

  if v_member.role = 'employee' then
    if v_member.can_receive_payments is distinct from true then
      raise exception 'Төлбөр хүлээн авах эрх олгогдоогүй байна.';
    end if;
  elsif v_member.role <> 'admin' then
    raise exception 'Төлбөр бүртгэх эрхгүй хэрэглэгч байна.';
  end if;

  -- Lock the order after the intent. All QPay payments for the same order
  -- serialize here, preventing two different installments from overspending.
  select *
    into v_order
    from public.orders
   where id = v_intent.order_id
     and user_id = v_intent.owner_user_id
   for update;

  if not found then
    raise exception 'Захиалга олдсонгүй эсвэл компанийн эзэмшил таарахгүй байна.';
  end if;

  if v_member.role = 'employee'
     and v_order.assigned_to is distinct from p_actor_user_id then
    raise exception 'Зөвхөн өөрт хариуцсан захиалгын QPay төлбөр бүртгэх боломжтой.';
  end if;

  -- A provider payment ID may be applied to one invoice intent only.
  select id
    into v_existing_payment_intent
    from public.qpay_invoice_intents
   where verified_payment_id = p_verified_payment_id
     and id <> v_intent.id
   limit 1;

  if found then
    raise exception 'QPay provider төлбөрийн дугаар өөр нэхэмжлэхэд бүртгэгдсэн байна.';
  end if;

  select coalesce(sum(fe.amount), 0)
    into v_prior_income
    from public.finance_entries as fe
   where fe.user_id = v_order.user_id
     and fe.order_id = v_order.id
     and fe.entry_type = 'income';

  if coalesce(v_order.status, '') = 'Дууссан' then
    v_remaining := greatest(0, coalesce(v_order.unpaid_balance, 0));
  else
    if v_order.price is null or v_order.price <= 0 then
      raise exception 'Захиалгын нийт үнэ тодорхойгүй байна.';
    end if;

    v_remaining := greatest(0, v_order.price - v_prior_income);
  end if;

  if v_remaining <= 0 or p_verified_amount_mnt::numeric > v_remaining then
    update public.qpay_invoice_intents
       set status = 'review_required',
           review_reason_code = 'verified_amount_exceeds_balance',
           updated_at = now()
     where id = v_intent.id;
    return jsonb_build_object(
      'success', false,
      'status', 'review_required',
      'reason_code', 'verified_amount_exceeds_balance',
      'current_balance', v_remaining
    );
  end if;

  v_balance_before := v_remaining;

  -- Find the single QPay aggregate row. QPay-prefixed categories are required
  -- by the existing live unique index (user_id, order_id, category); manual
  -- finance rows and the existing manual payment RPC remain untouched.
  select count(*), min(fe.id), coalesce(sum(fe.amount), 0)
    into v_qpay_entry_count, v_qpay_entry_id, v_qpay_prior
    from public.finance_entries as fe
   where fe.user_id = v_order.user_id
     and fe.order_id = v_order.id
     and fe.entry_type = 'income'
     and fe.payment_method = 'QPay'
     and fe.category in (
       'QPay урьдчилгаа орлого',
       'QPay бүтэн төлбөрийн орлого',
       'QPay үлдэгдэл орлого',
       'QPay үлдэгдэл төлбөрийн орлого'
     );

  if v_qpay_entry_count > 1 then
    raise exception 'Нэг захиалгад QPay санхүүгийн олонтсон үндсэн мөр байна. Админ шалгана уу.';
  end if;

  v_total_received := v_prior_income + p_verified_amount_mnt::numeric;

  if coalesce(v_order.status, '') = 'Дууссан' then
    v_qpay_category := case
      when p_verified_amount_mnt::numeric = v_remaining
        then 'QPay үлдэгдэл төлбөрийн орлого'
      else 'QPay үлдэгдэл орлого'
    end;
  else
    v_qpay_category := case
      when v_total_received >= v_order.price
        then 'QPay бүтэн төлбөрийн орлого'
      else 'QPay урьдчилгаа орлого'
    end;
  end if;

  if v_qpay_entry_count = 1 then
    update public.finance_entries
       set amount = amount + p_verified_amount_mnt::numeric,
           category = v_qpay_category,
           payment_method = 'QPay',
           description = left(
             coalesce(description, '') ||
             case when coalesce(description, '') = '' then '' else '; ' end ||
             'QPay баталгаажсан төлбөр',
             1000
           ),
           entry_date = p_verified_payment_date,
           created_by = p_actor_user_id
     where id = v_qpay_entry_id;
  else
    insert into public.finance_entries (
      user_id, created_by, order_id, entry_type, amount,
      category, description, entry_date, payment_method
    ) values (
      v_order.user_id, p_actor_user_id, v_order.id, 'income',
      p_verified_amount_mnt::numeric, v_qpay_category,
      'QPay баталгаажсан төлбөр',
      p_verified_payment_date, 'QPay'
    )
    returning id into v_qpay_entry_id;
  end if;

  if coalesce(v_order.status, '') = 'Дууссан' then
    v_remaining := v_remaining - p_verified_amount_mnt::numeric;
    update public.orders
       set unpaid_balance = v_remaining
     where id = v_order.id
       and user_id = v_order.user_id;
  else
    v_remaining := greatest(0, v_order.price - v_total_received);
    update public.orders
       set unpaid_balance = v_remaining
     where id = v_order.id
       and user_id = v_order.user_id;
  end if;

  insert into public.order_history (
    order_id, user_id, actor_user_id, event_type, old_values, new_values
  ) values (
    v_order.id, v_order.user_id, p_actor_user_id, 'payment_received',
    jsonb_build_object('unpaid_balance_before', v_balance_before),
    jsonb_build_object(
      'amount', p_verified_amount_mnt,
      'category', v_qpay_category,
      'payment_method', 'QPay',
      'provider_payment_id', p_verified_payment_id,
      'verified_payment_date', p_verified_payment_date,
      'total_received_including_manual', v_total_received,
      'unpaid_balance', v_remaining
    )
  );

  v_new_result := jsonb_build_object(
    'success', true,
    'status', 'paid',
    'replayed', false,
    'invoice_intent_id', v_intent.id,
    'order_id', v_order.id,
    'amount', p_verified_amount_mnt,
    'currency', 'MNT',
    'payment_method', 'QPay',
    'provider_payment_id', p_verified_payment_id,
    'verified_payment_date', p_verified_payment_date,
    'finance_entry_id', v_qpay_entry_id,
    'category', v_qpay_category,
    'unpaid_balance', v_remaining,
    'total_received_including_manual', v_total_received
  );

  update public.qpay_invoice_intents
     set status = 'paid',
         verified_payment_id = p_verified_payment_id,
         paid_amount_mnt = p_verified_amount_mnt,
         verified_payment_date = p_verified_payment_date,
         payment_result = v_new_result,
         review_reason_code = null,
         updated_at = now()
   where id = v_intent.id;

  return v_new_result;
end;
$function$;

-- Function execution is restricted to the trusted server-side service role.
-- The signature is intentionally explicit to avoid accidentally granting an
-- overloaded function.
revoke all on function public.record_qpay_verified_payment(
  uuid, uuid, text, text, bigint, text, date
) from public, anon, authenticated;

grant execute on function public.record_qpay_verified_payment(
  uuid, uuid, text, text, bigint, text, date
) to service_role;

-- Review checklist before migration:
-- 1. Confirm the qpay_invoice_intents table and constraints are migrated first.
-- 2. Confirm finance_entries unique index and all four dashboard KPI mappings.
-- 3. Confirm the server route binds actor UUID to the verified Auth session.
-- 4. Add SQL rehearsal cases for admin, assigned employee, unassigned employee,
--    exact replay, altered replay, duplicate provider payment ID, concurrent
--    distinct invoices, active-order payment, completed-order partial/final.
-- 5. Confirm category transition cannot collide with an existing QPay category.
-- 6. Review function owner, ACL, RLS and service_role invocation model.
-- 7. Do not run this draft on production without explicit approval.

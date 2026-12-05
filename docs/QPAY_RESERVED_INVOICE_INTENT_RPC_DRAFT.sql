-- DESIGN DRAFT ONLY. DO NOT RUN AGAINST PRODUCTION.
-- Atomically reserve order balance while creating a QPay invoice intent.
-- The order row is the serialization lock shared by every invoice request for
-- that order. Active reservations include uncertain review_required intents.
-- Expired/cancelled/failed/paid intents release their reservation only after
-- their state transition has been safely reconciled.

create or replace function public.create_qpay_invoice_intent_reserved(
  p_owner_user_id uuid,
  p_actor_user_id uuid,
  p_order_id bigint,
  p_request_id uuid,
  p_payload_fingerprint text,
  p_sender_invoice_no text,
  p_amount_mnt bigint
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_order public.orders%rowtype;
  v_member public.admin_users%rowtype;
  v_existing public.qpay_invoice_intents%rowtype;
  v_prior_income numeric := 0;
  v_remaining numeric := 0;
  v_reserved numeric := 0;
  v_available numeric := 0;
  v_created public.qpay_invoice_intents%rowtype;
begin
  if p_owner_user_id is null or p_actor_user_id is null
     or p_order_id is null or p_request_id is null
     or nullif(btrim(p_payload_fingerprint), '') is null
     or nullif(btrim(p_sender_invoice_no), '') is null
     or p_amount_mnt is null or p_amount_mnt <= 0
     or p_amount_mnt > 100000000000 then
    raise exception 'QPay нэхэмжлэлийн хүсэлтийн мэдээлэл буруу байна.';
  end if;

  select *
    into v_member
    from public.admin_users
   where user_id = p_actor_user_id
     and owner_user_id = p_owner_user_id;

  if not found or v_member.role not in ('admin', 'employee') then
    raise exception 'QPay төлбөрийн эрх олдсонгүй.';
  end if;
  if v_member.role = 'employee'
     and v_member.can_receive_payments is distinct from true then
    raise exception 'QPay төлбөр хүлээн авах эрх олгогдоогүй байна.';
  end if;

  -- Lock first: all requests for this order serialize before calculating the
  -- remaining balance or summing reservations.
  select *
    into v_order
    from public.orders
   where id = p_order_id
     and user_id = p_owner_user_id
   for update;

  if not found then
    raise exception 'Захиалга олдсонгүй.';
  end if;
  if coalesce(v_order.status, '') not in ('Баталгаажсан', 'Дууссан') then
    raise exception 'QPay төлбөрийг зөвхөн баталгаажсан захиалгад авна.';
  end if;
  if v_member.role = 'employee'
     and v_order.assigned_to is distinct from p_actor_user_id then
    raise exception 'Зөвхөн өөрт хариуцсан захиалгад QPay нэхэмжлэл үүсгэнэ.';
  end if;

  -- A replay is checked before reservation totals so it never reserves twice.
  -- Do not lock the intent here: the payment-verification RPC locks intent then
  -- order. This read-only lookup avoids an order->intent lock inversion/deadlock.
  select *
    into v_existing
    from public.qpay_invoice_intents
   where owner_user_id = p_owner_user_id
     and actor_user_id = p_actor_user_id
     and request_id = p_request_id;

  if found then
    if v_existing.order_id is distinct from p_order_id
       or v_existing.amount_mnt is distinct from p_amount_mnt
       or v_existing.payload_fingerprint is distinct from p_payload_fingerprint then
      return jsonb_build_object('ok', false, 'reason', 'idempotency_conflict');
    end if;
    return jsonb_build_object(
      'ok', true, 'created', false,
      'intent', to_jsonb(v_existing)
    );
  end if;

  if coalesce(v_order.status, '') = 'Дууссан' then
    v_remaining := greatest(0, coalesce(v_order.unpaid_balance, 0));
  else
    if v_order.price is null or v_order.price <= 0 then
      raise exception 'Захиалгын нийт үнэ тодорхойгүй байна.';
    end if;
    select coalesce(sum(fe.amount), 0)
      into v_prior_income
      from public.finance_entries as fe
     where fe.user_id = p_owner_user_id
       and fe.order_id = p_order_id
       and fe.entry_type = 'income';
    v_remaining := greatest(0, v_order.price - v_prior_income);
  end if;

  -- review_required is deliberately reserved: provider timeout may mean an
  -- invoice exists. Do not release it until reconciliation confirms the
  -- invoice is absent, expired, or cancelled.
  select coalesce(sum(qi.amount_mnt), 0)
    into v_reserved
    from public.qpay_invoice_intents as qi
   where qi.owner_user_id = p_owner_user_id
     and qi.order_id = p_order_id
     and qi.status in ('creating', 'pending', 'review_required');

  v_available := greatest(0, v_remaining - v_reserved);
  if p_amount_mnt::numeric > v_available then
    return jsonb_build_object(
      'ok', false,
      'reason', 'insufficient_available_balance',
      'remaining_amount_mnt', v_remaining,
      'reserved_amount_mnt', v_reserved,
      'available_amount_mnt', v_available
    );
  end if;

  insert into public.qpay_invoice_intents (
    owner_user_id, order_id, actor_user_id, request_id,
    payload_fingerprint, sender_invoice_no, amount_mnt, currency, status
  ) values (
    p_owner_user_id, p_order_id, p_actor_user_id, p_request_id,
    p_payload_fingerprint, p_sender_invoice_no, p_amount_mnt, 'MNT', 'creating'
  )
  returning * into v_created;

  return jsonb_build_object(
    'ok', true, 'created', true,
    'intent', to_jsonb(v_created),
    'remaining_amount_mnt', v_remaining,
    'reserved_amount_mnt', v_reserved,
    'available_amount_mnt', v_available - p_amount_mnt
  );
end;
$function$;

revoke all on function public.create_qpay_invoice_intent_reserved(
  uuid, uuid, bigint, uuid, text, text, bigint
) from public, anon, authenticated;
grant execute on function public.create_qpay_invoice_intent_reserved(
  uuid, uuid, bigint, uuid, text, text, bigint
) to service_role;

-- Release policy:
-- * paid: release reservation because the amount is now included in finance.
-- * expired/cancelled/failed: release only after provider reconciliation proves
--   no payable invoice remains.
-- * review_required: retain reservation until manual/automated reconciliation.
-- No automatic expiry transition is defined here.

-- Mongol Metal AI: legacy ownership reconciliation (DRY RUN ONLY)
-- Branch: multi-company-foundation
-- Date: 2026-11-30
--
-- PURPOSE
-- Produce aggregate-only diagnostics before mapping legacy Mongol Metal data
-- into the first company. This script is SELECT-only: it does not insert,
-- update, delete, alter, grant, create policies, or expose UUIDs/customer PII.
--
-- SAFETY
-- Run only after review. It may be run read-only against the current database,
-- but results are a point-in-time snapshot and are not approval to backfill.
-- Never infer a company mapping from counts alone.
--
-- IMPORTANT SCHEMA FACTS VERIFIED FROM INFORMATION_SCHEMA
-- orders.id / order_history.order_id / finance_entries.order_id are bigint.
-- orders.user_id / order_history.user_id / finance_entries.user_id are uuid.
-- messenger_order_items.order_id and messenger_sessions.order_id are text.
-- messenger_order_photos.order_id is uuid and has no type-compatible
-- relationship to orders.id (bigint) in the inspected schema; do not join it.
-- messenger_sessions uses sender_id as its primary key; Page ownership is
-- not represented in the inspected columns.

-- 0. Table row counts: baseline only.
select 'admin_users' as table_name, count(*)::bigint as row_count from public.admin_users
union all select 'orders', count(*) from public.orders
union all select 'order_history', count(*) from public.order_history
union all select 'finance_entries', count(*) from public.finance_entries
union all select 'company_settings', count(*) from public.company_settings
union all select 'messenger_sessions', count(*) from public.messenger_sessions
union all select 'messenger_order_items', count(*) from public.messenger_order_items
union all select 'messenger_order_photos', count(*) from public.messenger_order_photos
union all select 'admin_monitor_reads', count(*) from public.admin_monitor_reads
order by table_name;

-- 1. Legacy staff / owner structure. No names, emails or UUIDs returned.
select
  role,
  count(*)::bigint as staff_rows,
  count(distinct owner_user_id)::bigint as distinct_owner_scopes,
  count(*) filter (where user_id = owner_user_id)::bigint as self_owned_rows,
  count(*) filter (where user_id <> owner_user_id)::bigint as delegated_rows,
  count(*) filter (where role not in ('admin', 'employee'))::bigint as unexpected_roles
from public.admin_users
group by role
order by role;

-- 1a. Permission combinations: useful for mapping booleans to capabilities.
-- Each row is a permission pattern, not an individual staff member.
select
  role,
  can_view_all_orders,
  can_create_orders,
  can_edit_orders,
  can_confirm_orders,
  can_update_production_status,
  can_update_installation_status,
  can_update_site_installation_status,
  can_receive_payments,
  can_close_orders,
  count(*)::bigint as staff_count
from public.admin_users
group by
  role, can_view_all_orders, can_create_orders, can_edit_orders,
  can_confirm_orders, can_update_production_status,
  can_update_installation_status, can_update_site_installation_status,
  can_receive_payments, can_close_orders
order by role, staff_count desc;

-- 1b. Staff rows with no matching owner admin row.
select
  count(*) filter (
    where not exists (
      select 1 from public.admin_users owner_row
      where owner_row.user_id = staff.owner_user_id
        and owner_row.user_id = owner_row.owner_user_id
        and owner_row.role = 'admin'
    )
  )::bigint as staff_without_matching_owner_admin
from public.admin_users staff
where staff.role <> 'admin';

-- 2. Orders: ownership completeness and per-owner distribution, anonymized.
select
  count(*)::bigint as total_orders,
  count(*) filter (where user_id is null)::bigint as missing_user_id,
  count(distinct user_id)::bigint as distinct_order_owners
from public.orders;

select
  dense_rank() over (order by count(*) desc) as anonymous_owner_group,
  count(*)::bigint as order_count,
  count(distinct assigned_to)::bigint as assigned_staff_count
from public.orders
group by user_id
order by order_count desc;

-- 3. Order history: parent existence and legacy owner consistency.
select
  count(*)::bigint as total_history_rows,
  count(*) filter (where o.id is null)::bigint as orphan_history_rows,
  count(*) filter (where o.id is not null and h.user_id <> o.user_id)::bigint
    as history_parent_owner_mismatches,
  count(*) filter (where o.id is not null and h.actor_user_id is null)::bigint
    as history_rows_without_actor
from public.order_history h
left join public.orders o on o.id = h.order_id;

-- 4. Finance: orphan links, owner mismatch, and reconciliation totals.
-- Amounts are aggregated only; no descriptions, counterparties or IDs returned.
select
  count(*)::bigint as total_finance_rows,
  count(*) filter (where f.order_id is not null)::bigint as linked_finance_rows,
  count(*) filter (where f.order_id is not null and o.id is null)::bigint
    as finance_rows_with_missing_order,
  count(*) filter (
    where f.order_id is not null and o.id is not null and f.user_id <> o.user_id
  )::bigint as finance_order_owner_mismatches,
  count(*) filter (where f.created_by is null)::bigint as rows_without_creator,
  coalesce(sum(f.amount), 0)::numeric(18,2) as all_finance_amount_total
from public.finance_entries f
left join public.orders o on o.id = f.order_id;

select
  entry_type,
  payment_status,
  count(*)::bigint as row_count,
  coalesce(sum(amount), 0)::numeric(18,2) as amount_total
from public.finance_entries
group by entry_type, payment_status
order by entry_type, payment_status;

-- 5. Company settings: user cardinality without exposing user IDs.
select
  count(*)::bigint as settings_rows,
  count(distinct user_id)::bigint as distinct_settings_users
from public.company_settings;

-- 6. Messenger relationship diagnostics.
-- Text order references are only classified; safely castable values are checked
-- against orders.id. This does not prove Page/company ownership.
select
  count(*)::bigint as item_rows,
  count(*) filter (where order_id is null or btrim(order_id) = '')::bigint
    as items_without_order_reference,
  count(*) filter (
    where length(order_id) between 1 and 18
      and order_id !~ '[^0-9]'
      and not exists (
        select 1 from public.orders o
        where o.id = order_id::bigint
      )
  )::bigint as numeric_item_refs_without_matching_order,
  count(*) filter (
    where order_id is not null and btrim(order_id) <> ''
      and (
        length(order_id) > 18
        or order_id ~ '[^0-9]'
      )
  )::bigint as non_numeric_item_refs_needing_manual_review
from public.messenger_order_items;

select
  count(*)::bigint as session_rows,
  count(*) filter (where order_id is null or btrim(order_id) = '')::bigint
    as sessions_without_order_reference,
  count(*) filter (where order_number is null or btrim(order_number) = '')::bigint
    as sessions_without_order_number,
  count(distinct sender_id)::bigint as distinct_sender_ids
from public.messenger_sessions;

-- Photo table: aggregate only. Its UUID order_id cannot be safely joined to
-- bigint orders.id using the inspected schema.
select
  count(*)::bigint as photo_rows,
  count(distinct sender_id)::bigint as distinct_photo_sender_ids,
  count(*) filter (where btrim(file_path) = '')::bigint as empty_file_paths
from public.messenger_order_photos;

-- 7. Admin monitor rows: check owner relationship only.
select
  count(*)::bigint as monitor_rows,
  count(*) filter (where r.owner_user_id <> a.owner_user_id)::bigint
    as monitor_owner_scope_mismatches,
  count(*) filter (where a.user_id is null)::bigint as missing_admin_user_rows
from public.admin_monitor_reads r
left join public.admin_users a on a.user_id = r.admin_user_id;

-- 8. Storage inventory: counts only, no object names or paths exposed.
select
  b.name as bucket_name,
  b.public as is_public,
  count(o.id)::bigint as object_count,
  count(o.id) filter (where o.name is null or btrim(o.name) = '')::bigint
    as empty_object_name_count
from storage.buckets b
left join storage.objects o on o.bucket_id = b.id
where b.name in ('messenger-photos', 'quote-pdfs')
group by b.name, b.public
order by b.name;

-- 9. Compact readiness summary. Any nonzero mismatch blocks automatic backfill.
with checks as (
  select 'staff_without_owner_admin'::text as check_name,
    count(*)::bigint as issue_count
  from public.admin_users staff
  where staff.role <> 'admin'
    and not exists (
      select 1 from public.admin_users owner_row
      where owner_row.user_id = staff.owner_user_id
        and owner_row.user_id = owner_row.owner_user_id
        and owner_row.role = 'admin'
    )
  union all
  select 'orphan_history_rows', count(*)
  from public.order_history h
  left join public.orders o on o.id = h.order_id
  where o.id is null
  union all
  select 'history_parent_owner_mismatches', count(*)
  from public.order_history h
  join public.orders o on o.id = h.order_id
  where h.user_id <> o.user_id
  union all
  select 'finance_missing_order_rows', count(*)
  from public.finance_entries f
  left join public.orders o on o.id = f.order_id
  where f.order_id is not null and o.id is null
  union all
  select 'finance_order_owner_mismatches', count(*)
  from public.finance_entries f
  join public.orders o on o.id = f.order_id
  where f.user_id <> o.user_id
  union all
  select 'orders_without_user_id', count(*)
  from public.orders where user_id is null
  union all
  select 'finance_without_user_id', count(*)
  from public.finance_entries where user_id is null
)
select
  check_name,
  issue_count,
  (issue_count = 0) as check_passed
from checks
order by check_name;

-- END: no rows are changed by this file.

      and not exists (
        select 1 from public.orders o
        where o.id = public.messenger_order_items.order_id::bigint
      )
  )::bigint as numeric_item_refs_without_matching_order,
  count(*) filter (
    where order_id is not null and btrim(order_id) <> ''
      and order_id !~ '^[0-9]+$'
  )::bigint as non_numeric_item_refs_needing_manual_review
from public.messenger_order_items;

select
  count(*)::bigint as session_rows,
  count(*) filter (where order_id is null or btrim(order_id) = '')::bigint
    as sessions_without_order_reference,
  count(*) filter (where order_number is null or btrim(order_number) = '')::bigint
    as sessions_without_order_number,
  count(distinct sender_id)::bigint as distinct_sender_ids
from public.messenger_sessions;

-- Photo table: aggregate only. Its UUID order_id cannot be safely joined to
-- bigint orders.id using the inspected schema.
select
  count(*)::bigint as photo_rows,
  count(distinct sender_id)::bigint as distinct_photo_sender_ids,
  count(*) filter (where btrim(file_path) = '')::bigint as empty_file_paths
from public.messenger_order_photos;

-- 7. Admin monitor rows: check owner relationship only.
select
  count(*)::bigint as monitor_rows,
  count(*) filter (where r.owner_user_id <> a.owner_user_id)::bigint
    as monitor_owner_scope_mismatches,
  count(*) filter (where a.user_id is null)::bigint as missing_admin_user_rows
from public.admin_monitor_reads r
left join public.admin_users a on a.user_id = r.admin_user_id;

-- 8. Storage inventory: counts only, no object names or paths exposed.
select
  b.name as bucket_name,
  b.public as is_public,
  count(o.id)::bigint as object_count,
  count(o.id) filter (where o.name is null or btrim(o.name) = '')::bigint
    as empty_object_name_count
from storage.buckets b
left join storage.objects o on o.bucket_id = b.id
where b.name in ('messenger-photos', 'quote-pdfs')
group by b.name, b.public
order by b.name;

-- 9. Compact readiness summary. Any nonzero mismatch blocks automatic backfill.
with checks as (
  select 'staff_without_owner_admin'::text as check_name,
    count(*)::bigint as issue_count
  from public.admin_users staff
  where staff.role <> 'admin'
    and not exists (
      select 1 from public.admin_users owner_row
      where owner_row.user_id = staff.owner_user_id
        and owner_row.user_id = owner_row.owner_user_id
        and owner_row.role = 'admin'
    )
  union all
  select 'orphan_history_rows', count(*)
  from public.order_history h
  left join public.orders o on o.id = h.order_id
  where o.id is null
  union all
  select 'history_parent_owner_mismatches', count(*)
  from public.order_history h
  join public.orders o on o.id = h.order_id
  where h.user_id <> o.user_id
  union all
  select 'finance_missing_order_rows', count(*)
  from public.finance_entries f
  left join public.orders o on o.id = f.order_id
  where f.order_id is not null and o.id is null
  union all
  select 'finance_order_owner_mismatches', count(*)
  from public.finance_entries f
  join public.orders o on o.id = f.order_id
  where f.user_id <> o.user_id
  union all
  select 'orders_without_user_id', count(*)
  from public.orders where user_id is null
  union all
  select 'finance_without_user_id', count(*)
  from public.finance_entries where user_id is null
)
select
  check_name,
  issue_count,
  (issue_count = 0) as check_passed
from checks
order by check_name;

-- END: no rows are changed by this file.

  )::bigint as non_numeric_item_refs_needing_manual_review
from public.messenger_order_items;

select
  count(*)::bigint as session_rows,
  count(*) filter (where order_id is null or btrim(order_id) = '')::bigint
    as sessions_without_order_reference,
  count(*) filter (where order_number is null or btrim(order_number) = '')::bigint
    as sessions_without_order_number,
  count(distinct sender_id)::bigint as distinct_sender_ids
from public.messenger_sessions;

-- Photo table: aggregate only. Its UUID order_id cannot be safely joined to
-- bigint orders.id using the inspected schema.
select
  count(*)::bigint as photo_rows,
  count(distinct sender_id)::bigint as distinct_photo_sender_ids,
  count(*) filter (where btrim(file_path) = '')::bigint as empty_file_paths
from public.messenger_order_photos;

-- 7. Admin monitor rows: check owner relationship only.
select
  count(*)::bigint as monitor_rows,
  count(*) filter (where r.owner_user_id <> a.owner_user_id)::bigint
    as monitor_owner_scope_mismatches,
  count(*) filter (where a.user_id is null)::bigint as missing_admin_user_rows
from public.admin_monitor_reads r
left join public.admin_users a on a.user_id = r.admin_user_id;

-- 8. Storage inventory: counts only, no object names or paths exposed.
select
  b.name as bucket_name,
  b.public as is_public,
  count(o.id)::bigint as object_count,
  count(o.id) filter (where o.name is null or btrim(o.name) = '')::bigint
    as empty_object_name_count
from storage.buckets b
left join storage.objects o on o.bucket_id = b.id
where b.name in ('messenger-photos', 'quote-pdfs')
group by b.name, b.public
order by b.name;

-- 9. Compact readiness summary. Any nonzero mismatch blocks automatic backfill.
with checks as (
  select 'staff_without_owner_admin'::text as check_name,
    count(*)::bigint as issue_count
  from public.admin_users staff
  where staff.role <> 'admin'
    and not exists (
      select 1 from public.admin_users owner_row
      where owner_row.user_id = staff.owner_user_id
        and owner_row.user_id = owner_row.owner_user_id
        and owner_row.role = 'admin'
    )
  union all
  select 'orphan_history_rows', count(*)
  from public.order_history h
  left join public.orders o on o.id = h.order_id
  where o.id is null
  union all
  select 'history_parent_owner_mismatches', count(*)
  from public.order_history h
  join public.orders o on o.id = h.order_id
  where h.user_id <> o.user_id
  union all
  select 'finance_missing_order_rows', count(*)
  from public.finance_entries f
  left join public.orders o on o.id = f.order_id
  where f.order_id is not null and o.id is null
  union all
  select 'finance_order_owner_mismatches', count(*)
  from public.finance_entries f
  join public.orders o on o.id = f.order_id
  where f.user_id <> o.user_id
  union all
  select 'orders_without_user_id', count(*)
  from public.orders where user_id is null
  union all
  select 'finance_without_user_id', count(*)
  from public.finance_entries where user_id is null
)
select
  check_name,
  issue_count,
  (issue_count = 0) as check_passed
from checks
order by check_name;

-- END: no rows are changed by this file.

      and not exists (
        select 1 from public.orders o
        where o.id = public.messenger_order_items.order_id::bigint
      )
  )::bigint as numeric_item_refs_without_matching_order,
  count(*) filter (
    where order_id is not null and btrim(order_id) <> ''
      and order_id !~ '^[0-9]+$'
  )::bigint as non_numeric_item_refs_needing_manual_review
from public.messenger_order_items;

select
  count(*)::bigint as session_rows,
  count(*) filter (where order_id is null or btrim(order_id) = '')::bigint
    as sessions_without_order_reference,
  count(*) filter (where order_number is null or btrim(order_number) = '')::bigint
    as sessions_without_order_number,
  count(distinct sender_id)::bigint as distinct_sender_ids
from public.messenger_sessions;

-- Photo table: aggregate only. Its UUID order_id cannot be safely joined to
-- bigint orders.id using the inspected schema.
select
  count(*)::bigint as photo_rows,
  count(distinct sender_id)::bigint as distinct_photo_sender_ids,
  count(*) filter (where btrim(file_path) = '')::bigint as empty_file_paths
from public.messenger_order_photos;

-- 7. Admin monitor rows: check owner relationship only.
select
  count(*)::bigint as monitor_rows,
  count(*) filter (where r.owner_user_id <> a.owner_user_id)::bigint
    as monitor_owner_scope_mismatches,
  count(*) filter (where a.user_id is null)::bigint as missing_admin_user_rows
from public.admin_monitor_reads r
left join public.admin_users a on a.user_id = r.admin_user_id;

-- 8. Storage inventory: counts only, no object names or paths exposed.
select
  b.name as bucket_name,
  b.public as is_public,
  count(o.id)::bigint as object_count,
  count(o.id) filter (where o.name is null or btrim(o.name) = '')::bigint
    as empty_object_name_count
from storage.buckets b
left join storage.objects o on o.bucket_id = b.id
where b.name in ('messenger-photos', 'quote-pdfs')
group by b.name, b.public
order by b.name;

-- 9. Compact readiness summary. Any nonzero mismatch blocks automatic backfill.
with checks as (
  select 'staff_without_owner_admin'::text as check_name,
    count(*)::bigint as issue_count
  from public.admin_users staff
  where staff.role <> 'admin'
    and not exists (
      select 1 from public.admin_users owner_row
      where owner_row.user_id = staff.owner_user_id
        and owner_row.user_id = owner_row.owner_user_id
        and owner_row.role = 'admin'
    )
  union all
  select 'orphan_history_rows', count(*)
  from public.order_history h
  left join public.orders o on o.id = h.order_id
  where o.id is null
  union all
  select 'history_parent_owner_mismatches', count(*)
  from public.order_history h
  join public.orders o on o.id = h.order_id
  where h.user_id <> o.user_id
  union all
  select 'finance_missing_order_rows', count(*)
  from public.finance_entries f
  left join public.orders o on o.id = f.order_id
  where f.order_id is not null and o.id is null
  union all
  select 'finance_order_owner_mismatches', count(*)
  from public.finance_entries f
  join public.orders o on o.id = f.order_id
  where f.user_id <> o.user_id
  union all
  select 'orders_without_user_id', count(*)
  from public.orders where user_id is null
  union all
  select 'finance_without_user_id', count(*)
  from public.finance_entries where user_id is null
)
select
  check_name,
  issue_count,
  (issue_count = 0) as check_passed
from checks
order by check_name;

-- END: no rows are changed by this file.

      then not exists (
        select 1 from public.orders o
        where o.id = order_id::bigint
      )
      else false
    end
  )::bigint as numeric_item_refs_without_matching_order,
  count(*) filter (
    where order_id is not null and btrim(order_id) <> ''
      and not (
        length(order_id) between 1 and 18
        and order_id ~ '^[0-9]+
from public.messenger_order_items;

select
  count(*)::bigint as session_rows,
  count(*) filter (where order_id is null or btrim(order_id) = '')::bigint
    as sessions_without_order_reference,
  count(*) filter (where order_number is null or btrim(order_number) = '')::bigint
    as sessions_without_order_number,
  count(distinct sender_id)::bigint as distinct_sender_ids
from public.messenger_sessions;

-- Photo table: aggregate only. Its UUID order_id cannot be safely joined to
-- bigint orders.id using the inspected schema.
select
  count(*)::bigint as photo_rows,
  count(distinct sender_id)::bigint as distinct_photo_sender_ids,
  count(*) filter (where btrim(file_path) = '')::bigint as empty_file_paths
from public.messenger_order_photos;

-- 7. Admin monitor rows: check owner relationship only.
select
  count(*)::bigint as monitor_rows,
  count(*) filter (where r.owner_user_id <> a.owner_user_id)::bigint
    as monitor_owner_scope_mismatches,
  count(*) filter (where a.user_id is null)::bigint as missing_admin_user_rows
from public.admin_monitor_reads r
left join public.admin_users a on a.user_id = r.admin_user_id;

-- 8. Storage inventory: counts only, no object names or paths exposed.
select
  b.name as bucket_name,
  b.public as is_public,
  count(o.id)::bigint as object_count,
  count(o.id) filter (where o.name is null or btrim(o.name) = '')::bigint
    as empty_object_name_count
from storage.buckets b
left join storage.objects o on o.bucket_id = b.id
where b.name in ('messenger-photos', 'quote-pdfs')
group by b.name, b.public
order by b.name;

-- 9. Compact readiness summary. Any nonzero mismatch blocks automatic backfill.
with checks as (
  select 'staff_without_owner_admin'::text as check_name,
    count(*)::bigint as issue_count
  from public.admin_users staff
  where staff.role <> 'admin'
    and not exists (
      select 1 from public.admin_users owner_row
      where owner_row.user_id = staff.owner_user_id
        and owner_row.user_id = owner_row.owner_user_id
        and owner_row.role = 'admin'
    )
  union all
  select 'orphan_history_rows', count(*)
  from public.order_history h
  left join public.orders o on o.id = h.order_id
  where o.id is null
  union all
  select 'history_parent_owner_mismatches', count(*)
  from public.order_history h
  join public.orders o on o.id = h.order_id
  where h.user_id <> o.user_id
  union all
  select 'finance_missing_order_rows', count(*)
  from public.finance_entries f
  left join public.orders o on o.id = f.order_id
  where f.order_id is not null and o.id is null
  union all
  select 'finance_order_owner_mismatches', count(*)
  from public.finance_entries f
  join public.orders o on o.id = f.order_id
  where f.user_id <> o.user_id
  union all
  select 'orders_without_user_id', count(*)
  from public.orders where user_id is null
  union all
  select 'finance_without_user_id', count(*)
  from public.finance_entries where user_id is null
)
select
  check_name,
  issue_count,
  (issue_count = 0) as check_passed
from checks
order by check_name;

-- END: no rows are changed by this file.

      and not exists (
        select 1 from public.orders o
        where o.id = public.messenger_order_items.order_id::bigint
      )
  )::bigint as numeric_item_refs_without_matching_order,
  count(*) filter (
    where order_id is not null and btrim(order_id) <> ''
      and order_id !~ '^[0-9]+$'
  )::bigint as non_numeric_item_refs_needing_manual_review
from public.messenger_order_items;

select
  count(*)::bigint as session_rows,
  count(*) filter (where order_id is null or btrim(order_id) = '')::bigint
    as sessions_without_order_reference,
  count(*) filter (where order_number is null or btrim(order_number) = '')::bigint
    as sessions_without_order_number,
  count(distinct sender_id)::bigint as distinct_sender_ids
from public.messenger_sessions;

-- Photo table: aggregate only. Its UUID order_id cannot be safely joined to
-- bigint orders.id using the inspected schema.
select
  count(*)::bigint as photo_rows,
  count(distinct sender_id)::bigint as distinct_photo_sender_ids,
  count(*) filter (where btrim(file_path) = '')::bigint as empty_file_paths
from public.messenger_order_photos;

-- 7. Admin monitor rows: check owner relationship only.
select
  count(*)::bigint as monitor_rows,
  count(*) filter (where r.owner_user_id <> a.owner_user_id)::bigint
    as monitor_owner_scope_mismatches,
  count(*) filter (where a.user_id is null)::bigint as missing_admin_user_rows
from public.admin_monitor_reads r
left join public.admin_users a on a.user_id = r.admin_user_id;

-- 8. Storage inventory: counts only, no object names or paths exposed.
select
  b.name as bucket_name,
  b.public as is_public,
  count(o.id)::bigint as object_count,
  count(o.id) filter (where o.name is null or btrim(o.name) = '')::bigint
    as empty_object_name_count
from storage.buckets b
left join storage.objects o on o.bucket_id = b.id
where b.name in ('messenger-photos', 'quote-pdfs')
group by b.name, b.public
order by b.name;

-- 9. Compact readiness summary. Any nonzero mismatch blocks automatic backfill.
with checks as (
  select 'staff_without_owner_admin'::text as check_name,
    count(*)::bigint as issue_count
  from public.admin_users staff
  where staff.role <> 'admin'
    and not exists (
      select 1 from public.admin_users owner_row
      where owner_row.user_id = staff.owner_user_id
        and owner_row.user_id = owner_row.owner_user_id
        and owner_row.role = 'admin'
    )
  union all
  select 'orphan_history_rows', count(*)
  from public.order_history h
  left join public.orders o on o.id = h.order_id
  where o.id is null
  union all
  select 'history_parent_owner_mismatches', count(*)
  from public.order_history h
  join public.orders o on o.id = h.order_id
  where h.user_id <> o.user_id
  union all
  select 'finance_missing_order_rows', count(*)
  from public.finance_entries f
  left join public.orders o on o.id = f.order_id
  where f.order_id is not null and o.id is null
  union all
  select 'finance_order_owner_mismatches', count(*)
  from public.finance_entries f
  join public.orders o on o.id = f.order_id
  where f.user_id <> o.user_id
  union all
  select 'orders_without_user_id', count(*)
  from public.orders where user_id is null
  union all
  select 'finance_without_user_id', count(*)
  from public.finance_entries where user_id is null
)
select
  check_name,
  issue_count,
  (issue_count = 0) as check_passed
from checks
order by check_name;

-- END: no rows are changed by this file.

  )::bigint as non_numeric_item_refs_needing_manual_review
from public.messenger_order_items;

select
  count(*)::bigint as session_rows,
  count(*) filter (where order_id is null or btrim(order_id) = '')::bigint
    as sessions_without_order_reference,
  count(*) filter (where order_number is null or btrim(order_number) = '')::bigint
    as sessions_without_order_number,
  count(distinct sender_id)::bigint as distinct_sender_ids
from public.messenger_sessions;

-- Photo table: aggregate only. Its UUID order_id cannot be safely joined to
-- bigint orders.id using the inspected schema.
select
  count(*)::bigint as photo_rows,
  count(distinct sender_id)::bigint as distinct_photo_sender_ids,
  count(*) filter (where btrim(file_path) = '')::bigint as empty_file_paths
from public.messenger_order_photos;

-- 7. Admin monitor rows: check owner relationship only.
select
  count(*)::bigint as monitor_rows,
  count(*) filter (where r.owner_user_id <> a.owner_user_id)::bigint
    as monitor_owner_scope_mismatches,
  count(*) filter (where a.user_id is null)::bigint as missing_admin_user_rows
from public.admin_monitor_reads r
left join public.admin_users a on a.user_id = r.admin_user_id;

-- 8. Storage inventory: counts only, no object names or paths exposed.
select
  b.name as bucket_name,
  b.public as is_public,
  count(o.id)::bigint as object_count,
  count(o.id) filter (where o.name is null or btrim(o.name) = '')::bigint
    as empty_object_name_count
from storage.buckets b
left join storage.objects o on o.bucket_id = b.id
where b.name in ('messenger-photos', 'quote-pdfs')
group by b.name, b.public
order by b.name;

-- 9. Compact readiness summary. Any nonzero mismatch blocks automatic backfill.
with checks as (
  select 'staff_without_owner_admin'::text as check_name,
    count(*)::bigint as issue_count
  from public.admin_users staff
  where staff.role <> 'admin'
    and not exists (
      select 1 from public.admin_users owner_row
      where owner_row.user_id = staff.owner_user_id
        and owner_row.user_id = owner_row.owner_user_id
        and owner_row.role = 'admin'
    )
  union all
  select 'orphan_history_rows', count(*)
  from public.order_history h
  left join public.orders o on o.id = h.order_id
  where o.id is null
  union all
  select 'history_parent_owner_mismatches', count(*)
  from public.order_history h
  join public.orders o on o.id = h.order_id
  where h.user_id <> o.user_id
  union all
  select 'finance_missing_order_rows', count(*)
  from public.finance_entries f
  left join public.orders o on o.id = f.order_id
  where f.order_id is not null and o.id is null
  union all
  select 'finance_order_owner_mismatches', count(*)
  from public.finance_entries f
  join public.orders o on o.id = f.order_id
  where f.user_id <> o.user_id
  union all
  select 'orders_without_user_id', count(*)
  from public.orders where user_id is null
  union all
  select 'finance_without_user_id', count(*)
  from public.finance_entries where user_id is null
)
select
  check_name,
  issue_count,
  (issue_count = 0) as check_passed
from checks
order by check_name;

-- END: no rows are changed by this file.

      and not exists (
        select 1 from public.orders o
        where o.id = public.messenger_order_items.order_id::bigint
      )
  )::bigint as numeric_item_refs_without_matching_order,
  count(*) filter (
    where order_id is not null and btrim(order_id) <> ''
      and order_id !~ '^[0-9]+$'
  )::bigint as non_numeric_item_refs_needing_manual_review
from public.messenger_order_items;

select
  count(*)::bigint as session_rows,
  count(*) filter (where order_id is null or btrim(order_id) = '')::bigint
    as sessions_without_order_reference,
  count(*) filter (where order_number is null or btrim(order_number) = '')::bigint
    as sessions_without_order_number,
  count(distinct sender_id)::bigint as distinct_sender_ids
from public.messenger_sessions;

-- Photo table: aggregate only. Its UUID order_id cannot be safely joined to
-- bigint orders.id using the inspected schema.
select
  count(*)::bigint as photo_rows,
  count(distinct sender_id)::bigint as distinct_photo_sender_ids,
  count(*) filter (where btrim(file_path) = '')::bigint as empty_file_paths
from public.messenger_order_photos;

-- 7. Admin monitor rows: check owner relationship only.
select
  count(*)::bigint as monitor_rows,
  count(*) filter (where r.owner_user_id <> a.owner_user_id)::bigint
    as monitor_owner_scope_mismatches,
  count(*) filter (where a.user_id is null)::bigint as missing_admin_user_rows
from public.admin_monitor_reads r
left join public.admin_users a on a.user_id = r.admin_user_id;

-- 8. Storage inventory: counts only, no object names or paths exposed.
select
  b.name as bucket_name,
  b.public as is_public,
  count(o.id)::bigint as object_count,
  count(o.id) filter (where o.name is null or btrim(o.name) = '')::bigint
    as empty_object_name_count
from storage.buckets b
left join storage.objects o on o.bucket_id = b.id
where b.name in ('messenger-photos', 'quote-pdfs')
group by b.name, b.public
order by b.name;

-- 9. Compact readiness summary. Any nonzero mismatch blocks automatic backfill.
with checks as (
  select 'staff_without_owner_admin'::text as check_name,
    count(*)::bigint as issue_count
  from public.admin_users staff
  where staff.role <> 'admin'
    and not exists (
      select 1 from public.admin_users owner_row
      where owner_row.user_id = staff.owner_user_id
        and owner_row.user_id = owner_row.owner_user_id
        and owner_row.role = 'admin'
    )
  union all
  select 'orphan_history_rows', count(*)
  from public.order_history h
  left join public.orders o on o.id = h.order_id
  where o.id is null
  union all
  select 'history_parent_owner_mismatches', count(*)
  from public.order_history h
  join public.orders o on o.id = h.order_id
  where h.user_id <> o.user_id
  union all
  select 'finance_missing_order_rows', count(*)
  from public.finance_entries f
  left join public.orders o on o.id = f.order_id
  where f.order_id is not null and o.id is null
  union all
  select 'finance_order_owner_mismatches', count(*)
  from public.finance_entries f
  join public.orders o on o.id = f.order_id
  where f.user_id <> o.user_id
  union all
  select 'orders_without_user_id', count(*)
  from public.orders where user_id is null
  union all
  select 'finance_without_user_id', count(*)
  from public.finance_entries where user_id is null
)
select
  check_name,
  issue_count,
  (issue_count = 0) as check_passed
from checks
order by check_name;

-- END: no rows are changed by this file.

      )
  )::bigint as non_numeric_item_refs_needing_manual_review
from public.messenger_order_items;

select
  count(*)::bigint as session_rows,
  count(*) filter (where order_id is null or btrim(order_id) = '')::bigint
    as sessions_without_order_reference,
  count(*) filter (where order_number is null or btrim(order_number) = '')::bigint
    as sessions_without_order_number,
  count(distinct sender_id)::bigint as distinct_sender_ids
from public.messenger_sessions;

-- Photo table: aggregate only. Its UUID order_id cannot be safely joined to
-- bigint orders.id using the inspected schema.
select
  count(*)::bigint as photo_rows,
  count(distinct sender_id)::bigint as distinct_photo_sender_ids,
  count(*) filter (where btrim(file_path) = '')::bigint as empty_file_paths
from public.messenger_order_photos;

-- 7. Admin monitor rows: check owner relationship only.
select
  count(*)::bigint as monitor_rows,
  count(*) filter (where r.owner_user_id <> a.owner_user_id)::bigint
    as monitor_owner_scope_mismatches,
  count(*) filter (where a.user_id is null)::bigint as missing_admin_user_rows
from public.admin_monitor_reads r
left join public.admin_users a on a.user_id = r.admin_user_id;

-- 8. Storage inventory: counts only, no object names or paths exposed.
select
  b.name as bucket_name,
  b.public as is_public,
  count(o.id)::bigint as object_count,
  count(o.id) filter (where o.name is null or btrim(o.name) = '')::bigint
    as empty_object_name_count
from storage.buckets b
left join storage.objects o on o.bucket_id = b.id
where b.name in ('messenger-photos', 'quote-pdfs')
group by b.name, b.public
order by b.name;

-- 9. Compact readiness summary. Any nonzero mismatch blocks automatic backfill.
with checks as (
  select 'staff_without_owner_admin'::text as check_name,
    count(*)::bigint as issue_count
  from public.admin_users staff
  where staff.role <> 'admin'
    and not exists (
      select 1 from public.admin_users owner_row
      where owner_row.user_id = staff.owner_user_id
        and owner_row.user_id = owner_row.owner_user_id
        and owner_row.role = 'admin'
    )
  union all
  select 'orphan_history_rows', count(*)
  from public.order_history h
  left join public.orders o on o.id = h.order_id
  where o.id is null
  union all
  select 'history_parent_owner_mismatches', count(*)
  from public.order_history h
  join public.orders o on o.id = h.order_id
  where h.user_id <> o.user_id
  union all
  select 'finance_missing_order_rows', count(*)
  from public.finance_entries f
  left join public.orders o on o.id = f.order_id
  where f.order_id is not null and o.id is null
  union all
  select 'finance_order_owner_mismatches', count(*)
  from public.finance_entries f
  join public.orders o on o.id = f.order_id
  where f.user_id <> o.user_id
  union all
  select 'orders_without_user_id', count(*)
  from public.orders where user_id is null
  union all
  select 'finance_without_user_id', count(*)
  from public.finance_entries where user_id is null
)
select
  check_name,
  issue_count,
  (issue_count = 0) as check_passed
from checks
order by check_name;

-- END: no rows are changed by this file.

      and not exists (
        select 1 from public.orders o
        where o.id = public.messenger_order_items.order_id::bigint
      )
  )::bigint as numeric_item_refs_without_matching_order,
  count(*) filter (
    where order_id is not null and btrim(order_id) <> ''
      and order_id !~ '^[0-9]+$'
  )::bigint as non_numeric_item_refs_needing_manual_review
from public.messenger_order_items;

select
  count(*)::bigint as session_rows,
  count(*) filter (where order_id is null or btrim(order_id) = '')::bigint
    as sessions_without_order_reference,
  count(*) filter (where order_number is null or btrim(order_number) = '')::bigint
    as sessions_without_order_number,
  count(distinct sender_id)::bigint as distinct_sender_ids
from public.messenger_sessions;

-- Photo table: aggregate only. Its UUID order_id cannot be safely joined to
-- bigint orders.id using the inspected schema.
select
  count(*)::bigint as photo_rows,
  count(distinct sender_id)::bigint as distinct_photo_sender_ids,
  count(*) filter (where btrim(file_path) = '')::bigint as empty_file_paths
from public.messenger_order_photos;

-- 7. Admin monitor rows: check owner relationship only.
select
  count(*)::bigint as monitor_rows,
  count(*) filter (where r.owner_user_id <> a.owner_user_id)::bigint
    as monitor_owner_scope_mismatches,
  count(*) filter (where a.user_id is null)::bigint as missing_admin_user_rows
from public.admin_monitor_reads r
left join public.admin_users a on a.user_id = r.admin_user_id;

-- 8. Storage inventory: counts only, no object names or paths exposed.
select
  b.name as bucket_name,
  b.public as is_public,
  count(o.id)::bigint as object_count,
  count(o.id) filter (where o.name is null or btrim(o.name) = '')::bigint
    as empty_object_name_count
from storage.buckets b
left join storage.objects o on o.bucket_id = b.id
where b.name in ('messenger-photos', 'quote-pdfs')
group by b.name, b.public
order by b.name;

-- 9. Compact readiness summary. Any nonzero mismatch blocks automatic backfill.
with checks as (
  select 'staff_without_owner_admin'::text as check_name,
    count(*)::bigint as issue_count
  from public.admin_users staff
  where staff.role <> 'admin'
    and not exists (
      select 1 from public.admin_users owner_row
      where owner_row.user_id = staff.owner_user_id
        and owner_row.user_id = owner_row.owner_user_id
        and owner_row.role = 'admin'
    )
  union all
  select 'orphan_history_rows', count(*)
  from public.order_history h
  left join public.orders o on o.id = h.order_id
  where o.id is null
  union all
  select 'history_parent_owner_mismatches', count(*)
  from public.order_history h
  join public.orders o on o.id = h.order_id
  where h.user_id <> o.user_id
  union all
  select 'finance_missing_order_rows', count(*)
  from public.finance_entries f
  left join public.orders o on o.id = f.order_id
  where f.order_id is not null and o.id is null
  union all
  select 'finance_order_owner_mismatches', count(*)
  from public.finance_entries f
  join public.orders o on o.id = f.order_id
  where f.user_id <> o.user_id
  union all
  select 'orders_without_user_id', count(*)
  from public.orders where user_id is null
  union all
  select 'finance_without_user_id', count(*)
  from public.finance_entries where user_id is null
)
select
  check_name,
  issue_count,
  (issue_count = 0) as check_passed
from checks
order by check_name;

-- END: no rows are changed by this file.

  )::bigint as non_numeric_item_refs_needing_manual_review
from public.messenger_order_items;

select
  count(*)::bigint as session_rows,
  count(*) filter (where order_id is null or btrim(order_id) = '')::bigint
    as sessions_without_order_reference,
  count(*) filter (where order_number is null or btrim(order_number) = '')::bigint
    as sessions_without_order_number,
  count(distinct sender_id)::bigint as distinct_sender_ids
from public.messenger_sessions;

-- Photo table: aggregate only. Its UUID order_id cannot be safely joined to
-- bigint orders.id using the inspected schema.
select
  count(*)::bigint as photo_rows,
  count(distinct sender_id)::bigint as distinct_photo_sender_ids,
  count(*) filter (where btrim(file_path) = '')::bigint as empty_file_paths
from public.messenger_order_photos;

-- 7. Admin monitor rows: check owner relationship only.
select
  count(*)::bigint as monitor_rows,
  count(*) filter (where r.owner_user_id <> a.owner_user_id)::bigint
    as monitor_owner_scope_mismatches,
  count(*) filter (where a.user_id is null)::bigint as missing_admin_user_rows
from public.admin_monitor_reads r
left join public.admin_users a on a.user_id = r.admin_user_id;

-- 8. Storage inventory: counts only, no object names or paths exposed.
select
  b.name as bucket_name,
  b.public as is_public,
  count(o.id)::bigint as object_count,
  count(o.id) filter (where o.name is null or btrim(o.name) = '')::bigint
    as empty_object_name_count
from storage.buckets b
left join storage.objects o on o.bucket_id = b.id
where b.name in ('messenger-photos', 'quote-pdfs')
group by b.name, b.public
order by b.name;

-- 9. Compact readiness summary. Any nonzero mismatch blocks automatic backfill.
with checks as (
  select 'staff_without_owner_admin'::text as check_name,
    count(*)::bigint as issue_count
  from public.admin_users staff
  where staff.role <> 'admin'
    and not exists (
      select 1 from public.admin_users owner_row
      where owner_row.user_id = staff.owner_user_id
        and owner_row.user_id = owner_row.owner_user_id
        and owner_row.role = 'admin'
    )
  union all
  select 'orphan_history_rows', count(*)
  from public.order_history h
  left join public.orders o on o.id = h.order_id
  where o.id is null
  union all
  select 'history_parent_owner_mismatches', count(*)
  from public.order_history h
  join public.orders o on o.id = h.order_id
  where h.user_id <> o.user_id
  union all
  select 'finance_missing_order_rows', count(*)
  from public.finance_entries f
  left join public.orders o on o.id = f.order_id
  where f.order_id is not null and o.id is null
  union all
  select 'finance_order_owner_mismatches', count(*)
  from public.finance_entries f
  join public.orders o on o.id = f.order_id
  where f.user_id <> o.user_id
  union all
  select 'orders_without_user_id', count(*)
  from public.orders where user_id is null
  union all
  select 'finance_without_user_id', count(*)
  from public.finance_entries where user_id is null
)
select
  check_name,
  issue_count,
  (issue_count = 0) as check_passed
from checks
order by check_name;

-- END: no rows are changed by this file.

      and not exists (
        select 1 from public.orders o
        where o.id = public.messenger_order_items.order_id::bigint
      )
  )::bigint as numeric_item_refs_without_matching_order,
  count(*) filter (
    where order_id is not null and btrim(order_id) <> ''
      and order_id !~ '^[0-9]+$'
  )::bigint as non_numeric_item_refs_needing_manual_review
from public.messenger_order_items;

select
  count(*)::bigint as session_rows,
  count(*) filter (where order_id is null or btrim(order_id) = '')::bigint
    as sessions_without_order_reference,
  count(*) filter (where order_number is null or btrim(order_number) = '')::bigint
    as sessions_without_order_number,
  count(distinct sender_id)::bigint as distinct_sender_ids
from public.messenger_sessions;

-- Photo table: aggregate only. Its UUID order_id cannot be safely joined to
-- bigint orders.id using the inspected schema.
select
  count(*)::bigint as photo_rows,
  count(distinct sender_id)::bigint as distinct_photo_sender_ids,
  count(*) filter (where btrim(file_path) = '')::bigint as empty_file_paths
from public.messenger_order_photos;

-- 7. Admin monitor rows: check owner relationship only.
select
  count(*)::bigint as monitor_rows,
  count(*) filter (where r.owner_user_id <> a.owner_user_id)::bigint
    as monitor_owner_scope_mismatches,
  count(*) filter (where a.user_id is null)::bigint as missing_admin_user_rows
from public.admin_monitor_reads r
left join public.admin_users a on a.user_id = r.admin_user_id;

-- 8. Storage inventory: counts only, no object names or paths exposed.
select
  b.name as bucket_name,
  b.public as is_public,
  count(o.id)::bigint as object_count,
  count(o.id) filter (where o.name is null or btrim(o.name) = '')::bigint
    as empty_object_name_count
from storage.buckets b
left join storage.objects o on o.bucket_id = b.id
where b.name in ('messenger-photos', 'quote-pdfs')
group by b.name, b.public
order by b.name;

-- 9. Compact readiness summary. Any nonzero mismatch blocks automatic backfill.
with checks as (
  select 'staff_without_owner_admin'::text as check_name,
    count(*)::bigint as issue_count
  from public.admin_users staff
  where staff.role <> 'admin'
    and not exists (
      select 1 from public.admin_users owner_row
      where owner_row.user_id = staff.owner_user_id
        and owner_row.user_id = owner_row.owner_user_id
        and owner_row.role = 'admin'
    )
  union all
  select 'orphan_history_rows', count(*)
  from public.order_history h
  left join public.orders o on o.id = h.order_id
  where o.id is null
  union all
  select 'history_parent_owner_mismatches', count(*)
  from public.order_history h
  join public.orders o on o.id = h.order_id
  where h.user_id <> o.user_id
  union all
  select 'finance_missing_order_rows', count(*)
  from public.finance_entries f
  left join public.orders o on o.id = f.order_id
  where f.order_id is not null and o.id is null
  union all
  select 'finance_order_owner_mismatches', count(*)
  from public.finance_entries f
  join public.orders o on o.id = f.order_id
  where f.user_id <> o.user_id
  union all
  select 'orders_without_user_id', count(*)
  from public.orders where user_id is null
  union all
  select 'finance_without_user_id', count(*)
  from public.finance_entries where user_id is null
)
select
  check_name,
  issue_count,
  (issue_count = 0) as check_passed
from checks
order by check_name;

-- END: no rows are changed by this file.

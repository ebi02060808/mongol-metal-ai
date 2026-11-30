# Live Supabase schema prerequisite audit — Messenger event receipts

Date: 2026-11-30  
Project: `mongol-metal-ai`  
Branch: `messenger-webhook-event-contracts`  
Method: read-only table/column/constraint inventory. No SQL writes.

## Result

The current Supabase schema is still the legacy single-company schema. The event-receipt SQL draft is **not executable against the current project**. Its prerequisite tenant tables do not exist yet.

### Required tenant foundation tables are absent

The current `public` schema inventory does not contain:
- `companies`
- `company_members`
- `company_integrations`
- `messenger_event_receipts`

The current public schema contains the nine legacy application tables:
`orders`, `messenger_sessions`, `messenger_order_items`, `messenger_order_photos`, `admin_users`, `order_history`, `finance_entries`, `company_settings`, and `admin_monitor_reads`.

### Messenger schema observations

- `messenger_sessions` uses `sender_id` as its primary key. It has no `company_id`, `page_connection_id`, or Page ID column. This cannot represent the same sender independently across multiple companies/Pages without a reviewed redesign.
- `messenger_order_items` has no company or Page-connection scope.
- `messenger_order_photos` has no company or Page-connection scope. Its `order_id` is UUID.
- `orders.id` is an identity `bigint`, and `finance_entries.order_id` references it as bigint. The current photo `order_id` UUID therefore does not match `orders.id`'s type and cannot be treated as a direct FK without further investigation. Do not assume these columns are interchangeable.
- `orders` has no `company_id` or Page connection column.
- Existing row counts returned by the inventory are small, but counts are not proof of complete or consistent ownership mapping. Do not infer ownership from them.

### Implications for the SQL draft

The current SQL draft references:
- `public.companies(id)`
- `public.company_integrations(id, company_id)`

Neither referenced table exists in the current project. In addition, the proposed `company_integrations` logical design has not yet been materialized and does not currently guarantee the required composite unique key `(id, company_id)`.

Therefore:
1. Do not run `MESSENGER_EVENT_RECEIPTS_SQL_DRAFT.sql` against the current Supabase project.
2. First approve and implement the tenant foundation in a separate isolated database.
3. Decide whether Meta Page links should be represented by a dedicated `messenger_page_connections` table or by a constrained `company_integrations` table.
4. Add and test a unique composite key on the Page connection ID and company ID before using the composite FK.
5. Reconcile Messenger session identity to a company + Page connection + sender tuple, preserving legacy records and IDs during a parallel migration.
6. Resolve the photo/order identifier mismatch by mapping existing photo rows to real orders; do not cast or rewrite identifiers based only on their shape.
7. Only then adapt and test the event receipt table and its atomic claim operation.

## Safety boundary

This was a read-only inventory. No table, column, constraint, index, policy, grant, function, trigger, bucket, row, secret, Meta setting, or deployment was changed. No paid Supabase branch or project was created.

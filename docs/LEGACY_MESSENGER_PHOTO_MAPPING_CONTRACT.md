# Legacy Messenger photo mapping contract

Branch: `messenger-webhook-event-contracts`

## Finding

The legacy photo APIs first scope orders by `orders.user_id = ownerUserId`, then join Messenger sessions by `order_number`, and finally find photo rows by the session's `order_id`. The current live schema has no verified `company_id` or Page-connection key on these rows. Therefore the order-number join is not a multi-company isolation boundary.

The batch photo-status route can also fan one matching session/photo association out to every visible order sharing the same order number. The single-photo route can return photos for every session matching that order number. Both routes need a verified, unique association before issuing signed URLs or marking an order as having photos.

## Synthetic contract helper

`lib/legacy-photo-order-mapping.js` accepts only already-authorized visible orders, matching sessions, and photo session IDs. It:
- requires unique visible order numbers;
- requires at most one matching Messenger session per order number;
- maps only known session IDs to the corresponding visible order;
- ignores photo rows from sessions outside the supplied authorized order set;
- fails closed for ambiguous or malformed associations.

This is a defensive legacy mapping contract only. It does not query Supabase, authenticate users, or establish company isolation.

## Required route migration

Before wiring a replacement into either API:
1. Add a stable session primary key and an explicit order foreign key with compatible data types; reconcile existing `messenger_order_photos.order_id` (UUID) against `orders.id` (bigint) before any schema change.
2. Add `company_id` and Page-connection ownership to sessions and photos, and establish verified company ownership for orders.
3. Query photos through verified company + order + session relationships; do not join on order number alone.
4. Keep the Storage bucket private; verify the database association before generating a short-lived signed URL.
5. For employees, preserve assignment/read-all permission checks before any photo metadata or URL is returned.
6. Add isolated database/RLS/Storage integration tests for cross-company reads, changed IDs, duplicate order numbers, and unauthorized signed URL requests.

## Safety boundary

No production route, database schema, Storage policy/object, customer data, Messenger token, or deployment was changed. Production cutover remains blocked until the schema and association reconciliation are approved and tested in an isolated environment.

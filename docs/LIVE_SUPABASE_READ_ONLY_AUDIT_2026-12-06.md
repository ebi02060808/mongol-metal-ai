# Mongol Metal AI — live Supabase read-only audit

**Audit date:** 2026-12-06  
**Scope:** read-only inspection of the connected Supabase project's public schema, RLS policies, indexes, triggers, payment RPCs, and Supabase advisors.  
**Safety:** no SQL writes, migrations, policy changes, auth-setting changes, credentials, QPay calls, or production deployments were performed.

## 1. Confirmed live schema

The following tables exist in `public` and have RLS enabled:

- `orders`
- `admin_users`
- `finance_entries`
- `order_history`
- `messenger_order_photos`

The QPay-specific tables `qpay_invoice_intents` and `qpay_callback_receipts` do **not** exist in the live schema at audit time.

Relevant verified columns and rules:

- `admin_users.user_id` is the primary key; `owner_user_id` is NOT NULL; role is constrained to `admin` or `employee`; `can_receive_payments` is NOT NULL.
- `orders.id` is bigint; `user_id` is UUID; `price` and `unpaid_balance` are numeric; `assigned_to` is UUID; production/installation status columns exist.
- `finance_entries.amount` is numeric and must be positive; `entry_type` is `income` or `expense`; `payment_method` is nullable text.
- `finance_entries_one_income_per_order` is a unique partial index on `(user_id, order_id, category)` for income rows with an order ID. A separate QPay aggregate row therefore needs QPay-prefixed categories; it must not reuse manual categories.
- `order_history.event_type` permits `payment_received`.
- `orders` has a creator-assignment trigger and a history-capture trigger.

## 2. Existing payment boundary

The live database has these payment functions:

- `receive_assigned_order_payment`
- `mark_order_unpaid_balance_paid`

Both are `SECURITY INVOKER` and their observed execute ACL is limited to `postgres` and `service_role`. The existing manual-payment path must remain unchanged; QPay must use its own reviewed atomic RPC and QPay-specific finance categories.

The two order triggers call `SECURITY DEFINER` trigger functions. They were inspected but not modified. Their privilege/search-path behavior deserves a dedicated review before any future database change.

## 3. RLS observations

RLS is enabled on all five inspected application tables. It is not forced for table owners; the trusted server role's behavior must continue to be treated separately from browser-role RLS.

Observed policy shape:
- Orders: company-scoped read/insert/update/delete rules; employee reads are limited to assigned orders.
- Finance: admin management policy plus a separate employee SELECT policy for assigned-order income when payment permission is enabled.
- Order history: company/member/assignment-scoped SELECT policy.
- Messenger photos: admin management policy.
- Admin membership: self-read policy.

Do not merge or broaden policies without tests for admin, employee, unassigned orders, and cross-company access.

## 4. Supabase advisor findings

### Security
- **WARN:** Leaked-password protection is disabled. Recommended action: review and enable Supabase Auth's compromised-password protection in project Auth settings. This audit did not change the setting.

### Performance
- **INFO:** `orders_assigned_to_fkey` has no covering index for `assigned_to`. The existing composite index starts with `user_id`, so it does not cover a lookup by `assigned_to` alone.
- **WARN:** `finance_entries` has multiple permissive SELECT policies for `authenticated`. This is a performance lint, not proof of an access-control defect; the separate admin/employee rules are intentional and must be preserved if optimized.
- **INFO:** 12 indexes were reported unused by the advisor snapshot. Do not drop them based on one observation; low traffic and short statistics windows can produce false candidates.

## 5. QPay draft compatibility and remaining work

The reservation/atomic-finance drafts use several real column names correctly (`orders.price`, `orders.unpaid_balance`, `orders.assigned_to`, `finance_entries.amount`, `finance_entries.payment_method`, and `order_history.event_type`). The actual schema also confirms that `admin_users.owner_user_id` is NOT NULL, so the API handler's fallback for a missing owner ID is defensive legacy handling, not a live-schema state.

Before QPay can be enabled:
1. Review the proposed QPay table constraints, indexes, foreign keys, grants, and server-only access model against this audit.
2. Add a real adapter that maps the SQL RPC's snake_case JSON to the handler's camelCase contract and maps database errors to safe response codes.
3. Verify the exact request-key conflict behavior, including the same idempotency key presented against a different order.
4. Rehearse invoice reservation, callback receipt, provider payment-check, atomic finance/history updates, and reconciliation in an isolated database that mirrors the verified live schema.
5. Review the existing `SECURITY DEFINER` trigger functions and the Auth leaked-password setting before production approval.
6. Only after explicit approval should a migration, Auth setting change, QPay credential setup, Sandbox request, or production deployment be considered.

## 6. Verification boundary

This was a metadata and advisor audit using read-only queries. It did not inspect customer/payment row contents, run any production write, create QPay objects, or prove that the draft RPC is production-ready. The QPay concurrency and finance tests remain isolated CI rehearsals, not live Supabase tests.

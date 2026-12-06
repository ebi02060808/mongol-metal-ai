# Mongol Metal AI — live Supabase read-only audit

**Audit date:** 2026-12-06  
**Scope:** read-only inspection of the connected Supabase project's public schema, RLS policies, indexes, triggers, payment RPCs, and Supabase advisors.  
**Safety:** no SQL writes, migrations, policy changes, auth-setting changes, credentials, QPay calls, or production deployments were performed.

## 1. Confirmed live schema

The live metadata inventory confirms these nine application tables in `public`; RLS is enabled on all nine and `FORCE ROW LEVEL SECURITY` is false:

- `orders`
- `admin_users`
- `company_settings`
- `admin_monitor_reads`
- `finance_entries`
- `order_history`
- `messenger_sessions`
- `messenger_order_photos`
- `messenger_order_items`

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


## 7. Expanded Messenger and company schema inventory (read-only verification)

A follow-up metadata-only inspection on the same date confirmed the exact live column types:

| Table | Relevant columns | Observed key |
|---|---|---|
| `orders` | `id bigint`, `user_id uuid`, `messenger_sender_id text`, `messenger_order_number text`, `quote_pdf_path text` | PK: `id` |
| `admin_users` | `user_id uuid`, `owner_user_id uuid NOT NULL`, role and capability flags | PK: `user_id` |
| `company_settings` | `user_id uuid`, `settings jsonb` | PK: `user_id` |
| `messenger_sessions` | `sender_id text` PK, `order_id text`, `order_number text`, customer/session fields | PK: `sender_id` |
| `messenger_order_photos` | `id uuid`, `order_id uuid`, `sender_id text`, `file_path text` | PK: `id` |
| `messenger_order_items` | `id bigint`, `order_id text`, `sender_id text`, item/pricing fields | PK: `id` |

Important corrections and implications:

- There is no dedicated `companies` table or `page_connections` table in the inspected `public` schema. The current tenant-like ownership convention is `orders.user_id` plus `admin_users.owner_user_id`; this is an owner-user model, not a normalized multi-company/Page model.
- `messenger_sessions.order_id` is **text**, while `messenger_order_photos.order_id` is **uuid**, `messenger_order_items.order_id` is **text**, and `orders.id` is **bigint**. Do not cast or directly join these columns as if they shared an identity.
- The only FK among `orders`, `messenger_sessions`, `messenger_order_photos`, and `messenger_order_items` found in the live catalog was `orders.assigned_to -> auth.users.id`. There are no database FKs linking the Messenger session/photo/item rows to `orders`.
- `messenger_sessions` has only `sender_id` as its primary key, so the current live model cannot represent the same sender independently across multiple Pages without redesign.
- `orders.quote_pdf_path` is the observed PDF path field. No separate quote-PDF metadata table was found.
- Do not infer a durable historic relationship from sender ID, phone, current session row, or human-readable order number. The exact semantics and historical lifecycle of the UUID in photo `order_id` still require a safe lineage audit; column type alone does not prove which workflow generated it.

## 8. Existing RLS and Storage observations

- RLS is enabled on all nine application tables inspected; `FORCE ROW LEVEL SECURITY` is false.
- The Messenger session, photo, and item tables currently have admin-only authenticated policies. Those policies check the current user's `admin_users.role = 'admin'`; they do not implement company/Page row isolation.
- No policies were returned from `pg_policies` for the `storage` schema in this inspection. Treat this as an important verification item, not proof that objects are publicly accessible.
- The two relevant buckets exist and are private:
  - `messenger-photos`: 10 MiB maximum; JPEG, PNG, WebP.
  - `quote-pdfs`: 5 MiB maximum; PDF only.
- Storage object authorization must be tested with real authenticated roles and the server role in a disposable environment before route integration. Do not add broad Storage policies based only on this metadata snapshot.

## 9. Existing functions and privilege boundary

The live catalog reports:

- `receive_assigned_order_payment` and `mark_order_unpaid_balance_paid` are `SECURITY INVOKER`; execute is granted to `postgres` and `service_role`.
- `assign_new_order_to_creator` and `capture_order_history` are `SECURITY DEFINER`; execute is granted only to `postgres`. Their trigger use and function bodies need a dedicated review before any change.
- The Messenger tenant design must not reuse a privileged trigger/function as an implicit cross-tenant authorization mechanism.

## 10. Required next-stage migration design changes

The migration draft must be based on the live shape above, not on assumed columns:

1. Preserve `orders.user_id` as the existing owner boundary during a staged migration; do not rename it to `company_id` or backfill a new company key in production without a separately approved mapping.
2. Introduce an explicit company identity and membership mapping in the target design, then Page connections with unique active Page ownership. Keep the owner-user relationship mapped and auditable.
3. Introduce immutable Messenger conversation/order-draft identities. Do not keep `sender_id` as the sole primary key for multi-Page conversations.
4. Keep legacy session text IDs, photo UUID IDs, item text IDs, and business bigint IDs distinct. Add an explicit mapping table from legacy workflow identity to new immutable draft/order identity; only populate rows supported by unique evidence.
5. For new photo rows, use an explicit FK to the immutable draft/order identity and company/Page connection; do not overload the legacy `order_id` column.
6. Store quote-PDF metadata in a dedicated tenant-scoped table in the target design, while treating `orders.quote_pdf_path` as the legacy path until a separately rehearsed migration.
7. Rehearse RLS and Storage policy behavior for owner/admin, assigned employee, unassigned employee, another company, revoked Page connection, and unauthenticated requests.
8. Inventory and reconcile all legacy records and Storage objects before any backfill. Quarantine ambiguous/orphaned rows without deleting or changing source data.

## 11. Audit limitations

This expanded inventory used read-only catalog queries and did not inspect customer rows, object contents, signed URLs, tokens, or Auth identities. It did not change schema, policies, buckets, functions, Auth settings, API routes, or production deployment. Catalog results are a point-in-time snapshot; a separate isolated rehearsal is required to establish actual request-level RLS and Storage behavior.

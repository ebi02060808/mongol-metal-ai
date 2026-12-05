# QPay Verified Payment → Existing Finance Boundary (Design Only)

**Status:** design and synthetic test only. No production migration, RPC, API route, or deployment.
**Scope:** Mongol Metal only. Existing manual payment routes and RPC signatures remain unchanged.

## Live-schema facts reviewed read-only

- `orders.id` and `finance_entries.order_id` are bigint; monetary columns are numeric.
- `orders.price` is the order total. The column comment describes `orders.unpaid_balance` as a manually entered receivable, but the current manual payment RPC also recalculates it for active orders; completed-order payments use it as the receivable balance.
- `finance_entries` already has `payment_method`; use the literal `QPay` for QPay-sourced rows.
- **Critical uniqueness rule:** live partial unique index `finance_entries_one_income_per_order` enforces one income row per `(user_id, order_id, category)` regardless of `payment_method`. A QPay row cannot reuse the manual category while remaining a separate row.
- `order_history.event_type` permits `payment_received`.
- `receive_assigned_order_payment` aggregates manual advances into categories `Урьдчилгаа орлого` / `Бүтэн төлбөрийн орлого`, and for completed orders into `Үлдэгдэл орлого`.
- `mark_order_unpaid_balance_paid` records the completed-order balance using `Үлдэгдэл төлбөрийн орлого`.
- Both existing functions are retained unchanged. Do not route QPay through them blindly: their manual categories and aggregation behavior can merge or relabel QPay money.

## Proposed dedicated atomic boundary

A future server-only RPC (name/signature still subject to review) should accept only:
- local QPay intent UUID;
- authenticated actor UUID already verified by the API route;
- QPay payment ID and amount/currency/date returned by the server-side QPay payment-check call.

The RPC must **not** accept a browser/callback claim as proof of payment. The callback only queues/records a notification; server code calls QPay payment-check first.

Within one database transaction:

1. Lock the matching `qpay_invoice_intents` row with `FOR UPDATE`; validate owner, order, actor, pending state, invoice reference, currency MNT, exact amount, and unique provider payment ID.
2. Lock the matching `orders` row with `FOR UPDATE`. This serializes different QPay invoices for the same order.
3. Recalculate the outstanding amount at commit time:
   - Non-completed order: `orders.price - SUM(all existing income finance_entries)`, consistent with the current manual payment guard.
   - Completed order: use `orders.unpaid_balance` as the receivable balance; do not infer it from historical income.
4. If the verified amount exceeds the current outstanding amount, write no finance or balance mutation; move the intent to `review_required` with a safe reason code. Do not silently cap the amount.
5. Claim the intent exactly once. Insert or update a **separate QPay aggregate row** with `payment_method='QPay'` and a QPay-prefixed category. This is required by the live unique index, which does not include `payment_method`. Use these categories: `QPay урьдчилгаа орлого`, `QPay бүтэн төлбөрийн орлого`, `QPay үлдэгдэл орлого`, `QPay үлдэгдэл төлбөрийн орлого`. Do not update or reuse the manual-payment aggregate row. Keep one QPay finance row per order and update its amount/category as further QPay installments arrive; retain per-invoice idempotency and provider IDs in the QPay intent/receipt tables, not in `finance_entries`.
6. For completed orders, decrement `unpaid_balance` by the verified amount. For active orders, set it to `price - SUM(all income)` after the payment, matching the current manual payment RPC behavior.
7. Insert exactly one `payment_received` history row per verified invoice and save the verified provider payment ID/result in the intent row in the same transaction.
8. Return the saved result on an exact replay. A changed amount, invoice, order, owner, or actor is a conflict. A duplicate provider payment ID cannot be applied to another intent.

## Finance category and uniqueness design

The live index is `UNIQUE (user_id, order_id, category) WHERE entry_type='income' AND order_id IS NOT NULL`. It does not include `payment_method`. Reusing `Урьдчилгаа орлого` for a separate QPay row would therefore violate the index. Replacing that index or changing the existing manual RPC would widen the risk and is not required.

Use one QPay-specific finance aggregate row per order, with `payment_method='QPay'`. Keep each invoice's provider payment ID, verified payment date and idempotency result in `qpay_invoice_intents` / callback receipts, and one `payment_received` history event per verified invoice with `payment_method='QPay'` and the verified payment date. As more QPay installments arrive, update the same QPay finance row's amount and move its category from QPay advance to QPay full when the order becomes fully paid; for completed orders, move from QPay remaining to QPay final-balance when `unpaid_balance` reaches zero. Update that aggregate row's `entry_date` to the latest verified payment date, matching the current manual RPC's aggregate-row behavior; the per-invoice intent and history records preserve each individual payment date. The existing unique index then remains intact and manual rows remain independent.

The four dashboard KPI calculations must aggregate these pairs: manual + QPay advance, manual + QPay full, manual + QPay remaining, and manual + QPay final-balance. Do not expose QPay-prefixed categories in the manual finance-entry dropdown. The payment-method report already groups by `payment_method`, so it can display QPay separately.

## Important design decisions / open implementation checks

- The live schema stores MNT money as `numeric`, not bigint. Do not cast to JS float; parse and compare integer MNT amounts or exact decimal strings, then pass a numeric-safe value.
- Dashboard inspection confirmed category KPI cards use exact category names, while payment-method breakdown groups by `payment_method`. Because the live unique index blocks same-category manual and QPay rows, QPay must use QPay-prefixed categories. Update the four KPI calculations to combine each manual category with its QPay-prefixed counterpart; do not add QPay-only categories to the manual-entry dropdown. Payment-method breakdown will identify QPay separately.
- Employee permission should be validated server-side using existing `can_receive_payments` and assignment rules; admin path should validate company ownership and admin role.
- Read-only ACL inspection found both existing payment RPCs are `SECURITY INVOKER` and executable only by `postgres` and `service_role` (no `PUBLIC`, `anon`, or `authenticated` grant). Their `search_path` settings differ. A new function should use `SECURITY INVOKER`, `SET search_path = ''` with fully qualified object names, explicitly revoke default `PUBLIC` execution, and grant only `service_role`; it must also re-check actor/owner/employee assignment inside the database.
- The existing employee API route calls the current manual RPC through a server-side Supabase client; it remains unchanged. The future QPay server route must be the only caller of the new QPay RPC. No function DDL or grants should be applied until the API invocation model and exact actor/owner permission behavior are reviewed.

## Synthetic verification

`tests/sql/qpay-finance-boundary-rehearsal.sql` uses temporary tables and rolls back. It checks:
- a manual income row remains unchanged while a distinct QPay aggregate row uses a QPay-prefixed category that satisfies the live unique-index shape;
- exact replay does not add another finance/history row;
- multiple installments aggregate into one QPay finance row while each gets its own history event;
- active-order and completed-order category transitions are correct;
- dashboard KPI mappings include QPay categories without exposing them to manual entry;
- mismatched amount, overpayment, duplicate provider payment ID, and unassigned employee are rejected or routed to review.

This rehearsal models the contract, including the live income uniqueness rule and QPay aggregate row behavior; it does not execute the production RPC or prove the live UI behavior.

## Safety status

No production schema, data, RPC, permissions, credentials, QPay Sandbox, real money, or deployment was changed.

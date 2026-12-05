# QPay Verified Payment → Existing Finance Boundary (Design Only)

**Status:** design and synthetic test only. No production migration, RPC, API route, or deployment.
**Scope:** Mongol Metal only. Existing manual payment routes and RPC signatures remain unchanged.

## Live-schema facts reviewed read-only

- `orders.id` and `finance_entries.order_id` are bigint; monetary columns are numeric.
- `orders.price` is the order total. `orders.unpaid_balance` is documented as a manually entered receivable, not a general payment ledger.
- `finance_entries` already has `payment_method`; use the literal `QPay` for QPay-sourced rows.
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

1. Lock the matching `qpay_invoice_intents` row with `FOR UPDATE`; validate owner, order, actor, pending/reviewable state, invoice reference, currency MNT, exact amount, and unique provider payment ID.
2. Lock the matching `orders` row with `FOR UPDATE`. This serializes different QPay invoices for the same order.
3. Recalculate the outstanding amount at commit time:
   - Non-completed order: `orders.price - SUM(all existing income finance_entries)`, consistent with the current manual payment guard.
   - Completed order: use `orders.unpaid_balance` as the receivable balance; do not infer it from historical income.
4. If the verified amount exceeds the current outstanding amount, write no finance or balance mutation; move the intent to `review_required` with a safe reason code. Do not silently cap the amount.
5. Claim the intent exactly once and insert a **separate** finance row with `payment_method='QPay'`, but keep the existing lifecycle category vocabulary so current dashboard KPIs continue to count it: `Урьдчилгаа орлого`, `Бүтэн төлбөрийн орлого`, `Үлдэгдэл орлого`, or `Үлдэгдэл төлбөрийн орлого`, according to the same payment-stage rules. Do not update or reuse the manual-payment aggregate row. QPay is distinguished by `payment_method`, not by inventing a new category.
6. For completed orders only, decrement `unpaid_balance` by the verified amount. For active orders, existing income rows naturally contribute to the outstanding calculation; do not reinterpret the manually maintained receivable field.
7. Insert exactly one `payment_received` history row and save the verified provider payment ID/receipt in the same transaction.
8. Return the saved result on an exact replay. A changed amount, invoice, order, owner, or actor is a conflict. A duplicate provider payment ID cannot be applied to another intent.

## Important design decisions / open implementation checks

- The live schema stores MNT money as `numeric`, not bigint. Do not cast to JS float; parse and compare integer MNT amounts or exact decimal strings, then pass a numeric-safe value.
- Dashboard inspection confirmed category KPI cards use exact existing category names, while payment-method breakdown groups by `payment_method`. Therefore QPay rows should retain the existing lifecycle category names and set `payment_method='QPay'`; a new QPay-only category would disappear from the advance/full/remaining KPI cards. The payment-method breakdown will still identify QPay separately.
- Employee permission should be validated server-side using existing `can_receive_payments` and assignment rules; admin path should validate company ownership and admin role.
- The existing RPCs have different security/search_path/grant characteristics. New function should use least privilege, explicit grants only, fixed safe search_path, and an explicit owner/actor check. Do not grant `PUBLIC`, `anon`, or broad authenticated execution.
- No function DDL or grants should be applied until the exact API invocation model, current function ACLs, and finance UI category handling have been reviewed.

## Synthetic verification

`tests/sql/qpay-finance-boundary-rehearsal.sql` uses temporary tables and rolls back. It checks:
- a manual income row remains unchanged while a distinct QPay row is added using the existing lifecycle category;
- exact replay does not add another finance/history row;
- completed-order partial QPay reduces only the receivable balance;
- mismatched verified amount cannot claim the intent.

This rehearsal models the contract; it does not execute the production RPC or prove the live UI behavior.

## Safety status

No production schema, data, RPC, permissions, credentials, QPay Sandbox, real money, or deployment was changed.

# Hybrid finance write-path and RPC call-site inventory — 2026-12-23

## Scope and method
Repository-only inspection of branch `company-foundation-isolated-rehearsal`, focused on `dashboard.html`, `api/receive-order-payment.js`, and `api/update-order-status.js`. This is a static source audit. No production Supabase connection, SQL execution, deployment, Meta call, or QPay operation was performed.

## Confirmed RPC call sites

| RPC | Repository call site | Route-level identity handling | Limitation |
|---|---|---|---|
| `receive_assigned_order_payment` | `api/receive-order-payment.js` | Authenticates bearer token; loads employee role and `can_receive_payments`; passes authenticated `user.id` as actor and normalized order ID | Privileged client uses `SUPABASE_SECRET_KEY`; route does not pass a company/owner ID or request idempotency key. DB function body is not present in repository, so its independent authorization, tenant resolution, concurrency, and idempotency behavior remain unknown. |
| `mark_order_unpaid_balance_paid` | `api/update-order-status.js` | Route checks admin and completed order; derives owner and actor IDs server-side; passes normalized order, owner, actor, and validated date | Privileged client uses `SUPABASE_SECRET_KEY`; DB function body is not present. Route checks do not prove the RPC independently enforces them for direct invocation. |

Static search of the inspected branch source found these two RPC invocations in the relevant application files. This is not proof that no other invocation exists in external services, unindexed branches, generated bundles, or runtime code.

## Confirmed direct `finance_entries` writes

### Browser dashboard (`dashboard.html`)
- `saveFinanceEntry`: direct INSERT for manual income/expense. It sets both `user_id` and `created_by` to the current signed-in user's ID.
- `markFinanceEntryPaid`: direct UPDATE of an expense's `payment_status`, scoped to the current signed-in user's ID.
- `deleteFinanceEntry`: direct DELETE scoped to the current signed-in user's ID.
- `loadFinance`: reads finance rows scoped to `session.user.id`, while its orders query is scoped to `currentOwnerUserId`.

These are user-initiated administrative finance operations, not the two payment RPC paths. The client-side `currentUserRole === "admin"` checks are UI controls, not a database authorization boundary. Actual protection depends on the deployed RLS policies and grants, which have not been validated in this audit.

### Order status API (`api/update-order-status.js`)
- Confirmation flow reads prior income rows, then updates an existing income row or inserts a new one.
- Completion flow reads prior income rows, optionally inserts a remaining-income row, then updates the order.
- On later failures it attempts compensating deletes/updates. These are separate database requests, not one demonstrated transaction.
- The route uses the privileged server client. Its own authorization checks are therefore important, but the current static audit does not establish atomicity under concurrency or rollback if compensation itself fails.

## Hybrid-model implications / gaps

1. **Company scope vs actor attribution:** the intended model needs a canonical company owner/scope on every financial record while retaining the authenticated employee as actor. Current dashboard manual writes set `user_id = session.user.id`; finance reads also use session ID, whereas order reads use `currentOwnerUserId`. For an admin/staff account whose canonical owner differs from its own auth ID, this may split the finance view from the company-wide order view. Exact impact depends on actual account mapping and RLS.
2. **Direct write surface:** manual expense/income entry, expense settlement, and deletion bypass a single server-side finance command path. They may remain valid admin workflows, but the server/database must enforce admin capability, canonical company scope, immutable actor identity, and audit-history requirements.
3. **Payment duplication / races:** the status API uses read-then-write checks and best-effort compensation. It does not demonstrate a transaction spanning finance row(s), order balance/status, and history. The two RPC calls also need DB-side idempotency and concurrency enforcement.
4. **Actor integrity:** browser-supplied `created_by` is currently set from the session in this particular dashboard path, but the database should not rely on arbitrary client values. Server/RPC paths should derive actor identity from verified auth context or independently validate it.
5. **Read scope consistency:** finance entries and orders should resolve through one canonical company scope, while each row preserves `created_by` / actor identity for accountability.

## Recommended next safe steps
- Recover the exact SQL definitions and grants for both RPCs and the relevant RLS policies before changing their contracts.
- On a disposable Supabase-compatible database, test direct RPC invocation, actor spoofing, cross-company IDs, revoked capabilities, concurrent retries, rollback, and exactly-once history.
- Decide whether manual finance entry/settlement/deletion should remain direct RLS-protected admin operations or move behind server endpoints. Do not change production paths until the policy and schema baseline is restored.
- Add an isolated test for a staff/admin user where `session.user.id !== currentOwnerUserId`, checking finance list, order list, manual write attribution, and row visibility.

## Safety statement
No application code, database schema/data, production settings, deployment, live Meta integration, or payment integration was changed. This document records repository evidence and explicitly unverified DB behavior; it is not a production security certification.

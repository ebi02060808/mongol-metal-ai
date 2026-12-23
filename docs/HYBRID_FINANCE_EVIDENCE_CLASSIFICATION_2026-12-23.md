# Hybrid Finance Evidence Classification — 2026-12-23

Branch: `company-foundation-isolated-rehearsal`

Status: documentation-only. No production access or changes, deployment, Meta calls or QPay flows are authorized or performed by this report.

## 1. Evidence classes

| Class | Meaning | Confidence/use |
|---|---|---|
| A — current source fact | Directly visible in inspected application source on the isolated branch | Supports static code-path descriptions and source tests |
| B — historical catalog fact | Recorded in sanitized Supabase catalog snapshot captured 2026-12-04 | Recovery clue only; revalidate before implementation |
| C — design proposal | Draft SQL, architecture or test contract | Intended behavior, not proof of deployed behavior |
| D — runtime unknown | Requires exact restored schema, roles, Auth context or concurrent sessions | Remains unresolved until disposable integration tests |

## 2. Class A — current source facts

1. Dashboard finance list filters `finance_entries.user_id` by `session.user.id`; relevant order queries use `currentOwnerUserId`.
2. Manual dashboard finance inserts set both `user_id` and `created_by` to the signed-in user's ID.
3. Dashboard expense-paid and delete paths are direct browser Data API writes scoped by the signed-in user ID. UI admin checks are not a database security boundary.
4. `api/receive-order-payment.js` authenticates the bearer token, checks employee role and `can_receive_payments`, and passes authenticated `user.id` as the RPC actor.
5. `api/update-order-status.js` resolves owner and actor server-side for the completed-order balance RPC.
6. Some confirmation/completion paths make multiple database requests and use compensating actions; source inspection does not prove transaction-wide atomicity or concurrency safety.
7. Payment RPC function bodies are not present in the inspected application repository branch.

Sources: `HYBRID_FINANCE_SOURCE_INVENTORY_2026-12-23.md`, `HYBRID_FINANCE_WRITE_PATH_AND_RPC_CALLSITE_INVENTORY_2026-12-23.md`, `HYBRID_FINANCE_OWNER_ACTOR_REMEDIATION_DESIGN_2026-12-23.md`.

## 3. Class B — historical catalog facts (2026-12-04)

The older sanitized snapshot reports:

- Nine ordinary `public` application tables: `admin_monitor_reads`, `admin_users`, `company_settings`, `finance_entries`, `messenger_order_items`, `messenger_order_photos`, `messenger_sessions`, `order_history`, and `orders`.
- RLS enabled on all nine at capture time; FORCE RLS was not enabled.
- `finance_entries` then had `user_id`, `created_by`, `order_id`, amount/type/category/date/payment-status fields, user/date indexes, and a partial unique income index on `(user_id, order_id, category)`.
- The snapshot listed finance/order RLS policies, payment RPC signatures, trigger names, and selected ACL observations.
- The two payment RPCs were described as executable by `postgres` and `service_role` only.
- A separate recovery note listed 26 migration version/name records, but not the SQL bodies.

These are historical provenance only—not confirmed current schema, complete policy expressions, complete effective grants, or a restorable database.

Sources from branch `messenger-webhook-event-contracts`: `docs/LIVE_SUPABASE_SCHEMA_BASELINE.md`, `docs/SUPABASE_SCHEMA_BASELINE_RECOVERY_GAP.md`.

## 4. Class C — design proposals, not deployed behavior

- One company-wide finance ledger with authenticated actor attribution.
- Canonical company/owner scope resolved from trusted membership data.
- Staff visibility and mutation rights based on explicit capabilities and assignment.
- Audited corrections/reversals rather than routine hard deletion of posted transactions.
- Atomic, idempotent payment operations with concurrency protection.
- Company A/B isolation and two-session race tests.

These reflect the selected product direction and proposed security contract. They must not be described as already implemented or live.

## 5. Class D — runtime behavior still unverified

1. Exact current `finance_entries` and `orders` DDL, indexes, constraints and defaults.
2. Exact current RLS `USING` and `WITH CHECK` expressions, effective grants, default privileges and role memberships.
3. Current function bodies, owners, SECURITY mode, search_path and EXECUTE ACLs for payment RPCs and relevant triggers.
4. Whether the historical partial unique index still exists and matches the chosen company-ledger model.
5. Whether current Auth/JWT and role behavior matches the historical snapshot.
6. Whether direct browser finance writes are blocked or constrained as intended by deployed policies.
7. Whether payment, history and order changes are atomic, idempotent and safe under concurrency.
8. Whether historical finance rows can be mapped to company scope without ambiguous or missing ownership.

No result in this report resolves these runtime questions.

## 6. Test execution status

| Test family | Existing evidence | Status |
|---|---|---|
| Node contract/security tests | CI run #350 succeeded | Passed for checked source/test revision |
| Synthetic PostgreSQL privilege/RLS rehearsals | CI run #350 succeeded | Passed as synthetic fixtures only |
| Hybrid company-finance RLS rehearsal | CI run #350 succeeded | Passed as synthetic fixture only |
| Actual recovered Supabase schema integration | No complete restorable baseline | Blocked |
| Authenticated Data API policy matrix | No faithful disposable restore | Blocked |
| Payment RPC direct-invocation authorization | RPC bodies/schema not restored in repository test environment | Blocked |
| Two-session payment concurrency and failure injection | Synthetic rehearsals exist, not against recovered deployed definitions | Not production-equivalent; blocked for acceptance |

CI run #350: https://github.com/ebi02060808/mongol-metal-ai/actions/runs/51247592229

A successful synthetic rehearsal does not prove deployed Supabase policy or payment behavior.

## 7. Implementation gate

Do not change finance dashboard owner filters, write paths, RLS, grants, RPCs, triggers or historical data until all of the following exist:

1. Verified schema-only export or complete original migration archive, including manual changes where applicable.
2. Exact policy expressions, effective grants/default privileges, role memberships, and function/trigger definitions.
3. Disposable Supabase-compatible restore using synthetic Company A/B identities and records.
4. Passing authenticated Data API and service-role RPC tests for owner scope, actor attribution, capabilities, cross-company isolation, rollback, idempotency and concurrency.
5. Reviewed mapping plan for existing finance rows and a reversible migration/backfill design.

If the original migration archive is unavailable, a sanitized schema-only recovery from production is a separate task requiring separate explicit authorization. This report does not grant permission to read production.

## 8. Safety boundary

Documentation only. No production Supabase connection/query, production data/schema/policy/grant/Auth change, deployment, Meta live call, QPay flow or Vercel configuration change was performed.

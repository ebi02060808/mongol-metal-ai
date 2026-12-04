# Legacy API multi-company cutover gate

Date: 2026-12-04
Branch: `messenger-webhook-event-contracts`
Status: PRE-INTEGRATION GATE. Documentation only. No production route, database, token, or deployment changes.

## Decision

**NO-GO: do not replace the legacy owner-scoped API authorization path yet.**

The API source-contract tests now pass, but they prove only that selected legacy safeguards remain present in the checked source. They do not prove tenant isolation. The live Supabase project still has no `companies`, `company_members`, or `company_integrations` tables, and business tables do not carry a `company_id`. The current Messenger session key is `sender_id`; it cannot safely distinguish the same sender across different companies or Pages.

## Evidence required before any route is switched

| Gate | Required evidence | Current disposition |
|---|---|---|
| Tenant foundation | Reviewed companies, memberships, Page connections, unique constraints, RLS, and status lifecycle in an isolated database | BLOCKED — not present in live schema |
| Legacy owner mapping | Unique, reviewed owner-to-company registry; no missing, duplicate, or conflicting mappings | DESIGN ONLY — no registry exists |
| Business-row ownership | Reconciled company ownership for orders, history, finance, settings, monitor markers, and Storage objects | NOT PROVEN |
| Messenger identity | Page + company + sender conversation key; verified order/photo relationships; resolve UUID photo order_id vs bigint orders.id mismatch | BLOCKED — current schema lacks scope |
| Page token routing | Exactly one active Page connection per verified webhook Page ID; encrypted server-only token lookup; no global-token fallback | NOT WIRED — webhook still uses legacy global token |
| Authorization parity | Route-specific old-vs-new decision tests for roles, capabilities, assignments, status transitions, payments, and admin-only actions | PARTIAL — pure helper and static source tests only |
| Database enforcement | RLS negative tests, RPC grants/identity checks, Storage ownership tests, uniqueness/concurrency tests | NOT RUN |
| Status/payment atomicity | Move confirmation/completion multi-write flows into one transaction; enforce idempotency and test concurrent requests | PARTIAL — existing employee-payment and final-balance RPCs were previously audited as transactional; `update-order-status` confirmation/completion still uses separate writes. New design: `docs/ORDER_STATUS_ATOMIC_RPC_DESIGN.md` |
| Payment RPC verification | Re-check current RPC definitions, grants, and concurrent behavior in an isolated DB | BLOCKED — previous live audit exists, but current read-only Supabase catalog connection fails with `28P01`; no new live verification performed |
| Operational safety | Idempotency, audit trail, retry/outbox behavior, rollback and recovery rehearsal | DESIGN / PARTIAL |

## Safe migration sequence

1. Approve the tenant schema design and rehearse it in an isolated database, not the production project.
2. Create and validate the unique legacy-owner-to-company mapping in that isolated environment.
3. Reconcile every legacy row and file; quarantine unresolved Messenger/photo relationships rather than guessing.
4. Add company-scoped repository functions that require a server-resolved access context. Never accept role, permission, owner, or company membership as client authority.
5. For one low-risk read route, add a parallel implementation and compare old/new results using synthetic and approved anonymized fixtures.
6. Add write-route parity tests, including assignment, finance atomicity, no-rollback workflow, duplicate requests, and failure compensation.
7. Verify RLS, RPC, Storage, and webhook Page routing independently.
8. Require explicit approval before a production migration, route cutover, Meta webhook change, or deployment. Keep the legacy route available for a tested rollback window.

## Route-specific order

Recommended order after all foundation gates pass:
1. Read-only staff/customer lookup and admin monitor, after every query is company-scoped.
2. Order/photo read routes, only after photo/order/Storage ownership is reconciled.
3. Work-progress route, preserving production → assembly → installation rules.
4. Order-status route, preserving assignment, confirmation, payment, completion, and admin-only balance controls.
5. Payment route, only after RPC identity, company scope, idempotency, and atomic accounting are proven.
6. Quote/PDF route, only after company-specific Page token selection and Storage ownership are ready.
7. Meta webhook last, with verified Page-ID routing and no global-token fallback.

## Current test evidence

- Latest full branch CI run `47328814679` completed successfully on commit `49c1086ec32352d9ea4c469096fb6f92220f485f`.
- The workflow installed runtime dependencies, verified the dependency tree, ran `npm audit --omit=dev` with 0 vulnerabilities, syntax-checked all `api/*.js` and `lib/*.js` files, and ran every `tests/*.test.js` file: **245 tests passed, 0 failed**.
- Coverage includes pure tenant/membership contracts, legacy permission mapping, Messenger routing/idempotency contracts, static authorization checks across legacy APIs, mocked photo API handlers, bigint boundary checks (including the legacy status and payment APIs), webhook privacy/signature-order checks, and a jsPDF output smoke test.
- The legacy status and employee-payment routes now normalize incoming PostgreSQL bigint order IDs as canonical decimal strings; they no longer rely on lossy JavaScript `Number` conversion. This was added to the static route contract and passed in the latest full CI run.
- These tests are synthetic Node tests and mocked handlers. They are not live route-to-Supabase, PostgreSQL, RLS, RPC, Storage, concurrency, or full tenant-isolation integration tests.

## Explicit non-actions

- No production API route was changed.
- No Supabase table, column, constraint, index, RLS policy, RPC, trigger, or Storage policy was changed.
- No Page token, Meta webhook setting, or deployment was changed.
- No paid Supabase branch/project or other paid infrastructure was created.

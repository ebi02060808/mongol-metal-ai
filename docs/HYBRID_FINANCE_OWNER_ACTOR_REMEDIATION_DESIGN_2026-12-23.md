# Hybrid Finance Owner / Actor Remediation Design — 2026-12-23

Branch: `company-foundation-isolated-rehearsal`

Status: repository-only design. No application behavior, database schema, production data, credentials, integrations or deployment changed.

## 1. Confirmed mismatch

Static inspection of `dashboard.html` shows:

- `loadFinance()` selects `finance_entries` using `user_id = session.user.id`.
- The same function selects company orders using `user_id = currentOwnerUserId`.
- Manual finance entry creation sets both `user_id` and `created_by` to `session.user.id`.
- Mark-paid and delete operations filter finance rows by the signed-in session user ID.

This makes the current finance UI actor-scoped in places where the selected product model requires a company-wide ledger with per-actor accountability. It is a confirmed source-level mismatch; the actual data exposure/write effect depends on the unrecovered database policies and deployed schema.

## 2. Target identity contract

| Field / concept | Required meaning |
|---|---|
| Ledger owner scope | Stable canonical company owner or company identifier resolved from trusted membership data |
| Actor | Authenticated JWT user ID; immutable attribution for who performed the action |
| Order scope | Company owner/company derived from the stored order, not accepted from the browser |
| Capability | Server/database-verified permission for the requested operation |

For the current schema, `finance_entries.user_id` may already have constraints, historical meaning and uniqueness semantics. Do not assume it can safely be changed from actor ID to owner ID until the exact DDL, indexes, RLS policies, triggers, grants and existing rows are recovered. A dedicated `company_id` may ultimately be preferable, but that is a schema decision, not a pre-approved migration.

## 3. Safe remediation shape (design only)

1. Resolve the authenticated actor from the verified session on the server.
2. Resolve the canonical company/ledger scope from trusted active membership/admin records on the server.
3. For an order-linked entry, load the order and verify its company scope matches the resolved ledger scope.
4. Persist ledger ownership separately from actor attribution. Never accept either identity as authoritative merely because it appears in a request body.
5. Route finance reads and mutations through one consistent company-scope contract. Employee visibility remains capability/assignment-limited; it must not imply company-wide ledger access.
6. Enforce authorization in database policies and/or narrowly scoped server-side RPCs. Browser role checks and hidden controls remain presentation only.
7. Preserve audit history. Prefer audited correction/reversal over hard deletion once a financial event has been committed.
8. Make the financial write, balance change and required audit event atomic and idempotent.

No direct browser-side replacement of `session.user.id` with `currentOwnerUserId` is approved as a complete fix: that value must be trusted and validated server-side, and the database policies must agree.

## 4. Required tests before implementation

Use a disposable Supabase-compatible environment restored from the exact schema and policies. Seed two companies, one admin and at least two employees per company.

| ID | Scenario | Expected |
|---|---|---|
| OWN-A01 | Admin and employee from one company view company ledger | Admin gets consolidated scope; employee gets only explicitly authorized scope |
| OWN-A02 | Employee submits forged owner/company ID | Server ignores/rejects it; no cross-company read/write |
| OWN-A03 | Employee creates permitted entry | Ledger owner is canonical company; actor is authenticated employee |
| OWN-A04 | Admin creates entry while admin ID differs from canonical owner ID | Same company ledger scope; actor remains admin |
| OWN-A05 | Order-linked entry references another company's order | Atomic rejection; no ledger, order or history mutation |
| OWN-A06 | Mark-paid targets another company's row by ID | No mutation and no disclosure |
| OWN-A07 | Delete targets an existing financial event | Denied or handled through an explicitly audited correction flow |
| OWN-A08 | Employee has no finance capability | Write denied even if UI endpoint is called directly |
| OWN-A09 | Stale/revoked membership | Access denied immediately |
| OWN-A10 | Concurrent duplicate requests | Exactly one financial effect and one required audit event |
| OWN-A11 | Company totals, exports and detail screens | Same canonical scope and documented accounting rules |
| OWN-A12 | Empty/error/zero-row mutation result | UI never reports success for a failed or unapplied mutation |

Tests must exercise both authenticated Data API/RLS paths and service-role RPC paths. Synthetic SQL rehearsals alone are insufficient.

## 5. Blocking evidence

Before changing application code or writing a migration, recover:

- Exact table DDL, column defaults, constraints, indexes and foreign keys.
- All `finance_entries` and `orders` RLS policies, including full USING and WITH CHECK expressions.
- Table/column/function grants, default privileges and role membership.
- Full definitions and ownership/security settings of relevant RPCs and triggers.
- A sanitized schema-only export or original migration SQL sufficient to restore a disposable test database.
- A safe mapping of existing finance rows to company owner and creator, including null, stale and ambiguous records.

The historical schema inventory is not current proof. No production connection or read was used for this design.

## 6. Exit criteria

Do not implement until the blocking evidence is complete and a disposable database reproduces the real schema. Do not declare the hybrid finance feature complete until all OWN-A tests pass against real policies/functions, existing rows are reconciled, and regression tests cover dashboard totals, exports, order payment and staff permissions.

## 7. Change boundary

This document is a design artifact only. It does not authorize or perform production reads, production writes, schema migrations, live Meta/QPay operations, Vercel configuration changes or deployment.

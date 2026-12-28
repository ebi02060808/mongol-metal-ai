# Live Supabase Findings → Disposable Test Matrix (2026-12-28)

## Purpose

Translate the read-only production metadata observations from 2026-12-28 into a reproducible, isolated validation plan for the selected hybrid company-finance model.

This document is a test specification only. It does not authorize or perform production changes.

## Safety boundary

- Target only a disposable Supabase project or a local PostgreSQL instance restored from a verified schema-only export.
- Use synthetic users, companies, orders, payments, and storage objects.
- Do not read customer rows or copy production customer data.
- Do not invoke production RPCs, Data API writes, Auth flows, Meta webhooks, QPay callbacks, or deployment workflows.
- Do not alter production grants, RLS policies, functions, Auth settings, Storage settings, Vercel settings, or secrets.
- Require a separate explicit approval before any production migration or deployment.

## Current live metadata observations to validate

The 2026-12-28 read-only inspection observed nine public application tables with RLS enabled:
orders, admin_users, finance_entries, order_history, company_settings, admin_monitor_reads, messenger_sessions, messenger_order_items, and messenger_order_photos.

The catalog reported TRUNCATE grants to anon and/or authenticated on:
- admin_users (anon, authenticated)
- messenger_order_items (anon, authenticated)
- messenger_order_photos (anon, authenticated)
- messenger_sessions (anon, authenticated)
- orders (anon, authenticated)
- company_settings (authenticated)

The catalog also reported broader-than-needed table grants on Messenger tables. RLS does not filter TRUNCATE; the effective exposure must be established in an isolated environment by checking role reachability and effective privileges. These observations are not evidence that an exploit occurred.

Two payment RPC definitions were recovered:
- receive_assigned_order_payment(bigint, uuid, numeric, date, text): SECURITY INVOKER; EXECUTE reported for postgres and service_role; locks assigned order; checks employee membership and payment capability; writes finance, order balance, and history in one function transaction; no request idempotency key.
- mark_order_unpaid_balance_paid(bigint, uuid, uuid, date): SECURITY INVOKER; EXECUTE reported for postgres and service_role; locks order; requires completed status; records outstanding balance and clears it in one function transaction.

The security linter reported leaked-password protection disabled. No setting was changed.

## Test environment entry gate

Do not begin database behavior tests until all of the following are available:
1. Verified schema-only export or complete, ordered migration SQL archive.
2. Exact table definitions, indexes, constraints, triggers, policies (USING and WITH CHECK), grants, default privileges, role memberships, and function definitions/owners/security/search paths/EXECUTE ACLs.
3. Successful restore into a disposable database.
4. Synthetic Company A and Company B, each with one admin and at least two staff accounts.
5. A documented reset procedure that destroys only disposable test data.

If any item is missing, record the scenario as BLOCKED rather than substituting synthetic assumptions for unknown production definitions.

## Test matrix

### A. Effective privilege and RLS boundaries

| ID | Scenario | Expected result |
|---|---|---|
| ACL-01 | Inspect effective TRUNCATE privilege for anon and authenticated on every public application table | Record exact effective privilege and inheritance path; no assumption from RLS |
| ACL-02 | Attempt TRUNCATE in disposable DB as anon on each table where the catalog showed a grant | Denied after least-privilege remediation; before remediation, record actual outcome only in disposable DB |
| ACL-03 | Attempt TRUNCATE as authenticated on each table where the catalog showed a grant | Denied after least-privilege remediation |
| ACL-04 | Check has_table_privilege, role membership, default privileges, and schema USAGE together | Effective access matches the intended least-privilege matrix |
| ACL-05 | Verify Messenger table grants for anon/authenticated | Only required roles retain required table privileges; RLS remains an independent row-level boundary |
| ACL-06 | Verify service-role credentials are absent from browser bundles and client-visible configuration | No service-role secret is exposed |

### B. Company isolation

| ID | Scenario | Expected result |
|---|---|---|
| TEN-01 | Company A admin reads Company A orders and finance | Only Company A records returned |
| TEN-02 | Company A staff attempts to read Company B orders and finance by changing IDs/filters | No Company B data returned |
| TEN-03 | Company A user attempts insert/update/delete with Company B owner ID | Denied or safely constrained to canonical Company A scope |
| TEN-04 | Staff membership lookup resolves canonical owner_user_id server-side | Client-supplied owner/company IDs are ignored |
| TEN-05 | Company A and B use identical order IDs in separate fixtures where schema permits | No cross-company collision or leakage |
| TEN-06 | Company A admin updates settings while Company B reads settings | Settings remain tenant-isolated |

### C. Hybrid finance owner/actor model

| ID | Scenario | Expected result |
|---|---|---|
| FIN-01 | Staff member records a payment for an assigned Company A order | Ledger user_id is canonical Company A owner; created_by is authenticated staff actor |
| FIN-02 | Admin records a manual Company A expense | Ledger owner is Company A; actor is the admin |
| FIN-03 | Staff without can_receive_payments invokes payment route | Denied; no ledger/order/history mutation |
| FIN-04 | Staff with capability attempts payment on an unassigned order | Denied; no mutation |
| FIN-05 | Company A user forges Company B owner ID in request body | Server resolves canonical owner; no Company B write |
| FIN-06 | Admin views consolidated Company A ledger | All authorized Company A transactions visible, including staff-created entries |
| FIN-07 | Company B admin queries consolidated ledger | Company A transactions never visible |
| FIN-08 | One payment creates one finance entry and one corresponding history event | No duplicate income row or duplicate event |

### D. Payment RPC authorization and atomicity

| ID | Scenario | Expected result |
|---|---|---|
| PAY-01 | anon directly executes either payment RPC | Denied |
| PAY-02 | authenticated directly executes either payment RPC | Denied unless a deliberate, separately reviewed grant is introduced |
| PAY-03 | Service-role route passes authenticated actor identity | Actor is derived from verified bearer token, not request body |
| PAY-04 | Payment amount is zero, negative, above outstanding balance, or malformed | Rejected with no partial writes |
| PAY-05 | Employee payment RPC called for non-assigned order | Rejected with no partial writes |
| PAY-06 | Balance RPC called for non-completed order | Rejected with no partial writes |
| PAY-07 | Failure during finance insert/order update/history insert | Entire RPC transaction rolls back |
| PAY-08 | Two simultaneous payments target the same outstanding balance | Row lock prevents overpayment; resulting ledger and balance reconcile |
| PAY-09 | Same request is retried after a successful response was lost | Exactly one logical payment is recorded once an idempotency contract is implemented |
| PAY-10 | Same idempotency key is reused with different amount/order payload | Rejected as a key/payload conflict |
| PAY-11 | Two different keys represent two legitimate partial payments | Both accepted only within remaining balance |
| PAY-12 | Balance-paid operation is retried | One balance-income entry and one history event only |

### E. Dashboard and API integration

| ID | Scenario | Expected result |
|---|---|---|
| UI-01 | Company admin opens finance dashboard | Query uses canonical company owner scope, not the signed-in admin's personal auth ID |
| UI-02 | Staff opens finance view with limited permission | Only explicitly permitted records/actions are available |
| UI-03 | Manual finance insert/update/delete is attempted from browser | Database authorization independently enforces role, owner, and capability |
| UI-04 | API route receives forged actor, owner, or company IDs | Server ignores forged identity and resolves trusted identity from auth/membership |
| UI-05 | Status transition and associated finance write fail midway | No inconsistent partial completion; transaction or durable idempotent workflow guarantees recovery |

## Acceptance criteria

A test section passes only when:
- It runs against the restored disposable schema, not only a mocked repository fixture.
- It uses authenticated role sessions where applicable, not only a database owner session.
- It verifies both the returned result and the absence of unauthorized side effects.
- It captures SQLSTATE/error category and before/after row counts for synthetic fixtures.
- It is repeatable from a clean reset.
- Company A/B isolation and concurrent payment scenarios pass in separate sessions/processes.

## Remediation order after test baseline

1. Reconcile exact schema and role/grant inventory.
2. Review and propose removal of unnecessary TRUNCATE and broad Messenger grants.
3. Test the proposed grant changes in disposable DB.
4. Add request idempotency for employee payment operations and any retryable confirmation/completion workflows.
5. Align dashboard finance reads/writes to canonical company owner scope while preserving actor attribution.
6. Move multi-step finance/status/history mutations into atomic database operations or a durable, idempotent workflow.
7. Re-run the complete RLS, privilege, company isolation, payment atomicity, idempotency, and concurrency suite.

No production fix should be copied from this plan until the disposable tests pass, the migration is reviewed, and separate production-change approval is obtained.

## Status

- Live metadata inspection: completed read-only on 2026-12-28.
- Disposable schema restore: blocked pending verified schema export or complete migration archive.
- Authenticated Data API tests: blocked.
- Direct payment RPC tests: blocked.
- Two-session payment concurrency tests: blocked.
- Production changes: none.

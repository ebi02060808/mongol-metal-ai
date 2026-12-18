# Multi-company implementation sequence — 2026-12-18

**Branch:** `company-foundation-isolated-rehearsal`  
**Latest verified commit before this document:** `6707c7b8c1e520d6d09f53107d94c7bf28263e66`  
**CI run:** [50325966324](https://github.com/ebi02060808/mongol-metal-ai/actions/runs/50325966324) — Node and PostgreSQL jobs succeeded.  
**Status:** implementation planning and source inspection only; no production cutover.

## 1. Current verified boundary

The latest isolated CI run passed:
- Node dependency, syntax, audit, contract and security tests.
- Synthetic PostgreSQL privilege, tenant RLS, company graph, Page receipt, Messenger Storage, outbox, reservation, payment and order-completion rehearsals.

These tests validate the synthetic fixtures and SQL contracts in the workflow. They do not validate the hosted production schema, active route wiring, live Storage policies, Meta Page credentials, or live data reconciliation.

The existing `lib/company-access.js` and `lib/server-company-access.js` are still contract/helper code. The latter explicitly expects `companies` and `company_members`, which have not been established in the production schema inventory. Do not import it into live API routes until the schema and data-access contract exist in a disposable environment.

## 2. First-company migration principle

Mongol Metal remains the existing first tenant. Preserve existing user IDs, order IDs, finance values, status history, staff permissions, PDFs and Messenger records. Add company ownership in parallel only after a verified schema snapshot is restored to an isolated database. Do not rename or remove legacy ownership fields during the first cutover.

A row or file with ambiguous ownership must be quarantined and reported; never infer its company from a display name, phone number, timestamp, or the first admin returned by a query.

## 3. Source-confirmed implementation order

| Order | Component | Existing blocker | Required company boundary | Gate |
|---|---|---|---|---|
| 0 | Schema + membership foundation | Proposed tables are not in the last recorded live schema inventory | Companies, active memberships, role/capabilities, company status; deny-by-default grants/RLS | Disposable schema restored and full DDL/policies/grants reviewed |
| 1 | Read-only staff list in `api/manage-staff.js` | Uses `admin_users.owner_user_id` and legacy role | Staff rows must be members of the selected trusted company; require `staff.view` | A cannot list B; existing Mongol Metal staff list regression passes |
| 2 | Admin monitor | Legacy owner filters | Company-scoped orders/history/finance and report capability | Cross-company IDs and filters fail closed |
| 3 | Photo status + photo reads | Legacy owner and sender mapping; privileged signed URL | Verify company → order → Page/session → photo → exact private object before signing | Cross-company order/photo/session/path all denied |
| 4 | Work progress | Legacy owner and boolean permissions | Company-scoped order plus exact production/assembly/installation capability | Existing workflow sequence and no-rollback tests pass |
| 5 | Staff mutation/assignment | Target staff checked by legacy owner | Target must be an active member of same company; actor needs staff-management capability | Cross-company target and suspended membership denied |
| 6 | Order status | Legacy owner, multiple writes, global Page token for notification | Company-scoped transition, actor capability, atomic finance/history side effects | Existing order workflow, history, idempotency and atomicity regressions pass |
| 7 | Employee payment | Legacy owner and existing payment RPC | RPC validates authenticated actor membership, company, assignment, order, amount and outstanding balance atomically | Existing payment RPC grants preserved; concurrency/idempotency tests pass |
| 8 | Quote PDF + Messenger send | Phone-only conversation matching and global `PAGE_ACCESS_TOKEN` | Company + connected Page + conversation identity; server-held company token | Two-company/two-Page tests pass; private PDF ownership verified |
| 9 | Webhook | No verified receiving Page → company selection in active handler | Verify signature first; resolve event Page ID to exactly one active integration; no global-token fallback | Unknown, inactive, duplicate Page and duplicate event fail closed |
| 10 | Browser/dashboard | Direct Supabase reads/writes and legacy owner state | Trusted selected company plus matching RLS; sensitive writes moved behind scoped APIs | Tampering with company IDs, row IDs, filters and request bodies cannot cross tenants |

## 4. Non-negotiable implementation rules

1. Authenticate the request with Supabase Auth; do not authorize from browser state or editable user metadata.
2. Resolve membership from trusted server-side database state. Never accept client-supplied role, permissions, owner ID, or company membership.
3. If a user belongs to multiple companies, require an explicit company selection and verify active membership for that company.
4. Include the trusted company ID in every parent query and every child read/write. Verify parent-child company consistency.
5. Service-role routes bypass ordinary RLS; they must enforce company authorization themselves.
6. RLS policies must cover SELECT, INSERT, UPDATE with both USING and WITH CHECK, and DELETE as applicable. Review SQL grants separately; RLS does not filter TRUNCATE.
7. Never store raw Meta Page tokens in browser-readable tables, responses, logs, or repository files.
8. Keep Messenger photos and quote PDFs private; derive storage paths on the server and verify the entire company/order/file relationship before signing.
9. Preserve existing financial amounts and transaction boundaries. Do not change payment logic as part of a low-risk read-route slice.
10. Keep all legacy routes unchanged until a tested replacement and rollback path exist.

## 5. Next executable work — still isolated

Before wiring the company helper into any API:
1. Obtain a complete, current schema snapshot (tables, columns, keys, constraints, indexes, policies, grants, functions, triggers, Storage buckets/policies) through an approved read-only process.
2. Restore that schema into a separate disposable database with synthetic identities and synthetic rows only. A synthetic hand-built schema is not a substitute for the actual schema.
3. Compare the restored schema with the snapshot and resolve missing dependencies.
4. Rehearse the proposed foundation DDL there; verify RLS, grants, foreign keys and existing legacy queries.
5. Run a dry-run reconciliation for each table and Storage object, reporting matched, unmatched, ambiguous and orphaned counts without modifying rows.
6. Only after these gates pass, implement the first API slice: read-only staff listing. Keep staff mutation disabled until same-company target membership is tested.

If an isolated database and complete schema snapshot are not available, stop at source review and synthetic tests. Do not improvise against production.

## 6. Explicitly out of scope without renewed approval

- No production SQL, migration, DDL/DML, RLS, grant, RPC, trigger, Auth, Storage or data changes.
- No API route cutover or dashboard behavior change.
- No Meta live Page connection, token change, webhook configuration or live send.
- No QPay/live payment action.
- No merge to the production branch, Vercel deployment, or production onboarding.

**Current decision: NO-GO for multi-company production onboarding.** The successful CI run is a useful design gate, not production authorization or proof of end-to-end tenant isolation.

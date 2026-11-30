# Multi-company migration map and isolation test plan

Branch: `multi-company-foundation`
Date: 2026-11-30
Status: DESIGN ONLY — no SQL has been executed.

## 1. Migration principles

- The current Mongol Metal AI production system remains unchanged during design.
- Preserve all existing primary keys, timestamps, amounts, statuses, quote data, history, photos, PDFs, and staff permissions.
- Do not replace legacy `user_id` / `owner_user_id` columns in the first migration.
- Add company scope in parallel, verify it, then consider legacy cleanup only in a later approved project.
- Never infer ownership from a person's name, phone, Messenger sender ID, or a row count alone.
- Any unresolved row blocks the migration; do not silently assign it to the first company.

## 2. Existing-to-future mapping

| Existing resource | Future company scope | Required verification before backfill |
|---|---|---|
| `admin_users` | `company_members` | Map exact Auth user, legacy owner, role, status, and each permission. Preserve original row for compatibility. |
| `orders` | `company_id` | Verify each order's `user_id` matches the approved legacy owner. Preserve order ID and all order fields. |
| `order_history` | `company_id` | Resolve `order_id`; verify history owner agrees with the linked order. Orphan or conflicting history rows block migration. |
| `finance_entries` | `company_id` | Verify owner and optional `order_id`; reconcile totals by entry type, date, and payment status. Do not alter financial calculations. |
| `company_settings` | `company_id` | Verify existing settings owner and ensure one intended first-company settings record. |
| `messenger_sessions` | `company_id` + integration reference | Verify Page ID, session identity, and company Page mapping. Do not assign based only on current single-row count. |
| `messenger_order_items` | `company_id` | Trace to verified session and/or order. Investigate any item without a reliable parent. |
| `messenger_order_photos` | `company_id` | Trace to verified session/order and confirm object path ownership. |
| `admin_monitor_reads` | `company_id` | Verify the admin identity and intended company scope for each monitor state. |
| Storage: `messenger-photos` | Company-aware object path or verified metadata mapping | Enumerate every object; map to photo/order/session; verify signed URL access rules. Keep bucket private. |
| Storage: `quote-pdfs` | Company-aware object path or verified metadata mapping | Enumerate every object; map to order and company; verify download authorization. Keep bucket private. |
| RPCs/triggers | Resolve company from verified parent record | Update payment RPCs, order-history triggers, and creator-assignment triggers only after their behavior is fully tested. |
| API routes | Server-derived company context | Update every route that reads/writes company data; service-role routes must enforce membership and permission themselves. |

## 3. Proposed safe migration sequence

### Stage 0 — baseline capture
In a separate approved rehearsal environment, capture counts and checksums/aggregates for each table, financial totals, status counts, staff permissions, Messenger relationships, and Storage object inventory. Do not store personal identifiers or secrets in repository documentation.

### Stage 1 — foundation schema
Create the company and membership structures in development only. Add indexes and constraints. Add no destructive changes. Define a single canonical helper for checking active membership and role.

### Stage 2 — first company and member mapping
Create one test company representing Mongol Metal. Map the verified current owner/admin and employee to company memberships. Compare every permission. Do not migrate transactional data until membership mapping is approved.

### Stage 3 — parallel company ownership
Add nullable `company_id` columns to the existing company-owned tables in development. Backfill using explicit verified joins. Keep legacy columns intact. Add indexes and only then add appropriate NOT NULL/foreign-key constraints after reconciliation succeeds.

### Stage 4 — RLS and API transition
Implement and test company-aware RLS. Update server routes, browser queries, RPCs, triggers, Storage authorization, and Messenger Page routing. Do not temporarily disable RLS to make the migration pass.

### Stage 5 — dual verification
Compare before/after:
- row counts by table;
- order IDs and status totals;
- finance totals grouped by entry type, payment status, and date;
- order-to-history and order-to-finance relationships;
- staff role/permission matrix;
- Messenger session/item/photo relationships;
- Storage object counts and order links;
- PDF and photo access using authorized and unauthorized test accounts.

### Stage 6 — controlled release
Only after an isolated test database, backup, rollback plan, security review, and explicit owner approval may a production migration be scheduled. Deploy code and schema in a coordinated, reversible sequence. Keep legacy ownership fields until a later verified cleanup.

## 4. Two-company isolation test matrix

Create Company A and Company B with separate owner, admin, employee, customer, order, finance, Messenger Page, and private files. Use synthetic test data only.

| Test | Company A user | Company B user | Expected result |
|---|---|---|---|
| List orders | Read A only | Read B only | No cross-company rows |
| Read known foreign order ID | Denied / not found | Denied / not found | No record disclosure |
| Change foreign order status | Denied | Denied | No update |
| Create order with forged B company ID | Rejected unless active B membership is verified | Rejected unless active B membership is verified | Browser-supplied ID grants no access |
| Read finance entries and reports | A totals only | B totals only | No cross-company totals |
| Receive payment on foreign order | Denied | Denied | No finance row or balance change |
| Read order history | A history only | B history only | No cross-company history |
| Assign employee from other company | Denied | Denied | Membership must match company |
| Read Messenger sessions/items/photos | A Page data only | B Page data only | Page and company scope enforced |
| Send Messenger reply | Only through A's connected Page | Only through B's connected Page | No global Page token |
| Download foreign photo/PDF | Denied | Denied | Private Storage remains private |
| Guess Storage object path | Denied | Denied | Path secrecy is not authorization |
| Enable/disable a module | Own company admin only | Own company admin only | Explicit admin permission |
| Change integration token/config | Own company admin with re-auth/approval | Own company admin with re-auth/approval | Secrets never returned to browser |
| Platform support access | No implicit business-data access | No implicit business-data access | Explicit, time-bound, audited support grant |
| Delete/close company | Requires explicit high-privilege workflow | Requires explicit high-privilege workflow | No accidental cascade deletion |

## 5. Regression tests for existing Mongol Metal behavior

- Create, edit, confirm, and progress an order through the existing required stages.
- Verify employee assignment and each existing permission.
- Record advance payment, partial payment, and final payment; compare paid and unpaid balances.
- Confirm finance entries and reports retain their current calculations.
- Generate and download quote PDF.
- Receive Messenger text, photo, and quote/PDF requests; verify correct session and order association.
- Confirm existing photo and PDF objects remain accessible to authorized Mongol Metal staff only.
- Confirm no duplicate order/history/finance rows are created by backfill or webhook retries.

## 6. Release gates — all must pass

1. Every existing row has exactly one verified company scope.
2. No orphan history, finance, Messenger, or Storage references remain unresolved.
3. Counts, financial aggregates, staff permissions, and workflow regression results match baseline.
4. Company A/B positive and negative authorization tests all pass at API, RLS, RPC, and Storage layers.
5. Webhook events route by verified Page ID to the correct company.
6. Backup and rollback have been rehearsed.
7. The project owner explicitly approves the production migration and deployment.

## 7. Explicit non-actions

This is a design and test document only. No production data was read or changed as part of creating this file. No SQL, schema migration, policy update, API code change, Page connection, or deployment was performed.

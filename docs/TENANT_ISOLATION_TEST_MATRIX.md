# Tenant isolation test matrix

Date: 2026-11-30
Branch: `messenger-webhook-event-contracts`
Status: TEST SPECIFICATION ONLY — not executed against Supabase.

## Why this is not executable SQL yet

The live project currently has no `companies`, `company_members`, or `company_integrations` tables, and existing business tables do not have `company_id`. The company foundation SQL and RLS matrix are review drafts. Writing runnable RLS assertions now would require guessing table/policy/function names or pretending the policies already exist.

This document defines the required test cases. Convert them into SQL/PgTAP and API integration tests only after the final schema and policies exist in an isolated database.

## Synthetic fixture

| Fixture | Company | User | Role/status | Expected |
|---|---|---|---|---|
| A-owner | Company A | user-a | owner / active | Full approved A capabilities |
| A-employee | Company A | user-a2 | employee / active | Assigned-order and granted capabilities only |
| B-owner | Company B | user-b | owner / active | Full approved B capabilities |
| No-member | none | user-x | no membership | Deny all tenant data |
| A-disabled | Company A | user-a3 | employee / disabled | Deny tenant data |
| A-suspended | Company A | user-a4 | owner / active, company suspended | Deny ordinary business access |

All identifiers, names, orders, amounts, sender IDs, and files must be synthetic. Do not copy production customer or financial data.

## Database/RLS tests

| ID | Actor | Attempt | Expected result |
|---|---|---|---|
| RLS-01 | A-owner | SELECT Company A row | Allow |
| RLS-02 | A-owner | SELECT Company B row by known UUID | Zero rows / deny |
| RLS-03 | B-owner | SELECT Company A row by known UUID | Zero rows / deny |
| RLS-04 | user-x | SELECT either company's rows | Zero rows / deny |
| RLS-05 | A-disabled | SELECT Company A rows | Zero rows / deny |
| RLS-06 | A-owner | INSERT row with Company A ID | Allow only with create capability |
| RLS-07 | A-owner | INSERT row with Company B ID | Deny |
| RLS-08 | A-owner | UPDATE Company A row and change company_id to B | Deny by WITH CHECK |
| RLS-09 | A-employee | UPDATE an unassigned Company A order | Deny |
| RLS-10 | A-owner | DELETE financial/history rows | Deny by default |
| RLS-11 | A-owner | Read Company A finance | Allow only with finance.read |
| RLS-12 | A-employee | Read finance without finance.read | Deny |
| RLS-13 | authenticated user | Call privileged RPC with another actor's ID | Deny; actor must bind to verified auth identity |
| RLS-14 | A-owner | Read another company's Storage object or request signed URL | Deny |
| RLS-15 | user-x | Access exposed table without membership | Deny even though role is authenticated |

For UPDATE policies, test both the old-row predicate and resulting-row predicate. Confirm the user cannot move a row to another tenant. Confirm SELECT policies exist where UPDATE requires row visibility.

## Messenger tests

| ID | Scenario | Expected result |
|---|---|---|
| MSG-01 | Same sender ID writes to Page A and Page B | Two separate conversations |
| MSG-02 | Page A webhook event routed to Page B connection | Reject |
| MSG-03 | Page connection is revoked | Reject new processing |
| MSG-04 | Unknown Page ID | Reject; no global-token fallback |
| MSG-05 | Duplicate provider event key on same Page | One receipt; duplicate is idempotent |
| MSG-06 | Same provider event key on different Pages | Separate scoped receipts |
| MSG-07 | Two active integrations claim same Page ID | Constraint/connection flow prevents ambiguity |
| MSG-08 | Page token requested from browser/client response | Never returned |
| MSG-09 | Same sender ID but different company/Page | No cross-company conversation lookup |
| MSG-10 | Messenger photo references an unresolved legacy order | Quarantine; do not guess the order |

## Legacy data reconciliation tests

| ID | Scenario | Expected result |
|---|---|---|
| MAP-01 | Legacy owner maps to exactly one company | Candidate mapping accepted for review |
| MAP-02 | Legacy owner has no company mapping | Stop and quarantine |
| MAP-03 | Legacy owner maps to multiple companies | Stop and quarantine |
| MAP-04 | History row parent order belongs to another company | Stop and report mismatch |
| MAP-05 | Finance row owner conflicts with parent order owner | Stop and report mismatch |
| MAP-06 | Photo UUID does not resolve to verified order mapping | Quarantine; no cast/join guess |
| MAP-07 | Staff assignment points outside the company | Deny and report |
| MAP-08 | Baseline counts/finance aggregates change after dry run | Fail reconciliation |

## API authorization parity tests

For each route, run the same fixture through the legacy and proposed company-aware policy and compare allow/deny outcomes:

- `api/manage-staff.js`
- `api/admin-monitor.js`
- `api/get-order-photos.js`
- `api/get-order-photo-statuses.js`
- `api/update-work-progress.js`
- `api/update-order-status.js`
- `api/receive-order-payment.js`
- `api/send-quote-pdf.js`
- `api/webhook.js`

Required cases include admin vs employee, assigned vs unassigned order, missing capability, suspended membership/company, wrong company, invalid stage transition, duplicate payment request, and forged client-supplied actor/company IDs.

The webhook must be tested separately because it is provider-authenticated rather than a normal user session. It must verify the raw-body signature, resolve exactly one active Page connection, and use only that Page's server-side secret reference.

## Pass criteria

- Every negative cross-company test is denied at the database boundary, not merely hidden by the UI.
- Every API route checks authenticated actor, active membership, company status, capability, and parent-record ownership.
- No role or company ID supplied by the browser can elevate access.
- All existing Mongol Metal workflow and financial regression tests remain green.
- Duplicate webhook/payment requests are safe under concurrent delivery.
- Reconciliation reports zero unexplained or ambiguous rows before any backfill.
- Storage objects remain private and company-scoped.

## Execution blockers

1. Approve the company and membership schema.
2. Add and review RLS policies in a disposable local/test database.
3. Define exact test identities and seed fixtures there.
4. Confirm final RPC names/signatures and Storage path convention.
5. Implement and run SQL/API integration tests against that isolated database.

## Explicit non-actions

- No SQL was executed.
- No production database, table, RLS policy, RPC, Storage object, API route, Meta setting, or deployment was changed.
- No paid infrastructure was created.

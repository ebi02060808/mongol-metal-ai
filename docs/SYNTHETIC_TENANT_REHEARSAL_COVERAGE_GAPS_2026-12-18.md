# Synthetic tenant rehearsal coverage gap review — 2026-12-18

**Branch:** `company-foundation-isolated-rehearsal`  
**Reviewed:** `tests/sql/company-foundation-graph-rehearsal.sql`  
**Purpose:** identify what the existing synthetic SQL rehearsal does and does not prove.  
**Status:** documentation only; no test SQL or application behavior changed.

## 1. What the current rehearsal does cover

The inspected SQL builds a disposable synthetic schema and wraps the work in a transaction that is rolled back. It includes:
- companies and active/inactive membership status fields;
- company integrations and a unique active Page ownership index;
- orders, finance entries, order history, staff assignments;
- Messenger sessions and photo metadata;
- composite foreign keys for selected same-company parent/child relationships;
- RLS SELECT isolation for several tenant-owned tables;
- order INSERT and UPDATE checks, including cross-company insert and reassignment attempts;
- negative checks against authenticated membership and integration inserts;
- cross-company finance/order and session/integration relationship failures.

This is useful contract rehearsal, but it is a hand-built schema rather than a restore of the hosted project schema.

## 2. Coverage gaps relative to the dashboard review

The dashboard review recorded 25 direct table calls across five tables. The synthetic rehearsal does not model all five dashboard tables or their actual operation mix.

| Area | Existing rehearsal | Gap / implication |
|---|---|---|
| `orders` | SELECT, INSERT, UPDATE RLS exercised | DELETE behavior is not exercised; actual dashboard query shape and legacy columns are not represented |
| `finance_entries` | SELECT RLS and composite order link checked | No finance INSERT/UPDATE/DELETE RLS policy or authenticated write-path test |
| `order_history` | SELECT RLS and composite order link checked | No append-only write contract, UPDATE/DELETE denial, or audit actor validation |
| `company_settings` | Not represented | No company-vs-member ownership decision, uniqueness, RLS, or upsert conflict behavior tested |
| `admin_users` | Not represented | No legacy owner mapping, staff membership mapping, or compatibility behavior tested |
| Membership | Own-row SELECT and no INSERT grant | No tests for member suspension, removal, company suspension, role/capability changes, or multi-company selection |
| Storage | Photo metadata table only | No bucket, object path, Storage RLS, signed URL authorization, or object deletion test |
| API routes | Not invoked | No server/service-role authorization or forged row-ID tests against real handlers |
| Grants | Some no-insert privilege checks | Not a complete grant inventory for every table/operation/function/sequence |
| Real schema compatibility | Synthetic tables only | Does not prove compatibility with current hosted columns, policies, triggers, RPCs, or indexes |

## 3. Important test-design limits

1. The synthetic schema does not include `company_settings` or `admin_users`, so it cannot validate the dashboard's complete direct access surface.
2. Finance and history are effectively read-only in the current authenticated rehearsal. That is not enough to approve direct dashboard writes.
3. There is no authenticated DELETE coverage for tenant-owned business rows.
4. The SQL models a `permissions` JSON object but does not comprehensively test every capability, suspended states, multi-company users, or capability revocation.
5. The Messenger photo table contains an object path string, but no Supabase Storage bucket or Storage policy is created.
6. The tests do not execute the production API handlers or the browser dashboard.
7. No test was run against a verified restore of the hosted project's actual schema.

## 4. Required additions before considering the rehearsal complete

In a disposable database restored from the actual schema, add:
- `company_settings` and legacy `admin_users` mapping with their real uniqueness and relationship constraints;
- operation-by-operation RLS and grant tests for SELECT/INSERT/UPDATE/DELETE for each directly accessed table;
- explicit finance write tests, including parent-order company matching and actor/capability authorization;
- append-only history tests and denial of unauthorized history mutation;
- settings cross-company upsert and member-preference separation tests;
- member suspension/removal, company suspension, role change, capability revocation, and multi-company selection tests;
- Storage bucket/object policy and signed URL negative tests;
- server route tests for forged company IDs, foreign row IDs, service-role paths, and company-specific Page identity;
- regression tests for the existing single-company Mongol Metal user experience and data semantics.

Keep the test data synthetic. Do not copy production customer data or credentials into the rehearsal environment.

## 5. Decision

The existing passing CI remains a valid pass for the checks it actually runs. It is not a full tenant-isolation certification and must not be presented as such.

**Decision remains NO-GO** for production multi-company onboarding, production schema changes, or dashboard/API cutover until the actual-schema disposable restore and expanded negative test suite pass. No production resource was accessed or modified during this review.

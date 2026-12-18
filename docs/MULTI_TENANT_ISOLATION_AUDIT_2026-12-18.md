# Multi-tenant isolation audit — 2026-12-18

**Branch:** `messenger-webhook-event-contracts`  
**Audited commit:** `ef854bf7c2018b7e4dfa8d5544a3efde1ff4d37d`  
**Mode:** read-only source/schema-document review; synthetic tests only.  
**Decision:** **NO-GO for real multi-company use or production cutover.**

## Executive conclusion

The application does **not yet enforce an end-to-end company boundary**. The current production application architecture remains the legacy single-company/owner model. The repository contains useful company-membership, data-graph, Page-routing, and tenant-isolation helpers/tests, but they are contract prototypes and are not wired into the active API routes, browser data access, database policies, Storage authorization, or Meta webhook.

A second company must not be onboarded to the current production data plane until the controls and evidence below exist. A UI company selector or adding a `company_id` column alone would not provide isolation.

## Scope and evidence limits

Reviewed the current branch source for:
- all ten files under `api/`;
- `dashboard.html` direct Supabase access and login initialization;
- `lib/company-access.js`, `lib/server-company-access.js`, `lib/company-data-graph.js`, `lib/legacy-owner-company-mapping.js`;
- Messenger Page routing, tenant graph, photo storage, and related contract tests;
- the checked-in live-schema inventory dated 2026-12-04 and company/RLS design documents.

The live-schema facts below are from the repository's prior **read-only** catalog inventory dated 2026-12-04. This audit did not reconnect to or query the hosted production database. Therefore, the live schema/policies/Storage state has not been freshly revalidated on 2026-12-18. No production database, Auth, Storage, Meta, Vercel, or customer data was accessed or changed in this pass.

## Findings

| Severity | Area | Verified current behavior | Cross-company risk / required control |
|---|---|---|---|
| **Critical** | Tenant schema | The last live catalog inventory lists nine application tables and no `companies`, `company_members`, or `company_integrations` table. It records no `company_id` columns on business tables. | There is no canonical company membership or company ownership boundary in the inspected live schema. Create and rehearse a reviewed tenant foundation in a disposable database first. |
| **Critical** | Active API authorization | `admin-monitor`, staff management, order status, work progress, payment, quote/PDF, and photo routes resolve `admin_users` and `owner_user_id`. Their queries filter legacy `user_id` / `owner_user_id`; they do not call `createCompanyAccessContext`. | Legacy owner scoping is not a multi-company membership model. Every API must resolve authenticated active membership server-side and apply that company to every parent and child query/write. |
| **Critical** | Browser database access | `dashboard.html` directly reads/writes `orders`, `order_history`, `finance_entries`, `company_settings`, and staff-related records using legacy user/owner predicates. Login reads `admin_users` and sets `currentOwnerUserId` from `owner_user_id || user.id`. | A future company switcher cannot be trusted as an authorization boundary. Every direct browser operation needs matching membership-aware RLS; unsafe writes must move behind scoped APIs. |
| **Critical** | Messenger Page routing | `api/webhook.js` verifies the Meta request signature, but processing iterates webhook entries/events without resolving the verified receiving Page ID to exactly one active company Page connection. Outbound Graph API uses one global `PAGE_ACCESS_TOKEN`. | One company's Page/token cannot safely serve multiple companies. Resolve Page ID from the verified event against a server-held unique active integration; use only that integration's token for every outbound message/PDF; unknown/ambiguous Pages must fail closed with no global-token fallback. |
| **Critical** | Messenger ownership | The webhook selects an admin row using `role = admin` and `limit(1)`, then uses that user as the legacy order owner. `messenger_sessions` is keyed by `sender_id`; the webhook's session queries use sender ID. | The first admin is not a trusted company resolver. Sender ID alone is not a globally unique conversation identity across Pages. Use immutable Page connection + company + sender identity, backed by DB constraints. |
| **High** | Messenger files | `lib/messenger-photo-storage.js` writes photo objects under `<orderId>/...`, without a company/Page prefix. Legacy PDF paths use an owner user ID. Photo APIs authorize by legacy owner/order and issue signed URLs from privileged server access. | Paths and signed URL creation need server-verified company, order, Page/session ownership. Private buckets alone do not prove tenant separation. |
| **High** | Storage policies | The prior live inventory says `messenger-photos` and `quote-pdfs` are private, and found no explicit `storage.objects` policies. Server routes use privileged credentials for storage operations. | Service/secret credentials bypass ordinary RLS checks. Keep buckets private and mediate all access through server code that verifies the full company/order/file relationship. Add and test explicit policy design in an isolated environment if direct client access is ever required. |
| **High** | RLS and grants | The prior 2026-12-04 catalog snapshot records RLS enabled on all nine public application tables, but no FORCE RLS. Existing policies are based on legacy owner/admin/assignment rules, not a reusable company-membership boundary. The inventory also notes broad table grants including TRUNCATE in places; RLS does not filter TRUNCATE. | “RLS enabled” is not equivalent to tenant isolation. Rebuild policy predicates around active company membership, test SELECT/INSERT/UPDATE USING + WITH CHECK/DELETE, and review grants separately. Service-role APIs must enforce scope themselves. |
| **High** | Helper wiring | `lib/company-access.js` and `lib/server-company-access.js` implement useful pure/server-side decision contracts. The server helper explicitly says the proposed `company_members` and `companies` tables are not present and is dormant. The current API routes do not import it. | Do not treat helper tests as proof the active app enforces it. Integrate only after the schema and permissions are finalized in a disposable test database. |
| **High** | Legacy record mapping | The current schema inventory records a UUID `messenger_order_photos.order_id`, bigint `orders.id`, text Messenger item/session order IDs, and sender-keyed sessions. | Do not cast or join these values by guess. Produce a dry-run reconciliation report and quarantine unmatched/ambiguous photos, sessions, items, and PDFs before any migration. |
| **Medium** | Synthetic tests | Company access, data graph, Messenger tenant graph, Page routing, and A/B isolation tests use in-memory fixtures/pure helpers. They prove the tested contracts only. | They do not prove real route authorization, Postgres constraints, hosted RLS, Storage policies, Meta signature/Page routing, concurrency, or live data reconciliation. |

## What is already useful and retained

- Legacy APIs authenticate users and scope many business queries to the legacy owner; employee assignment/capability checks exist in several routes.
- The last schema inventory records RLS enabled on all nine current public application tables and private photo/PDF buckets.
- Pure helpers reject missing/ambiguous memberships, cross-company graph links, duplicate active Page IDs, and inconsistent Page/session/order/photo relationships.
- The webhook verifies Meta request signatures before parsing/processing the payload. This protection must remain in place.
- Prior isolated contract CI at the audited branch head passed: Node test job and PostgreSQL privilege rehearsal both completed successfully. This is not a tenant RLS integration test.

## Required remediation sequence

1. **Freeze multi-company onboarding/cutover.** Keep the existing Metal owner-scoped operation unchanged.
2. **Disposable database first.** Restore a verified schema snapshot to a separate development database using synthetic identities/data only. Do not use production for rehearsal.
3. **Approve tenant foundation.** Finalize company, membership, integration, module, and audit models; unique constraints; status lifecycle; least-privilege grants; and RLS policies.
4. **Reconcile legacy data.** Produce row counts and exception reports for orders, history, finance, staff, settings, Messenger sessions/items/photos, quote PDFs, and Storage objects. Resolve the photo UUID/business-order bigint mismatch explicitly.
5. **Implement scoped data access.** Create server-side repositories requiring verified company context. Apply company scope to every select/insert/update/delete and every parent-child relationship. Never trust client company, owner, role, or permission fields.
6. **Migrate direct browser access.** Add company-aware RLS for each operation and move sensitive/privileged writes behind APIs. Test that changing IDs, filters, body fields, or company selectors cannot cross boundaries.
7. **Messenger last.** Introduce Page-connection identity and server-held per-company tokens; test two Pages/two companies, duplicate events, unknown/revoked Page, same sender across Pages, PDF/photo storage, and no token leakage.
8. **Run true negative integration tests.** Company A must be unable to read, enumerate, insert into, update, delete, sign, or download Company B data at both API and database/Storage layers. Include suspended membership/company and concurrent requests.
9. **Only then consider controlled rollout.** Require a reviewed backup/rollback plan and a separate explicit approval for any production migration, Meta change, or deployment.

## Explicit non-actions

- No code/API/dashboard behavior was changed in this audit.
- No SQL, migration, schema, grant, RLS policy, RPC, trigger, or Storage policy was applied.
- No production rows, Auth users, secrets, Page tokens, Meta settings, Vercel settings, or deployment were changed.
- No QPay/live payment behavior was changed.

**Final decision: NO-GO for multi-company production use. Continue isolated audit, design, and synthetic testing only.**

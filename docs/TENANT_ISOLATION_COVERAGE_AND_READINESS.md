# Tenant Isolation Coverage and Readiness

Branch: `messenger-webhook-event-contracts`

## Purpose

This document maps the current synthetic contract tests to the multi-company isolation requirements. It is a planning and review artifact; it does not claim that production authorization, database row-level security (RLS), or Meta webhook routing is already multi-tenant.

## Current synthetic coverage

| Area | Current helper/tests | Covered checks | What this does not prove |
|---|---|---|---|
| Company, membership, orders, finance | `lib/company-data-graph.js`, `tests/company-data-graph.test.js` | Company references, active membership for order/finance actors, cross-company order creator, finance actor/order isolation, capabilities, positive amounts and entry types | Database constraints, RLS, API authentication, actual staff permissions |
| Messenger Page and tenant graph | `lib/messenger-tenant-graph.js`, `tests/messenger-tenant-graph.test.js` | Active Page ownership, duplicate active Page IDs, session/Page/company consistency, session/order ownership, photo/session/order ownership, storage path prefix | Meta signature verification in a deployed route, token custody, database query scoping, Storage policies |
| Webhook event normalization | `lib/meta-webhook-event-normalizer.js`, `tests/meta-webhook-event-normalizer.test.js` | Minimal normalized event metadata and stable message identifier handling | Event persistence, deduplication under concurrency, live Page-to-company resolution |
| Event receipt/idempotency | `lib/messenger-event-receipt.js`, `tests/messenger-event-receipt.test.js` | Pure receipt/idempotency contract behavior | Atomic database uniqueness, transaction behavior, retry behavior in production |
| Company action authorization | `lib/messenger-company-action.js`, `tests/messenger-company-action.test.js` | Synthetic membership, Page connection, status and capability decisions for Messenger actions | Runtime route integration or authoritative DB-backed membership lookup |
| Legacy access compatibility | `lib/legacy-permission-adapter.js`, `lib/legacy-owner-company-mapping.js`, related tests | Selected legacy role and ownership mapping contracts | Complete equivalence of every production API path |
| Legacy order route policy | `lib/legacy-order-route-policy.js`, `tests/legacy-order-route-policy.test.js` | Selected payment and status-change policy contracts | Actual API route enforcement; helper is not wired into routes |

## Verified live-schema blockers

The last read-only production schema audit found these application tables:

- `orders`
- `messenger_sessions`
- `messenger_order_items`
- `messenger_order_photos`
- `admin_users`
- `order_history`
- `finance_entries`
- `company_settings`
- `admin_monitor_reads`

The audit did not find the proposed `companies`, `company_members`, `company_integrations`, or `messenger_event_receipts` tables. Existing business records do not yet have a verified `company_id` isolation boundary. The legacy Messenger session key is sender-based, and the existing photo/order identifier relationship requires reconciliation before migration.

These are blockers, not invitations to run the draft SQL against production.

## Required evidence before any multi-company production cutover

1. An isolated, disposable database environment exists and contains only synthetic test data.
2. The tenant foundation schema is reviewed against the actual live schema and approved migration plan.
3. Every tenant-owned table has a documented company ownership path, including child records and file objects.
4. RLS policies are enabled and tested for SELECT, INSERT, UPDATE (both USING and WITH CHECK), and DELETE where supported.
5. Tests prove Company A cannot read, create, update, or delete Company B records by changing IDs, filters, request bodies, or storage paths.
6. Staff suspension, membership removal, company suspension, and role/capability changes take effect server-side.
7. Messenger webhook signature verification happens before processing; Page ID is resolved to exactly one active company integration.
8. Event receipt uniqueness is enforced atomically in the database, and duplicate deliveries do not create duplicate messages, orders, or photos.
9. All API routes use authenticated, server-side company scope. No client-supplied company ID is trusted without membership verification.
10. Existing Mongol Metal orders, finance, history, Messenger sessions, and photos are reconciled with explicit counts and exception reports.
11. Payment RPC permissions and existing payment safeguards remain intact.
12. A rollback plan and post-cutover monitoring checks are approved.

## Current decision

**NO-GO for production multi-company cutover.**

Continue only with read-only audits, documentation, and synthetic tests on this branch. Do not run SQL, change RLS/grants/RPCs, alter production data, switch Meta webhook settings, change tokens, or deploy this work until all required evidence is available and separately approved.

## Test execution note

The GitHub Actions contract workflow can run pure Node tests without a local computer. Passing those tests confirms only the tested pure helpers and static contracts. It does not replace an isolated Supabase integration test environment. A local Supabase stack requires a supported computer with Docker; it cannot be set up or run from the user's iPhone Safari session.

# Isolated multi-company test environment plan

Date: 2026-11-30
Branch: `messenger-webhook-event-contracts`
Status: PLAN ONLY — no environment provisioned and no database commands executed.

## Purpose

Define a low-cost, isolated place to validate the multi-company foundation before any production schema or API change. The current production Supabase project must remain untouched throughout this phase.

## Environment decision

Preferred first choice: a local Supabase stack started with the Supabase CLI and Docker on a computer when one is available.

- Cost target: free local development; no paid Supabase branch or second hosted project.
- Data: synthetic fixtures only. Never copy production customer names, phone numbers, orders, financial records, Page tokens, or other secrets into the test environment.
- Secrets: use throwaway local development values in an ignored local environment file; never commit them or paste them into chat.
- Network: no Meta webhook or real Facebook Page token connected to the test stack.
- Deployment: no Vercel production or Preview deployment as part of this plan.

If local Docker is unavailable, keep the work at the schema/SQL-draft and pure-test level. Do not substitute the production project for a test database.

## Environment boundaries

| Resource | Test environment | Production |
|---|---|---|
| Database | Disposable local Supabase/Postgres | Read-only during this phase |
| Auth users | Synthetic test identities | No changes |
| Companies | Synthetic Company A and Company B | No changes |
| Orders / finance | Synthetic fixtures only | No writes |
| Messenger | Fake Page IDs and fake event payloads | No webhook setting changes |
| Storage | Local test bucket with synthetic files | No changes |
| API | Local-only test server or pure tests | No route cutover |
| Secrets | Disposable local values | Never read or export |

## Minimum schema acceptance checks

Before running migrations, review the draft SQL against the actual current schema and document any differences. In the isolated database, verify:

1. Company rows have stable IDs, active/suspended lifecycle, and required unique identifiers.
2. Membership rows bind an authenticated user to one company and a role/status; duplicate active memberships are constrained as designed.
3. Page connections belong to exactly one company and have an active/revoked lifecycle. Page tokens are never returned to browser clients.
4. Company-scoped business tables carry a non-null company reference after backfill; foreign keys and indexes support the intended joins.
5. Legacy owner mapping is unique and deterministic. Missing, duplicate, or conflicting owner mappings stop migration rather than being guessed.
6. Messenger conversations are keyed by company + Page connection + sender, not sender alone.
7. Photo/order relationships are explicitly reconciled; do not join UUID photo order IDs to bigint order IDs without a verified mapping.
8. RLS denies cross-company reads and writes even when a user knows another company's UUID.
9. Service-role RPCs independently validate the authenticated actor, company scope, capability, and assignment required for the operation.
10. Storage object paths and signed-URL creation enforce the same company boundary.

## Synthetic test fixture

Create only two companies and deliberately overlapping identities:

- Company A and Company B.
- User A is an active admin of A only.
- User B is an active employee of B only.
- A third synthetic user has no membership.
- Both companies have a fake Messenger Page connection.
- Use the same synthetic sender ID in both Pages to prove conversations remain separate.
- Each company has one synthetic order, one finance entry, and one photo object.
- Add inactive membership and revoked Page connection cases.

Use clearly fake values such as `test-company-a`, `test-page-a`, `sender-shared-001`, and synthetic UUIDs. Do not use real customer or production IDs.

## Required negative tests

- User A cannot read, update, or delete Company B data.
- User B cannot read or modify Company A data.
- A user without membership is denied.
- Suspended membership and inactive company are denied.
- Revoked Page connection cannot receive or process events.
- Same sender ID on two Pages produces two separate conversations.
- A webhook event whose Page ID does not match the selected Page connection is rejected.
- Duplicate provider message IDs are idempotent within the same company/Page, but not conflated across Pages.
- Employees cannot use admin-only finance or staff actions.
- Employees cannot edit unassigned orders or bypass status/work-stage rules.
- Payment actor identity comes from verified server auth, never a client-supplied user ID.
- Storage paths and signed URLs cannot cross company boundaries.
- Unmapped or ambiguous legacy rows stop the migration.

## Execution sequence

1. Freeze production changes and capture a read-only schema inventory.
2. Review and revise SQL drafts without executing them against production.
3. Start the local Supabase stack on a computer with Docker/CLI when available.
4. Apply schema drafts only to the disposable local database.
5. Seed the synthetic fixture.
6. Run schema, RLS, RPC, Storage, Messenger routing, and API authorization tests.
7. Destroy and recreate the local database; rerun migrations and tests to prove repeatability.
8. Publish test results and unresolved risks for review.
9. Request explicit approval before any production migration or deployment.

## Stop conditions

Stop immediately if a test requires production credentials, real Page tokens, production data, a paid Supabase feature, or a production write. Do not weaken RLS or grant broad access to make a test pass. Record the failure and revise the draft.

## Current status

- This document is a plan only.
- No local or hosted test database has been created.
- No schema or SQL draft has been executed.
- No production API, Supabase, Meta, Storage, or Vercel configuration has changed.

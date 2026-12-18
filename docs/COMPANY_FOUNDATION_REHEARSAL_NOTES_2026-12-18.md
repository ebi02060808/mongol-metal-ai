# Company foundation graph rehearsal — 2026-12-18

**Branch:** `company-foundation-isolated-rehearsal`  
**Base:** `messenger-webhook-event-contracts` at `5461cb22743e88bc4589135d85562b69f7ceba53`  
**Mode:** synthetic PostgreSQL rehearsal only.  
**Status:** added to CI workflow; execution result is pending/not yet observed.

## What was added

- `tests/sql/company-foundation-graph-rehearsal.sql` creates an isolated schema named `tenant_foundation_rehearsal`.
- Synthetic Company A and Company B fixtures are created with separate memberships, orders, finance entries, order history, staff assignments, Meta Page integrations, Messenger sessions, and photos.
- RLS policies scope reads to the authenticated member's active company and the relevant capability.
- Composite foreign keys enforce same-company relationships between:
  - finance entry and parent order;
  - history row and parent order;
  - staff assignment and parent order;
  - Messenger session and Page integration;
  - Messenger photo and session/order.
- A unique partial index prevents one active Meta Page ID from being assigned to two companies.
- Negative checks verify Company A cannot read, update, insert into, or reassign Company B's order; cannot forge membership or Page integration rows; and cannot create cross-company parent links.

## What this proves — and does not prove

If the rehearsal passes in GitHub Actions, it demonstrates that this synthetic PostgreSQL design rejects the tested cross-company operations. It does **not** prove that the existing production schema has these columns/constraints/policies, that active API routes use the new company context, that Storage signed URLs are isolated, or that Meta webhook routing uses per-company credentials.

The rehearsal deliberately uses synthetic IDs and a disposable PostgreSQL schema. It does not connect to Supabase and must not be run against production.

## Remaining gates

1. Observe the new workflow run and fix any SQL/test failures.
2. Restore a verified production schema snapshot into a separate disposable Supabase/PostgreSQL environment.
3. Apply a reviewed tenant foundation there, then test the real schema, triggers, grants, RLS, and Storage policies.
4. Migrate each active API and browser query to server-verified company membership.
5. Test Meta Page routing with two isolated test Pages.
6. Keep multi-company production onboarding blocked until all gates pass and a separately authorized production rollout is approved.

## Non-actions

No production schema/data, Auth, RLS, Storage, Meta, Vercel, QPay, or deployment was changed.

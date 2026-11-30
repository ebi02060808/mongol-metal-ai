# Legacy authorization compatibility end-to-end contract

Date: 2026-11-30  
Branch: `messenger-webhook-event-contracts`  
Status: SYNTHETIC TESTS ONLY — no API route wiring, Supabase writes, or deployment.

## Purpose

Test the existing compatibility pieces together in the order intended for a future migration:

1. Start with server-fetched legacy `admin_users` rows.
2. Resolve each `owner_user_id` through a separately reviewed owner-to-company mapping.
3. Convert the authenticated user's own legacy row into a company-membership-shaped object.
4. Pass that derived object to `resolveCompanyAccess`.
5. Check company scope, explicit employee capabilities, and role separation.

The new test file is `tests/legacy-compatibility-access.test.js`.

## What the tests establish

- An employee with an explicit legacy permission can pass the matching company capability check.
- That employee cannot select another company's ID.
- A missing legacy permission does not become an allowed capability.
- A legacy `admin` maps to `company_admin`, not `platform_admin`.
- A missing owner-to-company mapping blocks authorization before the resolver is called.

## Important boundary

These tests use synthetic JavaScript fixtures. They do not prove that production rows are correctly loaded, that an owner mapping exists in the live database, or that any route/RLS/Storage policy is tenant-safe.

The mapping input must come from a reviewed, protected server-side source. Never use a company ID, owner ID, membership, role, or permissions supplied by the browser as authority.

## Before any route integration

- Inspect each existing API route's current legacy permission checks and preserve combined business rules.
- Build a route-by-route policy matrix; a single capability check is not a replacement for payment, status-transition, assignment, or admin-only checks.
- Add mock request/response tests for each route, including missing token, expired user, missing legacy row, duplicate rows, inactive user, wrong owner, wrong company, and insufficient permission.
- Confirm the live schema and data relationships read-only before proposing any migration.
- Test PostgreSQL RLS and Storage policies in an isolated database only after the user explicitly approves the schema/test environment.
- Keep the old production authorization path unchanged until parity tests and a rollback plan are reviewed.

## Explicit non-actions

No production route was changed. No Supabase schema/data/policy was changed. No deployment or Meta webhook configuration was changed.

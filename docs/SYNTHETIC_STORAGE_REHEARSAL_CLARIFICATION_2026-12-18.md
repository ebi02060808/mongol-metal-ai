# Clarification — synthetic Storage rehearsal coverage — 2026-12-18

**Branch:** `company-foundation-isolated-rehearsal`  
**Scope:** correction/addendum to `SYNTHETIC_TENANT_REHEARSAL_COVERAGE_GAPS_2026-12-18.md`.  
**Status:** documentation only. No SQL, application code, or hosted resources changed.

## Finding

The CI workflow already runs both:
- `tests/sql/messenger-photo-pdf-tenant-rehearsal.sql`
- `tests/sql/messenger-storage-object-rls-rehearsal.sql`

The earlier gap report should therefore not be read as saying there are no Storage-related authorization rehearsals at all.

These scripts do cover useful synthetic contracts:
- company- and Page-scoped photo/PDF ownership relationships;
- composite foreign keys linking photos, sessions, Page connections, and orders;
- company-prefixed object paths and basic traversal/path-shape rejection;
- modeled object-read RLS decisions for owner and assigned/unassigned employees;
- rejection of cross-company object visibility and revoked Page connections.

## Remaining limitation

The Storage object rehearsal explicitly creates its own `storage_policy_rehearsal.objects` table. It does **not** create or exercise Supabase's actual `storage.objects` table, a real Storage bucket, Storage API download behavior, signed URL creation/expiry, or hosted Storage policies. The photo/PDF rehearsal likewise uses hand-built synthetic tables and policies.

Therefore the accurate statement is:

> Synthetic Storage-like object authorization and photo/PDF tenant-ownership rehearsals exist in CI; actual Supabase Storage bucket/policy/signed-URL behavior remains unverified.

## Decision

This clarification does not change the NO-GO decision. The dashboard's `company_settings` and `admin_users` coverage, finance/history write contracts, real hosted-schema compatibility, and real Storage behavior still require an authorized disposable restore and tests. No production database, Storage bucket, customer data, Meta integration, QPay flow, or deployment was accessed or changed.

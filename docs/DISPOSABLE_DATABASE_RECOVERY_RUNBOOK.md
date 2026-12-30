# Disposable database recovery runbook — Mongol Metal AI

Status: preparation only. This document does not authorize a production change.

## Goal
Create a disposable PostgreSQL 17 environment and prove that a clean restore is possible without reading or copying customer rows from production.

## Known source evidence
- Live Supabase migration history contains 26 records.
- The recovered statements are archived in `docs/recovered-live-migration-history-2026-12-28.md`.
- That archive is historical evidence, not a clean-install bundle.
- The first migration alters an already-existing `public.orders` table. The original creation DDL for `orders`, `admin_users`, Messenger tables, and any out-of-band objects must be recovered before replay.
- The current public catalog snapshot is in `docs/LIVE_PUBLIC_SCHEMA_CATALOG_SNAPSHOT_2026-12-28.md`.
- A synthetic tenant graph rehearsal exists at `tests/sql/company-foundation-graph-rehearsal.sql`. It models a proposed design; it is not a restore of the live schema.

## Hard safety rules
1. Never point restore commands, migration scripts, or test clients at the production Supabase URL.
2. Do not export or copy application table rows, Auth users, customer contact details, Messenger content, or Storage objects.
3. Use schema-only metadata and synthetic fixtures only.
4. Do not put Supabase keys, database passwords, Meta tokens, webhook secrets, or service-role credentials in Git.
5. Do not apply draft tenant migrations to production.
6. Keep the current application and production branch untouched.

## Restore prerequisites
- Obtain a schema-only export of the current live database, excluding all application data, or reconstruct a full baseline from verified DDL.
- Include schemas, extensions, enums, tables, sequences/identity, constraints, indexes, triggers, functions, policies, grants, default privileges, and relevant storage bucket definitions.
- Compare the baseline to the 26 recovered migration statements and identify out-of-band differences.
- Confirm PostgreSQL major version compatibility (live is PostgreSQL 17).
- Store the schema-only artifact in a private, access-controlled location; do not commit secrets or data dumps.

## Restore sequence
1. Create a local disposable PostgreSQL 17 database (preferred for zero additional Supabase project cost), or a separate disposable Supabase project only after its price and organization are explicitly confirmed.
2. Verify the connection target by checking database name, host, and a dedicated test marker. Abort unless it is clearly disposable.
3. Restore the verified schema-only baseline.
4. Verify all 26 migration versions are represented exactly once and reconcile their definitions against the restored catalog. Do not replay the 26 statements on top of a schema that already includes them.
5. Create synthetic Company A and Company B users, memberships, orders, finance rows, history, Messenger Pages/sessions/photos, and storage object paths.
6. Run privilege, RLS, tenant-isolation, storage, webhook-routing, payment atomicity, idempotency, and concurrency tests.
7. Capture test logs and before/after fixture counts. Reset only the disposable database between test runs.

## Stop conditions
- Missing base DDL or unexplained catalog differences.
- Any possibility the connection targets production.
- Restore requires production credentials or production writes.
- Any test needs real customer records or real Meta/QPay callbacks.
- Any proposed change would affect production without a separate reviewed migration and explicit approval.

## Current status
- Migration archive: recovered.
- Live catalog snapshot: archived.
- Complete clean-install baseline: not yet verified.
- Disposable database restore: blocked pending schema-only baseline recovery.
- Synthetic tenant SQL rehearsal: present; does not prove live schema or API integration.
- Production changes: none.

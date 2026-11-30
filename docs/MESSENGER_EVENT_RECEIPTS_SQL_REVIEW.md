# Messenger event receipt SQL — review draft

Date: 2026-11-30  
Branch: `messenger-webhook-event-contracts`  
Status: DESIGN ONLY — not executed.

## Goal

Prevent Meta webhook retries and concurrent deliveries from creating duplicate orders or other duplicate business actions. PostgreSQL must enforce the uniqueness guarantee; an application-level SELECT followed by INSERT is race-prone.

## Files

- `docs/MESSENGER_EVENT_RECEIPTS_SQL_DRAFT.sql` — proposed receipt table, composite tenant/Page foreign key, unique provider-event constraint, retry indexes, atomic claim example, and security/retry notes.
- `lib/messenger-event-receipt.js` — pure decision helper for tenant-scoped receipt checks.
- `tests/messenger-event-receipt.test.js` — synthetic unit tests.

## Important prerequisites

The SQL assumes the proposed `companies` and `company_integrations` tables exist, and that `company_integrations` has a unique key on `(id, company_id)`. Neither assumption is confirmed against production. The Page integration table name and columns must be reconciled with the approved final schema before writing a migration.

The unique key is `(company_id, page_connection_id, provider_event_key)`. A stable Meta message ID is required. Events without a stable provider key must not create business side effects until their own safe deduplication strategy is designed.

## Atomic claim behavior

Use one `INSERT ... ON CONFLICT DO NOTHING RETURNING id` operation. A returned ID means this request won the claim; no returned row means another delivery already claimed it. Do not replace this with a prior SELECT.

The claim and business database writes should be coordinated transactionally where possible. Outbound Meta sends need a separate outbox/dispatch design because external network effects cannot be rolled back with PostgreSQL.

## Security and operational requirements

- Keep the receipt table inaccessible to browser roles.
- Service-role APIs must independently verify actor membership, company status, and Page/company mapping.
- Store only minimal metadata; no raw webhook body, message text, phone number, token, signature, or attachment URL.
- Define stale-processing recovery, bounded retries, and terminal failure handling before production use.
- Test concurrent claims, rollback, retries, RLS, and cross-company access in an isolated database.

## Explicit non-actions

No SQL was executed. No Supabase schema, data, grants, RLS policy, webhook route, Meta setting, token, or deployment was changed. This SQL is not ready for production execution until its prerequisite schema is confirmed and the migration is separately approved.

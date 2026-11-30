# Current Mongol Metal AI → first-company mapping

Review date: 2026-11-30
Supabase project: existing Mongol Metal AI production project
Git branch for this review: `multi-company-foundation`
Mode: read-only aggregate inspection. No row values, personal identifiers, or secrets are recorded here.

## Important conclusion

The current production data currently appears to represent one legacy owner/company scope. This is a useful starting point for mapping the existing Mongol Metal business as the first company, but it is not proof that the migration is ready. The exact owner-to-company mapping still needs a reviewed dry run in an isolated development database.

## Read-only aggregate snapshot

| Existing resource | Current count | Mapping note |
|---|---:|---|
| `admin_users` | 2 | 1 admin and 1 employee |
| `admin_users.owner_user_id` | 2 set / 0 null | Both membership rows have an owner reference |
| Distinct legacy owner IDs in `admin_users` | 1 | Both users belong to one legacy owner scope |
| Admin user is owner | 1 | One owner/admin row |
| Employee user differs from owner | 1 | One employee membership row |
| `orders` | 18 | All 18 have `user_id`; 1 distinct owner |
| `order_history` | 215 | 1 distinct owner |
| `finance_entries` | 44 | All 44 have `user_id`; 1 distinct owner |
| `company_settings` | 1 | 1 distinct owner |
| `messenger_sessions` | 1 | Table currently has one session row |
| `messenger_order_items` | 35 | Requires ownership through verified session/order/Page relationship |
| `messenger_order_photos` | 12 | Requires ownership through verified session/order/Page relationship |
| Storage bucket `messenger-photos` | 14 objects | Private bucket; object paths must be mapped to owning company/order |
| Storage bucket `quote-pdfs` | 18 objects | Private bucket; object paths must be mapped to owning company/order |

Counts are a point-in-time snapshot and may change as the production app continues to be used. They are not a replacement for a backup or migration reconciliation.

## Proposed mapping to the first company

The first company record will represent the existing Mongol Metal AI business.

| Existing data | Future company mapping |
|---|---|
| Current legacy owner/admin | First company's owner membership |
| Current employee row | First company's employee membership, preserving existing permissions |
| `orders` | Add first-company `company_id` to all 18 existing rows after owner validation |
| `order_history` | Derive company through its linked order and verify `user_id` consistency |
| `finance_entries` | Add first-company `company_id`; verify owner and order linkage before backfill |
| `company_settings` | Attach the existing settings row to the first company |
| Messenger sessions/items/photos | Map using verified Page ID, session, order and sender relationships; do not assign by row count alone |
| Private storage objects | Map paths to the verified owning order/company; keep buckets private |

## What remains unverified

1. Exact user UUIDs and Auth account status have intentionally not been copied into this document. A controlled migration rehearsal must verify the exact owner/admin/employee identities without exposing them in Git.
2. Messenger records need relationship-level mapping, not just aggregate counts.
3. Storage object paths need a complete order/company ownership reconciliation.
4. Every existing order and finance row must be reconciled against linked history and finance records.
5. Existing finance totals and reports must be compared before and after any future migration.
6. Employee permissions must be translated one by one and regression-tested.
7. No active production records should be moved until the development rehearsal, backup, rollback plan, and explicit approval are complete.

## Safety boundary

- The SQL used for this snapshot consisted only of SELECT queries and aggregate counts.
- No production records, schemas, policies, functions, storage objects, or application code were changed.
- No SQL migration was executed.
- No production deployment was made.
- Do not use this document as an instruction to run a production migration.

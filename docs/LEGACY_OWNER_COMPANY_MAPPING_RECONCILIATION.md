# Legacy owner → company mapping reconciliation

Date: 2026-11-30  
Branch: `multi-company-foundation`  
Status: DESIGN / READ-ONLY REVIEW ONLY

## Purpose

Define how the current legacy tenant key, `admin_users.owner_user_id`, may be linked to a future `companies.id` without treating the two identifiers as interchangeable and without guessing ownership.

This document is not a migration script. It creates no tables, rows, policies, or application behavior. No production SQL is authorized by it.

## Current evidence (aggregate only)

The latest read-only snapshot recorded in `CURRENT_METAL_COMPANY_MAPPING.md` reports:

- Two `admin_users` rows and one distinct non-null legacy owner scope.
- One self-owned admin row and one delegated employee row.
- Eighteen orders, all with `user_id`, belonging to one distinct owner scope.
- Forty-four finance rows, all with `user_id`, belonging to one distinct owner scope.
- One `company_settings` row.
- Messenger and Storage records still require relationship-level reconciliation.

This evidence suggests one current Mongol Metal legacy owner scope. It does not identify or create a future company UUID, prove every related row is consistent, or authorize a backfill. Counts are point-in-time and may change.

## Identifier rules

1. `admin_users.owner_user_id` is a legacy Auth-user UUID used as an owner/tenant key.
2. `companies.id` is a separate company UUID with its own lifecycle.
3. Never copy the legacy owner UUID into `companies.id` merely to make the values match.
4. Never accept a browser-supplied owner UUID or company UUID as proof of membership.
5. Resolve the legacy owner from a server-fetched `admin_users` row that matches the authenticated Supabase user.
6. Resolve the company through a reviewed, unique mapping maintained server-side or in a protected mapping table after the company foundation exists.
7. Do not create a company or membership automatically during an API request.

## Required mapping cardinality

For every legacy owner scope considered for migration:

- Exactly one eligible legacy owner/admin row must exist where `user_id = owner_user_id` and `role = 'admin'`.
- Every non-admin `admin_users` row must reference that same eligible owner row.
- Exactly one future company mapping must exist for the legacy owner.
- No future company may be mapped to multiple legacy owner scopes unless a separately approved business consolidation explicitly defines that relationship.
- Every owner scope found in `orders`, `finance_entries`, `company_settings`, or `admin_monitor_reads` must resolve to exactly one reviewed company mapping.
- Missing, duplicate, conflicting, disabled, or ambiguous mappings fail closed and block automatic backfill.

A future protected mapping registry should have a unique constraint on the legacy owner key and a unique constraint on the company key for the initial one-owner/one-company migration. Its exact schema and RLS/service access must be reviewed separately before implementation.

## Row-level reconciliation rules

| Legacy resource | Candidate mapping rule | Block / manual-review condition |
|---|---|---|
| `admin_users` | Match authenticated user to server-fetched row; map its `owner_user_id` through the reviewed registry | Missing/duplicate owner admin; unsupported role; owner mismatch |
| `orders` | Map each `user_id` owner to exactly one company | Null owner or unmapped/ambiguous owner |
| `order_history` | Inherit company from the parent order; preserve actor separately | Missing parent order or history `user_id` differs from parent owner |
| Linked `finance_entries` | Inherit company from linked order and verify legacy owner agrees | Missing parent order or owner mismatch |
| Unlinked `finance_entries` | Map `user_id` only if it resolves to exactly one reviewed owner/company | Null/unmapped owner; do not guess from description, amount, date, or customer |
| `company_settings` | Map its current `user_id` through the reviewed owner/company registry | Multiple settings owners or no unique owner mapping |
| `admin_monitor_reads` | Resolve admin user and verify its owner scope against the monitor row | Missing admin row or owner mismatch |
| Messenger sessions/items/photos | Use verified Page ID, sender/session/order relationships and schema-compatible keys | Page ownership absent, mismatched key types, ambiguous session/order association |
| Storage objects | Resolve from verified private object path plus linked order/company | Path alone is not authoritative if no verified order/company relation |

Do not join `messenger_order_photos.order_id` to `orders.id` while the inspected types remain UUID and bigint respectively. Do not assign Messenger rows to the first company merely because current aggregate counts show one tenant.

## Pre-backfill acceptance gates

A future isolated-database rehearsal must produce all of the following before any write migration is proposed:

1. A one-to-one legacy owner → company mapping report with identifiers hidden from ordinary logs.
2. Zero unmapped or multiply mapped owner scopes.
3. Zero unexplained owner-admin cardinality violations.
4. Zero unexplained orphan history rows or parent-owner mismatches.
5. Zero unexplained linked-finance missing-parent or owner mismatches.
6. A separate explicit disposition for unlinked finance rows.
7. A separate verified Page/session/order map for Messenger records.
8. A complete private Storage object disposition; unresolved files remain private and unmigrated.
9. Before/after counts and finance totals that reconcile exactly, including payment status/type groupings.
10. A tested rollback plan and explicit approval for any later production migration.

A zero count in one diagnostic is not sufficient approval. Every nonzero issue must have a documented resolution and reviewer.

## Compatibility adapter boundary

The legacy permission adapter may translate a trusted `admin_users` row only after the company ID has been obtained from the reviewed mapping. The adapter must not infer the company ID from the row, accept it from request input, or promote a company admin to a platform admin. The existing legacy authorization path remains authoritative until route, RLS, RPC, Storage, and data parity are separately verified.

## Explicit non-actions

- No production data was read or changed as part of creating this design note.
- No company ID was generated or assigned.
- No mapping table was created.
- No production or development SQL migration was executed.
- No API route, RLS policy, RPC, trigger, Storage object, Auth setting, or deployment was changed.

# Synthetic company, staff, order, and finance relationship tests

Date: 2026-11-30  
Branch: `multi-company-foundation`

## Scope

The pure helper `lib/company-data-graph.js` validates an in-memory graph of synthetic companies, memberships (staff), orders, and finance entries. It checks that each record belongs to a known company and that order creators and finance actors/parent orders remain within that company.

## Contract rules

- Company, membership, order, and finance-entry IDs are unique and non-empty.
- Every membership references an existing company and has a non-empty user identity and recognized status.
- Every order references an existing company and an active creator membership from the same company.
- Every finance entry references a known company and an active actor membership from that company.
- If a finance entry has an `order_id`, its parent order must exist and belong to the same company. Entries without an order still require a verified company and actor.
- Finance entries require either `finance.create` or `finance.receive_payment` on the actor membership, as appropriate to the operation.
- Amounts must be finite positive numbers; entry type must be `income` or `expense`.

## Test coverage

The tests cover valid two-company data, cross-company order creators, missing company references, missing/suspended creators, cross-company finance parent orders, cross-company finance actors, suspended finance actors, missing payment capability, invalid amounts/types/capabilities, duplicate IDs, and malformed input.

## Important limitations

These tests use only synthetic in-memory data. They do not query Supabase or prove that production database constraints, RLS, Storage, API routes, or the dashboard enforce these relationships. The helper is not imported by production routes and must not be treated as runtime authorization.

No production schema, records, permissions, triggers, Auth settings, deployment, or paid infrastructure was changed.

# Synthetic company, staff, and order relationship tests

Date: 2026-11-30  
Branch: `multi-company-foundation`

## Scope

The pure helper `lib/company-data-graph.js` validates an in-memory graph of synthetic companies, memberships (staff), and orders. It verifies that each membership points to an existing company and that each order's creator membership belongs to the same company as the order.

## Contract rules

- Every company, membership, and order has a unique non-empty synthetic ID.
- Every membership references an existing company and has a non-empty user identity and recognized status.
- Every order references an existing company.
- Every order creator references an existing membership.
- The creator membership and order must belong to the same company.
- An order cannot be attributed to an inactive/suspended membership.

## Test cases

The test suite covers a valid two-company graph, cross-company order creator, unknown company references, missing creator membership, suspended creator membership, duplicate IDs, missing identity fields, and invalid inputs.

## Important limitations

These tests use only synthetic in-memory data. They do not query Supabase or prove that the production database, RLS, Storage, API routes, or existing dashboard enforce these relationships. The helper is not imported by production routes and must not be treated as runtime authorization.

No production schema, records, permissions, triggers, Auth settings, deployment, or paid infrastructure was changed.

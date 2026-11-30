# Legacy order API static security contract tests

The tests in `tests/api-route-security-contract.test.js` inspect the checked-in source of the two existing API routes. They verify that important guardrails remain present and in the expected relationship.

## What this catches
- Authentication before legacy employee permission lookup.
- Payment RPC actor ID comes from the authenticated Supabase user, not request input.
- Order lookup remains scoped by the legacy owner user ID.
- Employee assignment and capability checks remain in the status route.
- Work-stage completion, no-rollback and admin-only balance operations remain guarded.
- Balance RPC receives server-derived owner and actor IDs.

## Limitations
These are static source-contract checks, not live HTTP handler tests. They do not execute Supabase calls, validate database behavior, prove RPC authorization, test race conditions, or establish multi-company tenant isolation. The API route code is not modified by this test addition.

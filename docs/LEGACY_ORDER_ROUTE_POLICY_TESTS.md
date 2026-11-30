# Legacy order route authorization contract tests

This file documents a pure, synthetic policy layer for the existing legacy payment and order-status routes.

## Covered policy
- Assigned-payment requests require an authenticated user and a legacy employee record with `can_receive_payments === true`.
- The actor ID returned for the payment RPC is always the authenticated Supabase user ID; clients cannot supply it.
- Order status checks enforce the legacy owner boundary, allowed statuses, employee assignment, capability flags, no rollback after confirmation/completion, work-stage completion before closing, and admin-only balance actions.

## Important scope limits
- The helper is a contract-test model. It is **not yet imported by** `api/receive-order-payment.js` or `api/update-order-status.js`.
- The live routes and database/RPC remain unchanged.
- These tests do not prove PostgreSQL RLS, concurrent payment correctness, actual route behavior, or multi-company tenant isolation.
- The current production schema still has no `companies` / `company_members` tenant model. Do not wire the new company resolver into these legacy routes until schema migration and compatibility are approved.
- No deployment, SQL write, grant, or production data change is performed.

Run with:
```sh
node --test tests/legacy-order-route-policy.test.js
```

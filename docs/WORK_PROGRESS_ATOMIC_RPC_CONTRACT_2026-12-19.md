# Work Progress Atomic RPC Contract — Design Only

**Date:** 2026-12-19  
**Branch:** `company-foundation-isolated-rehearsal`  
**Status:** DESIGN / TEST CONTRACT ONLY — no SQL migration and no production change.

## Purpose

Define the minimum database contract needed to close the two findings in `WORK_PROGRESS_API_CONCURRENCY_AND_AUDIT_REVIEW_2026-12-18.md`:

1. Stage validation and update must be atomic under overlapping requests.
2. A successful stage change must have its corresponding audit history in the same transaction.

This document is not executable SQL. Do not implement the RPC against the hosted database until the complete authoritative schema, function/trigger source, policy predicates and effective ACLs have been recovered and rehearsed in a disposable Supabase-compatible database.

## Existing route contract to preserve

The current `api/update-work-progress.js` route accepts POST fields `orderId`, `workType`, and `status`.

| workType | Order column | Required employee capability | History event |
|---|---|---|---|
| `production` | `production_status` | `can_update_production_status` | `production_status_changed` |
| `assembly` | `installation_status` | `can_update_installation_status` | `assembly_status_changed` |
| `installation` | `site_installation_status` | `can_update_site_installation_status` | `site_installation_status_changed` |

Allowed production values: `Хүлээгдэж байна`, `Эхлээгүй`, `Явагдаж байна`, `Дууссан`.

Allowed assembly / site-installation values: `Хүлээгдэж байна`, `Төлөвлөсөн`, `Явагдаж байна`, `Дууссан`.

Existing invariants:
- The order must belong to the actor's resolved owner scope.
- An employee must be assigned to the order and have the exact capability for the requested work type.
- A completed order (`status = 'Дууссан'`) cannot have its work stages changed.
- Production can advance only after the order is `Баталгаажсан`.
- Assembly can advance only after confirmation and production completion.
- Site installation can advance only after confirmation and assembly completion.
- Production cannot be rolled back after a downstream assembly or site-installation stage has started.
- Assembly cannot be rolled back after site installation has started.
- A request for the current value is a no-op and must not create an audit event.

The exact existing route remains the compatibility reference. Any intentional behavior change requires a separate review and regression test.

## Proposed database operation

A single narrowly callable database operation should receive only:
- order ID;
- authenticated actor user ID (supplied by the trusted API after token verification);
- work type;
- requested new status.

The database operation must derive the actor's role and owner scope from the authoritative membership row. It must not trust a client-supplied owner/company ID, role, or permission flag.

### Transaction sequence

1. Lock the target order row for update.
2. Resolve and validate the actor's membership and owner scope from database state.
3. Verify employee assignment and the exact capability when the actor is an employee; preserve the admin behavior.
4. Validate the current order and all dependent stage values while the row lock is held.
5. If the requested status equals the current status, return a no-op result without writing history.
6. Update only the requested stage column.
7. Insert exactly the required stage-history event with old value, new value, owner scope and verified actor ID.
8. Commit both writes together. Any history insert or update failure must roll back the entire operation.

A conflicting or invalid transition should return a stable conflict/authorization result and leave both tables unchanged. The operation must not perform a separate pre-read in the API and then rely on that stale state for the write.

## Security and database boundary

- Prefer SECURITY INVOKER and a service-role-only EXECUTE grant if the recovered schema supports that model.
- If a SECURITY DEFINER implementation is proven necessary, it requires a fixed safe search_path, fully qualified object names, narrow owner and EXECUTE ACL review, and explicit authorization checks inside the function. Do not use SECURITY DEFINER merely to bypass an authorization error.
- The API must verify the bearer token and pass the resulting `user.id`; the database function must not accept an arbitrary actor identity from browser input.
- Keep existing payment RPC grants and behavior unchanged.
- Preserve RLS and table grants; a service-role caller bypassing RLS does not remove the need for explicit actor, assignment, permission and owner checks inside this privileged workflow.
- Do not add a new broad grant to PUBLIC, anon, or authenticated.

## Trigger/history compatibility gate

The live catalog inventory records an `orders_capture_history` AFTER INSERT/UPDATE/DELETE trigger calling `capture_order_history()`, but the repository does not currently contain the complete authoritative function body and exact trigger behavior needed to determine whether a stage update already produces a generic history row.

Before implementing the RPC, recover and review:
- exact trigger definition and enabled state;
- full `capture_order_history()` source and owner/security/search_path settings;
- exact `order_history` constraints, grants and RLS predicates;
- whether the trigger emits a row for these three stage columns and what event type/old/new payload it records.

The implementation must avoid both missing stage history and duplicate/conflicting history rows. Do not disable or rewrite the existing trigger based on assumptions.

## Required disposable-database tests

### Correctness and authorization
- Admin changes each of the three stages within the correct owner scope.
- Assigned employee with the exact capability changes the permitted stage.
- Unassigned employee is rejected.
- Employee lacking the exact capability is rejected.
- Actor from another owner scope is rejected even with a valid order ID.
- Forged actor ID, forged owner ID, and mismatched parent ownership are rejected.
- Invalid work type/status and malformed order ID are rejected.
- Completed order cannot be changed.
- Production, assembly and site-installation prerequisites are enforced.
- No-rollback guards are enforced.
- Repeating the current status is a no-op with no new history.

### Atomicity and concurrency
- Two sessions attempt incompatible stage changes from the same initial state; only a transition consistent with the committed current state may succeed.
- A downstream stage cannot start while its prerequisite is incomplete, including when both requests overlap.
- If the history insert is forced to fail, the stage update is rolled back.
- If the stage update fails, no history row remains.
- A successful state change has exactly one expected stage-history event, accounting for the existing order trigger behavior.
- Verify row-lock behavior with two independent PostgreSQL sessions, not only a mocked JavaScript fixture.

### Regression
- Existing Node contract/security tests continue to pass.
- Existing synthetic PostgreSQL rehearsals continue to pass.
- Payment, order completion, Messenger and QPay behavior remains unchanged.
- Verify the function's effective EXECUTE ACL for anon, authenticated, service_role and database owner.

## Evidence required before implementation

The current repository has a sanitized inventory of nine live application tables and selected schema details, but it is not a complete restorable baseline. The following are still prerequisites:
- all applied migration SQL in order or an independently reviewed schema-only baseline;
- complete table/constraint/index/sequence definitions;
- verbatim RLS USING and WITH CHECK expressions;
- effective schema/table/column/sequence/function ACLs and role membership;
- complete function and trigger definitions;
- disposable Auth role/JWT compatibility setup.

If any prerequisite is missing or ambiguous, stop and keep this as a design-only contract.

## Explicit non-actions

- No production Supabase connection or query was made for this task.
- No SQL was executed against production or a disposable database.
- No schema, RLS policy, grant, trigger, function, Auth, Storage, Meta, QPay, Vercel or deployment setting was changed.
- No live customer or business data was accessed.

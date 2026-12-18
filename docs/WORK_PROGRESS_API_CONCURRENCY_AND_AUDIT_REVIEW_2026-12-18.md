# Work Progress API Concurrency and Audit Review — 2026-12-18

## Scope

Repository-only review of `api/update-work-progress.js` on branch `company-foundation-isolated-rehearsal`. No Supabase project, production database, deployment, Meta API, or payment provider was accessed.

## Findings

### 1. Stage-transition checks are read-then-write, not atomic

The handler reads the order and validates the current order/work-stage state, then issues a separate `UPDATE orders` filtered only by order ID and owner ID. The update does not compare the previously-read stage values or enforce the stage-transition predicate atomically.

Two overlapping requests can therefore both pass checks against the same earlier state. A later write may overwrite a stage after another request has advanced a dependent stage. The existing sequential checks protect ordinary single-request flows, but do not establish a concurrency-safe invariant.

**Risk:** concurrent requests may violate the intended no-rollback / stage-order rule.

**Recommended remediation:** move the transition into a database function or a single conditional update that checks the expected prior values and dependent-stage predicates in the same transaction. Return a conflict when no row matches. The complete live schema, exact grants, and RLS/function definitions are not present in this repository, so no SQL/RPC implementation is proposed here.

### 2. History insertion is best-effort after the order update

The handler updates `orders`, then inserts `order_history` in a separate request. If the history insert fails, it logs the error and still returns HTTP 200 success.

**Risk:** an order-stage change can succeed without its audit-history row, leaving the displayed history incomplete.

**Recommended remediation:** perform the state change and history insert in one database transaction/RPC. If the transaction cannot write the history row, roll back the stage change as well. Until then, monitoring should distinguish “stage update succeeded, history write failed” rather than silently treating it as a fully audited success.

## Existing test coverage

`tests/api-route-security-contract.test.js` checks authentication, owner scoping, employee assignment/capability, and the presence of stage/no-rollback guards. These are source-contract assertions; they do not exercise concurrent requests or verify transaction-level coupling between the order update and history insert.

## Verification boundary

- This review is based on repository source only.
- No production or connected Supabase access was performed.
- No schema, data, deployment, Meta, or payment changes were made.
- This finding does not establish that the live database lacks additional protections; the repository does not contain the complete authoritative schema/function baseline needed to verify that.
- **NO-GO** for claiming concurrency-safe stage transitions or atomic audit history until the database implementation is recovered and rehearsed in a disposable environment.

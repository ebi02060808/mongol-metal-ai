# Messenger order reservation atomic RPC contract — 2026-12-12

Branch: `messenger-webhook-event-contracts`
Status: design contract only; not executable SQL; no database or production changes.

## 1. Purpose

Define the database behavior required before a Messenger draft can be safely converted into one business order when webhook delivery is retried or concurrent.

The identity is the immutable tuple:

`(company_id, page_connection_id, draft_id)`

The application helper in `lib/messenger-order-idempotency.js` serializes this tuple for deterministic comparison. The database should enforce uniqueness on the typed columns themselves, not rely on an application-generated text key as its only protection.

## 2. Required database constraints

On the future draft-to-order reservation/link table:

- All three identity columns are NOT NULL.
- A unique constraint covers `(company_id, page_connection_id, draft_id)`.
- A composite foreign key proves that the Page connection belongs to the same company.
- A composite foreign key proves that the draft belongs to the same company and Page connection.
- A unique constraint on the business-order reference prevents one order from being attached to multiple drafts unless a separately approved business rule permits it.
- The business-order reference uses the actual `orders.id bigint` type; legacy Messenger `order_id` columns are not reused.
- Tenant/Page/draft identity columns are immutable after reservation.

Exact table names, key types, FK targets, delete behavior, and RLS ownership must be verified against the disposable target schema before SQL is authored.

## 3. Atomic create-or-get behavior

Expose one narrowly scoped server-side transaction/RPC with the following logical inputs:

- verified company ID;
- verified Page-connection ID;
- immutable draft ID;
- validated order payload or a server-side reference to the validated draft;
- trusted request/correlation ID for diagnostics (not as an authorization credential).

The RPC must:

1. Verify the Page connection is active and belongs to the supplied company.
2. Verify the draft belongs to that company and Page connection and is in a confirmable state.
3. Attempt to reserve the unique tuple using a database-enforced insert-or-conflict operation.
4. If this transaction created the reservation, create exactly one business order and exactly one draft/order link in the same transaction.
5. If the tuple already exists, return the existing reservation and linked order without creating another order.
6. If an existing reservation has no linked order, treat it as an integrity failure unless the transaction design explicitly guarantees this state is impossible; do not silently create a second order.
7. Compare the incoming immutable draft snapshot/version with the reserved snapshot. A retry with changed commercial terms must return a conflict, not mutate the original order.
8. Create the required notification outbox rows in the same transaction as the reservation and order link.
9. Return a stable result indicating `created` or `existing`, plus opaque reservation/order identifiers and an explicit safe error code when rejected.

A row lock or unique-index conflict resolution must serialize concurrent calls. An application-level SELECT followed by INSERT is not sufficient.

## 4. Notification outbox contract

The reservation transaction records intended notifications; it does not call Meta.

Each outbox row should have:
- tenant and Page-connection identity;
- reservation/order reference;
- notification kind and recipient scope;
- a stable deduplication key;
- pending/sending/sent/retryable-failure/permanent-failure state;
- bounded attempt metadata and timestamps.

A separate worker claims pending rows transactionally, sends using the credential resolved for the verified Page connection, and records the provider result. Duplicate worker delivery must be safe and must not create another order. Do not store Page access tokens or full customer message bodies in the outbox.

## 5. Failure and retry matrix

| Situation | Required outcome |
|---|---|
| First valid confirmation | One reservation, one order link, outbox rows committed atomically |
| Same tuple retried | Return the same reservation/order; no second order |
| Two concurrent calls, same tuple | One creator; the other returns the committed existing result |
| Same draft ID under another company | Separate tenant identity only if that draft is validly owned there; FK/authorization checks must reject forged ownership |
| Same tuple with changed price/items | Conflict; preserve original snapshot |
| Unknown or revoked Page connection | Reject before any order or outbox write |
| Draft belongs to another Page/company | Reject without revealing the other tenant's data |
| Transaction fails midway | Full rollback; no partial order/link/outbox |
| Meta send fails after commit | Keep order; retry outbox independently |
| PDF generation fails | Preserve an explicit recoverable PDF state; do not mark delivery complete |

## 6. Security and privilege boundary

- Only a trusted server role may execute the reservation RPC.
- Revoke default PUBLIC/anon/authenticated execution unless a separately reviewed wrapper is required.
- The RPC must not trust a caller-supplied company, Page, draft, order, role, or owner identifier without validating it against trusted server-side context.
- If `SECURITY DEFINER` is used, set a fixed safe `search_path`, schema-qualify objects, minimize owner privileges, and review RLS bypass implications.
- Never return customer PII, credential references, raw storage paths, or provider tokens in routine results/logs.
- Keep manual order creation, existing finance records, and payment flows unchanged.

## 7. Required isolated tests before SQL approval

Use synthetic company A/B, Page A/B, drafts, and orders in a disposable database.

1. Sequential retry returns the same order.
2. Concurrent duplicate calls create exactly one order and one link.
3. Concurrent calls with changed payload return one success and one conflict.
4. Cross-company and cross-Page forged identities are rejected.
5. Inactive/revoked Page connections are rejected.
6. Transaction fault injection leaves no partial reservation/order/link/outbox.
7. Outbox retry does not recreate the order.
8. RLS/privilege tests prove browser roles cannot execute or inspect reservations.
9. Rollback rehearsal preserves legacy orders, sessions, photos, PDFs, finance, and manual payment behavior.

Unit tests and mocked RPC tests alone do not prove database concurrency or RLS enforcement.

## 8. Explicit non-goals

This document does not implement the RPC, create SQL, alter any schema, connect Supabase, call Meta, generate/send PDFs, change QPay/payment behavior, or deploy. Production cutover remains NO-GO until a disposable database rehearsal passes and a fresh explicit approval names the exact production actions.

# Payment Request Idempotency — Atomic Database Integration Draft

Branch: `messenger-webhook-event-contracts`

Status: **design only — not applied**. This document is a proposal based on the current `api/receive-order-payment.js` route and read-only inspection of the live payment RPC definitions. It does not change the API, production schema, data, grants, or deployment.

## 1. Required user-visible behavior

A payment submission receives one client-generated UUID when the user starts a payment action. The client must persist and reuse that same UUID for every retry of that exact action.

- First request with key K and payload P: apply the payment once, save the final response, return it.
- Retry with key K and the same normalized payload P: do not write finance, balance, or history again; return the original saved response with an explicit replay indicator.
- Reuse key K with a different amount, order, date, or description: reject as an idempotency conflict; never reinterpret it as a new payment.
- A separate intentional installment: generate a new UUID, even if the amount is the same.
- Different employee: cannot replay another employee's request.

The API response should distinguish a replay from a new write, for example `replayed: true` and `message: "Энэ төлбөр өмнө нь амжилттай бүртгэгдсэн байна."`. The stored original result remains authoritative; do not fabricate a new "paid" result from the order's current balance.

## 2. Proposed receipt table (not executable yet)

Suggested table name: `public.payment_request_receipts`.

| Column | Suggested type | Purpose |
| --- | --- | --- |
| id | uuid primary key default gen_random_uuid() | Internal receipt row |
| owner_user_id | uuid not null | Current company/owner scope |
| actor_user_id | uuid not null | Authenticated employee who submitted |
| request_id | uuid not null | Stable client-generated request UUID |
| order_id | bigint not null | Target order |
| payload_fingerprint | text not null | Canonical payload identity |
| response | jsonb | Original successful RPC response |
| created_at | timestamptz not null default now() | Audit timestamp |
| completed_at | timestamptz | Completion timestamp |

Required uniqueness: `UNIQUE (owner_user_id, actor_user_id, request_id)`.

The owner scope is included even though the current app has a single-company-per-owner model; it prevents accidental cross-company key collisions when company memberships are introduced. The request UUID is not an authorization credential. Every attempt must still authenticate the caller and re-check employee permission, owner scope, order assignment, and order state.

Do not expose this table directly to browser clients. Keep RLS enabled and deny `anon`/`authenticated` access; only the trusted server RPC path should read/write it. Preserve the current SECURITY INVOKER and restricted EXECUTE grant model unless a separately reviewed requirement proves otherwise.

## 3. Atomic RPC algorithm

The idempotency receipt claim, payment mutation, order balance update, history row, and stored response must all be in **one PostgreSQL transaction / one RPC invocation**.

1. Validate actor, request UUID, order ID, amount and date. Validate amount as a decimal with at most two fractional digits; do not convert through JavaScript floating point.
2. Resolve the employee and owner; verify `can_receive_payments = true`.
3. Canonicalize the request payload and calculate a stable fingerprint over owner, actor, order, normalized amount, entry date, and normalized description.
4. Attempt to insert the receipt claim using the unique key `(owner_user_id, actor_user_id, request_id)`.
5. If the insert conflicts, load the existing receipt:
   - Different fingerprint: raise a stable conflict error (for example SQLSTATE `23505` or a dedicated application error code) without changing any financial data.
   - Same fingerprint and completed response exists: return that stored response, marked as a replay at the API boundary. Do not execute the payment mutation.
   - A committed receipt without a response should be treated as an invariant violation and fail closed. Under the single-transaction design below, a normal crash cannot leave such a row committed.
6. For a newly claimed key, lock the target order with `SELECT ... FOR UPDATE`, then repeat all current owner/assignment/status/balance checks.
7. Execute the existing payment business rules: update/insert the income row, update `orders.unpaid_balance`, and insert `order_history`.
8. Build the exact response that the client will receive and store it in `payment_request_receipts.response`; set `completed_at`.
9. Return the stored response.

### Concurrency and crash behavior

The unique constraint is the concurrency authority. If two requests with the same key arrive together, the second insert waits for the first transaction's unique-key decision. If the first commits, the second sees the completed receipt and replays it. If the first rolls back, its receipt claim and all financial writes roll back together, allowing the second request to claim and execute.

Do not commit a standalone `processing` row in a separate transaction. That creates abandoned-claim recovery complexity and can leave a request stuck after a crash. In this design, the claim remains uncommitted until the payment and response are complete.

The existing order `FOR UPDATE` lock remains necessary: it serializes different request IDs that represent distinct installments on the same order. Idempotency prevents a retry of the same action; the order lock prevents concurrent distinct payments from overpaying the order.

## 4. Existing RPC integration considerations

The live `receive_assigned_order_payment(bigint, uuid, numeric, date, text)` currently:
- checks employee permission and assigned order;
- locks the order;
- performs the financial entry, balance and history writes in one function transaction;
- calls `mark_order_unpaid_balance_paid` when a completed order's final balance is paid.

**Source-wide call-site inspection found two API entry points:**
- `api/receive-order-payment.js` calls `receive_assigned_order_payment` for employee installment/advance payments.
- `api/update-order-status.js` calls `mark_order_unpaid_balance_paid` when an admin marks the completed order's entire remaining balance as paid.

Therefore both user actions need a stable request UUID. The first action fingerprints the normalized amount, order, date and description. The completed-balance action fingerprints its operation type, owner, actor, order and entry date; the actual remaining amount is calculated under the order lock and saved in the original response. Retrying that action must replay the original amount and result even if the order has since changed.

The integration should introduce a versioned/idempotent RPC boundary for both entry points, accepting `p_request_id uuid`. No payment write path may bypass the receipt claim. Prefer a single idempotent server entry point with an explicit operation kind, or two idempotent entry points sharing the same receipt-claim primitive and transaction rules. Avoid leaving the old direct RPC path callable by a server endpoint after the new flow ships.

Avoid duplicating the payment rules in two RPCs. Prefer a single idempotent public-to-server entry point that owns the receipt lifecycle and invokes private/internal logic for the existing payment cases. Preserve actor validation and order assignment checks inside the database, not only in the API.

Do not silently change the existing RPC signature in place without reviewing all call sites and grants. PostgreSQL function overloads are separate objects; old signatures can remain callable unless their grants are deliberately reviewed. No grant change is proposed by this document.

## 5. API/client contract changes required later

- The payment UI generates a UUID once when the user confirms a payment.
- Persist the UUID with the pending submission until a definitive response is received. Network timeout, app refresh, or retry must reuse it.
- A deliberate new payment action gets a fresh UUID.
- Both `api/receive-order-payment.js` and the `markUnpaidBalancePaid` path in `api/update-order-status.js` require a `requestId` UUID generated once per deliberate action.
- The installment API validates amount as a decimal string with at most two fractional digits and passes the exact decimal string to the idempotent RPC.
- The completed-balance action passes the same stable request ID plus its order/date context; the RPC determines the exact balance under lock.
- Both APIs return the original result and an explicit replay flag. A same-key/different-payload conflict is a safe 409 response; unknown database errors remain generic to the client and detailed only in redacted server logs.
- The UI should show "Өмнө нь бүртгэгдсэн" for a replay, not imply that a second payment was collected.

A server-generated request UUID on every HTTP attempt is not sufficient: it changes on retry and defeats idempotency.

## 6. Required isolated tests before production review

1. New key: exactly one finance mutation, one balance mutation, one history row, one completed receipt.
2. Same key + same payload: original response returned; finance, balance, history and receipt counts unchanged.
3. Same key + changed amount/order/date/description: conflict; all financial tables unchanged.
4. Different key + same amount: valid separate installment if the remaining balance permits it.
5. Same key from a different actor: separate actor scope; actor still must pass assignment/permission checks.
6. Same actor/key used under a different owner scope: no cross-company replay.
7. Two concurrent requests with the same key: exactly one financial application; the other receives replay.
8. Two concurrent distinct keys on one order: order lock prevents overpayment.
9. Force history insert failure: receipt claim, finance entry, and balance update all roll back.
10. Force response persistence failure: all payment writes roll back.
11. Completed-order final-balance path: retry returns the original final-payment response without creating a second income row.
12. Amount precision: reject `1.001`, `1.005`, exponent notation, zero, negative and over-limit amounts; accept exact `1.01`.
13. Permission, wrong owner, wrong assignee, suspended/disabled employee and missing order all fail closed without receipt or financial mutation.

Concurrency tests must use separate PostgreSQL sessions/connections; sequential SQL alone cannot prove the race behavior.

## 7. Rollout gates

- Complete a source-wide call-site inventory for both current RPCs.
- Implement and test in an isolated database only.
- Verify RLS, table privileges, function SECURITY mode, search_path, and EXECUTE grants.
- Review the generated migration and rollback plan.
- Confirm a safe client deployment sequence so old clients cannot bypass the new request ID contract.
- Back up and obtain explicit approval before any production migration.
- Run a controlled end-to-end test with a test order and verify finance, balance, history and replay response.
- Only then consider production rollout.

## 8. Explicitly not done

- No live Supabase DDL or DML.
- No current payment RPC altered.
- No API or frontend behavior altered.
- No production grants, RLS policies, secrets, Meta settings or Vercel deployment changed.
- This document is a design contract, not a claim that production retries are now protected.

# QPay Authenticated API Handler Draft

Status: dependency-injected draft only. This is not a deployed API route and does not connect to Supabase or QPay by itself.

## Request trust boundary

The handler accepts only POST and a strict `Authorization: Bearer <access-token>` header. It validates that token with `supabase.auth.getUser(accessToken)`; the browser-supplied actor and owner IDs are ignored. The membership adapter must read `admin_users` by the verified Auth user ID and return the server-owned `user_id`, `owner_user_id`, `role`, and `can_receive_payments`.

Admins are allowed by the existing QPay boundary contract. Employees must have `can_receive_payments === true` and the server-loaded order must be assigned to that employee. The order adapter must constrain the order by both its ID and the membership owner ID.

## Outstanding balance

`loadOrderForPayment` is intentionally an injected server adapter. Before production wiring it must calculate the current outstanding amount from authoritative database state, under a transaction/lock or through a reviewed atomic database operation. It must not trust an amount, balance, owner, assignment, or status supplied by the browser. Only `Баталгаажсан` and `Дууссан` orders are eligible in this draft.

## Idempotency and provider safety

The `intentStore.createOrGet` operation must atomically persist the invoice intent before any provider call, enforcing the unique idempotency key and payload fingerprint in the database. Same-key/same-payload replays return the stored invoice without another QPay request. Same-key/different-payload requests conflict.

A newly-created intent is sent to the provider exactly once. A timeout is ambiguous: QPay may have created the invoice even if the response was lost. The handler marks the intent `review_required` and never automatically retries invoice creation. Provider failures and a failure to persist the returned invoice are also sent to review.

## Provider and response boundaries

The provider payload builder must use merchant configuration from server-only environment/configuration and the documented invoice adapter. The injected QPay client must be created with an explicitly supplied transport and allowlisted Merchant V2 origin. The browser response contains only invoice display fields; provider access tokens, client credentials, raw provider error bodies, and server-only ownership data are not returned.

## Required production adapter review

Before adding a real `api/` route, verify:
- The current `admin_users` membership shape and owner mapping for admins and employees.
- The correct order balance calculation, including prior QPay and manual payments, and completed-order balance behavior.
- Employee assignment and payment permission are checked from fresh database rows.
- Intent create-or-get, invoice save, and review transitions are atomic and protected by unique constraints.
- Concurrent invoice requests cannot overrun the outstanding balance.
- The provider callback is only a notification trigger; it is not proof of payment. A server-side QPay payment-check is required before any finance/order/history mutation.
- The final verified-payment write uses a separately reviewed atomic RPC; existing manual payment APIs/RPCs remain unchanged.

No production database, credentials, QPay Sandbox, real-money calls, or deployment were used for this draft.

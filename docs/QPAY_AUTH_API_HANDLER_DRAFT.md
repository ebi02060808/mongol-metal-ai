# QPay Auth-backed API handler draft

**Status: dependency-injected draft only.** This handler is not wired to a real Supabase client, production database adapter, Vercel route, QPay credentials, or live HTTP transport.

## Security and request flow

1. Require POST and a strict Bearer token.
2. Validate the token through Supabase Auth `auth.getUser(accessToken)`; do not authorize from browser-supplied IDs, user metadata, or an unverified cached session.
3. Load `admin_users` membership by verified user ID. If an owner-admin membership has no `owner_user_id`, scope it to the verified admin's own ID. Employee ownership must come from stored membership.
4. Use the QPay server-boundary helper to validate role and payment permission. Browser-supplied actor and owner IDs are ignored.
5. Load the order constrained by order ID and server-derived owner. Employees may pay only for assigned orders. Only confirmed or completed orders are eligible.
6. Calculate outstanding MNT balance server-side and reject zero, invalid, or excessive amounts.
7. Atomically create/load invoice intent and reserve its amount before calling QPay. The database adapter locks the order row, recalculates outstanding balance from trusted finance/order data, sums active reservations, and inserts the intent in the same transaction.
8. Only the request that inserted the new intent may call QPay. A pending replay returns stored invoice data; an in-progress or review-required replay never creates a second invoice.
9. On provider timeout, network exception, invalid response, or local persistence uncertainty, mark the intent for reconciliation. Do not automatically retry invoice POST because the provider may already have created the invoice.
10. Return only normalized invoice details; never return provider access tokens or credentials.

## Required production adapter contracts

- Supabase Auth: `auth.getUser(accessToken)`.
- Membership lookup: `admin_users` by verified `user_id`.
- Order lookup: filter by both order ID and server-derived owner ID.
- Outstanding balance reservation: atomic `createOrGetWithReservation`; must lock the order row and include active `creating`, `pending`, and `review_required` intents in the reserved sum.
- Intent store: atomic `createOrGetWithReservation`, `saveInvoice`, and `markReviewRequired`.
- Provider payload builder: server-side merchant invoice configuration only.
- QPay client: server-only Merchant V2 client with explicit transport and secrets supplied through secure server configuration.

## Not implemented / go-live blockers

- No Supabase route adapter or production service-role integration.
- No QPay intent table migration has been applied.
- No callback or payment verification route is implemented. A callback is only a trigger; payment must be independently checked with QPay `/v2/payment/check`.
- No finance entry, order balance, or history record is written by this handler.
- No real QPay request, Sandbox credential, production payment, database write, or deployment was performed.
- Before go-live, test atomic idempotency against the actual schema and concurrent requests; confirm completed-order balance semantics; implement reconciliation for uncertain provider timeouts; and review callback/payment-verification/atomic finance flow.

Supabase reference: https://supabase.com/docs/reference/javascript/auth-getuser
## Concurrency test scope and remaining balance reservation

The Node concurrency test uses an in-memory fake intent store to exercise two simultaneous identical requests through the handler. It proves only that the handler delegates duplicate suppression to the store contract and that the second request does not call the provider. It is not a substitute for a database uniqueness constraint or a multi-process PostgreSQL race test.

Different idempotency keys for the same order are a separate case. The handler now requires `createOrGetWithReservation`; it no longer treats a balance read as sufficient protection. `docs/QPAY_RESERVED_INVOICE_INTENT_RPC_DRAFT.sql` defines a draft transaction that locks the order, checks the idempotency replay first, subtracts active reservations, and inserts only when enough unreserved balance remains. `tests/sql/qpay-reservation-rehearsal.sql` exercises a 300,000 MNT balance with two different 200,000 MNT requests: the first reserves, an identical replay does not reserve twice, and the second is rejected. It also confirms that `review_required` retains the reservation and only a reconciled terminal state releases it.

This is still a draft contract, not a production adapter. The SQL rehearsal is isolated CI PostgreSQL, not the live Supabase schema. The production adapter must map the returned JSON fields into the handler's camelCase intent contract, validate the actual schema and finance semantics, and provide a controlled reconciliation path before QPay can be enabled.

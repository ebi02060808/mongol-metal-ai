# Duplicate Payment and Concurrency Audit — 2026-12-23

Branch: `company-foundation-isolated-rehearsal`

Status: repository-only static audit. Findings below describe application source behavior, not the current live database behavior. No production Supabase connection, query, write, migration, deployment, Meta live call or QPay live flow occurred.

## 1. Files reviewed

- `api/receive-order-payment.js`
- `api/update-order-status.js`
- `tests/receive-order-payment-handler.test.js`
- `tests/update-order-status-handler.test.js`
- `docs/PAYMENT_ATOMICITY_IDEMPOTENCY_CONTRACT_2026-12-23.md`

## 2. Confirmed source-level findings

### DUP-01 — Assigned employee payment has no route idempotency key

The assigned-payment route validates the bearer token, employee membership and `can_receive_payments`, then calls `receive_assigned_order_payment` with order ID, authenticated actor, amount, date and description. The route does not accept or pass a request idempotency key.

**Impact:** route-level retry/replay protection is not demonstrated. Whether the RPC independently prevents duplicate financial effects is unknown until its exact body and database constraints are recovered.

### DUP-02 — Confirmation income check-then-write race

The confirmation path reads order-linked income rows, then either updates a previously read row or inserts a new row. These are separate database requests. There is no transaction boundary or compare-and-swap condition visible in the route.

**Race cases:**
- Two requests both observe no prior income and both insert.
- Two admin requests both observe the same prior row and both overwrite it; one update can silently replace the other's values.
- A later failure triggers best-effort compensation, but compensation itself is another request and can race with other changes.

### DUP-03 — Completion remaining-income check-then-insert race

The completion path checks for an existing `Үлдэгдэл орлого` row with `limit(1).maybeSingle()`, then inserts if none is found. The check and insert are separate requests.

**Impact:** two concurrent completion requests can both observe no remaining-income row and attempt inserts. A database uniqueness constraint might stop one, but the exact current constraint is unknown. Even if an insert is rejected, the route's wider completion workflow is not one atomic transaction.

### DUP-04 — Order status update is not coupled atomically to finance writes

Confirmation/completion financial writes and the order status update are separate operations. On order-update failure, the route attempts to delete newly inserted income rows or restore a previously updated row. These compensating writes are best-effort and their errors are not used to establish successful rollback.

**Impact:** an interrupted request or failed compensation can leave finance and order state inconsistent. Two requests can also pass the initial state/read checks before either writes.

### DUP-05 — Payment history is written after the main mutation, best-effort

For confirmation and completion, payment-history events are inserted after the order update. Some failures are logged but do not change the successful response. Trigger-created status history actor attribution is also looked up and patched separately on a best-effort basis.

**Impact:** a successful financial mutation is not proven to have exactly one corresponding payment-history event. Retrying or concurrent requests may further complicate event counts.

### DUP-06 — Completion balance is calculated from a non-locked snapshot

The route reads existing income rows, sums them, computes the expected outstanding amount, then later inserts the remaining-income row and updates the order. No row lock or serializable transaction is visible in this API sequence.

**Impact:** two distinct concurrent receipts can both validate against the same old outstanding balance. The database RPC for employee payments may have stronger locking, but its body is unavailable; that does not establish safety for this separate completion path.

## 3. Existing tests and their limits

Current handler tests verify authentication, permission checks, argument mapping and validation using mocked Supabase clients. They do not model two simultaneous requests, actual database uniqueness, transaction rollback, row locks, RPC idempotency, or trigger behavior.

The synthetic PostgreSQL rehearsal passing is useful evidence for its synthetic fixture only. It does not prove the recovered/live application schema or RPC bodies have the same behavior.

## 4. Required next tests in a disposable restored database

Run only after exact migrations/schema, grants, RLS, RPC bodies and trigger definitions are recovered and restored into a disposable environment.

| ID | Scenario | Required assertion |
|---|---|---|
| RACE-01 | Two concurrent confirmation requests, no prior income | At most one approved initial-payment effect |
| RACE-02 | Two concurrent admin confirmations, same prior income | No silent lost update; explicit conflict or audited correction |
| RACE-03 | Two concurrent completion requests with remaining income | One remaining-income effect and one completion transition |
| RACE-04 | Two different receipts compete for the same outstanding balance | Accepted total never exceeds approved payment policy |
| RACE-05 | Same employee payment request retried with same key | One finance effect, stable replay result |
| RACE-06 | Same key reused with changed amount/order/date | Conflict and no mutation |
| RACE-07 | Finance insert succeeds but order update fails | Full transaction rollback |
| RACE-08 | Finance/order mutation succeeds but history insert fails | Full transaction rollback |
| RACE-09 | Client times out after commit and retries | Same key returns prior result; no duplicate |
| RACE-10 | Two sessions race with distinct keys against one order | Correct serialized balance and ledger totals |

Capture before/after order, finance and history rows, including counts and actor attribution. Use two independent database sessions for concurrency tests; a sequential mock is insufficient.

## 5. Recommended implementation boundary

Do not patch this by merely adding another client-side duplicate check or a static preflight query. The durable fix requires a narrowly scoped database transaction for each logical financial operation, trusted company/actor resolution, row locking or equivalent concurrency control, a database-enforced idempotency record/key, and required audit-history writes in the same transaction.

For confirmation, product semantics must first decide whether an existing payment is being reclassified/corrected or a new receipt is being recorded. Preserve the original event and actor in an auditable correction/reversal model rather than silently overwriting financial history.

## 6. Safety and status

- Documentation-only audit; no application source or production data changed.
- No production Supabase connection, read, write, DDL, RLS, grants, RPC or trigger change.
- No deployment, Meta live API call, or QPay live flow.
- Findings are static-source facts; actual database enforcement remains unknown.
- Implementation remains blocked on complete schema/migration recovery and disposable-database integration tests.

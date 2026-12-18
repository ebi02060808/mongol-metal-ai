# Messenger order reservation — isolated RPC test plan

Date: 2026-12-18
Branch: messenger-webhook-event-contracts
Status: test specification only; synthetic data; no executable migration or production changes.

## 1. Goal and boundary

This plan turns the atomic reservation contract into a repeatable disposable-Postgres test suite. It is not proof that the current webhook is idempotent and does not authorize a production schema change.

The future RPC must be tested against a throwaway Supabase/Postgres project with the exact candidate schema, constraints, grants, and RLS policies. Do not point the harness at the Mongol Metal AI production project. Do not use real Page credentials, customer data, phone numbers, orders, storage objects, or payment records.

## 2. Fixture model

Use deterministic synthetic IDs and clearly fake content:

- Company A and Company B.
- Active Page connection A1 owned by Company A; active Page connection B1 owned by Company B.
- Revoked Page connection A2 owned by Company A.
- Conversation A1-C1 under Page A1.
- Draft D1 under Company A / Page A1 / conversation A1-C1.
- Draft D2 under Company B / Page B1.
- One existing unrelated legacy-style business order, to verify the candidate migration does not rewrite old rows.
- Fake order payload version v1, with a fixed-price line item and a deterministic payload fingerprint.
- Fake outbox recipient scopes only; no actual provider delivery.

All fixture setup and cleanup must run inside a dedicated disposable database. IDs should be fixed UUIDs generated for tests, not copied from production.

## 3. Core assertions

For every successful reservation, assert all of the following using direct database queries in the isolated test database:

- Exactly one reservation exists for the typed (company_id, page_connection_id, draft_id) tuple.
- Exactly one business order is linked to that reservation.
- Exactly one draft/order link exists.
- The order payload matches the immutable draft snapshot.
- The expected outbox rows exist exactly once for their deduplication keys.
- The draft is transitioned to the intended terminal/confirmed state exactly once.
- No unrelated company, Page, order, session, photo, PDF, finance, or manual-payment row changed.

For rejected requests, assert zero new reservations, orders, links, and outbox rows. Also assert that error responses do not reveal whether another tenant's draft or order exists.

## 4. Required test cases

| ID | Scenario | Expected result and database assertions |
|---|---|---|
| R01 | First valid confirmation | created; one reservation, order, link, and expected outbox rows |
| R02 | Sequential exact retry | existing; same reservation/order IDs; all counts remain one |
| R03 | Same draft ID but different company/Page | Forged ownership rejected by FK/authorization checks; no cross-tenant rows or existence leak |
| R04 | Unknown Page connection | Safe rejection; no writes |
| R05 | Revoked Page connection | Safe rejection; no writes |
| R06 | Draft belongs to another Page | Safe rejection; no writes |
| R07 | Draft not confirmable / already cancelled | Safe rejection; no writes |
| R08 | Retry with changed price/items/snapshot version | Conflict; original order and snapshot unchanged |
| R09 | Concurrent exact duplicate | Two independent DB sessions start together; one returns created, the other existing; one order/link/outbox set total |
| R10 | Concurrent same key, different payload | Exactly one snapshot wins; other returns conflict; one order only |
| R11 | Fault after reservation insert | Transaction rollback leaves zero reservation/order/link/outbox rows |
| R12 | Fault after order insert | Transaction rollback leaves zero partial rows |
| R13 | Fault while inserting outbox | Transaction rollback leaves zero partial rows, unless outbox is explicitly separated by a documented durable state machine |
| R14 | Duplicate outbox worker claim | Only one worker claims a row at a time; a retry never creates another business order |
| R15 | Browser role attempts RPC | anon and authenticated cannot execute privileged RPC |
| R16 | Browser role reads reservation/outbox | No access unless a separately reviewed minimal read policy is explicitly required |
| R17 | Tenant A attempts tenant B IDs | Rejected; no rows or identifying details returned |
| R18 | Legacy parity check | Existing synthetic legacy order/session/photo/PDF/finance rows remain unchanged |

## 5. Concurrency harness requirements

Do not simulate concurrency by calling the RPC twice sequentially in one transaction.

The integration harness must:
1. Open two independent database connections.
2. Prepare identical request payloads and a shared start barrier.
3. Release both RPC calls at the same time.
4. Await both results and inspect the database after both transactions commit.
5. Repeat the race enough times to catch scheduling variation.
6. Run a second race with deliberately different payload fingerprints for the same tuple.
7. Record only test case IDs, result codes, timings, and aggregate row counts; never log credentials or customer data.

Use the database's real unique index and transaction behavior. Mocked JavaScript tests cannot establish this property.

## 6. Fault injection

Fault injection must occur inside the candidate transaction, using test-only hooks or deliberate constraint violations in the disposable database. Do not add production bypass parameters or public fault-injection controls.

For each injected failure point, assert full rollback of the reservation, order, link, draft-state transition, and outbox rows. If the candidate design intentionally commits a durable intermediate reservation, specify its recoverable state machine and prove that retry completes the same reservation without a second order.

## 7. Privilege and RLS matrix

Run the following as separate database roles/JWT contexts, not merely by passing a different company ID to a service-role call:

- anon;
- authenticated Company A admin;
- authenticated Company A assigned employee;
- authenticated Company A unassigned employee;
- authenticated Company B admin/employee;
- trusted server role;
- revoked Page connection context.

Verify both direct table access and RPC execution. The trusted server role must still validate the verified company/Page/draft relationship; possession of a privileged DB role must not turn untrusted request fields into authorization evidence.

If SECURITY DEFINER is considered, separately test the function owner, fixed search_path, object qualification, EXECUTE grants, RLS bypass behavior, and inability to invoke it through PUBLIC inheritance. Prefer SECURITY INVOKER where the model permits it.

## 8. Outbox and external side-effect boundary

The reservation RPC must not call Meta, generate/upload PDFs, or make network requests. The test suite substitutes a fake outbox worker.

Test:
- pending outbox row is claimable;
- concurrent claims do not process the same row simultaneously;
- retryable send failure updates attempt state without creating an order;
- successful fake send marks only the corresponding outbox row sent;
- permanent failure is retained for review and does not undo the business order;
- PDF failure is separately recoverable and never falsely marks PDF delivery complete.

No test sends a real Messenger message or uploads to real Supabase Storage.

## 9. Migration and rollback checks

Before and after applying the candidate migration in the disposable database, capture schema and aggregate row counts for the relevant synthetic legacy tables.

Verify:
- no legacy column is renamed, cast, or repurposed;
- no FK is added between incompatible legacy order_id columns and orders.id;
- manual order entry still works in the fixture;
- existing finance/payment fixture rows are unchanged;
- rollback removes only newly introduced test objects and preserves all legacy fixtures;
- the candidate migration can be reapplied cleanly to a fresh disposable database.

Do not use a production snapshot unless a separately approved, protected backup process is established. The current plan needs only synthetic fixtures.

## 10. Acceptance gate

The isolated RPC design is eligible for a later code/migration review only when:

- every required test above passes;
- concurrent tests prove one order per immutable tuple;
- fault injection proves no unintended partial transaction;
- privilege/RLS negative tests prove no cross-tenant access;
- outbox retry behavior is independent of order creation;
- migration and rollback rehearsals preserve legacy behavior;
- the actual candidate schema and function have been reviewed against current Supabase/Postgres documentation.

A green unit-test suite or mocked RPC is not enough. Passing isolated tests does not authorize production migration, Meta cutover, QPay/payment changes, or deployment. Those actions require separate fresh explicit approval.


## 11. Verified CI execution — 2026-12-18

The isolated harness completed successfully in GitHub Actions run #297 for commit `089a1eed6429ec047e12a791ebc4c329615a4022`:

- Run: https://github.com/ebi02060808/mongol-metal-ai/actions/runs/50319917675
- `node-tests`: success — locked dependency install/tree check, production dependency audit, API/library syntax checks, and all Node contract/security tests.
- `postgres-privilege-rehearsal`: success — synthetic company tenant RLS, Page-scoped event receipts, Messenger photo/PDF tenant ownership, Storage-object RLS model, transactional outbox, atomic order reservation including two independent PostgreSQL sessions, and synthetic QPay rehearsal steps.

This run verifies the repository's isolated CI fixtures only. It does **not** verify the hosted Supabase project's live RLS policies, actual Supabase Storage signed-object authorization, live Meta delivery, production database schema, or production deployment. The SQL files create synthetic rehearsal schemas in the disposable GitHub Actions PostgreSQL service. The acceptance gates in this document remain in force for any future real Supabase implementation.


## 12. Legacy photo association hardening — 2026-12-18

A route audit found that the legacy photo endpoints associated orders and Messenger sessions using the human-readable `order_number` alone. A colliding number could associate a visible order with a session/photo row belonging to a different sender.

The isolated branch now requires the existing sender identity to match at each legacy association boundary:

- `orders.messenger_sender_id` is selected with the authorized order;
- `messenger_sessions.sender_id` must match that order sender as well as its order number;
- `messenger_order_photos.sender_id` must match the same sender before a photo is signed or shown in status results;
- direct photo signing fails closed when the order has no sender identity;
- regression tests cover foreign-sender collisions for both photo URLs and batch photo indicators.

Verification: GitHub Actions run #308 passed for commit `3f6b70d0b0dfd59b2c8a148b1d54f4371ba0d685` — 492 Node tests passed, 0 failed; all synthetic PostgreSQL privilege, tenant/RLS, Messenger reservation, and isolated payment rehearsals passed.

Run: https://github.com/ebi02060808/mongol-metal-ai/actions/runs/50320919816

**Important limitation:** legacy `sender_id` is not a company/Page-connection key. This change closes order-number-only cross-sender association in the current legacy route, but does not make the legacy Messenger model safe for multiple Pages or prove hosted Supabase RLS/Storage behavior. The future multi-company path must still use verified immutable company/Page identities and database-enforced tenant relationships. No production schema, data, Storage, Meta, QPay, or deployment changes were made.

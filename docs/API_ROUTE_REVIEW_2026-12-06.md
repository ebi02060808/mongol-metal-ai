# API Route Security Review — 2026-12-06

## Scope and safety boundary

Static review only. No production database, authentication settings, Meta configuration, Vercel configuration, customer data, payment provider, or deployment was changed.

Reviewed routes:
- `api/get-order-photos.js`
- `api/get-order-photo-statuses.js`
- `api/manage-staff.js`
- `api/receive-order-payment.js`
- `api/update-order-status.js`
- `api/update-work-progress.js`
- `api/send-quote-pdf.js`
- `api/webhook.js`
- `api/webhook-signature-probe.js`

## Positive controls observed

- Dashboard API routes reviewed authenticate bearer tokens with Supabase `auth.getUser`.
- Order reads and writes in the reviewed order-management routes apply the legacy owner scope (`orders.user_id = owner_user_id`).
- Employee-sensitive operations check assignment and/or explicit capability flags in the reviewed routes.
- Photo APIs validate order membership and employee visibility before signing photo URLs.
- The signature diagnostic route returns 404 in production and has no customer-data or storage side effects.
- `send-quote-pdf.js` validates the request ID, customer name/phone, item count, dimensions, quantity, price, and PDF size/header before storing or sending.

## Findings requiring resolution before multi-company production

### 1. Legacy Messenger session ownership is not tenant-scoped

The live schema inventory records `messenger_sessions` as a legacy table without company ownership. The photo APIs locate sessions by `order_number` after checking the owning order, but the session and photo records do not themselves carry a trusted company/Page-connection key.

`api/send-quote-pdf.js` also queries `messenger_sessions` by phone and selects a sender ID without a company/Page-connection filter. The linked-orders lookup is owner-scoped, but this session lookup is not.

This is a multi-company isolation blocker. The current Messenger integration audit already identifies the webhook as a legacy single-company implementation; do not enable multiple companies or Pages by relying on sender ID, phone, or order number as globally unique identifiers.

Required before multi-company enablement:
- Add and review explicit company and Page-connection ownership for sessions, conversations, photos, and storage paths.
- Resolve the recipient Page from trusted server-side connection records.
- Scope every session lookup and Messenger send to the verified company/Page connection.
- Add isolated two-company tests for same phone, sender, and order-number collision cases.
- Rehearse schema and RLS changes in an isolated database before any production migration.

### 2. Request body size limits need explicit route-level review

Several POST routes validate field lengths and item counts after the platform has parsed the request body. The reviewed code does not establish a consistent explicit request-size boundary for every JSON route. Define and test route-specific maximum body sizes at the platform/API boundary; do not rely only on post-parse field validation.

### 3. Messenger webhook remains single-company

The webhook does not yet resolve each recipient Page ID to exactly one active company Page connection before processing. The existing multi-company routing helpers and synthetic tests do not make the production webhook multi-company. Keep this feature disabled until routing, tenant-scoped storage, event idempotency, and end-to-end isolation tests are integrated.

## Verification snapshot

- GitHub Actions run #205 on branch `messenger-webhook-event-contracts`: successful (both jobs).
- Node test job: dependency installation/tree verification, production dependency audit, JavaScript syntax checks, and all Node contract/security tests completed successfully.
- PostgreSQL privilege rehearsal job: synthetic privilege/RLS, company tenant isolation, Page-scoped event receipt, Messenger outbox, and synthetic QPay storage/idempotency/atomicity/reservation rehearsals completed successfully.
- The new messenger-webhook-dispatch-plan helper is contract-tested for multi-Page tenant routing and fail-closed handling, but is not connected to api/webhook.js and does not establish production authorization.
- Latest run is tied to code commit e2c0e9f; the following documentation-only update does not alter runtime code.
- Vercel deployment status is not certified by this CI run. Earlier Vercel checks reported provider rate limiting; no deployment was performed.
- Branch integration still requires a deliberate reconciliation plan; do not blind-merge the feature branch.

## Release decision

**NO-GO for production deployment and multi-company activation.**

This review is static evidence only. It is not a full penetration test, live device acceptance, production deployment verification, or payment certification.


## Follow-up review — 2026-12-06

The legacy photo API paths were rechecked after CI run #205. They still authorize the dashboard member and owner-scoped order before looking up Messenger sessions. The photo policy rejects duplicate visible order numbers and ambiguous session mappings before signing any storage URL. This is a fail-closed legacy safeguard only: the underlying session/photo schema still lacks trusted company and Page-connection ownership, so it does not satisfy multi-company isolation.

api/send-quote-pdf.js still selects Messenger sender IDs from phone-matched legacy sessions and uses the global Page access token. api/webhook.js still uses the global Page token for outbound messages/files and does not resolve each recipient Page to a trusted company connection before dispatch. No changes were made to these runtime paths in this review.

Next safe implementation step: design a read-only resolver contract that accepts an already verified Page connection and returns only sessions/orders/photos whose company and Page-connection IDs match. Do not retrofit legacy data or add schema assumptions until the migration and RLS design is rehearsed against an isolated database.


## Follow-up — tenant record resolver and CI #207

GitHub Actions run #207 completed successfully on the preceding code revision. Both the Node test/security job and PostgreSQL synthetic privilege/RLS rehearsal job passed, including the full Node contract/security suite and synthetic company isolation, Page-scoped receipt, Messenger outbox, and QPay reservation/concurrency rehearsals.

The pure helper `lib/messenger-tenant-record-resolver.js` now additionally requires the session's Page ID to match the verified Page connection, and accepts photos only when their object path is under the exact `company_id/orders/order_id/` prefix with no empty, dot, or traversal segments. The associated tests cover spoofed Page IDs and unsafe photo paths. This remains an isolated pure helper and is not wired into `api/webhook.js`, `api/send-quote-pdf.js`, or the legacy photo APIs.

A subsequent CI run #209 is in progress for the stricter resolver tests at the time of this note. Do not treat it as passed until its final conclusion is available. The runtime multi-company blockers and NO-GO release decision above remain unchanged.

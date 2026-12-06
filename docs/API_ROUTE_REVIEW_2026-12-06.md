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

- GitHub Actions run #200 on branch `messenger-webhook-event-contracts`: successful.
- Node test job: 358 passed, 0 failed.
- PostgreSQL privilege rehearsal job: successful.
- Vercel checks for the same branch head currently fail with provider message `Deployment rate limited — retry in 24 hours`; this is not a passing preview deployment.
- Branch comparison: 416 commits ahead and 2 behind `main`; integration requires a deliberate reconciliation plan, not a blind merge.

## Release decision

**NO-GO for production deployment and multi-company activation.**

This review is static evidence only. It is not a full penetration test, live device acceptance, production deployment verification, or payment certification.

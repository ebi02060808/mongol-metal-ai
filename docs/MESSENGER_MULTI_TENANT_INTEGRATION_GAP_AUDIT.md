# Messenger Multi-Company Page Routing — Integration Gap Audit

**Scope:** read-only inspection of `messenger-webhook-event-contracts` at the time of this audit. This document records repository code findings and a safe implementation sequence. It is not a production change plan authorization.

## Executive finding

The repository contains useful pure helpers and synthetic tests for Page-to-company routing, event normalization, and tenant-scoped conversation identity. However, the deployed webhook handler is still the legacy single-company implementation. Multi-company Page routing is **not integrated into the production request path**.

Do not describe multi-company Messenger as active or production-ready.

## What already exists

- `lib/messenger-page-routing.js`: resolves one active Page connection against an active company; rejects missing, unknown, duplicate, or inactive mappings; creates a Page-scoped key for Meta message IDs.
- `lib/messenger-page-connection-contract.js`: resolves a recipient Page ID against trusted connection rows and builds a tenant-scoped conversation identity.
- `lib/meta-webhook-event-normalizer.js`: validates Page entry / recipient consistency and emits routing metadata without message text or raw payload.
- `lib/messenger-tenant-graph.js`: validates synthetic company/Page/order/session/photo relationships.
- Existing tests cover active/unknown/duplicate/inactive Page mappings, two-Page separation, malformed event metadata, and cross-tenant graph relationships.

These helpers are pure contracts. They do not fetch trusted database rows, load tokens, authorize requests, or dispatch a real Messenger event.

## Current production webhook findings

Inspection of `api/webhook.js` shows:

1. Outbound Messenger calls use `process.env.PAGE_ACCESS_TOKEN` in `sendMessage`, PDF attachment upload/send, and PDF quick-reply delivery. This is one global Page token, not a token selected by the verified recipient Page ID.
2. The POST handler verifies the Meta request signature before parsing JSON, which should be preserved.
3. After signature verification, the handler iterates `body.entry` and `entry.messaging` directly. It does not resolve each `entry.id` / `event.recipient.id` to one active company Page connection before processing.
4. Session and order operations use the legacy `messenger_sessions`, `messenger_order_items`, `messenger_order_photos`, and `orders` data model. The webhook does not consistently scope these operations by a trusted `page_connection_id` and `company_id`.
5. Some existing duplicate-order protection uses order status / sender information, and the session completion update is conditional. There is no durable general-purpose webhook receipt table keyed by a Page-scoped Meta event ID in the inspected handler.
6. The helper idempotency key covers message events with a Meta `mid`; postbacks, delivery, read, and other events have no stable key from the current helper. Do not invent a unique key from timestamps alone.

## Required production architecture before enabling multiple companies

For every event, in this order:

1. Verify the raw request HMAC with the Meta App Secret and enforce body-size limits. Keep this before JSON parsing.
2. Normalize the event and require `entry.id === event.recipient.id`.
3. Use the recipient Page ID only as a lookup key against server-side Page connection records. Never accept a company ID, token, or tenant selector from the webhook body as authoritative.
4. Require exactly one connection with active status and an active company. Unknown, duplicate, revoked, or paused connections must fail closed without falling back to the legacy Page token.
5. Load the Page access token server-side from a protected secret store / protected database field. Never return it to browser code, API responses, or logs.
6. Scope every conversation/session/order/photo/storage query and write by the trusted `company_id` and `page_connection_id`. Conversation identity should include Page connection plus sender ID; sender ID alone is not globally unique across Pages.
7. Use the selected Page token for every outbound Graph API operation, including text, PDF upload, PDF send, and quick replies.
8. Persist a Page-scoped event receipt before non-idempotent work, with a unique constraint on the provider event key where available. Define safe retry behavior for events without a stable provider ID.
9. Keep the existing Mongol Metal path compatible during migration; do not change the active legacy flow until parity tests and a rollback plan exist.

## Safe implementation sequence

- **Phase A — contract tests only:** test trusted Page lookup, no legacy fallback for unknown Pages, two Pages resolving to different companies/tokens, token redaction, Page-scoped session lookup, and duplicate receipt behavior.
- **Phase B — schema draft only:** propose Page connections, protected token storage, company-scoped sessions/items/photos, and webhook receipts. Review constraints, RLS, service-role access, and storage paths in an isolated database rehearsal.
- **Phase C — server adapter behind a disabled feature flag:** add server-only connection lookup and token selection without routing production events to it.
- **Phase D — synthetic end-to-end tests:** simulate two companies and two Pages, including message, postback, PDF send, unknown Page, revoked connection, retries, and cross-tenant access attempts.
- **Phase E — controlled migration:** only after explicit approval, tested backup/rollback, verified all client access paths, and a separate deployment decision.

## Explicit non-goals of this audit

- No production Supabase DDL, grants, RLS, data, tokens, or settings were changed.
- No Meta app, Page subscription, webhook, or Vercel deployment was changed.
- No existing customer records or Mongol Metal Messenger behavior was modified.
- This audit does not establish that external clients, old deployed bundles, scheduled jobs, or manual workflows no longer access legacy Messenger tables.

## Acceptance criteria

Multi-company Messenger is not considered enabled until all of the following pass:

- Two active Page IDs resolve to two different active companies.
- Each Page sends outbound messages using only its own server-side token.
- A Page cannot read or mutate another Page's sessions, orders, photos, PDFs, or storage objects.
- Unknown, duplicate, inactive, or revoked Page connections are rejected with no legacy-token fallback.
- Duplicate provider events do not create duplicate orders, photos, receipts, or outbound side effects.
- Logs and public responses contain no Page access token, App Secret, raw message text, or unnecessary sender identifiers.
- The existing Mongol Metal flow passes regression tests before and after the migration.

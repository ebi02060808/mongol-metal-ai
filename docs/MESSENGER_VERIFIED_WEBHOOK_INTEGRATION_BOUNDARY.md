# Verified Messenger integration boundary

Date: 2026-12-06
Branch: `messenger-webhook-event-contracts`
Status: isolated helper and unit tests only; not wired to production routes.

## What this boundary guarantees

`lib/messenger-verified-webhook-context.js` provides two pure functions:

- `resolveVerifiedMessengerWebhookContext` requires the literal `signatureVerified: true`, a Page webhook payload, normalized event participant checks, and exactly one active Page-to-company mapping for every Page in the batch.
- It rejects the complete batch if any Page is unknown, ambiguous, inactive, or lacks a server-side `credential_secret_ref`.
- Returned event context is allow-listed: company ID, Page connection ID, Page ID, and a secret reference. It never returns arbitrary connection fields or a Page access token.
- `buildMessengerTenantQueryScope` defines required equality filters for orders, sessions, photos, and quote-PDF metadata. Callers must apply every field to the actual database query.

## Required production call order

1. Read the raw request body and verify Meta's HMAC using `verifyAndParseMetaWebhookRequest`.
2. Only after verification, load trusted active Page connections and active companies from server-only storage.
3. Call `resolveVerifiedMessengerWebhookContext({ signatureVerified: true, payload: verifiedRequest.payload, ... })`.
4. If it returns `ok: false`, stop before any database mutation, file download/upload, or Meta send.
5. Resolve the Page token from the secret manager using `credentialSecretRef`; never use `PAGE_ACCESS_TOKEN` as a multi-company fallback.
6. Apply all filters from `buildMessengerTenantQueryScope` to each related query. Add the event sender ID only as an additional filter after company/Page scope.
7. Use tenant-specific storage prefixes and verify the exact order/session/photo/PDF relationships before signing, downloading, or sending.
8. Deduplicate provider events with a database uniqueness constraint scoped to Page connection and provider event ID.

## Explicit non-goals

- This code does not perform signature verification itself.
- It does not query Supabase, retrieve secrets, call Meta, or perform side effects.
- It does not migrate tables, enable RLS, or backfill legacy rows.
- It does not make the current webhook, photo APIs, or quote-PDF route multi-company safe.
- It does not change the existing single-company Messenger behavior.

## Current blockers remain

The active webhook and PDF sending paths still use the global `PAGE_ACCESS_TOKEN`. The webhook does not yet resolve each Page ID to a trusted active company connection before processing events. Existing photo APIs still look up sessions by legacy order number, and the quote-PDF route still uses legacy phone/sender matching. Keep multi-company mode disabled until production schema, secret storage, route wiring, authorization, and end-to-end tests are implemented and separately approved.

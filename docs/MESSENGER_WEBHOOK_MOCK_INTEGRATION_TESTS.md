# Messenger webhook mock integration test boundary

Date: 2026-12-06
Branch: messenger-webhook-event-contracts

lib/messenger-webhook-boundary-runner.js is a dependency-injected orchestration harness. It is not imported by api/webhook.js and is not a production endpoint.

It enforces this call order:
1. Verify raw Meta request signature and parse JSON.
2. Only after verification, load trusted Page connection and company records.
3. Resolve every Page in the batch; unknown or ambiguous mappings reject the entire batch.
4. Resolve each Page credential through its server-side secret reference.
5. Dispatch processable events with trusted company/Page context and the matching Page credential.

The mock tests assert that invalid signatures, unknown Pages, ambiguous mappings, routing-store failures, and credential-store failures result in zero dispatches. Two Pages with the same sender ID receive different mocked credentials; unsupported event types are skipped.

## Limits
- No real Supabase query, Meta call, token, file upload, storage, webhook route, or production setting is touched.
- The mock dispatchEvent receives a token only to prove per-Page credential selection. Production code should keep token handling inside a server-only Meta client adapter.
- This does not prove the current photo/PDF APIs use tenant-scoped database filters. Those routes still have legacy sender/order-number lookups.
- The active production webhook remains legacy single-Page and uses the global PAGE_ACCESS_TOKEN. Do not enable multi-company mode.
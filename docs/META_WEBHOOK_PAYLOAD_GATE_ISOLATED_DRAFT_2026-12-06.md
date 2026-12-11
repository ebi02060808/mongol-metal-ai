# Meta Webhook Payload and Event Selection Boundary — Integration Review — 2026-12-06

## Payload gate integration

- `lib/meta-webhook-payload-gate.js` classifies malformed outer payloads, unsupported object types, missing entry arrays, and malformed Page entries.
- `api/webhook.js` calls the helper after raw-body signature verification and JSON parsing.
- Invalid payloads return HTTP 400. Non-Page objects retain HTTP 200 `EVENT_RECEIVED` acknowledgement. Valid Page entries continue into the existing handler.

## Event-selection boundary

- `lib/meta-webhook-event-selection.js` is a pure selector. It accepts a Page entry and returns only message events or payload-postback events with a sender.
- `api/webhook.js` uses this selector before entering the existing per-event handler.
- The selector has no Supabase, Storage, filesystem, credential, or Meta API dependencies.
- Unit tests cover valid message/postback selection, malformed events, missing sender, unsupported event types, and zero downstream adapter calls when no event is selected.
- Route source tests verify signature validation, payload validation, and event selection are ordered before the legacy per-event Supabase/Messenger operations.

## Verification

GitHub Actions run #250:
https://github.com/ebi02060808/mongol-metal-ai/actions/runs/47615244597

- Node tests: 448 passed, 0 failed.
- API/library JavaScript syntax check passed.
- Exact dependency installation/tree verification and production dependency audit passed.
- PostgreSQL privilege and synthetic RLS rehearsals passed.

## Important limitations

The event selector is a boundary around event eligibility, not a full dependency-injected rewrite of the legacy event handler. The actual handler still directly uses the module-level Supabase client, global Page token, and legacy single-Page/session/order lookups. Route tests are source-order/static integration tests plus pure helper tests; they are not live or runtime-injected Supabase/Meta tests. This work does not make the webhook multi-company safe.

## No live operations

No production Supabase data/schema/settings, Meta Graph API, Page token, Storage, QPay, or Vercel runtime was accessed. No deployment or production configuration change was performed.

## Messenger transport adapter extraction — 2026-12-07

- Added `lib/meta-messenger-client.js`, a server-side transport adapter with injected `fetch`, Page access token, logger, FormData, and Blob dependencies.
- Moved the existing text-message and PDF attachment upload/send transport behavior behind this adapter.
- `api/webhook.js` now delegates `sendMessage` and `sendFileAttachment` through a lazily initialized adapter. Lazy initialization preserves route import behavior when production credentials are absent in isolated tests.
- The adapter tests use synthetic credentials, mock fetch responses, and in-memory PDF bytes. They do not call Meta.
- The adapter preserves the current single global Page token model. It is not a per-company credential resolver and does not enable multi-company production operation.
- PDF generation, font download, Supabase queries/storage, event business logic, and the main route handler still use existing module-level/global dependencies. Those are not yet dependency-injected.

### CI #258

https://github.com/ebi02060808/mongol-metal-ai/actions/runs/47852121784

- Node tests: 455 passed, 0 failed.
- API/library syntax, exact dependency install/tree verification, and production dependency audit passed.
- PostgreSQL synthetic privilege, tenant RLS, Messenger media, outbox, and QPay rehearsal steps passed.

### Verification scope

This is a narrow transport-adapter extraction, not a complete route factory. Route wiring is verified with static source tests; adapter behavior is exercised with injected mock dependencies. No live Supabase, Meta Graph API, Page token, Storage, QPay, or Vercel runtime was accessed. No production configuration or deployment was changed.

## Supabase client lazy-initialization boundary — 2026-12-07

- Added `lib/lazy-supabase-client.js`, a small proxy that creates the supplied Supabase client only on first property access and caches the instance.
- The helper validates the factory and required URL/key configuration only when the client is first used. It does not print or expose credential values.
- `api/webhook.js` now uses this helper around the existing `createClient` import. Existing environment variable names and the legacy single-Page handler behavior are preserved.
- Tests use a synthetic factory and fake client to verify deferred construction, one-time reuse, method receiver binding, missing configuration, missing factory, and invalid factory results.
- A static route test verifies the route no longer creates the Supabase client at module import.
- This is client-construction isolation only. It does not inject a request-scoped client into the webhook handler, replace service-role access, change RLS, or make the route tenant-safe.

### CI #261

https://github.com/ebi02060808/mongol-metal-ai/actions/runs/47853371509

- Node tests: 460 passed, 0 failed.
- API/library JavaScript syntax check passed.
- Exact locked dependency installation/tree verification passed.
- Production dependency audit passed.
- PostgreSQL synthetic privilege, tenant RLS, Page-scoped receipt, Messenger media/storage, outbox, and QPay rehearsal job passed.

### No live operations

No production Supabase reads or writes, schema/RLS/Auth/settings changes, Meta API calls, Page token use, Storage operations, QPay activity, or deployment were performed.

## Messenger quote PDF generation dependency boundary — 2026-12-07

- Extracted the existing Mongolian quote PDF renderer into `lib/messenger-quote-pdf.js`.
- The renderer now accepts injected font fetch, jsPDF loader, Buffer constructor, clock, and timeout-signal factory. The route wires the same existing runtime implementations, preserving the current PDF content and formatting.
- Added mocked tests for successful PDF output and signature/size validation, failed font retrieval, malformed/undersized output, and missing dependencies.
- Added a route source test verifying the handler delegates to the extracted builder.
- This isolates PDF generation dependencies only. Font retrieval still uses the existing public CDN in production. Supabase Storage upload/download, order path updates, and Messenger delivery remain separate route operations and are not part of this helper.

### CI #268

https://github.com/ebi02060808/mongol-metal-ai/actions/runs/47854361683

- Node tests: 466 passed, 0 failed.
- API/library JavaScript syntax check passed.
- Exact locked dependency installation/tree verification and production dependency audit passed.
- PostgreSQL synthetic privilege, tenant RLS, Messenger media/storage, outbox, and QPay rehearsal job passed.

### No live operations

All PDF tests used mock font responses and an in-memory fake jsPDF implementation. No CDN fetch, live PDF creation, Supabase Storage access, Meta API call, Page token use, QPay activity, production data/configuration change, or deployment was performed.


## Supabase Storage adapter boundary — 2026-12-08

- Added `lib/messenger-storage-adapter.js`, an injectable wrapper for Storage `download` and `upload` operations.
- The adapter resolves its storage client only when an operation runs and passes existing bucket names, object paths, bytes, options, and provider result/error behavior through unchanged.
- `api/webhook.js` now delegates legacy quote-PDF downloads/uploads and Messenger photo uploads through this adapter. Existing bucket names (`quote-pdfs`, `messenger-photos`) and path conventions are preserved.
- Unit tests use an in-memory fake Storage client and synthetic bytes. Route source tests assert there are no remaining direct `supabase.storage.from(...)` chains.
- This is an adapter seam only: it does not add tenant scoping, change RLS, validate legacy object ownership, alter bucket policies, or enable multi-company operation. Existing route-level order/session queries and global Page-token behavior remain unchanged.
- No live Storage calls, production data/settings changes, Meta calls, payment activity, or deployment were performed.


## Messenger photo download and Storage upload boundary — 2026-12-11

- Extracted the existing Messenger image download/validation/upload flow into `lib/messenger-photo-storage.js`, with injected fetch, Storage adapter, Buffer constructor, timeout factory, clock, and UUID generator.
- Preserved the existing HTTPS host allow-list, no-redirect policy, 15-second timeout, accepted JPEG/PNG/WebP types, 10 MB declared and streamed size checks, `messenger-photos` bucket, object path format, and `upsert: false`.
- `api/webhook.js` now wires the same runtime dependencies and delegates photo persistence to the extracted service.
- Added mock-only tests for valid image storage, URL rejection, HTTP/media/size failures, missing body, streaming size enforcement/cancellation, and Storage error propagation. No external fetch or live Storage call is made by these tests.
- This extraction does not add tenant ownership checks or change legacy object paths, Page token use, order/session lookup, Storage policies, or multi-company behavior.

### Verification scope

The new unit tests exercise injected mock dependencies only. CI results will be added after the branch workflow completes. No production Supabase, Meta, Storage, payment, or Vercel deployment operations were performed.


## Messenger confirmed-order mapping boundary — 2026-12-11

- Added `lib/messenger-order-confirmation.js`, a pure mapper for the legacy `orders` insert record after the existing session, item, and admin lookups have succeeded.
- `api/webhook.js` now delegates construction of the confirmed-order row to the mapper while retaining the existing duplicate-order lookup, insert timing, status text, Messenger sender ID, quote item snapshot, and subsequent PDF/session-completion behavior.
- The mapper preserves negotiated labor-only orders as `price: null` and `unit_price: null`, and preserves the legacy default of `materials_included` for quote item pricing mode when omitted.
- Tests cover fixed-price and labor-only rows, default pricing mode, and invalid/incomplete inputs. A route source test verifies the route delegates row construction.
- This isolates row mapping only. It does not make the database writes transactional, add idempotency guarantees beyond the existing lookup, alter status transitions, or introduce tenant scoping.

### Verification scope

CI results will be added after the branch workflow completes. Tests use synthetic session/item records only. No live Supabase, Meta, Storage, payment, or Vercel deployment operations were performed.

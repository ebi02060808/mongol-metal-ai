# PDF and webhook route dependency-injection review — 2026-12-06

## Scope

Static review only, based on the current branch source. No production route code, Supabase schema/data/settings, Meta configuration, secrets, or deployment were changed. The new tests/messenger-pdf-webhook-mock-route.test.js tests the non-production signature probe and the isolated injected PDF delivery boundary; it does not import or execute the production PDF-send route or the 1,990-line webhook route.

## Findings

### api/send-quote-pdf.js

- The route now exports createSendQuotePdfHandler, which accepts an injected Supabase client, environment object, Meta fetch function, logger, and clock. The default export lazily creates and reuses the legacy Supabase client and wires the same process environment, global fetch, and console logger. This permits isolated route tests without live credentials.
- Authentication, membership lookup, order lookup/creation, legacy phone-to-sender matching, Storage download/upload, and Meta delivery remain in one handler factory.
- Meta delivery still reads PAGE_ACCESS_TOKEN from the injected environment object; the default route supplies process.env. This is intentionally preserved legacy single-Page behavior, not a tenant-aware Page credential resolver.
- The legacy sender lookup combines phone-matched rows from owner orders and all messenger_sessions; it does not constrain by verified Page connection or company.
- A route factory can inject dependencies without changing the default route contract, but doing so alone does not make the existing phone matching or global Page token safe for multiple companies.

### api/webhook.js

- The route is approximately 1,990 lines and contains many direct Supabase reads/writes, direct global-token Graph API calls, font download/PDF generation, and business workflow logic.
- The Supabase client is created at module import. Helper functions also close over module-level supabase, fetch, and process.env.PAGE_ACCESS_TOKEN.
- GET verification uses the global VERIFY_TOKEN; POST signature verification uses META_APP_SECRET.
- The POST path is verified before processing, but subsequent event handling uses the legacy single-Page/global-token model and legacy session/order lookup assumptions.
- The source does not export a route configuration disabling the platform body parser, although the signature verifier requires the raw request stream. This needs a deployment-runtime-specific verification before any route refactor or release; the signature-probe route already explicitly disables body parsing.
- Extracting only the outer handler into a factory would still leave numerous closed-over globals and would risk creating a misleading impression that the route is tenant-safe.

## Recommended safe implementation sequence

1. PDF route first: extract a dependency-injected handler factory with explicit dependencies for Supabase, environment/config, Meta fetch, logging, and clock/ID generation. Keep the current default export wired to the same legacy dependencies so existing behavior is preserved. Add route-level tests for method, auth, role/permission, validation, DB errors, storage outcomes, and Meta upload/send failures. Do not change the legacy recipient lookup or global-token semantics in this step; document them as known single-Page limitations.
2. Webhook in smaller slices: first extract/test pure request and event-dispatch decisions. Then introduce a handler factory with explicit Supabase, verified-request function, environment, fetch/Meta adapter, PDF builder, and logger dependencies. Avoid a wholesale rewrite of the 1,990-line route. Add tests for GET handshake, invalid signature with zero DB/Meta side effects, non-Page payload, malformed entry, unsupported event, and selected message branches.
3. Multi-company integration remains a separate change: wire the already reviewed Page-verification, tenant-query, secret-reference, media, and PDF boundaries only after the schema/RLS migration and legacy reconciliation are separately approved. Never fall back to global PAGE_ACCESS_TOKEN, phone-only sender matching, or unscoped session/order queries for tenant routing.
4. Runtime gate: verify the deployed platform raw-body behavior with a non-production endpoint and test credentials before any production webhook release. Do not expose secrets in test output or logs.
5. Release gate: all route tests and CI must pass; review the diff and security implications. Deployment and live Meta/Supabase testing still require separate explicit approval.

## Current verified state

- The new mock test file covers the signature-probe production guard, method guard, missing secret, invalid/valid signature metadata response, and the isolated PDF delivery boundary success, employee assignment denial, storage failure, and provider failure.
- CI run #231: Node tests 416 passed, 0 failed; PostgreSQL privilege rehearsal passed.
- The PDF route factory has additional mock route coverage. CI run #233: Node tests 422 passed, 0 failed; PostgreSQL privilege rehearsal passed. These are mock/unit-level results only. They do not verify live Supabase Storage policies, signed URLs, Meta Graph API, real Page credentials, webhook delivery, or deployed raw-body handling.
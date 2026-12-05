# Mongol Metal AI — release readiness checklist

**Audit date:** 2026-12-06  
**Branch:** `messenger-webhook-event-contracts`  
**Scope:** source, API route, dashboard, CI, and read-only Supabase metadata review.  
**Decision:** **NO-GO for a full production launch until the open items below are closed.** A controlled deployment of the existing non-QPay dashboard may be considered separately after the final release checks and explicit owner approval.

## Completed safely in the current branch

1. Updated the dashboard's SheetJS browser script from the old jsDelivr `xlsx@0.18.5` build to the official SheetJS CDN `0.20.3` build. Current dashboard code uses SheetJS for spreadsheet export; no `XLSX.read()` import path was found.
2. Added dashboard static checks for mobile viewport/layout markers, server-secret absence, SheetJS version, HTML escaping helper presence, and parsing of inline JavaScript.
3. Added baseline Vercel response headers: `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: SAMEORIGIN`, and a restrictive `Permissions-Policy`.
4. Disabled the non-production Meta webhook signature probe in `NODE_ENV=production`, with a regression test.
5. Replaced raw database/provider error messages in order-status, manual-payment, and quote-PDF API error responses with generic user-safe messages. Server logs retain the diagnostic context.
6. Added regression checks to prevent those raw backend error messages from being returned to browsers.
7. Earlier QPay idempotency, reservation, finance-boundary, webhook, and PostgreSQL concurrency rehearsals remain in the CI workflow.

## CI verification status

- Workflow #176: passed both Node tests and isolated PostgreSQL rehearsals.
- Workflow #177: passed both jobs, including the new dashboard static checks.
- Workflow #178: passed both jobs, including the production-disabled webhook probe.
- Workflow #179: passed both jobs, including the probe regression test.
- Workflow #180: passed both jobs, including Vercel response-header checks.
- Workflow #181 and #182: Node test jobs passed; PostgreSQL rehearsal jobs were still running at the time of this report.
- Workflow #183: running at the time of this report.
- The most recent API error-sanitization test commit is queued/running through CI; do not count it as fully verified until its final workflow result is green.

CI workflows use disposable PostgreSQL databases and synthetic data. They do not prove live QPay payment behavior or run migrations against production.

## Production release blockers / decisions still needed

### A. Reproducible dependencies and build
- `package-lock.json` is now committed (lockfile v3, 33 package entries) and was generated from the npm registry in GitHub Actions. CI runs `npm ci` against it and checks the direct dependency pins.
- Direct dependencies are exact pins: `@supabase/supabase-js@2.120.0` and `jspdf@4.2.1`.
- The deployed application is a static HTML dashboard plus serverless API routes, so a conventional framework build is not currently defined.
- The browser CDN references for Supabase and jsPDF are pinned to those same exact versions.

### B. Browser security hardening
- The dashboard currently contains one large inline script, many inline event handlers (about 90 occurrences in the inspected HTML), and multiple dynamic `innerHTML` assignments (about 31 occurrences).
- An `escapeHTML` helper exists and is used in several dynamic render paths, but a complete context-by-context XSS review is still required. Do not treat the helper's existence as proof every dynamic insertion is safe.
- A strict Content Security Policy is not configured. A strict policy would break existing inline scripts and inline event handlers unless they are refactored or safely nonce/hash-managed. Do not add a speculative CSP header that could disable the dashboard.
- The baseline response headers are committed and covered by a static config test. HSTS (`max-age=31536000`) was added on 2026-12-06 with a regression assertion; the follow-up CI run is pending. Verify actual response headers after a preview deployment before production.

### C. API resilience and abuse controls
- The reviewed API routes authenticate requests and use server-side Supabase access, but no shared API rate-limiting layer was found in the inspected route set.
- Add or configure appropriate rate limits for login-adjacent actions, staff-management actions, PDF generation, and Messenger/API routes before exposing the service broadly.
- Review request-size limits and input validation for all JSON APIs, not only the Meta webhook and PDF endpoints.
- Run a full API error-path and authorization review against the real production routes. Current tests are contract/static tests plus injected-handler tests; they are not live end-to-end tests.

### D. Supabase project settings and schema
- Read-only audit confirmed RLS is enabled on the five core public tables: `orders`, `admin_users`, `finance_entries`, `order_history`, and `messenger_order_photos`.
- Supabase Security Advisor reported leaked-password protection disabled. Owner must review and enable compromised-password protection in Auth settings before launch.
- Performance Advisor noted no dedicated index for `orders.assigned_to`, multiple permissive SELECT policies on `finance_entries`, and 12 indexes not observed in use. Review with real query patterns; do not drop indexes based on the advisor snapshot alone.
- Review the existing `SECURITY DEFINER` trigger functions, grants, and search paths before schema changes.
- No QPay tables are present in production. QPay schema/RPC drafts use assumed column names and must be reconciled against the verified live schema before any migration.

### E. QPay readiness
- QPay is **not production-ready**: no production QPay tables, adapter wiring, merchant credentials, Sandbox verification, callback-to-payment-check end-to-end rehearsal, or live reconciliation.
- Existing manual payment workflows must remain unchanged.
- Do not enable QPay or run any real-money tests without separate explicit approval.

### F. Browser/device acceptance
- Static checks confirm responsive layout rules exist, but they do not replace real Safari iPhone, Android, Windows Chrome/Edge, and desktop acceptance tests.
- Before launch, test login/session refresh, order creation/editing, status transitions, employee permissions, payment registration, photo viewing, PDF download/send, and spreadsheet export using non-production test accounts/data.

## Release gate

A production release should be considered only when:

- the latest commit has green Node and PostgreSQL CI jobs;
- exact dependencies and lockfile are committed;
- API and browser security review has no unresolved high-severity issue;
- Supabase Auth/security settings are reviewed;
- Vercel preview response headers and device workflows are verified;
- database migration plan and rollback/backup plan are reviewed;
- QPay is either explicitly excluded from this release or has its own separately approved end-to-end go-live plan;
- the owner explicitly approves the production deployment.

**No production database changes, Auth setting changes, real payments, credential setup, or deployment were performed during this audit.**


## Verification update — latest green commit

The latest source/test commit `170c6efaf51983e19065da795730bee6d72a9216` passed workflow **#186**:

- Node contract/security tests: **357 passed, 0 failed**.
- Isolated PostgreSQL privilege, tenant-RLS, Messenger outbox, payment, QPay storage, balance reservation, concurrency, finance-boundary, and atomic-RPC rehearsals: passed.
- `npm audit`: **0 production dependency vulnerabilities**.
- Resolved direct dependencies in CI: `@supabase/supabase-js@2.120.0` and `jspdf@4.2.1`.
- Direct dependency versions are now exact pins in `package.json`, and the browser Supabase CDN reference is pinned to `2.120.0`.

**Still open:** no committed `package-lock.json`; browser XSS/CSP review; API rate limiting; Auth leaked-password protection; real-device acceptance; preview deployment header verification; QPay production wiring. These remain release gates.


## Branch integration / deployment target

A Git comparison against `main` reported the working branch as **diverged**: at the latest comparison on 2026-12-06, `messenger-webhook-event-contracts` was 414 commits ahead and 2 commits behind the common ancestor. The two `main`-side commits are documentation changes, but the working branch contains a large set of API, dashboard, authorization, Messenger, QPay-draft, and test changes.

This is **not** a fast-forward-ready production branch. Do not point the production Vercel deployment at this branch or merge it into `main` blindly. Before production release:
1. Confirm which Git branch is currently configured as Vercel Production Branch.
2. Review the full branch diff and identify which changes belong in the intended release.
3. Reconcile the two main-side commits and any conflicting documentation.
4. Run the complete CI suite on the exact final merge commit.
5. Deploy that exact reviewed commit to Vercel Preview first; verify it before any production promotion.

No merge, rebase, production branch setting, or deployment was performed.


## Verification update — 2026-12-06 follow-up

- The latest completed verification workflow **#196** completed successfully after regenerating the lockfile: both Node and isolated PostgreSQL jobs passed; Node reported **358/358 tests passing**.
- Workflow #196 ran `npm install --package-lock-only`, `npm ci`, dependency tree validation, production dependency audit, syntax checks, and all Node contract/security tests. The generated lockfile was committed by the workflow bot to this working branch.
- The Node job's production dependency audit reported **0 vulnerabilities** for the resolved dependency tree.
- The branch-head commit at the time of the release-gate review had Vercel status checks marked failed with the provider message **"Deployment rate limited — retry in 24 hours."** This is a deployment-provider quota status, not a Node/PostgreSQL CI failure. Preview/production response behavior remains unverified.
- A follow-up change added `Strict-Transport-Security: max-age=31536000` to `vercel.json` and a static assertion. Workflow **#187** completed successfully: Node tests **357/357 passed**, and the isolated PostgreSQL rehearsal job passed. This verifies the config assertion in CI, not the actual deployed response header.
- The dashboard's browser jsPDF fallback URLs were updated from `2.5.2` to pinned `4.2.1`, matching the server dependency. Workflow **#191** passed the corrected browser dependency test.
- A source scan found 31 `innerHTML` assignments, 92 inline event-handler attributes, and 0 direct `eval` / `new Function` / `document.write` sinks. Several data-driven render paths visibly use `escapeHTML`, but a complete context-by-context XSS review is still open. These counts are source-scan observations, not proof of safety.
- The webhook request reader enforces a 1 MiB body cap and validates raw bytes before JSON parsing. A shared rate-limiting layer for the API route set was not found in this review.
- The GitHub branch endpoint reports the working branch as unprotected. The linked integration cannot read the branch-protection details (permission denied), so required-status protection has not been verified or enabled.

**Current decision remains NO-GO for production.** Do not merge or deploy the diverged branch. Vercel rate limiting, branch integration, lockfile reproducibility, XSS/CSP, API rate limits, Auth leaked-password protection, and real-device acceptance remain release gates.


## Verification update — dependency lockfile and jsPDF alignment

- Committed `package-lock.json` (lockfileVersion 3) on the working branch. It contains 33 package entries and matches the exact root dependencies.
- Workflow **#196** regenerated the lockfile from scratch using the npm registry, ran `npm ci`, checked dependency resolution and `npm audit --omit=dev`, and passed both Node and isolated PostgreSQL jobs.
- The Node test suite reported **358 passed, 0 failed**; production dependency audit reported **0 vulnerabilities**.
- The browser jsPDF fallback now uses pinned `4.2.1`, consistent with the server package dependency. No production deploy was performed.
- The current branch-head Vercel status checks still report **Deployment rate limited — retry in 24 hours**. Preview behavior and actual response headers therefore remain unverified.
- The working branch remains diverged from `main` (**412 ahead / 2 behind** at the latest comparison). It must not be merged or deployed blindly.

**Release decision remains NO-GO.** Remaining blockers include full context-sensitive XSS review, a compatible CSP strategy, shared/distributed API rate limiting, Supabase leaked-password protection, branch integration and review, Vercel Preview verification, and real-device acceptance. No production data, Auth settings, payments, credentials, or deployment were changed.


## Final verification update — committed lockfile workflow

- `package-lock.json` is committed at the working branch head and uses lockfile version 3.
- The CI workflow now installs from the committed lockfile with `npm ci --ignore-scripts --no-fund`; it no longer regenerates or pushes dependency resolutions automatically.
- Workflow **#198** on commit `091e99776952d3f1e177db828a63f475b0e7c6f9` passed both jobs:
  - Node tests: **358 passed, 0 failed**.
  - Isolated PostgreSQL privilege, tenant-RLS, Messenger, payment, and QPay rehearsal: passed.
  - Production dependency audit: **0 vulnerabilities**.
- Latest Git comparison: branch is still diverged from `main`, **414 commits ahead / 2 behind**.
- Latest Vercel status checks still report **Deployment rate limited — retry in 24 hours**.

**The code/CI preparation is stronger, but the overall production release remains NO-GO.** No branch merge, deployment, live-device acceptance, Supabase Auth setting change, or live payment test has been performed.

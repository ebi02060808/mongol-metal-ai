# Dashboard and Workflow Repository Audit — 2026-12-19

Branch: `company-foundation-isolated-rehearsal`

Scope: repository-only source inspection. No Supabase connection, no database query, no SQL execution, no production or deployment changes.

## 1. Findings

### A. Work-progress transition is still a read-then-write sequence

File: `api/update-work-progress.js`

The handler:
1. Reads the order and its current stage values.
2. Checks role, assignment, capability, completion, prerequisites, and rollback restrictions in application code.
3. Updates the stage using only `id` and `user_id` filters.
4. Inserts an `order_history` row in a separate request.

Consequences:
- Two concurrent requests can both pass validation against the same old state and then overwrite one another.
- The update and audit insert are not atomic.
- If the history insert fails, the handler logs the error but still responds HTTP 200 with success.
- The repository audit does not contain the full `capture_order_history()` trigger body, so duplicate/missing event behavior cannot be settled from source alone.

Status: previously documented in `WORK_PROGRESS_ATOMIC_RPC_CONTRACT_2026-12-19.md`; not fixed. Requires complete schema/trigger recovery and disposable-database testing before a safe implementation.

### B. Dashboard writes directly to exposed Supabase tables

File: `dashboard.html`

The browser initializes Supabase with a publishable key and performs direct table writes from client code. Confirmed write paths include:
- `orders`: order creation, editing, deletion, and status changes.
- `finance_entries`: insert, update (expense payment status), and delete.
- `company_settings`: upsert.

The UI also hides or disables actions based on `currentUserRole` and capability flags. Those checks improve usability but are not an authorization boundary: a caller can invoke the Data API outside the UI. The actual security boundary must be verified in database grants and RLS policies, including INSERT/UPDATE/DELETE policies and their `WITH CHECK` expressions.

Status: source-level observation only. The complete policy expressions and effective grants are not available in the repository, so no claim is made that these writes are exploitable or currently protected.

### C. Finance write and read scoping must be reconciled against the intended ownership model

File: `dashboard.html`

- Finance inserts set `finance_entries.user_id = session.user.id`.
- Finance list loading filters entries by `session.user.id`.
- Order lookups and the order selector use `currentOwnerUserId`, which is initialized as `admin.owner_user_id || session.user.id`.
- Order-linked income queries in the order workflow use `currentOwnerUserId`.

For a normal admin where `owner_user_id` is null, these IDs coincide. If an admin account can itself have a different `owner_user_id`, finance entries and owner-scoped orders may be read/written under different identities. The repository does not establish whether that state is valid or intended.

Status: conditional consistency risk, not a confirmed production defect. Resolve only after documenting the canonical finance owner model and checking actual RLS/policies in an isolated restored schema.

### D. Company settings are keyed to the signed-in user in the browser

File: `dashboard.html`

Settings are read and upserted with `company_settings.user_id = session.user.id`, while orders use `currentOwnerUserId`. If staff or delegated admin accounts are expected to share company-wide settings, this user-scoped keying may produce separate settings records rather than one company record.

Status: product/data-model decision requiring confirmation; do not change schema or behavior based on assumption.

## 2. Safe next steps

1. Recover the complete applied migration SQL archive and any dashboard/manual schema changes.
2. Restore into a disposable local Supabase-compatible environment, not production.
3. Verify effective grants, RLS policies, triggers, function definitions, and role membership.
4. Decide the canonical owner/company identity for finance and settings.
5. Implement and test atomic work-progress update + audit behavior only after the exact trigger semantics are known.
6. Add authenticated write-path tests for finance entries and company settings, including cross-owner attempts and UPDATE `WITH CHECK` behavior.

## 3. Explicit exclusions

- No production Supabase connection or queries.
- No production schema, data, Auth, Storage, or policy changes.
- No Meta live calls/configuration, QPay live/payment flow, Vercel configuration, or deployment.
- No secrets, tokens, service-role keys, or production data requested or handled.

This is a source audit, not a completed security certification or a full Supabase integration test.

# Company Schema and RLS Design — Review Draft

Date: 2026-11-30
Branch: `multi-company-foundation`
Status: DESIGN ONLY. No SQL has been executed and no Supabase project has been changed.

## 1. Design decisions

1. A company is the tenant boundary. Every business-owned record must resolve to exactly one company.
2. A user may belong to multiple companies. Every request must use a company selected from that user's active database memberships.
3. Browser-supplied `company_id`, role, permission, or membership data is never proof of access.
4. RLS is the database enforcement boundary for browser/publishable-key requests.
5. Server routes using a Supabase secret/service key must independently validate the user's token, active company membership, role/capability, and record ownership. Such a key bypasses RLS.
6. Preserve the current `user_id`, `owner_user_id`, `admin_users`, financial calculations, order IDs, and workflows during the first migration.
7. Company onboarding and company membership management are separate from the existing employee registration flow.
8. Facebook Page credentials remain server-only. No global single-Page access-token design for a multi-company platform.

## 2. Proposed logical schema

The exact SQL types, constraints, and indexes must be reviewed against the live schema and rehearsed in an isolated database before implementation.

### `companies`
- `id uuid primary key`
- `name text not null`
- `business_type text not null`
- `status text not null` — pending, active, suspended, closed
- `created_by uuid references auth.users(id)`
- `created_at timestamptz not null`
- `updated_at timestamptz not null`

Only an approved company onboarding flow can create and activate a company. A newly registered company should begin pending until verification/setup is complete.

### `company_members`
- `id uuid primary key`
- `company_id uuid not null references companies(id)`
- `user_id uuid not null references auth.users(id)`
- `role text not null` — owner, company_admin, manager, accountant, employee, optional viewer
- `status text not null` — invited, active, disabled
- `permissions jsonb not null default '{}'`
- `created_at timestamptz not null`
- `unique(company_id, user_id)`

Recommended indexes:
- unique index/constraint on `(company_id, user_id)`;
- lookup index on `(user_id, status)`;
- lookup index on `(company_id, status)`.

The existing `admin_users` remains in place during migration. Its roles and individual permission flags need an explicit one-to-one translation review; do not assume old and new role names have identical powers.

### `company_modules`
- `id uuid primary key`
- `company_id uuid not null references companies(id)`
- `module_key text not null`
- `enabled boolean not null default false`
- `settings jsonb not null default '{}'`
- `updated_by uuid references auth.users(id)`
- `updated_at timestamptz not null`
- `unique(company_id, module_key)`

Business type may recommend modules, but recommendations must not enable a module or perform a charge without company admin approval.

### `company_integrations`
- `id uuid primary key`
- `company_id uuid not null references companies(id)`
- `provider text not null`
- `external_account_id text not null` — e.g. Meta Page ID
- `display_name text`
- `status text not null`
- `secret_reference text` — reference to protected server-side secret storage, never the raw token
- `scopes jsonb not null default '[]'`
- `connected_by uuid references auth.users(id)`
- timestamps
- unique provider/external-account mapping, after confirming the Page ownership policy.

Raw Page tokens must never be stored in a browser-readable table, API response, Git repository, or application log.

### `company_audit_logs`
- `id uuid primary key`
- `company_id uuid not null references companies(id)`
- `actor_user_id uuid references auth.users(id)`
- `action text not null`
- `target_type text`
- `target_id text`
- `details jsonb not null default '{}'`
- `created_at timestamptz not null`

Audit data must exclude passwords, access tokens, payment credentials, and unnecessary customer personal data.

## 3. Tenant authorization model

### Request flow

1. Extract bearer token from the request.
2. Validate it with Supabase Auth `getUser(token)`; do not trust decoded client claims alone.
3. Read active `company_members` rows for the authenticated `user.id` from the database.
4. If the user has one active membership, it may be selected automatically. If multiple, require an explicit company selection.
5. Match the requested company ID against the database-returned memberships.
6. Check company status, membership status, role, and each required capability.
7. Apply the verified company ID to every select, insert, update, delete, RPC, export, and file operation.
8. Fail closed on missing membership, duplicate mapping, lookup error, suspended company, or missing capability.

The browser may send a requested company ID as a selector. It cannot establish membership or authorization.

### Capability model

Use named capabilities rather than relying only on broad role strings. Initial examples:
- `orders.read`, `orders.create`, `orders.edit`, `orders.confirm`
- `orders.assign`, `orders.update_production`, `orders.update_installation`
- `finance.read`, `finance.receive_payment`, `finance.manage_expenses`
- `staff.read`, `staff.invite`, `staff.manage_permissions`
- `messenger.read`, `messenger.reply`, `messenger.manage_integration`
- `modules.manage`, `company.settings.manage`, `reports.export`

Role presets can provide default capabilities, but the effective capability check must also respect the company's explicit permission settings and disabled membership state. Define deny precedence before implementation.

## 4. RLS architecture

RLS must be enabled on every table in an exposed schema. Policies must combine `TO authenticated` with an ownership/membership predicate; authentication alone is not tenant authorization.

For each company-owned table:
- SELECT: allow only users with an active membership in that row's `company_id`, and only when the company is active.
- INSERT: `WITH CHECK` requires an active membership and the required create capability for the same company.
- UPDATE: both `USING` and `WITH CHECK` must constrain the existing and resulting row to the same authorized company; company reassignment must not be user-controlled.
- DELETE: default deny for ordinary employees; allow only a narrowly defined administrative capability where deletion is truly required. Prefer archive/close workflows for business records.

### Membership table policy considerations

A policy that queries `company_members` from another policy on `company_members` can cause recursive RLS evaluation. The implementation must explicitly test for this.

Preferred order:
1. Keep self-membership reads narrow (a user can read their own membership rows).
2. For company-admin checks that require looking up other membership rows, consider a narrowly scoped helper in a non-exposed schema only if direct policies cannot safely express the rule.
3. If a `SECURITY DEFINER` helper is necessary, it must validate `auth.uid()` inside the function, use a fixed safe `search_path`, expose only the minimum result, revoke default PUBLIC execution, and grant EXECUTE only to the required role. Never use a broad definer function as a shortcut around RLS.
4. Run security advisors and cross-tenant negative tests after any such function is added.

Do not store mutable authorization decisions in user-editable `user_metadata` JWT claims. Database membership is the source of truth. If app metadata is ever considered, account for JWT staleness and removal/revocation delay.

### Platform administration

Platform staff roles must be separate from customer company roles. Platform support access to a customer's private finance, orders, or Messenger conversations must be explicitly granted, time-limited, scoped, and audited. Platform admin status alone must not silently grant routine access to every tenant's business data.

## 5. Existing Mongol Metal tables — migration targets

After ownership mapping is proven, add a nullable `company_id` in parallel to the relevant records:
- `orders`
- `order_history`
- `finance_entries`
- `company_settings`
- `messenger_sessions`
- `messenger_order_items`
- `messenger_order_photos`
- `admin_monitor_reads` (confirm intended scope)

For child records, derive company scope through a verified parent relationship and check legacy `user_id` consistency. Orphaned or conflicting rows block the migration.

Keep `admin_users`, existing owner columns, all existing IDs, finance fields, payment calculations, status transitions, quote items, PDF paths, Messenger sender IDs, and storage objects unchanged in the first stage.

Review these privileged database objects before integration:
- `receive_assigned_order_payment`
- `mark_order_unpaid_balance_paid`
- `assign_new_order_to_creator`
- `capture_order_history`

Every function/trigger must derive company scope from a trusted parent record and enforce the same company boundary. A service-role API or SECURITY DEFINER trigger must not rely on a browser-supplied company ID.

## 6. Storage and Messenger

### Storage
Keep `messenger-photos` and `quote-pdfs` private. Storage authorization is separate from app-table RLS. Before issuing a signed URL or serving an object, validate the authenticated user's company membership and that the object belongs to an order/session in that company. Guessing an object path must never grant access.

### Messenger
Resolve incoming Meta webhook events using the receiving Page ID to one verified active company integration. Reject unknown or ambiguous Page mappings. Use that company's server-side token and settings only. Never use a single global Page token for all companies. Verify outbound replies and PDF retrieval against the same company/Page/order association.

## 7. Test and release gates

Use synthetic Company A and Company B data in an isolated database.

Required negative tests:
- A cannot list, read by guessed ID, edit, delete, export, or aggregate B's orders, finance, history, customers, or staff.
- A cannot receive payment on B's order or change B's unpaid balance.
- A cannot assign a B employee to an A order.
- A cannot read B's Messenger sessions, photos, Page configuration, or PDFs.
- A cannot send a reply through B's Page.
- Forged `company_id`, role, permissions, or membership payloads are ignored/rejected.
- Disabled membership and suspended company access fail immediately.
- Multiple company memberships require a clear company selection.
- Platform support access is denied unless a valid scoped support grant exists.

Required regression tests for Mongol Metal:
- order creation, confirmation, work stages, assignment, and staff permissions;
- advance/partial/final payment and unpaid balance;
- finance reports and all existing calculations;
- order history and actor names;
- Messenger text/photo/order/PDF flows;
- private photo/PDF access;
- no duplicate records from webhook retries.

Release only when all records map to exactly one company, all counts and finance aggregates match baseline, all negative isolation tests pass at API/RLS/RPC/Storage layers, and backup/rollback have been rehearsed. Production migration requires separate explicit approval.

## 8. Current Supabase platform notes (checked 2026-11-30)

- Supabase's current RLS guide says exposed-schema tables require RLS and describes grants and policies as separate controls: https://supabase.com/docs/guides/database/postgres/row-level-security
- A breaking change announced 2026-04-28 says new public tables are no longer automatically exposed through the Data API; enforcement across projects began 2026-10-30. When creating future tables, explicitly review Data API exposure and grants rather than assuming a table is REST-accessible: https://supabase.com/changelog/breaking-change-new-tables-not-exposed-by-default
- Supabase CLI v3 was released 2026-11-02 and targets the local stack by default; hosted changes require explicit remote targeting and confirmation. Do not assume older CLI command behavior: https://supabase.com/changelog/breaking-change-supabase-cli-v3
- Supabase recommends publishable keys for browser/mobile clients and secret keys only for trusted server code. Legacy `anon` and `service_role` keys are scheduled for deprecation in early 2027; this project should plan a separate, reviewed key migration rather than mixing it into the tenant migration: https://supabase.com/docs/guides/getting-started/api-keys

## 9. Explicit non-actions

- This document is a review draft, not executable SQL.
- No production or development Supabase schema, row, RLS policy, RPC, trigger, bucket, or secret was changed.
- No paid branch/project was created.
- No API route was wired to the new company model.
- No production deployment was performed.

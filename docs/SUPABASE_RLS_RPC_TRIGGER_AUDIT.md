# Supabase RLS, RPC, Trigger and Storage Audit

**Repository branch:** `multi-company-foundation`  
**Project:** existing Mongol Metal AI Supabase project  
**Audit mode:** read-only catalog inspection and Security Advisor  
**Date:** 2026-11-30  
**Production changes:** none

## Scope and method

Inspected PostgreSQL catalogs for RLS flags, `pg_policies`, function definitions and ACLs, triggers, table grants, Storage buckets and Storage object policies. Ran the Supabase Security Advisor. No SQL writes, migrations, policy changes, bucket changes, deployments, or paid resources were created.

This is a point-in-time audit of the current single-company implementation. It does not prove tenant isolation for a future multi-company deployment.

## Findings

### 1. RLS status

RLS is enabled on all inspected application tables:

- `admin_monitor_reads`
- `admin_users`
- `company_settings`
- `finance_entries`
- `messenger_order_items`
- `messenger_order_photos`
- `messenger_sessions`
- `order_history`
- `orders`

RLS is also enabled on `storage.objects`.

**Force RLS is disabled** on these tables. This is not by itself a vulnerability for ordinary Supabase clients, but table owners and privileged/service-role code can bypass RLS. All privileged API and RPC paths therefore need explicit authorization and company scoping.

### 2. Existing policy model

The current policies are based on legacy `admin_users` rows, `owner_user_id`, `user_id`, role strings, and per-user boolean permission columns. They are not company-membership policies.

- `admin_users`: authenticated users can select their own membership row.
- `company_settings`: admin-only insert/select/update, keyed to the current user's `user_id`.
- `orders`: authenticated members can read permitted owner-scoped orders; inserts require allowed initial status and create permission; update/delete policies are admin-only.
- `order_history`: select is scoped through the legacy owner and assigned-order / view-all permissions. Inserts are service-role only by table grant.
- `finance_entries`: admin management is owner-scoped; employee select is limited to income for assigned orders when payment permission is enabled.
- Messenger sessions, items and photos: admin-role-only policies, without reusable company membership or named capabilities.
- `admin_monitor_reads`: service-role-only policy.

These rules are useful for preserving the existing Mongol Metal workflow, but must be migrated to active company membership plus explicit capabilities. Never accept a client-supplied `company_id` as proof of access.

### 3. Table grants and least privilege

The catalog reports broad DML grants to `anon` on `orders`, `messenger_sessions`, and `messenger_order_items`; `anon` also has non-DML grants on some other tables. Authenticated users have broad grants on several tables.

RLS currently has no `anon` policies for these application tables, so the grants do not by themselves establish row access. However, the grants are broader than the intended authenticated staff application and should be reviewed and reduced to the minimum required operations in a separately tested migration.

A notable grant/policy mismatch: `orders` has an authenticated UPDATE policy, but the inspected table grants did not include UPDATE for `authenticated`. Any browser-side direct UPDATE relying on that grant may fail even though an UPDATE policy exists. Confirm actual frontend write paths before changing grants.

### 4. Functions and RPC authorization

Inspected application functions:

- `assign_new_order_to_creator()`: SECURITY DEFINER; execute ACL is restricted to the database owner, and it is invoked by a trigger. It uses `auth.uid()` and checks the legacy owner relationship. Future tenant migration must preserve this validation and ensure the trigger cannot assign a record across companies.
- `capture_order_history()`: SECURITY DEFINER; execute ACL is restricted to the database owner, and it is invoked by a trigger. It writes a limited snapshot of order fields to `order_history`. For privileged API/service-role writes, `auth.uid()` may be null; actor identity must be supplied and verified by the trusted API if the audit history is expected to identify the actual staff member. Company identity must be written and derived from the parent order, not trusted from client input.
- `mark_order_unpaid_balance_paid(...)`: SECURITY INVOKER; EXECUTE granted to `service_role` only. It scopes the order and finance entries by legacy owner and verifies completed status and outstanding balance. It accepts actor and owner IDs as parameters, so the calling API must verify the actor's company membership and payment capability and derive the owner/company from trusted database state.
- `receive_assigned_order_payment(...)`: SECURITY INVOKER; EXECUTE granted to `service_role` only. It verifies employee role, payment permission, order ownership and assignment using legacy fields. The API must authenticate the caller and ensure `p_actor_user_id` is the authenticated user, not an arbitrary request parameter. Future version must scope all reads/writes to the same company and preserve existing payment safeguards.
- `rls_auto_enable()`: SECURITY DEFINER utility; execute ACL restricted to database owner.

No inspected application SECURITY DEFINER function had a PUBLIC/anon/authenticated EXECUTE grant. This is a positive control. Keep privileged functions narrowly callable, use a fixed safe `search_path`, fully qualify object references, and avoid adding SECURITY DEFINER merely to bypass an authorization error.

### 5. Triggers

Application triggers:

- `orders_assign_creator` BEFORE INSERT on `orders`.
- `orders_capture_history` AFTER INSERT/UPDATE/DELETE on `orders`.

Both invoke SECURITY DEFINER trigger functions. They must be included in the future company migration and integration tests. In particular, history must retain the parent order's company ID and trusted actor identity, and updates/deletes must not create cross-company history records.

### 6. Storage

Buckets inspected:

| Bucket | Public | Limit | Allowed types |
|---|---:|---:|---|
| `messenger-photos` | No | 10 MB | JPEG, PNG, WebP |
| `quote-pdfs` | No | 5 MB | PDF |

RLS is enabled on `storage.objects`, but the catalog returned **no explicit policies** for that table. Current server-side routes use privileged credentials for file operations. Keep both buckets private. Before any direct browser access is introduced, design explicit company/order-scoped Storage policies and test them with two synthetic tenants. For server-side signed URLs, first verify membership, company, parent order and file path; use company/order-prefixed object paths. Do not make either bucket public.

### 7. Supabase Security Advisor

The Security Advisor returned one warning:

- **Leaked Password Protection Disabled** — Supabase Auth's compromised-password check is currently disabled. Review and enable it in Auth security settings when the project owner is ready. This is a dashboard configuration task, not part of this read-only audit.

No other security lint was returned in this run. This is not a guarantee that all application-level authorization paths are safe.

## Multi-company migration requirements

1. Add a canonical company membership model with active/suspended state, company role and named capabilities.
2. Add `company_id` to tenant-owned records and derive it from trusted membership / parent records. Backfill existing Mongol Metal data to one initial company without changing existing IDs or financial values.
3. Replace owner-only policies with company-scoped SELECT/INSERT/UPDATE/DELETE policies that also enforce capability and parent-child company consistency.
4. Review table grants separately from RLS; revoke unnecessary `anon` and broad DML privileges only after verifying application dependencies.
5. Preserve order-status sequencing, payment calculations, payment history, assigned-employee rules and financial audit history.
6. For SECURITY DEFINER functions, retain narrow EXECUTE ACLs, safe search paths and explicit actor/company authorization. Prefer SECURITY INVOKER where possible.
7. Route Messenger events by receiving Facebook Page ID to a company-specific Page connection; never use one global Page token or first-admin fallback.
8. Keep Storage private and scope every signed URL/object lookup to the company and verified parent record.
9. Add two-company negative tests for every table, RPC, trigger, API route, Messenger Page and Storage bucket. Include suspended membership, cross-company IDs, forged actor IDs, changed parent IDs, and unauthorized capabilities.
10. Verify the migration against a staging database and synthetic fixtures before any production deployment. Do not create a paid Supabase branch or project without explicit approval.

## Limitations

- This audit reads live metadata and function source, not every possible runtime call path.
- No live RLS impersonation tests were run; the existing mock isolation tests do not validate PostgreSQL policies.
- No policy, grant, Auth setting, trigger, function, bucket, storage object or production data was changed.
- The Security Advisor result is a point-in-time snapshot.

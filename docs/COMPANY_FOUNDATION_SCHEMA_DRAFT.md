# Mongol Metal AI — company foundation schema draft

Date: 2026-11-30
Branch: `multi-company-foundation`
Status: DESIGN ONLY — not executed against Supabase.

## Purpose

Prepare a safe company/tenant foundation for the existing Mongol Metal AI application. The current Mongol Metal business remains the first company and continues using its existing orders, finance, staff, Messenger, quote/PDF, and reporting workflows.

This document is a logical schema proposal, not an executable migration. Do not run it on production.

## Core entities

### 1. companies

One row per customer business.

Proposed fields:
- `id uuid primary key`
- `name text not null`
- `business_type text not null` — initially metal, retail, restaurant, delivery, construction, services, other
- `status text not null` — pending, active, suspended, closed
- `created_by uuid not null references auth.users(id)`
- `created_at timestamptz not null`
- `updated_at timestamptz not null`

The first row will represent the existing Mongol Metal business. The exact owner/user mapping must be confirmed from current production data during a separately approved migration rehearsal; do not guess it from a display name.

### 2. company_members

Maps authenticated users to companies.

Proposed fields:
- `id uuid primary key`
- `company_id uuid not null references companies(id)`
- `user_id uuid not null references auth.users(id)`
- `role text not null` — owner, company_admin, manager, accountant, employee, optional viewer
- `status text not null` — invited, active, disabled
- `permissions jsonb not null default '{}'`
- `created_at timestamptz not null`
- `unique(company_id, user_id)`

A user may belong to more than one company in the future. Requests must resolve the active company through a verified active membership, not by trusting a company ID sent from the browser.

### 3. company_modules

Stores which modules a company has explicitly enabled.

Proposed fields:
- `id uuid primary key`
- `company_id uuid not null references companies(id)`
- `module_key text not null`
- `enabled boolean not null default false`
- `settings jsonb not null default '{}'`
- `updated_by uuid references auth.users(id)`
- `updated_at timestamptz not null`
- `unique(company_id, module_key)`

Suggested module keys: messenger_ai, orders, crm, inventory, pos, finance, staff, delivery, sector_workflows, ai_insights.

Business type may generate recommendations, but modules remain disabled until an authorized company admin approves them.

### 4. company_integrations

Stores company integration metadata, including Facebook Page mapping.

Proposed fields:
- `id uuid primary key`
- `company_id uuid not null references companies(id)`
- `provider text not null` — initially meta
- `external_account_id text not null` — e.g. Facebook Page ID
- `display_name text`
- `status text not null` — pending, active, expired, disconnected, error
- `secret_reference text` — reference to a server-side secret store; do not store raw access tokens in a browser-readable table
- `scopes jsonb not null default '[]'`
- `connected_by uuid references auth.users(id)`
- `created_at timestamptz not null`
- `updated_at timestamptz not null`
- unique provider/account mapping, after confirming whether one Page can ever be shared by multiple companies (default policy: one Page belongs to one company only).

Raw Page access tokens must remain server-side and be encrypted using a managed secret/key service. Never return them from API responses, browser queries, logs, or Git commits.

### 5. company_audit_logs

Tracks sensitive company-level configuration actions.

Proposed fields:
- `id uuid primary key`
- `company_id uuid not null references companies(id)`
- `actor_user_id uuid references auth.users(id)`
- `action text not null`
- `target_type text`
- `target_id text`
- `details jsonb not null default '{}'`
- `created_at timestamptz not null`

Do not put passwords, access tokens, full payment credentials, or unnecessary customer personal data in audit details.

## Compatibility with existing Mongol Metal AI

Do not remove or rename the existing `admin_users` table in the foundation phase.

Before adding company ownership to transactional tables, create a reviewed mapping:
- current owner user ID → the first Mongol Metal company ID;
- each current admin/staff user → company membership and role;
- each existing order → company;
- each order_history row → company through its order;
- each finance_entries row → company through its existing owner/order relationship;
- Messenger sessions/items/photos → company through the verified owning Page/order mapping;
- company_settings and admin_monitor_reads → the existing Mongol Metal company.

Some rows may not have a direct order foreign key or may be owner-scoped only. Those must be counted and reconciled explicitly; do not infer missing ownership from names or dates.

For the first migration, preserve existing IDs and legacy `user_id` / `owner_user_id` fields. Add company scope in parallel, compare record counts and finance totals, and only consider retiring legacy ownership in a later separately approved phase.

## Authorization requirements

1. RLS must check an active `company_members` row for `auth.uid()` and the target `company_id`.
2. Role/permission checks must be consistent between RLS and server APIs.
3. The browser must not be allowed to create membership rows that grant owner/admin roles.
4. Company integration secrets must not be selectable by ordinary authenticated clients.
5. Service-role APIs must perform explicit user, company, role, and record ownership checks because service-role access bypasses RLS.
6. Add negative tests proving Company A cannot read, update, enumerate, export, or download Company B's data.
7. Platform support access must be separately authorized and audited; platform administration must not imply default access to customer finance or customer conversations.

## Rollout order

1. Confirm the exact current Mongol Metal owner/admin/staff mapping from production read-only inspection.
2. Review this logical schema and the RLS/role model.
3. Obtain an isolated development database before executing any SQL.
4. Create the new foundation tables in development only.
5. Add and test company membership/RLS without migrating live business records.
6. Rehearse data mapping and compare counts, finance totals, and current workflow tests.
7. Only after backup, rollback review, and explicit approval, plan a production migration window.

## Explicit non-actions

- No SQL in this document has been executed.
- No production table, row, RLS policy, function, or storage object has been changed.
- No live Messenger Page or access token has been connected or modified.
- No deployment has been performed.

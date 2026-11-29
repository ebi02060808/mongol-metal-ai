# Mongol Metal AI — Multi-company foundation plan

## Goal
Evolve the existing Mongol Metal AI application into a multi-company business platform while preserving the current metal-fabrication system and its data.

## Safety rules
- All work in this document and future implementation starts on the `multi-company-foundation` Git branch.
- Do not change the production `main` branch or production Supabase database as part of the foundation work.
- Do not delete, rename, or bulk-update existing production tables or records.
- Do not expose service-role keys, Facebook Page access tokens, passwords, or other secrets in client code or commits.
- Every company must be isolated at the database/API level, not merely hidden in the interface.
- A company administrator and its employees may access only their own company's data, subject to explicit role permissions.
- AI recommendations must not silently activate financial, messaging, or operational actions. Require company approval and verified source data.

## Existing system to preserve
The current product supports metal-fabrication orders, order history, finance entries, staff permissions, Messenger orders/photos, quotes/PDFs, work progress, and admin monitoring. These workflows and their calculations must remain unchanged during the initial foundation phase.

## Proposed tenancy model
- `companies`: one record per business, with legal/display name, business type, status, owner, and timestamps.
- `company_members`: maps authenticated users to a company with a role and membership status.
- `company_modules`: enabled modules per company, with configuration stored separately from transactional data.
- `company_integrations`: company-owned integrations such as Facebook Pages. Store Page identifiers and encrypted tokens server-side only; never return secrets to browsers.
- `company_audit_logs`: records important administrative and integration changes.

Every company-owned transactional record must eventually carry a `company_id`, and every read/write must verify membership and permissions for that company. This must be enforced with Supabase Row Level Security and server-side authorization.

## Initial business types
1. Metal fabrication (the existing workflow)
2. Retail / shop
3. Restaurant / café
4. Delivery / logistics
5. Construction / repair
6. Other services

Business type selects recommended modules and starter workflows; it must not force-enable them.

## Modular service catalogue
- Messenger AI and customer conversations
- Orders / sales / quotations
- Customers / CRM
- Inventory and product catalogue
- Cashier / POS
- Income, expenses, receivables, payables, and reports
- Staff, roles, and approvals
- Delivery / dispatch
- Sector-specific workflows (for example restaurant menu/table orders or construction progress)
- AI-assisted setup and operational insights

## AI onboarding principles
1. Company admin enters basic business information and optionally connects a Facebook Page.
2. AI analyzes only information the company has authorized it to inspect.
3. AI proposes the business type, modules, required data, and suggested workflows with reasons.
4. Admin reviews and approves each module and integration.
5. The system asks for missing or uncertain prices, stock levels, policies, and financial settings instead of guessing.
6. Changes are auditable and can be disabled by the company admin.

## Safe implementation phases
### Phase 1 — Architecture and compatibility (no database changes)
- Document the tenancy model, roles, module catalogue, and migration safeguards.
- Map current tables, API routes, and UI flows to their future company ownership.
- Identify every existing owner_user_id / user_id authorization path.
- Define automated checks for cross-company access and existing metal workflow regressions.

### Phase 2 — Company foundation (development environment only)
- Design and review SQL for companies, memberships, modules, and integrations.
- Confirm an affordable isolated development database is available before any Supabase branch/project is created.
- If no paid development database is available, continue with local SQL drafts and code review only; do not run migrations against production.
- Add company-scoped authorization tests before connecting any existing data.

### Phase 3 — Existing business compatibility
- Create a migration plan that maps the current metal business owner and records to one company.
- Dry-run counts and foreign-key mappings; reconcile all counts before/after.
- Preserve existing IDs, finance history, Messenger data, staff assignments, and reports.
- Do not execute the migration until a verified backup, rollback plan, and explicit approval exist.

### Phase 4 — Company administration
- Company registration and company profile.
- Company admin invites/adds employees.
- Company-scoped staff roles and permissions.
- Platform admin can manage company accounts without unrestricted access to company financial/customer content by default.

### Phase 5 — Modules and integrations
- Company admin selects approved modules.
- Facebook Page connection uses Meta OAuth and server-side token storage.
- Webhooks route incoming messages by verified Page ID to the correct company.
- App Review / required Meta access is completed before offering Page connection broadly.

### Phase 6 — AI setup and sector workflows
- AI recommends setup based on authorized Page/business data.
- Admin approves recommendations.
- Add and test workflows one business sector at a time.

## Required acceptance tests
- Company A cannot read, modify, export, or infer Company B's orders, customers, staff, finance, Messenger sessions, photos, or reports.
- An employee cannot exceed permissions granted by their own company admin.
- Company integration secrets are never sent to browser clients or logs.
- Existing metal-fabrication order, payment, finance, reporting, PDF, and Messenger workflows continue to work without changed calculations.
- Failed migrations can be rolled back without losing existing data.

## Immediate next task
Complete a read-only inventory of existing frontend/API authorization and data ownership on this branch. Produce a table mapping each existing table and API route to its current owner field, authorization check, and proposed future `company_id` scope. No production database changes are part of this task.

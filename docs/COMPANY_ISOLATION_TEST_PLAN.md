# Company isolation test plan

## Purpose
Verify the intended tenant boundary with two synthetic companies before any database migration or API integration.

## Test coverage
- Company A and B order lists are scoped independently.
- Guessed cross-company order IDs cannot be read, updated, or deleted.
- Finance entries are company-scoped.
- Messenger photos and storage paths are company-scoped.
- Employees need explicit capabilities for sensitive areas such as finance.
- A user cannot select a company where they have no active membership.
- Suspended memberships fail closed.
- Messenger webhook Page IDs map to exactly one active company integration; unknown or duplicate mappings fail closed.

## How to run
Run the repository's Node test runner in an environment with the project's test dependencies available:

```sh
node --test tests/company-isolation.test.js
```

## Important limitation
These are synthetic, in-memory tests of the intended authorization and query-scoping rules. They do **not** prove that PostgreSQL RLS, Storage policies, Supabase RPCs, API routes, or Meta webhooks enforce the same rules. No Supabase connection is made, no live data is read or changed, and no deployment is performed.

## Required before production
1. Add company_id to each tenant-owned table through a reviewed migration and backfill.
2. Enable and verify RLS policies for SELECT, INSERT, UPDATE, and DELETE; grants must also be reviewed.
3. Scope every server-side read/write by the authorized company, not a client-supplied company_id alone.
4. Review SECURITY DEFINER functions, service-role routes, Storage object access, and webhook Page routing.
5. Run equivalent integration tests against an isolated test database with two companies and real JWT roles.
6. Preserve all existing orders, history, finance calculations, staff assignments, Messenger records, PDF files, and reports.


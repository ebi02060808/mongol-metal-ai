# Company Access Resolver — Test Notes

Status: isolated code and unit tests only. Not deployed and not connected to Supabase.

## Files
- `lib/company-access.js`: pure authorization decision helper.
- `tests/company-access.test.js`: Node built-in test suite.

## Security boundary
This helper is not an authentication mechanism and does not fetch memberships. A future API adapter must:
1. Read the bearer token from the request.
2. Validate it with Supabase Auth using `supabase.auth.getUser(token)`.
3. Query membership rows on the server using the authenticated `user.id`.
4. Pass only those database-returned rows to `resolveCompanyAccess`.
5. Apply the returned `companyId` to every data query and mutation.
6. Return 401 for missing/invalid authentication and 403 for denied membership or capability.

Never accept membership rows, role, capabilities, or the authoritative company ID from browser request data. A requested company ID is only a selector; it is not proof of access.

## Current behavior
- Rejects missing authenticated user identity.
- Ignores membership rows for a different user.
- Accepts only active memberships with a company ID and role.
- Requires an explicit company selection when more than one active membership exists.
- Rejects company IDs outside the authenticated user's active memberships.
- Enforces allowed roles and every requested capability.
- Fails closed for malformed membership results and duplicate rows.

## Deliberate limitations
- No Supabase query, schema assumption, authentication, cookie handling, or HTTP response handling.
- No current API route imports this helper.
- No SQL migration, RLS policy, production database change, environment variable, or deployment was made.
- The membership table and final column names must be confirmed against the approved schema before writing the Supabase adapter.

## Local test
Run from the repository root:

```sh
node --test tests/company-access.test.js
```

The 10 current unit tests passed in a local Node.js test run. Before integration, add tests for database lookup failures, duplicate membership rows, and company-scoped reads/writes in an isolated test database.

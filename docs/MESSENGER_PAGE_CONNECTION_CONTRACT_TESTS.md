# Messenger Page connection contract tests

These tests exercise pure JavaScript contracts only. They do not connect to Supabase, Meta, Vercel, or production data.

## Covered cases

- Known active Page resolves to the company on the trusted connection row.
- Unknown Page is rejected; no global/legacy token fallback is permitted.
- Disconnected, revoked, pending, and error connections are rejected.
- Duplicate Page ID rows are treated as ambiguous and rejected.
- Missing tenant/connection identifiers are rejected.
- Conversation identity requires company, Page connection, and sender identifiers.
- The same sender on separate Page connections has a distinct conversation identity.

## Limits

The database must still enforce the unique Page ID constraint and composite company/Page foreign key. These helpers cannot prevent concurrent writes, replace RLS, verify Meta signatures, fetch secrets, or prove live tenant isolation. Those require database and non-production integration tests after the schema is approved.

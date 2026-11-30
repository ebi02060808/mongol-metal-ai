# Messenger multi-company isolation contract tests

Date: 2026-11-30  
Branch: `multi-company-foundation`

## Scope

`lib/messenger-tenant-graph.js` is a pure in-memory validator used only by synthetic tests. It models company-specific Facebook Page connections, Messenger sessions, orders, and private photo object paths. It does not call Meta or Supabase and stores no Page tokens or secrets.

## Contract rules covered

- Every active Facebook Page ID resolves to at most one active company connection.
- A Page connection must belong to an existing active company.
- A Messenger session must match its Page connection's company and Page ID.
- Sessions cannot attach to an order belonging to another company.
- A photo must reference a session and order in the same company.
- Photo object paths must begin with the expected company/order prefix and reject path traversal.
- Inactive integrations cannot receive new session associations.

## Tests

Synthetic tests cover two isolated companies, duplicate Page IDs, unknown/suspended companies, cross-company Page routing, Page ID mismatch, cross-company order links, photo/session/order mismatch, unsafe storage paths, and inactive integration handling.

## Production requirements still outstanding

These tests do not verify actual webhook behavior. Before production Messenger multi-tenancy:
1. Verify Meta `X-Hub-Signature-256` against the raw POST body.
2. Resolve `entry.id` to exactly one active Page connection in trusted server-side data.
3. Retrieve that company's Page token from server-only secret storage; never accept a token from the browser or webhook payload.
4. Scope session, order, photo, and PDF lookups by company and connected Page.
5. Keep Storage buckets private; verify the database photo association before issuing a signed URL.
6. Reject unknown, duplicate, inactive, or ambiguous Page mappings without falling back to a global admin or global Page token.

## Safety boundary

No production routes, Supabase schema/RLS/policies, Page connections, tokens, storage objects, existing customer records, or deployment were changed. The helper is not imported by production routes and is not runtime authorization. Real API, webhook, Meta signature, Storage, and RLS integration tests remain necessary.

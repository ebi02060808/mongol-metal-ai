# Messenger photo and quote-PDF mock integration boundaries

Date: 2026-12-06
Branch: messenger-webhook-event-contracts
Status: isolated mock boundaries and tests; production API routes unchanged.

`lib/messenger-media-boundaries.js` provides dependency-injected orchestration for future tenant-aware photo reads and quote-PDF delivery.

## Photo read contract
- The authenticated member must belong to the same company as the active Page connection.
- Repository reads receive company ID, Page connection ID, Page ID, and exact order ID as required filters.
- Returned records are revalidated by the pure tenant record resolver.
- Membership must be explicitly active; employee assignment is checked before any signed URL is created.
- Only exact database-returned storage paths associated with the requested order are signed.

## Quote PDF delivery contract
- The active Page connection and company membership are checked before reads.
- Exactly one tenant/Page/order-scoped PDF metadata row must exist.
- Exactly one Messenger sender must be linked to the same tenant, Page, and order.
- The Page credential is resolved from the trusted connection secret reference; a missing reference blocks delivery.
- The PDF download and Meta send happen only after all ownership and recipient checks pass.
- There is no caller-supplied sender ID, phone, order number, storage path, or global token fallback.

## Test limits
- All repository, signing, storage, secret, and Meta operations are mocked.
- This is not a Supabase adapter and does not establish production RLS or query behavior.
- Current `api/get-order-photos.js` and `api/get-order-photo-statuses.js` still use legacy `messenger_sessions.order_number` lookup.
- Current `api/send-quote-pdf.js` still uses phone-based sender resolution and global `PAGE_ACCESS_TOKEN`.
- Do not enable multi-company mode or describe the active routes as multi-company safe.
- Production schema, data, storage, Meta configuration, credentials, and deployment are unchanged.

## Synthetic PostgreSQL Storage-object RLS rehearsal

- CI run [47607734443](https://github.com/ebi02060808/mongol-metal-ai/actions/runs/47607734443) completed successfully on 2026-12-06.
- Both `node-tests` and `postgres-privilege-rehearsal` passed.
- The PostgreSQL rehearsal uses an isolated disposable database and synthetic `storage_policy_rehearsal` tables. It exercises owner, assigned employee, unassigned employee, cross-company owner, and revoked-Page visibility expectations.
- JWT subject claims are set at session scope for this SQL script so each simulated authenticated session retains its identity across statements.
- This is still only a synthetic metadata/RLS rehearsal. It does not create or query Supabase's real `storage.objects`, call the Storage API, create signed URLs, or validate hosted-project policies.
- No production Supabase schema, data, policies, Storage objects, credentials, Meta configuration, or deployment were changed.

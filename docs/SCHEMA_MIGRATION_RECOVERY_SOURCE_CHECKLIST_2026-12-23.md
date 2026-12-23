# Mongol Metal AI — Schema & Migration Recovery Source Checklist
Date: 2026-12-23
Branch: company-foundation-isolated-rehearsal

## Purpose
Track safe, repository-only recovery paths for the original Supabase schema and migration SQL needed before hybrid company finance integration tests can run.

## Search status

| Source | Status | Evidence / limitation |
|---|---|---|
| Current repository branch | Checked | No `supabase/` or `migrations/` directory; current SQL files are synthetic rehearsal fixtures or design drafts. |
| Known repository branches | Checked | Five branches were enumerated: `company-foundation-isolated-rehearsal`, `main`, `messenger-webhook-event-contracts`, `meta-webhook-signature-draft`, `multi-company-foundation`. No additional schema/migration/backup-named branch was found. |
| Code search for `schema.sql`, `pg_dump`, `CREATE TABLE finance_entries`, `supabase/migrations` | Checked | No matching indexed code results. Search-index absence is not proof that no artifact exists elsewhere. |
| GitHub Releases | Checked | No releases returned. |
| Git tags | Incomplete | Tags endpoint could not be verified through the available GitHub integration; do not claim there are no tags. |
| GitHub Actions artifacts | Not yet exhaustively checked | Requires enumerating relevant workflow runs and their artifact lists; artifacts may have expired. |
| Developer machine / old ZIP / local Git clones | Not accessible | User/developer-held archives may still exist. |
| Supabase backups / external storage | Not checked | No production project access was used or authorized. |

## Recovery sources to check next

1. **Developer's original working computer**
   - Search project folders and Downloads for `supabase/migrations/`, `*.sql`, `schema.sql`, `pg_dump*.sql`, and project ZIP archives.
   - Check older Git clones, local branches, stashes, and unpushed commits.
2. **GitHub Actions**
   - Inspect relevant historical workflow runs for artifacts containing SQL exports or migration bundles.
   - Confirm artifact name, run, commit, creation time, retention/expiry, and exact contents before treating it as evidence.
3. **External archive locations**
   - Check user-controlled Google Drive, OneDrive, iCloud Drive, email attachments, or backup disks for the original SQL/ZIP.
   - Do not upload secrets, access tokens, service-role keys, customer records, or production data into chat or repository.
4. **Supabase backup/export**
   - Only consider a sanitized schema-only export after the user gives separate, explicit authorization for a production read/export.
   - Never infer permission for this from a generic “ok”.
   - Prefer schema-only output; exclude customer/order/finance rows and secrets.

## Evidence acceptance rules

A recovered artifact is a candidate only if it has:
- source/provenance (where it came from, who created it, and when);
- complete file list and stable hashes;
- migration version/order and original SQL bodies, where applicable;
- DDL for tables, columns, defaults, sequences, indexes, constraints and extensions;
- exact RLS policies including both `USING` and `WITH CHECK`;
- grants, role memberships and default privileges;
- full function definitions including owner, `SECURITY DEFINER/INVOKER`, `search_path`, and EXECUTE ACLs;
- trigger definitions and dependent objects;
- Storage policies if used by the relevant workflows.

A migration-name list, schema screenshot, partial catalog report, generated draft, or synthetic rehearsal SQL is not a reproducible production baseline.

## Validation sequence after recovery

1. Preserve the source artifact unchanged; record SHA-256 hashes.
2. Review for secrets and personal/customer data; sanitize only a copy.
3. Restore into a disposable Supabase-compatible environment, never production.
4. Compare restored catalog with the historical 2026-12-04 sanitized snapshot, treating that snapshot as historical evidence only.
5. Run authenticated Data API tests for Company A/B, admin/staff, actor attribution and tenant isolation.
6. Run direct RPC authorization, idempotency, concurrency and rollback tests.
7. Reconcile legacy finance records to the hybrid company ledger using a reviewed, reversible mapping.
8. Only after all gates pass, prepare a separate implementation proposal for review and explicit approval.

## Current blockers

- Full migration SQL or an equivalent verified schema-only export is not available in the inspected repository evidence.
- Exact current RLS predicates, effective ACLs, RPC bodies and trigger definitions remain unknown.
- Production schema and payment behavior have not been verified.
- Hybrid finance disposable integration tests remain **BLOCKED** until a trustworthy schema source is recovered and restored.

## Safety record

This checklist documents repository research only. No production Supabase connection/query/export, database write, DDL, grant, RLS, trigger, RPC, Auth, Meta, QPay, Vercel configuration change, or deployment was performed.

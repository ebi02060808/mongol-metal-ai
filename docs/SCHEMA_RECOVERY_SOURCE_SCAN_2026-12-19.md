# Schema recovery source scan — 2026-12-19

**Repository:** ebi02060808/mongol-metal-ai  
**Inspected branch:** company-foundation-isolated-rehearsal  
**Scope:** GitHub repository tree and history metadata; no Supabase connection.

## Result

A recursive Git tree scan was performed for the isolated rehearsal branch and the other currently listed repository branches.

| Branch | Tree entries | Migration/source finding |
|---|---:|---|
| company-foundation-isolated-rehearsal | 263 | No `supabase/` or `migrations/` directory; no checked-in applied migration chain |
| main | 15 | No SQL or migration directory |
| messenger-webhook-event-contracts | 250 | Draft SQL and synthetic rehearsal SQL only; no migration directory |
| meta-webhook-signature-draft | 74 | One legacy dry-run SQL and a migration planning document; no migration directory |
| multi-company-foundation | 71 | One legacy dry-run SQL and a migration planning document; no migration directory |

The isolated branch contains SQL files under `docs/` and `tests/sql/`, including grant-hardening, QPay, Messenger and company/RLS drafts or rehearsals. These are not evidence of the exact SQL applied to the hosted project and must not be treated as an authoritative migration chain.

## Git history and workflow archive checks

- Inspected the repository commit history across the active development lineage back to the initial commit dated 2026-09-21. The initial commit tree contains only `readme.md`; no database or migration source is present there.
- GitHub commit-history queries for `supabase/migrations`, `migrations`, and `supabase` returned no commits.
- Reviewed the two workflow files listed under `.github/workflows/` on the isolated branch. They run Node contract tests and synthetic PostgreSQL rehearsals. They do not upload schema/migration artifacts, run Supabase migrations, or perform schema exports.
- GitHub Actions artifact listing returned **0 artifacts** for the repository at the time of this check.
- GitHub Releases listing returned an empty list; no release asset archive was available through that endpoint.
- A direct Git refs lookup for tags returned **0 tag refs**. The repository branch listing returned exactly the five branches shown in the table above. This confirms there are no currently visible Git tags through that endpoint; it does not rule out deleted refs or external archives.

These results do not rule out workstation backups, external CI systems, deleted artifacts, or archives outside this repository.

## Existing schema evidence and unresolved gaps

The repository's sanitized catalog snapshots identify nine public application tables, RLS policy names and broad policy intent, selected grants, trigger names, and payment RPC signatures. They do not contain a complete restorable schema.

Still required before a faithful disposable restore:
- All 26 applied migration SQL bodies in their original order, plus any dashboard/manual changes.
- Complete table, constraint, index, sequence and column DDL.
- Verbatim RLS `USING` and `WITH CHECK` expressions.
- Effective schema/table/column/sequence/function ACLs and role membership/default privileges.
- Full function definitions, owners, security modes, search paths, EXECUTE grants, and trigger definitions.
- Required Supabase Auth/JWT compatibility setup and extension prerequisites.
- Storage metadata and policies only if Storage is included in the rehearsal.

## Recommended recovery sources

1. Original developer workstation or backup containing the migration directory.
2. Previous source-control repository or archived branch not present in the currently listed branches.
3. External CI build artifacts or release archives not available through the inspected repository endpoints.
4. An independently approved schema-only export from a disposable restore or other authorized recovery source.

Do not infer migration bodies from version/name metadata. Do not connect to production as part of this repository-only workflow. If no complete source is recovered, keep the disposable restore and executable write-policy rehearsal marked NO-GO.

## Explicit non-actions

- No Supabase project was connected to or queried.
- No SQL was executed.
- No production schema, policy, grant, function, trigger, data, Auth, Storage, Meta, QPay, Vercel or deployment setting was changed.

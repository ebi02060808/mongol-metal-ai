# Migration SQL archive recovery guide

Date: 2026-12-19
Repository: ebi02060808/mongol-metal-ai
Target branch: company-foundation-isolated-rehearsal

## Purpose

Find the original SQL migration files and any manual schema-change scripts so a faithful, disposable database rehearsal can be built. This is a file-discovery procedure only.

## Safety rules

- Do not connect to the production Supabase project for this search.
- Do not run `supabase db push`, `supabase migration up`, `psql`, or any deployment command.
- Do not upload or share `.env`, `.env.local`, access tokens, database URLs, service-role keys, or other credentials.
- Do not rename, edit, or delete candidate migration files. First make a separate copy/archive.
- A folder containing only migration version numbers or a migration ledger is not enough; the original SQL bodies are required.

## Search locations

Check, in this order:

1. Original developer workstation and the original project checkout.
2. Desktop, Documents, Downloads, project backup folders, external drives, and archived ZIP files.
3. Cloud-synced folders and backup snapshots that were used by the developer.
4. Old clones, old branches, and archived copies of the repository.
5. Any handover archive from the person who initially created the Supabase schema.

Likely folder and file names include:
- `supabase/migrations/`
- `migrations/`
- `database/`, `db/`, `sql/`, `schema/`, `backup/`
- `*.sql`, especially timestamped or numbered migration files
- `schema.sql`, `dump.sql`, `structure.sql`, `supabase-schema.sql`

## Windows PowerShell: list candidate SQL files

Open PowerShell in the likely project folder and run this read-only search:

```powershell
Get-ChildItem -Path . -Recurse -File -Filter *.sql -ErrorAction SilentlyContinue |
  Select-Object FullName, Length, LastWriteTime |
  Sort-Object FullName
```

Search common project/backup locations (this can take time):

```powershell
$roots = @("$HOME\Desktop", "$HOME\Documents", "$HOME\Downloads", "$HOME\source", "$HOME\Projects")
Get-ChildItem -Path $roots -Recurse -File -Filter *.sql -ErrorAction SilentlyContinue |
  Select-Object FullName, Length, LastWriteTime |
  Sort-Object FullName
```

## macOS / Linux: list candidate SQL files

From the project folder:

```sh
find . -type f -iname '*.sql' -print
```

Search common home folders:

```sh
find ~/Desktop ~/Documents ~/Downloads ~/Projects ~/Developer -type f -iname '*.sql' -print 2>/dev/null
```

## Check whether a candidate folder is a real migration chain

A useful candidate should contain the actual SQL bodies, usually with version/timestamp prefixes. Check that:
- Files are ordered and no versions are missing.
- The full set of 26 applied migrations is present, if that is the ledger count for the relevant database.
- Manual/dashboard changes made outside migrations are separately documented.
- There are no credential values embedded in the files.

Do not assume that a newly generated schema dump is equivalent to the original migration history. Keep original migration files and manual-change records distinct.

## What to share for review

Share only:
- A ZIP containing the candidate migration SQL files and relevant non-secret schema scripts; or
- A file listing showing names, sizes, and dates, if you want the candidates checked first.

Before sharing, inspect the archive and remove:
- `.env*`, private keys, certificates, tokens, passwords, connection strings, database URLs, and service-role secrets.
- User/customer data and production exports.

If a schema dump contains table data, do not share it. Prefer schema-only SQL with no INSERT/COPY data.

## What happens after files are found

1. Inventory filenames, version order, and checksums.
2. Compare the candidate set with the recorded migration ledger.
3. Identify manual schema changes and required Supabase extensions/auth assumptions.
4. Restore only into a disposable local PostgreSQL/Supabase environment after the source set is reviewed.
5. Run authorization, RLS, trigger, RPC, and concurrency tests there.
6. Keep production isolated. No deployment or production database changes are included in this process.

## Current known gap

The repository scan found no complete migration directory or original migration SQL bodies in the inspected branches/workflows. Existing synthetic PostgreSQL rehearsals are not a faithful restoration of the live Supabase schema.

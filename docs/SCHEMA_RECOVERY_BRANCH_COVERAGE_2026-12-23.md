# Schema Recovery — Branch Coverage Snapshot — 2026-12-23

Repository: `ebi02060808/mongol-metal-ai`  
Inspection method: GitHub recursive Git tree reads only  
Scope: five named branches; no Supabase connection and no production read.

## Result

No original timestamped migration chain or `supabase/migrations/` directory was found in any of the five inspected branch trees.

| Branch | Tree paths | SQL files | Migration directory / timestamped migration chain |
|---|---:|---:|---|
| `main` | 15 | 0 | Not found |
| `messenger-webhook-event-contracts` | 250 | 25 | Not found |
| `meta-webhook-signature-draft` | 74 | 1 | Not found |
| `multi-company-foundation` | 71 | 1 | Not found |
| `company-foundation-isolated-rehearsal` | 285 | 27 | Not found |

All five tree responses reported `truncated=false`. The current rehearsal branch's 27 SQL files are design/dry-run SQL and synthetic test/setup SQL. They are not a complete applied migration chain and must not be combined or run as a substitute baseline.

## Additional GitHub archive/ref checks

Read-only GitHub repository endpoint checks on 2026-12-23 returned:

- Git tag refs: 0.
- Releases: 0.
- GitHub Actions artifacts: 0.
- Visible branches: exactly the five branches listed above.

These checks cover the currently visible repository refs and GitHub-hosted release/workflow artifacts available through those endpoints. They do not rule out deleted refs, expired artifacts, external CI storage, workstation backups, cloud backups, or archives held outside GitHub.

## Cross-check against historical migration ledger

The repository's historical recovery-gap document records 26 applied migration version/name entries, from `20261108065955` through `20261127210838`. The SQL bodies are still absent from the inspected branch trees. The version/name ledger is provenance metadata only; it cannot reconstruct the actual schema, policy expressions, grants, triggers or function bodies.

## Implication for hybrid finance remediation

The owner/actor remediation must remain design-only until the real schema and authorization contract can be reproduced. In particular, do not change `finance_entries.user_id`, add an owner/company column, or replace browser query filters based solely on the historical catalog summary.

## Next acceptable source artifacts

Any one of these may start the recovery process, subject to provenance and completeness review:

1. The original, ordered SQL files for the 26 applied migrations, plus any separately applied manual SQL changes.
2. A reviewed schema-only export that includes exact table DDL, indexes, constraints, sequences, policies, grants, function/trigger definitions, and required platform dependencies.
3. An approved backup/archive containing the same information, with no application data or secrets.

A migration ledger, table list, screenshot, or design draft alone is insufficient.

## Safety boundary

- No production Supabase connection, including read-only access, was made.
- No database SQL was executed.
- No production schema, data, policies, grants, Auth, Storage, RPCs or triggers were changed.
- No deployment, Meta live call or QPay live flow was performed.
- This snapshot is not proof that no archive exists outside these five inspected Git branch trees.

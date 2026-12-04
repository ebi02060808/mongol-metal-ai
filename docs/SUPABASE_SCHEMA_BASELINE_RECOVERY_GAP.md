# Supabase schema baseline recovery — gap report

Date: 2026-12-04
Branch: `messenger-webhook-event-contracts`
Project: existing Mongol Metal AI Supabase project
Status: READ-ONLY DISCOVERY — no production changes

## Verified findings

- Supabase project is reachable and healthy.
- Supabase migration metadata API reports 26 applied migration records.
- The repository branch does not contain a `supabase/` directory, a `migrations/` directory, or checked-in migration SQL files.
- The repository currently contains only design/draft SQL files under `docs/`; these are not a complete reproducible schema baseline.
- The live public application tables and selected table definitions, constraints, RLS policies, grants, triggers, and RPC definitions have been inspected in earlier read-only audit work.
- A prior all-schema table inventory also showed Supabase-managed `auth`, `storage`, and `realtime` schemas. These managed schemas must not be blindly copied or recreated as application migrations.

## Migration records returned by Supabase

| Version | Name |
|---|---|
| 20261108065955 | add_order_quantity_and_unit_pricing |
| 20261108080340 | add_order_history_and_finance_entries |
| 20261108081409 | add_employee_role_and_order_permissions |
| 20261108081724 | link_employee_accounts_to_company_owner |
| 20261108083928 | add_private_quote_pdf_storage |
| 20261108084319 | store_messenger_quote_line_items |
| 20261108101802 | add_facade_pricing_mode |
| 20261108153515 | allow_multiple_income_categories_per_order |
| 20261108154942 | add_manual_unpaid_balance_to_orders |
| 20261108172944 | grant_admin_users_write_to_service_role |
| 20261108175253 | record_paid_order_balance |
| 20261109034848 | security_and_query_performance_baseline |
| 20261109034913 | add_admin_company_settings |
| 20261109121730 | finance_controls_and_payables |
| 20261109164055 | add_order_assignment_and_a_b_visibility |
| 20261109164129 | keep_all_orders_permission_read_only |
| 20261109164539 | lock_down_order_creator_trigger_function |
| 20261110033115 | restrict_employee_order_edits_and_add_create_permission |
| 20261110160305 | grant_service_role_select_order_history |
| 20261122071500 | allow_all_work_progress_history_events |
| 20261122072728 | restrict_messenger_tables_to_admins |
| 20261127193954 | grant_service_role_update_finance_entries |
| 20261127194401 | grant_service_role_update_order_history |
| 20261127210145 | add_granular_employee_order_permissions |
| 20261127210658 | secure_assigned_employee_payment_rpc |
| 20261127210838 | allow_payment_staff_read_assigned_order_income |

## What this means

The migration names and versions are useful provenance, but they do not contain the SQL bodies. They are not sufficient to recreate the database. The design SQL drafts in this repository must not be treated as already-applied migrations.

## Safe recovery plan

1. Locate the original migration SQL from the original developer machine, any previous repository/branch, CI artifact, or approved backup. Do not fabricate SQL from migration names.
2. Compare recovered migration files with the live database catalog. Check object definitions, indexes, constraints, policies, grants, triggers, functions, storage buckets/policies, and extensions.
3. Mark any unrecovered object as a baseline gap. Reconstruct only from verified live definitions, with provenance comments; distinguish exact catalog-derived definitions from inferred application intent.
4. Store a reviewed baseline in a separate Git branch as a recovery artifact. Do not automatically run it against production.
5. Validate in a disposable local PostgreSQL/Supabase environment using synthetic data. A plain PostgreSQL test is not equivalent to full Supabase Auth, PostgREST, Storage, or Realtime behavior.
6. Only after a complete rehearsal, backups, rollback plan, and explicit approval should any production migration be considered.

## Explicit non-actions

- No production SQL write, DDL, grant, RLS, trigger, RPC, or data change.
- No Supabase branch or project created.
- No paid resource created.
- No deployment or Meta API request.
- No secrets or customer data copied into this document.

# Dashboard Direct Supabase Access Review — 2026-12-18

Branch: `company-foundation-isolated-rehearsal`

Scope: static source inspection of `dashboard.html` only. No production database connection, no SQL execution, no browser session, no live API calls, and no deployment.

## Summary

The dashboard browser client talks directly to Supabase using the project's publishable key and the signed-in user's session. The publishable key is not a secret; the security boundary must therefore be enforced by database grants and RLS, not by hiding the key.

The current dashboard still models tenant ownership through the legacy `user_id` / `owner_user_id` fields. There is no `company_id` context in the inspected dashboard source. This means the UI has not yet been converted to first-class company membership and company-scoped queries.

## Source-confirmed findings

### 1. Direct browser-to-database access remains extensive

The file creates a Supabase browser client and directly accesses these tables:

| Table | Direct `.from()` call count |
|---|---:|
| `orders` | 13 |
| `finance_entries` | 7 |
| `order_history` | 2 |
| `company_settings` | 2 |
| `admin_users` | 1 |
| **Total** | **25** |

Counts are from a static regex scan of the inspected file, not runtime telemetry.

### 2. Legacy owner identity is the active dashboard scope

The dashboard reads `admin_users` by the authenticated `user_id`, selects `owner_user_id`, and assigns:

```js
currentOwnerUserId = admin.owner_user_id || session.user.id;
```

Orders, order history and several finance queries are filtered with `user_id = currentOwnerUserId`. Other finance operations use `session.user.id`. This mixed convention needs to be reconciled before tenant migration; otherwise a company member may see inconsistent subsets or write rows under a different owner identity.

### 3. Direct writes bypass the proposed company-aware API boundary

The dashboard directly inserts orders, inserts/updates/deletes finance entries, and upserts company settings. Examples include:
- New in-person orders with `user_id: currentOwnerUserId`.
- Finance entries with `user_id: session.user.id` and `created_by: session.user.id`.
- Company settings upserted with `user_id: session.user.id` and conflict key `user_id`.

A future `company_id` migration must explicitly decide whether these writes remain client-side under strict RLS or move behind company-authorized server routes/RPCs. Merely adding `company_id` columns will not secure these paths.

### 4. Company settings currently appear user-owned

Settings are selected using `user_id = session.user.id` and upserted with `onConflict: "user_id"`. This is not a company-level settings model. A multi-user company will need a clear ownership rule (company-level settings, member-level preferences, or both) and matching unique constraints/RLS.

### 5. UI filtering is not a security boundary

Dashboard-side filters such as `user_id = currentOwnerUserId` improve query specificity but cannot replace RLS. Every directly accessed table and every write operation must be tested under authenticated users from different companies, including attempts to change ownership identifiers.

## Required checks before any tenant cutover

1. Obtain an authorized schema snapshot from a disposable/non-production Supabase environment; do not infer the hosted schema from application code.
2. Inventory actual RLS policies, grants, triggers, foreign keys, unique constraints, and Storage policies for the five directly accessed tables.
3. Decide whether `company_settings` is company-owned or member-owned.
4. Define a single authoritative company context derived from authenticated membership; never accept a client-supplied `company_id` as proof of access.
5. Add negative tests for cross-company select, insert, update, delete, and ownership reassignment on all direct browser paths.
6. Reconcile legacy `user_id` versus `owner_user_id` semantics before backfill.
7. Only then plan a staged migration and UI/API cutover.

## Limitations

This is a static review of the checked-in dashboard source. It does not establish the current hosted Supabase schema, live RLS behavior, actual production data shape, or runtime access outcomes. No production resource was queried or modified.

## Conclusion

The dashboard is not yet company-context aware. The next safe implementation step is to validate the real schema and RLS in a disposable environment, then design a company-aware access layer for the 25 direct table calls. Do not perform a production migration or enable multi-company onboarding based on this source review alone.

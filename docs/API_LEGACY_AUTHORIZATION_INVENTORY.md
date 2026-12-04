# API Legacy Authorization Inventory

Branch: `messenger-webhook-event-contracts`
Scope: source inspection only; no route behavior changed.

## Purpose and safety boundary

This inventory maps the current API authorization model to the proposed canonical company capabilities. It is a planning artifact, not an authorization migration. The existing production application still uses the legacy single-company `admin_users` model. Do not enforce the proposed capabilities until membership data, ownership mapping, route-by-route compatibility, and regression tests are ready.

The current canonical server helper is `lib/server-company-access.js`, backed by `lib/company-access.js`. The inspected API route files do not import or call that helper. Therefore, the helper's passing unit tests do not demonstrate that these endpoints enforce company membership or capabilities.

## Canonical capability vocabulary (proposed mapping)

| Capability | Intended action |
| --- | --- |
| `orders.read` | Read orders and permitted order metadata |
| `orders.create` | Create an order or quote-derived order |
| `orders.update` | Edit order fields and assignment |
| `orders.confirm` | Confirm an order / move it into confirmed workflow |
| `orders.close` | Close or complete an order |
| `orders.progress.update` | Update production / installation progress |
| `orders.assign` | Assign an order to a staff member |
| `finance.read` | Read financial entries and payment state |
| `finance.receive_payment` | Receive and record a customer payment |
| `staff.read` | View company staff and permitted actor names |
| `staff.manage` | Create, edit, disable staff and manage permissions |
| `messenger.read` | Read Messenger-linked order/photo data |
| `messenger.reply` | Send a Messenger reply or quote PDF |
| `messenger.integration.manage` | Connect/configure a company's Facebook Page |
| `platform.monitor.read` | Read platform-level operational monitoring data |

These names are a target vocabulary only. They are not currently wired to the legacy API routes.

## Endpoint inventory

| Endpoint | Current authentication / role gate | Current data scope | Proposed capability mapping | Risk / notes |
| --- | --- | --- | --- | --- |
| `GET api/admin-monitor.js` | Bearer token validated with Supabase Auth; requires legacy `admin` role | Derives `ownerUserId = owner_user_id || user.id`; reads orders, history, finance, staff under that owner | `platform.monitor.read` only if this is truly platform-wide; otherwise split into `orders.read`, `finance.read`, `staff.read` | High sensitivity: aggregates order and finance data. Must not become a cross-company endpoint merely because the caller is a company admin. Clarify platform-vs-company purpose before migration. |
| `GET api/get-order-photos.js` | Bearer token validated; membership must be legacy `admin` or `employee` | Resolves owner; fetches orders and Messenger photo/session records; assignment and `can_view_all_orders` checks apply | `messenger.read` plus `orders.read`; employee visibility remains assignment/visibility constrained | Sensitive customer photos. Preserve owner + order visibility checks and ensure Page/company scoping before multi-tenant Messenger tables are introduced. |
| `GET api/get-order-photo-statuses.js` | Bearer token validated; legacy `admin` or `employee` | Owner-scoped orders; admin or assigned employee / `can_view_all_orders` visibility | `messenger.read` plus `orders.read` | Keep response limited to permitted order identifiers/status metadata. Do not infer permission from client-supplied order IDs. |
| `POST api/manage-staff.js` | Bearer token validated; legacy admin/employee accepted for some read paths; mutation actions require admin | Uses `owner_user_id || user.id`; staff queries, order assignment and permission updates scoped to owner; assigned staff must belong to same owner | Read actions: `staff.read`; assignment: `orders.assign`; staff creation/edit/disable/permission changes: `staff.manage` | High risk. The route mutates staff permissions and order assignment. Keep same-company membership checks and prevent a company admin from granting platform roles or capabilities outside the allowlist. History writes are separate from mutations and may not be atomic. |
| `POST api/receive-order-payment.js` | Bearer token validated; legacy employee must have `can_receive_payments === true`; admin path is not the same as employee path | Payment RPC receives explicit actor ID; order ownership/assignment is validated in route/RPC flow | `finance.receive_payment` and `orders.read` (plus assignment constraint where applicable) | Financial mutation. Preserve explicit actor identity, RPC execute restrictions, amount/date validation, and idempotency. Do not replace with a broad `finance.write` permission. |
| `POST api/send-quote-pdf.js` | Bearer token validated; legacy admin/employee; employee needs `can_create_orders === true` | Owner-scoped order lookup and quote/order creation | `orders.create`; sending the PDF additionally requires `messenger.reply` | External side effect to Meta. Currently relies on global `PAGE_ACCESS_TOKEN`; must later resolve active Page connection and token by company/Page. Do not send until the transaction/outbox design is implemented. |
| `POST api/update-order-status.js` | Bearer token validated; legacy admin/employee; checks confirmation/payment/close flags and assignment in action-specific branches | Loads order by ID and owner; financial entries and history writes are owner-scoped | Split by action: `orders.confirm`, `orders.close`, `finance.receive_payment`, `finance.read`, and possibly `orders.update` | Very high risk. Multiple order/finance/history writes are multi-step and not uniformly atomic. Preserve transition rules and explicit actor attribution; do not map every action to one generic order-update capability. |
| `POST api/update-work-progress.js` | Bearer token validated; legacy admin/employee; employee must be assigned and have the specific production/installation permission | Order selected by ID + owner; update and history are separate writes | `orders.progress.update` with a stage-specific capability or stage constraint | History failure can be logged while the main update succeeds. Need atomic update+history before treating the route as fully migrated. |
| `POST api/webhook.js` | Meta webhook boundary; POST signature validation is performed before parsing/processing | Legacy single-company flow; selects legacy admin and writes orders under that admin's owner; Messenger tables are not consistently company/Page scoped | Inbound event handling: `messenger.integration.manage` is a connection prerequisite, not caller authorization; processing must resolve Page -> active company connection. Outbound replies: `messenger.reply`. Order creation: `orders.create` under the resolved company policy. | Critical tenant-isolation boundary. Preserve raw-body HMAC validation. Replace global Page token and global admin selection only after Page ID routing, durable event receipt, company scoping and outbox are implemented. |
| `POST api/webhook-signature-probe.js` | Diagnostic route; no company membership authorization found in inspected source | No business data scope identified | No company capability; operational diagnostic should be disabled or restricted outside production | Confirm deployment exposure and intended use. A probe route should not expose secrets, signature values, or raw request data. |

## Cross-cutting findings

1. **No route integration yet:** the inspected API routes do not call `requireCompanyAccess` / the server company access helper. Canonical helper tests are not route integration tests.
2. **Legacy role mismatch:** existing routes mostly expect `admin` and `employee`; the canonical company role allowlist uses `owner`, `company_admin`, `manager`, `accountant`, `employee`, and `viewer`. Do not change the allowlist to accept legacy roles as a shortcut.
3. **Ownership model mismatch:** current routes scope data using `user_id` and `owner_user_id`. The target model scopes by `company_id` and validated company membership. A safe migration needs an explicit, reviewed mapping from each legacy owner to one company.
4. **Service-role caveat:** server routes use privileged Supabase access after separately validating the bearer token. PostgreSQL `auth.uid()` does not automatically represent the end user for service-role writes. Each route must enforce caller identity, company membership, capability, row scope and actor attribution in trusted server code.
5. **Permission granularity:** legacy boolean columns (e.g. `can_confirm_orders`, `can_receive_payments`, `can_close_orders`, `can_view_all_orders`) do not map one-to-one to a single broad capability. Preserve action-specific semantics and assignment rules.
6. **Atomicity:** status, progress and staff endpoints can perform the primary write and history write separately. Permission migration must not conceal partial-write behavior; transaction/RPC redesign is a separate prerequisite.
7. **Messenger isolation:** `webhook.js` and `send-quote-pdf.js` still use the global `PAGE_ACCESS_TOKEN`. The Page connection must be resolved from the inbound/outbound Page context, and credentials must never be returned to clients or logs.

## Recommended migration order (planning only)

1. **Read-only low-risk route:** consider `get-order-photo-statuses.js` only after company mapping exists; test admin, assigned employee, unassigned employee, suspended company, and cross-company order IDs.
2. **Other read routes:** migrate `get-order-photos.js` and then company-scoped dashboard reads. Photo access requires stronger privacy regression tests.
3. **Staff route:** separate read, assignment, and staff-management actions; migrate each action to its own capability and verify company boundaries.
4. **Progress route:** introduce atomic update + history behavior before changing authorization.
5. **Payment and order status:** migrate last among business routes; preserve RPC grants, explicit actor IDs, transition rules and atomic financial/order invariants.
6. **Messenger:** migrate only after Page routing, durable event receipts, transactional outbox, and per-company credential resolution are ready.

## Test requirements before any route migration

- Actual handler-level tests, not only pure-helper or synthetic contract tests.
- No bearer token, invalid token, suspended company, inactive membership, ambiguous membership.
- Every canonical role and each required capability, including explicit denial for unknown/legacy role aliases.
- Cross-company order ID, finance row, staff ID, photo/session ID, and Page connection ID.
- Assigned vs unassigned employee and legacy `can_view_all_orders` equivalents.
- Actor identity and history consistency for every mutation.
- Retry, duplicate request, partial failure and concurrent update behavior for payments/status/Messenger.
- Regression tests for current Mongol Metal workflows before any deployment.

## Explicitly not done

- No API endpoint behavior changed.
- No production database schema, RLS, grants, data, tokens, Meta settings, or Vercel deployment changed.
- No live API or Meta end-to-end test performed.
- This inventory is based on source inspection and must be revalidated against the branch before implementation.

# Messenger company action authorization contract

This is a pure, synthetic authorization contract. It is not wired into API routes and does not authenticate requests, query Supabase, or enforce database RLS.

## Action-to-capability mapping

| Messenger action | Required company capability |
|---|---|
| Read a conversation | `messenger_read` |
| Create an order | `orders_create` |
| Attach an order photo | `orders_update` |

## Required server-side sequence

1. Verify the user's Supabase Auth identity.
2. Load that user's memberships from trusted server-side storage.
3. Resolve the requested company through `resolveCompanyAccess`.
4. Load the Page connection from trusted storage using both its ID and selected company ID.
5. Pass the authenticated user, trusted memberships, selected company, Page connection and action to `authorizeMessengerCompanyAction`.
6. Scope every subsequent conversation/order/photo query by the resolved company and Page connection. Never rely on a client-supplied company ID or Page connection object.
7. Enforce the same boundary in PostgreSQL RLS and Storage policies.

## Explicit limitations

- The helper accepts inputs; it does not prove that those inputs came from trusted storage.
- Synthetic tests do not exercise API routes, Supabase Auth, PostgreSQL RLS, Storage, or Meta.
- Do not wire this into production until the company and Page-connection schema exists and route-level tests are complete.
- Existing Mongol Metal orders, payments, finance, and Messenger records remain untouched.

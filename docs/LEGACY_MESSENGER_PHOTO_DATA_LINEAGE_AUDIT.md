# Legacy Messenger photo data-lineage audit

Date: 2026-12-04
Branch: `messenger-webhook-event-contracts`
Status: READ-ONLY CODE TRACE — no production data or API changes.

## Executive finding

The source code confirms that `messenger_order_photos.order_id` is **not** the numeric `orders.id`. It stores the per-order UUID held in `messenger_sessions.order_id`. The UUID is generated with `randomUUID()`, and the photo Storage object path is prefixed with that same UUID.

The current `orders` row does not persist this UUID. At order completion, it stores the human-readable `messenger_order_number` and `messenger_sender_id`. Consequently, the legacy photo API bridges the photo UUID to a dashboard order indirectly through `messenger_sessions.order_number` and `orders.messenger_order_number`.

This establishes the code-level lineage, but it does **not** establish the actual contents, completeness, or uniqueness of production rows. A read-only database reconciliation is still required before migration.

## Source trace

### 1. Session creation and reset

In `api/webhook.js`:
- A new `messenger_sessions` row is inserted with `sender_id`, `order_id: randomUUID()`, `order_number: createOrderNumber()`, and `step: "product"` (around lines 810–822).
- Starting another order updates the existing sender session with a fresh `order_id: randomUUID()` and a fresh `order_number` (around lines 959–976 and 1676–1693).
- Session lookups and updates use `sender_id` as the row selector (for example, around lines 793–797 and 1033–1045). This means the session row represents the current conversation state, while its `order_id` value changes between order cycles.

### 2. Photo storage object path

The `saveMessengerPhoto(senderId, orderId, attachment)` helper:
- Builds the Storage object path as `${orderId}/${Date.now()}-${randomUUID()}.${extension}` (around lines 530–546).
- Uploads the object to the private `messenger-photos` bucket.
- Therefore the first path segment is the per-order session UUID passed by the caller.

### 3. Photo database row

Both photo-save paths in `api/webhook.js` insert:
- `order_id: session.order_id`
- `sender_id: senderId`
- `file_path: fileName`

These inserts occur around lines 845–859 and 901–910. This directly confirms that `messenger_order_photos.order_id` stores the current session's per-order UUID, not the dashboard's numeric order primary key.

### 4. Dashboard order creation

When the Messenger quote is saved into `orders` (around lines 1827–1858), the inserted row includes:
- `user_id: admin.user_id`
- `order_source: "messenger"`
- `messenger_sender_id: senderId`
- `messenger_order_number: session.order_number`

The insert does not include `session.order_id`. Thus the direct UUID relationship is not stored on the dashboard order row in the current code.

### 5. Current photo API bridge

- `api/get-order-photos.js` first scopes the dashboard order by numeric `orders.id` and legacy owner. It then finds `messenger_sessions` by `order_number = orders.messenger_order_number`, takes each matching session's `order_id`, and queries photo rows using those UUIDs.
- `api/get-order-photo-statuses.js` similarly maps visible dashboard orders to Messenger sessions by `order_number`, then looks up photo rows by session UUID. Its current logic can fan one session/photo match out to multiple visible dashboard orders sharing the same order number.

## Confirmed lineage diagram

```text
messenger_sessions.sender_id (conversation row selector)
        |
        | current session row; per-order values are regenerated
        v
messenger_sessions.order_id (UUID) ------> messenger_order_photos.order_id (UUID)
        |                                           |
        |                                           +--> messenger-photos Storage path begins
        |                                                with the same UUID
        |
messenger_sessions.order_number
        |
        v
orders.messenger_order_number
        |
        v
orders.id (BIGINT dashboard order key)
```

The dotted/indirect relationship between `orders` and the photo UUID is resolved by the human-readable order number in the current implementation; it is not a direct foreign key.

## Migration implications

1. Do not cast `messenger_order_photos.order_id` to bigint or create a foreign key to `orders.id`. The source code shows it is a UUID identifying the per-order Messenger session context.
2. Do not use `sender_id` as a global session identifier. The current table is selected by sender ID, while the future multi-Page design must scope conversation identity by company and Page connection.
3. Do not use `order_number` as a permanent unique key. It is a human-readable bridge in the legacy implementation, not a verified relational key.
4. Before migration, read-only reconciliation must inspect:
   - whether every photo UUID matches a session/order cycle;
   - whether each order number maps to exactly one relevant session row at the time of the photo;
   - whether multiple dashboard orders share a number or sender;
   - whether Storage paths begin with the same UUID as the photo row;
   - orphaned photo rows, missing Storage objects, and duplicate associations.
5. Because a session row's `order_id` and `order_number` are overwritten when a new order starts, the current live session row alone may not preserve the previous cycle's UUID-to-number mapping. If the old mapping is not recorded elsewhere, some historical photo-to-order associations may be impossible to prove from current rows alone. Such rows must remain unresolved rather than guessed.
6. Any future schema should preserve a stable immutable conversation/session primary key and a separate immutable order-cycle key, with explicit company and Page-connection ownership. Photo records should reference the stable order-cycle key and company directly; the dashboard order should have a reviewed, type-compatible relation to that key.

## Evidence limits and next required inspection

This is a source-code trace only. It does not query production rows, inspect Storage objects, or verify database constraints. The prior live-schema audit reported that `messenger_order_photos.order_id` is UUID and `orders.id` is bigint; the source trace now explains why those types differ.

Next, before any data migration or API change:
- inspect the actual live column definitions and constraints using read-only catalog queries;
- count rows and identify duplicate/ambiguous/orphan candidates without exposing customer content;
- compare photo row UUIDs with Storage path prefixes;
- determine whether any historical session-cycle mapping exists in another table or backup.

No SQL was run against production, and no production schema, row, Storage object, API route, webhook, token, or deployment was changed.

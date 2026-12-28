# Mongol Metal AI — live public-schema catalog snapshot

- Retrieved: 2026-12-28
- Source: read-only PostgreSQL catalog queries on the Supabase project.
- Scope: `public` schema objects only; no application table rows, customer data, or credentials.
- This is a reference snapshot, not executable migration SQL. No live schema changes were made.

## Tables and columns
### public.admin_monitor_reads
- Owner: `postgres`; RLS enabled: **true**; FORCE RLS: **false**.
| Column | Type | NOT NULL | Identity | Default | Comment |
|---|---|---:|---|---|---|
| `admin_user_id` | `uuid` | true | — | — | — |
| `owner_user_id` | `uuid` | true | — | — | — |
| `last_seen_at` | `timestamp with time zone` | true | — | now() | — |
| `created_at` | `timestamp with time zone` | true | — | now() | — |

### public.admin_users
- Owner: `postgres`; RLS enabled: **true**; FORCE RLS: **false**.
| Column | Type | NOT NULL | Identity | Default | Comment |
|---|---|---:|---|---|---|
| `user_id` | `uuid` | true | — | — | — |
| `role` | `text` | true | — | 'admin'::text | — |
| `created_at` | `timestamp with time zone` | false | — | now() | — |
| `owner_user_id` | `uuid` | true | — | — | — |
| `can_view_all_orders` | `boolean` | true | — | false | — |
| `can_create_orders` | `boolean` | true | — | false | — |
| `can_update_production_status` | `boolean` | true | — | false | — |
| `can_update_installation_status` | `boolean` | true | — | false | — |
| `full_name` | `text` | false | — | — | — |
| `email` | `text` | false | — | — | — |
| `can_update_site_installation_status` | `boolean` | true | — | false | — |
| `can_edit_orders` | `boolean` | true | — | false | Ажилтан өөрт хариуцсан захиалгын мэдээллийг засах эрхтэй эсэх |
| `can_confirm_orders` | `boolean` | true | — | false | Ажилтан захиалгын үнийн дүн болон баталгаажсан төлөвийг батлах эрхтэй эсэх |
| `can_receive_payments` | `boolean` | true | — | false | Ажилтан зөвхөн өөрт хариуцсан захиалгын төлбөр бүртгэх эрхтэй эсэх |
| `can_close_orders` | `boolean` | true | — | false | Ажилтан захиалгыг Дууссан төлөвт шилжүүлэх эрхтэй эсэх |

### public.company_settings
- Owner: `postgres`; RLS enabled: **true**; FORCE RLS: **false**.
| Column | Type | NOT NULL | Identity | Default | Comment |
|---|---|---:|---|---|---|
| `user_id` | `uuid` | true | — | — | — |
| `settings` | `jsonb` | true | — | '{}'::jsonb | — |
| `updated_at` | `timestamp with time zone` | true | — | now() | — |

### public.finance_entries
- Owner: `postgres`; RLS enabled: **true**; FORCE RLS: **false**.
| Column | Type | NOT NULL | Identity | Default | Comment |
|---|---|---:|---|---|---|
| `id` | `bigint` | true | d | — | — |
| `user_id` | `uuid` | true | — | — | — |
| `created_by` | `uuid` | false | — | — | — |
| `order_id` | `bigint` | false | — | — | — |
| `entry_type` | `text` | true | — | — | — |
| `amount` | `numeric(14,2)` | true | — | — | — |
| `category` | `text` | true | — | — | — |
| `description` | `text` | false | — | — | — |
| `entry_date` | `date` | true | — | CURRENT_DATE | — |
| `created_at` | `timestamp with time zone` | true | — | now() | — |
| `payment_method` | `text` | false | — | — | — |
| `counterparty` | `text` | false | — | — | — |
| `due_date` | `date` | false | — | — | — |
| `payment_status` | `text` | true | — | 'paid'::text | — |

### public.messenger_order_items
- Owner: `postgres`; RLS enabled: **true**; FORCE RLS: **false**.
| Column | Type | NOT NULL | Identity | Default | Comment |
|---|---|---:|---|---|---|
| `id` | `bigint` | true | d | — | — |
| `created_at` | `timestamp with time zone` | true | — | now() | — |
| `order_id` | `text` | false | — | — | — |
| `sender_id` | `text` | false | — | — | — |
| `product_type` | `text` | false | — | — | — |
| `width` | `numeric` | false | — | — | — |
| `height` | `numeric` | false | — | — | — |
| `quantity` | `integer` | false | — | — | — |
| `unit_price` | `bigint` | false | — | — | — |
| `area` | `numeric` | false | — | — | — |
| `total_price` | `bigint` | false | — | — | — |
| `pricing_mode` | `text` | false | — | — | — |

### public.messenger_order_photos
- Owner: `postgres`; RLS enabled: **true**; FORCE RLS: **false**.
| Column | Type | NOT NULL | Identity | Default | Comment |
|---|---|---:|---|---|---|
| `id` | `uuid` | true | — | gen_random_uuid() | — |
| `order_id` | `uuid` | true | — | — | — |
| `sender_id` | `text` | true | — | — | — |
| `file_path` | `text` | true | — | — | — |
| `created_at` | `timestamp with time zone` | false | — | now() | — |

### public.messenger_sessions
- Owner: `postgres`; RLS enabled: **true**; FORCE RLS: **false**.
| Column | Type | NOT NULL | Identity | Default | Comment |
|---|---|---:|---|---|---|
| `sender_id` | `text` | true | — | — | — |
| `step` | `text` | true | — | 'start'::text | — |
| `product_type` | `text` | false | — | — | — |
| `width` | `numeric` | false | — | — | — |
| `height` | `numeric` | false | — | — | — |
| `quantity` | `integer` | false | — | — | — |
| `customer_name` | `text` | false | — | — | — |
| `phone` | `text` | false | — | — | — |
| `address` | `text` | false | — | — | — |
| `updated_at` | `timestamp with time zone` | false | — | now() | — |
| `order_id` | `text` | false | — | — | — |
| `order_number` | `text` | false | — | — | — |
| `area` | `numeric` | false | — | — | — |
| `province` | `text` | false | — | — | — |
| `pricing_mode` | `text` | false | — | — | — |

### public.order_history
- Owner: `postgres`; RLS enabled: **true**; FORCE RLS: **false**.
| Column | Type | NOT NULL | Identity | Default | Comment |
|---|---|---:|---|---|---|
| `id` | `bigint` | true | d | — | — |
| `order_id` | `bigint` | true | — | — | — |
| `user_id` | `uuid` | true | — | — | — |
| `actor_user_id` | `uuid` | false | — | — | — |
| `event_type` | `text` | true | — | — | — |
| `old_values` | `jsonb` | false | — | — | — |
| `new_values` | `jsonb` | false | — | — | — |
| `created_at` | `timestamp with time zone` | true | — | now() | — |

### public.orders
- Owner: `postgres`; RLS enabled: **true**; FORCE RLS: **false**.
| Column | Type | NOT NULL | Identity | Default | Comment |
|---|---|---:|---|---|---|
| `id` | `bigint` | true | d | — | — |
| `created_at` | `timestamp with time zone` | true | — | now() | — |
| `customer_name` | `text` | false | — | — | — |
| `phone` | `text` | false | — | — | — |
| `product` | `text` | false | — | — | — |
| `size` | `text` | false | — | — | — |
| `price` | `numeric` | false | — | — | — |
| `status` | `text` | false | — | 'Шинэ'::text | — |
| `user_id` | `uuid` | true | — | — | — |
| `messenger_sender_id` | `text` | false | — | — | — |
| `messenger_order_number` | `text` | false | — | — | — |
| `area_per_unit` | `numeric` | true | — | 1 | — |
| `quantity` | `numeric` | true | — | 1 | — |
| `unit_price` | `numeric` | false | — | — | — |
| `quote_pdf_path` | `text` | false | — | — | — |
| `quote_items` | `jsonb` | false | — | — | — |
| `unpaid_balance` | `numeric(14,2)` | false | — | — | Ажилтан гараар оруулсан төлөгдөөгүй үлдэгдэл; бодит орлогоос тусдаа авлага. |
| `order_source` | `text` | true | — | 'in_person'::text | — |
| `assigned_to` | `uuid` | false | — | — | — |
| `production_status` | `text` | true | — | 'Хүлээгдэж байна'::text | — |
| `installation_status` | `text` | true | — | 'Хүлээгдэж байна'::text | — |
| `site_installation_status` | `text` | true | — | 'Хүлээгдэж байна'::text | — |

## Constraints
- `admin_monitor_reads.admin_monitor_reads_admin_user_id_fkey` (FOREIGN KEY): `FOREIGN KEY (admin_user_id) REFERENCES auth.users(id) ON DELETE CASCADE`
- `admin_monitor_reads.admin_monitor_reads_pkey` (PRIMARY KEY): `PRIMARY KEY (admin_user_id)`
- `admin_users.admin_users_owner_user_id_fkey` (FOREIGN KEY): `FOREIGN KEY (owner_user_id) REFERENCES auth.users(id) ON DELETE CASCADE`
- `admin_users.admin_users_pkey` (PRIMARY KEY): `PRIMARY KEY (user_id)`
- `admin_users.admin_users_role_check` (CHECK): `CHECK (role = ANY (ARRAY['admin'::text, 'employee'::text]))`
- `admin_users.admin_users_user_id_fkey` (FOREIGN KEY): `FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE`
- `company_settings.company_settings_pkey` (PRIMARY KEY): `PRIMARY KEY (user_id)`
- `company_settings.company_settings_user_id_fkey` (FOREIGN KEY): `FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE`
- `finance_entries.finance_entries_amount_check` (CHECK): `CHECK (amount > 0::numeric)`
- `finance_entries.finance_entries_created_by_fkey` (FOREIGN KEY): `FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL`
- `finance_entries.finance_entries_entry_type_check` (CHECK): `CHECK (entry_type = ANY (ARRAY['income'::text, 'expense'::text]))`
- `finance_entries.finance_entries_order_id_fkey` (FOREIGN KEY): `FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE SET NULL`
- `finance_entries.finance_entries_payment_status_check` (CHECK): `CHECK (payment_status = ANY (ARRAY['paid'::text, 'unpaid'::text]))`
- `finance_entries.finance_entries_pkey` (PRIMARY KEY): `PRIMARY KEY (id)`
- `finance_entries.finance_entries_user_id_fkey` (FOREIGN KEY): `FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE`
- `messenger_order_items.messenger_order_items_pkey` (PRIMARY KEY): `PRIMARY KEY (id)`
- `messenger_order_items.messenger_order_items_pricing_mode_check` (CHECK): `CHECK (pricing_mode IS NULL OR (pricing_mode = ANY (ARRAY['materials_included'::text, 'labor_only'::text])))`
- `messenger_order_photos.messenger_order_photos_pkey` (PRIMARY KEY): `PRIMARY KEY (id)`
- `messenger_sessions.messenger_sessions_pkey` (PRIMARY KEY): `PRIMARY KEY (sender_id)`
- `messenger_sessions.messenger_sessions_pricing_mode_check` (CHECK): `CHECK (pricing_mode IS NULL OR (pricing_mode = ANY (ARRAY['materials_included'::text, 'labor_only'::text])))`
- `order_history.order_history_actor_user_id_fkey` (FOREIGN KEY): `FOREIGN KEY (actor_user_id) REFERENCES auth.users(id) ON DELETE SET NULL`
- `order_history.order_history_event_type_check` (CHECK): `CHECK (event_type = ANY (ARRAY['created'::text, 'updated'::text, 'deleted'::text, 'baseline'::text, 'payment_received'::text, 'production_status_changed'::text, 'installation_status_changed'::text, 'assembly_status_changed'::text, 'site_installation_status_changed'::text]))`
- `order_history.order_history_pkey` (PRIMARY KEY): `PRIMARY KEY (id)`
- `order_history.order_history_user_id_fkey` (FOREIGN KEY): `FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE`
- `orders.orders_area_per_unit_check` (CHECK): `CHECK (area_per_unit > 0::numeric)`
- `orders.orders_assigned_to_fkey` (FOREIGN KEY): `FOREIGN KEY (assigned_to) REFERENCES auth.users(id) ON DELETE SET NULL`
- `orders.orders_installation_status_check` (CHECK): `CHECK (installation_status = ANY (ARRAY['Хүлээгдэж байна'::text, 'Төлөвлөсөн'::text, 'Явагдаж байна'::text, 'Дууссан'::text]))`
- `orders.orders_order_source_check` (CHECK): `CHECK (order_source = ANY (ARRAY['messenger'::text, 'in_person'::text]))`
- `orders.orders_pkey` (PRIMARY KEY): `PRIMARY KEY (id)`
- `orders.orders_production_status_check` (CHECK): `CHECK (production_status = ANY (ARRAY['Хүлээгдэж байна'::text, 'Эхлээгүй'::text, 'Явагдаж байна'::text, 'Дууссан'::text]))`
- `orders.orders_quantity_check` (CHECK): `CHECK (quantity > 0::numeric)`
- `orders.orders_unit_price_check` (CHECK): `CHECK (unit_price IS NULL OR unit_price >= 0::numeric)`

## Indexes
- `admin_monitor_reads.admin_monitor_reads_pkey`: `CREATE UNIQUE INDEX admin_monitor_reads_pkey ON public.admin_monitor_reads USING btree (admin_user_id)`
- `admin_users.admin_users_owner_user_id_idx`: `CREATE INDEX admin_users_owner_user_id_idx ON public.admin_users USING btree (owner_user_id)`
- `admin_users.admin_users_pkey`: `CREATE UNIQUE INDEX admin_users_pkey ON public.admin_users USING btree (user_id)`
- `company_settings.company_settings_pkey`: `CREATE UNIQUE INDEX company_settings_pkey ON public.company_settings USING btree (user_id)`
- `finance_entries.finance_entries_created_by_idx`: `CREATE INDEX finance_entries_created_by_idx ON public.finance_entries USING btree (created_by)`
- `finance_entries.finance_entries_one_income_per_order`: `CREATE UNIQUE INDEX finance_entries_one_income_per_order ON public.finance_entries USING btree (user_id, order_id, category) WHERE ((entry_type = 'income'::text) AND (order_id IS NOT NULL))`
- `finance_entries.finance_entries_order_id_idx`: `CREATE INDEX finance_entries_order_id_idx ON public.finance_entries USING btree (order_id)`
- `finance_entries.finance_entries_pkey`: `CREATE UNIQUE INDEX finance_entries_pkey ON public.finance_entries USING btree (id)`
- `finance_entries.finance_entries_user_date_idx`: `CREATE INDEX finance_entries_user_date_idx ON public.finance_entries USING btree (user_id, entry_date DESC, created_at DESC)`
- `finance_entries.finance_entries_user_date_type_idx`: `CREATE INDEX finance_entries_user_date_type_idx ON public.finance_entries USING btree (user_id, entry_date DESC, entry_type)`
- `finance_entries.finance_entries_user_due_status_idx`: `CREATE INDEX finance_entries_user_due_status_idx ON public.finance_entries USING btree (user_id, payment_status, due_date) WHERE (entry_type = 'expense'::text)`
- `messenger_order_items.messenger_order_items_pkey`: `CREATE UNIQUE INDEX messenger_order_items_pkey ON public.messenger_order_items USING btree (id)`
- `messenger_order_photos.idx_messenger_order_photos_order_id`: `CREATE INDEX idx_messenger_order_photos_order_id ON public.messenger_order_photos USING btree (order_id)`
- `messenger_order_photos.messenger_order_photos_pkey`: `CREATE UNIQUE INDEX messenger_order_photos_pkey ON public.messenger_order_photos USING btree (id)`
- `messenger_sessions.messenger_sessions_pkey`: `CREATE UNIQUE INDEX messenger_sessions_pkey ON public.messenger_sessions USING btree (sender_id)`
- `order_history.order_history_actor_user_id_idx`: `CREATE INDEX order_history_actor_user_id_idx ON public.order_history USING btree (actor_user_id)`
- `order_history.order_history_pkey`: `CREATE UNIQUE INDEX order_history_pkey ON public.order_history USING btree (id)`
- `order_history.order_history_user_order_created_idx`: `CREATE INDEX order_history_user_order_created_idx ON public.order_history USING btree (user_id, order_id, created_at DESC)`
- `orders.orders_assigned_to_user_id_idx`: `CREATE INDEX orders_assigned_to_user_id_idx ON public.orders USING btree (user_id, assigned_to, created_at DESC)`
- `orders.orders_pkey`: `CREATE UNIQUE INDEX orders_pkey ON public.orders USING btree (id)`
- `orders.orders_user_created_at_idx`: `CREATE INDEX orders_user_created_at_idx ON public.orders USING btree (user_id, created_at DESC)`
- `orders.orders_user_source_created_idx`: `CREATE INDEX orders_user_source_created_idx ON public.orders USING btree (user_id, order_source, created_at DESC)`

## RLS policies
### admin_monitor_reads — admin_monitor_reads_service_role_only
- Command: `ALL`; roles: `service_role`
- USING: `true`
- WITH CHECK: `true`
### admin_users — admin_users_select_own
- Command: `SELECT`; roles: `authenticated`
- USING: `(user_id = ( SELECT auth.uid() AS uid))`
### company_settings — company_settings_admin_insert
- Command: `INSERT`; roles: `authenticated`
- WITH CHECK: `((user_id = ( SELECT auth.uid() AS uid)) AND (EXISTS ( SELECT 1    FROM admin_users au   WHERE ((au.user_id = ( SELECT auth.uid() AS uid)) AND (au.role = 'admin'::text)))))`
### company_settings — company_settings_admin_select
- Command: `SELECT`; roles: `authenticated`
- USING: `((user_id = ( SELECT auth.uid() AS uid)) AND (EXISTS ( SELECT 1    FROM admin_users au   WHERE ((au.user_id = ( SELECT auth.uid() AS uid)) AND (au.role = 'admin'::text)))))`
### company_settings — company_settings_admin_update
- Command: `UPDATE`; roles: `authenticated`
- USING: `((user_id = ( SELECT auth.uid() AS uid)) AND (EXISTS ( SELECT 1    FROM admin_users au   WHERE ((au.user_id = ( SELECT auth.uid() AS uid)) AND (au.role = 'admin'::text)))))`
- WITH CHECK: `((user_id = ( SELECT auth.uid() AS uid)) AND (EXISTS ( SELECT 1    FROM admin_users au   WHERE ((au.user_id = ( SELECT auth.uid() AS uid)) AND (au.role = 'admin'::text)))))`
### finance_entries — Admins manage own finance entries
- Command: `ALL`; roles: `authenticated`
- USING: `((user_id = ( SELECT auth.uid() AS uid)) AND (EXISTS ( SELECT 1    FROM admin_users au   WHERE ((au.user_id = ( SELECT auth.uid() AS uid)) AND (au.role = 'admin'::text)))))`
- WITH CHECK: `((user_id = ( SELECT auth.uid() AS uid)) AND ((created_by IS NULL) OR (created_by = ( SELECT auth.uid() AS uid))) AND (EXISTS ( SELECT 1    FROM admin_users au   WHERE ((au.user_id = ( SELECT auth.uid() AS uid)) AND (au.role = 'admin'::text)))))`
### finance_entries — Employees view income for assigned orders with payment permissi
- Command: `SELECT`; roles: `authenticated`
- USING: `((entry_type = 'income'::text) AND (EXISTS ( SELECT 1    FROM admin_users au   WHERE ((au.user_id = ( SELECT auth.uid() AS uid)) AND (au.role = 'employee'::text) AND (au.can_receive_payments = true)))) AND (EXISTS ( SELECT 1    FROM orders o   WHERE ((o.id = finance_entries.order_id) AND (o.user_id = finance_entries.user_id) AND (o.assigned_to = ( SELECT auth.uid() AS uid))))))`
### messenger_order_items — Admins can manage messenger order items
- Command: `ALL`; roles: `authenticated`
- USING: `(EXISTS ( SELECT 1    FROM admin_users au   WHERE ((au.user_id = ( SELECT auth.uid() AS uid)) AND (au.role = 'admin'::text))))`
- WITH CHECK: `(EXISTS ( SELECT 1    FROM admin_users au   WHERE ((au.user_id = ( SELECT auth.uid() AS uid)) AND (au.role = 'admin'::text))))`
### messenger_order_photos — Admins can manage messenger order photos
- Command: `ALL`; roles: `authenticated`
- USING: `(EXISTS ( SELECT 1    FROM admin_users au   WHERE ((au.user_id = ( SELECT auth.uid() AS uid)) AND (au.role = 'admin'::text))))`
- WITH CHECK: `(EXISTS ( SELECT 1    FROM admin_users au   WHERE ((au.user_id = ( SELECT auth.uid() AS uid)) AND (au.role = 'admin'::text))))`
### messenger_sessions — Admins can manage messenger sessions
- Command: `ALL`; roles: `authenticated`
- USING: `(EXISTS ( SELECT 1    FROM admin_users au   WHERE ((au.user_id = ( SELECT auth.uid() AS uid)) AND (au.role = 'admin'::text))))`
- WITH CHECK: `(EXISTS ( SELECT 1    FROM admin_users au   WHERE ((au.user_id = ( SELECT auth.uid() AS uid)) AND (au.role = 'admin'::text))))`
### order_history — Members can read permitted company order history
- Command: `SELECT`; roles: `authenticated`
- USING: `((user_id = ( SELECT COALESCE(au.owner_user_id, au.user_id) AS "coalesce"    FROM admin_users au   WHERE (au.user_id = ( SELECT auth.uid() AS uid)))) AND (EXISTS ( SELECT 1    FROM admin_users au   WHERE ((au.user_id = ( SELECT auth.uid() AS uid)) AND (au.owner_user_id = order_history.user_id) AND ((au.role = 'admin'::text) OR (au.can_view_all_orders = true) OR (EXISTS ( SELECT 1            FROM orders o           WHERE ((o.id = order_history.order_id) AND (o.user_id = order_history.user_id) AND (o.assigned_to = ( SELECT auth.uid() AS uid))))))))))`
### orders — Admins can delete company orders
- Command: `DELETE`; roles: `authenticated`
- USING: `(user_id = ( SELECT au.owner_user_id    FROM admin_users au   WHERE ((au.user_id = ( SELECT auth.uid() AS uid)) AND (au.role = 'admin'::text))))`
### orders — Admins can update company orders
- Command: `UPDATE`; roles: `authenticated`
- USING: `(user_id = ( SELECT COALESCE(au.owner_user_id, au.user_id) AS "coalesce"    FROM admin_users au   WHERE ((au.user_id = ( SELECT auth.uid() AS uid)) AND (au.role = 'admin'::text))))`
- WITH CHECK: `(user_id = ( SELECT COALESCE(au.owner_user_id, au.user_id) AS "coalesce"    FROM admin_users au   WHERE ((au.user_id = ( SELECT auth.uid() AS uid)) AND (au.role = 'admin'::text))))`
### orders — Members can insert company orders
- Command: `INSERT`; roles: `authenticated`
- WITH CHECK: `((status = ANY (ARRAY['Шинэ'::text, 'Үнийн санал'::text])) AND (user_id = ( SELECT COALESCE(au.owner_user_id, au.user_id) AS "coalesce"    FROM admin_users au   WHERE (au.user_id = ( SELECT auth.uid() AS uid)))) AND (EXISTS ( SELECT 1    FROM admin_users au   WHERE ((au.user_id = ( SELECT auth.uid() AS uid)) AND (COALESCE(au.owner_user_id, au.user_id) = orders.user_id) AND ((au.role = 'admin'::text) OR (au.can_create_orders = true))))))`
### orders — Members can read permitted company orders
- Command: `SELECT`; roles: `authenticated`
- USING: `((user_id = ( SELECT COALESCE(au.owner_user_id, au.user_id) AS "coalesce"    FROM admin_users au   WHERE (au.user_id = ( SELECT auth.uid() AS uid)))) AND (EXISTS ( SELECT 1    FROM admin_users au   WHERE ((au.user_id = ( SELECT auth.uid() AS uid)) AND (au.owner_user_id = orders.user_id) AND ((au.role = 'admin'::text) OR (au.can_view_all_orders = true) OR (orders.assigned_to = ( SELECT auth.uid() AS uid)))))))`

## Triggers
- `orders.orders_assign_creator` (enabled=O): `CREATE TRIGGER orders_assign_creator BEFORE INSERT ON orders FOR EACH ROW EXECUTE FUNCTION assign_new_order_to_creator()`
- `orders.orders_capture_history` (enabled=O): `CREATE TRIGGER orders_capture_history AFTER INSERT OR DELETE OR UPDATE ON orders FOR EACH ROW EXECUTE FUNCTION capture_order_history()`

## Public functions
### assign_new_order_to_creator()
- Returns: `trigger`; language: `plpgsql`; owner: `postgres`; SECURITY DEFINER: **true**; ACL: `{postgres=X/postgres}`; settings: `["search_path=public, auth"]`.
```sql
CREATE OR REPLACE FUNCTION public.assign_new_order_to_creator()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_role text;
begin
  select au.role into v_role
  from public.admin_users au
  where au.user_id = auth.uid()
    and au.owner_user_id = new.user_id;

  if v_role = 'employee' then
    new.assigned_to := auth.uid();
  elsif v_role = 'admin' then
    if new.assigned_to is null then
      new.assigned_to := auth.uid();
    end if;
  end if;

  return new;
end;
$function$
```
### capture_order_history()
- Returns: `trigger`; language: `plpgsql`; owner: `postgres`; SECURITY DEFINER: **true**; ACL: `{postgres=X/postgres}`; settings: `["search_path=\"\""]`.
```sql
CREATE OR REPLACE FUNCTION public.capture_order_history()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user_id uuid;
  v_order_id bigint;
  v_old jsonb;
  v_new jsonb;
  v_event text;
begin
  if tg_op = 'DELETE' then
    v_user_id := old.user_id;
    v_order_id := old.id;
    v_old := jsonb_build_object(
      'customer_name', old.customer_name,
      'phone', old.phone,
      'product', old.product,
      'size', old.size,
      'quantity', old.quantity,
      'area_per_unit', old.area_per_unit,
      'unit_price', old.unit_price,
      'price', old.price,
      'status', old.status
    );
    v_event := 'deleted';
  elsif tg_op = 'INSERT' then
    v_user_id := new.user_id;
    v_order_id := new.id;
    v_new := jsonb_build_object(
      'customer_name', new.customer_name,
      'phone', new.phone,
      'product', new.product,
      'size', new.size,
      'quantity', new.quantity,
      'area_per_unit', new.area_per_unit,
      'unit_price', new.unit_price,
      'price', new.price,
      'status', new.status
    );
    v_event := 'created';
  else
    v_user_id := new.user_id;
    v_order_id := new.id;
    v_old := jsonb_build_object(
      'customer_name', old.customer_name,
      'phone', old.phone,
      'product', old.product,
      'size', old.size,
      'quantity', old.quantity,
      'area_per_unit', old.area_per_unit,
      'unit_price', old.unit_price,
      'price', old.price,
      'status', old.status
    );
    v_new := jsonb_build_object(
      'customer_name', new.customer_name,
      'phone', new.phone,
      'product', new.product,
      'size', new.size,
      'quantity', new.quantity,
      'area_per_unit', new.area_per_unit,
      'unit_price', new.unit_price,
      'price', new.price,
      'status', new.status
    );
    v_event := 'updated';
    if v_old is not distinct from v_new then
      return new;
    end if;
  end if;

  insert into public.order_history (
    order_id, user_id, actor_user_id, event_type, old_values, new_values
  ) values (
    v_order_id, v_user_id, auth.uid(), v_event, v_old, v_new
  );

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$function$
```
### mark_order_unpaid_balance_paid(p_order_id bigint, p_owner_user_id uuid, p_actor_user_id uuid, p_entry_date date)
- Returns: `jsonb`; language: `plpgsql`; owner: `postgres`; SECURITY DEFINER: **false**; ACL: `{postgres=X/postgres,service_role=X/postgres}`; settings: `["search_path=\"\""]`.
```sql
CREATE OR REPLACE FUNCTION public.mark_order_unpaid_balance_paid(p_order_id bigint, p_owner_user_id uuid, p_actor_user_id uuid, p_entry_date date DEFAULT CURRENT_DATE)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_order public.orders%rowtype;
  v_amount numeric;
  v_existing_amount numeric;
  v_existing_id bigint;
begin
  select *
    into v_order
    from public.orders
   where id = p_order_id
     and user_id = p_owner_user_id
   for update;

  if not found then
    raise exception 'Захиалга олдсонгүй.';
  end if;

  if coalesce(v_order.status, '') <> 'Дууссан' then
    raise exception 'Зөвхөн дууссан захиалгын үлдэгдлийг төлөгдсөнөөр тэмдэглэнэ.';
  end if;

  v_amount := coalesce(v_order.unpaid_balance, 0);

  if v_amount <= 0 then
    return jsonb_build_object('success', true, 'already_paid', true, 'amount', 0);
  end if;

  select id, amount
    into v_existing_id, v_existing_amount
    from public.finance_entries
   where user_id = p_owner_user_id
     and order_id = p_order_id
     and entry_type = 'income'
     and category = 'Үлдэгдэл төлбөрийн орлого'
   limit 1;

  if v_existing_id is not null and v_existing_amount <> v_amount then
    raise exception 'Өмнөх үлдэгдэл төлбөрийн орлогын дүн одоогийн үлдэгдэлтэй зөрж байна. Санхүүгийн бүртгэлийг шалгана уу.';
  end if;

  if v_existing_id is null then
    insert into public.finance_entries (
      user_id, created_by, order_id, entry_type, amount, category, description, entry_date
    ) values (
      p_owner_user_id, p_actor_user_id, p_order_id, 'income', v_amount,
      'Үлдэгдэл төлбөрийн орлого',
      'Захиалгын төлөгдөөгүй үлдэгдэл бүрэн төлөгдсөн',
      coalesce(p_entry_date, current_date)
    );
  end if;

  update public.orders
     set unpaid_balance = 0
   where id = p_order_id
     and user_id = p_owner_user_id;

  insert into public.order_history (
    order_id, user_id, actor_user_id, event_type, old_values, new_values
  ) values (
    p_order_id, p_owner_user_id, p_actor_user_id, 'payment_received',
    jsonb_build_object('unpaid_balance', v_amount),
    jsonb_build_object(
      'unpaid_balance', 0,
      'payment_amount', v_amount,
      'payment_category', 'Үлдэгдэл төлбөрийн орлого'
    )
  );

  return jsonb_build_object(
    'success', true,
    'already_paid', false,
    'amount', v_amount,
    'income_recorded', (v_existing_id is null)
  );
end;
$function$
```
### receive_assigned_order_payment(p_order_id bigint, p_actor_user_id uuid, p_amount numeric, p_entry_date date, p_description text)
- Returns: `jsonb`; language: `plpgsql`; owner: `postgres`; SECURITY DEFINER: **false**; ACL: `{postgres=X/postgres,service_role=X/postgres}`; settings: `["search_path=public, pg_temp"]`.
```sql
CREATE OR REPLACE FUNCTION public.receive_assigned_order_payment(p_order_id bigint, p_actor_user_id uuid, p_amount numeric, p_entry_date date, p_description text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_employee public.admin_users%rowtype;
  v_order public.orders%rowtype;
  v_existing public.finance_entries%rowtype;
  v_existing_count integer;
  v_prior_total numeric := 0;
  v_new_total numeric := 0;
  v_category text;
  v_description text;
  v_remaining numeric := 0;
  v_rpc_result jsonb;
begin
  if p_actor_user_id is null or p_order_id is null
     or p_amount is null or p_amount <= 0
     or p_amount > 100000000000 or p_entry_date is null then
    raise exception 'Төлбөрийн мэдээлэл буруу байна.';
  end if;

  select * into v_employee
    from public.admin_users
   where user_id = p_actor_user_id
     and role = 'employee';

  if not found or v_employee.can_receive_payments is distinct from true then
    raise exception 'Төлбөр хүлээн авах эрх олгогдоогүй байна.';
  end if;

  select * into v_order
    from public.orders
   where id = p_order_id
     and user_id = v_employee.owner_user_id
     and assigned_to = p_actor_user_id
   for update;

  if not found then
    raise exception 'Зөвхөн өөрт хариуцсан захиалгын төлбөр бүртгэх боломжтой.';
  end if;

  v_description := left(coalesce(nullif(trim(p_description), ''), 'Төлбөр хүлээн авсан'), 500);

  if coalesce(v_order.status, '') = 'Дууссан' then
    v_remaining := greatest(0, coalesce(v_order.unpaid_balance, 0));
    if v_remaining <= 0 then
      return jsonb_build_object('success', true, 'already_paid', true, 'amount', 0,
                                'message', 'Энэ захиалгын үлдэгдэл өмнө нь төлөгдсөн байна.');
    end if;
    if p_amount > v_remaining then
      raise exception 'Оруулах төлбөр нь үлдэгдэл дүнгээс их байна.';
    end if;

    if p_amount = v_remaining then
      v_rpc_result := public.mark_order_unpaid_balance_paid(
        p_order_id, v_order.user_id, p_actor_user_id, p_entry_date
      );
      return v_rpc_result || jsonb_build_object('success', true);
    end if;

    select * into v_existing
      from public.finance_entries
     where user_id = v_order.user_id
       and order_id = p_order_id
       and entry_type = 'income'
       and category = 'Үлдэгдэл орлого'
     for update;

    if found then
      update public.finance_entries
         set amount = amount + p_amount,
             description = left(coalesce(description, '') ||
               case when coalesce(description, '') = '' then '' else '; ' end || v_description, 1000),
             entry_date = p_entry_date,
             created_by = p_actor_user_id
       where id = v_existing.id;
    else
      insert into public.finance_entries (
        user_id, created_by, order_id, entry_type, amount, category, description, entry_date
      ) values (
        v_order.user_id, p_actor_user_id, p_order_id, 'income', p_amount,
        'Үлдэгдэл орлого', v_description, p_entry_date
      );
    end if;

    update public.orders
       set unpaid_balance = v_remaining - p_amount
     where id = p_order_id and user_id = v_order.user_id;

    insert into public.order_history (
      order_id, user_id, actor_user_id, event_type, new_values
    ) values (
      p_order_id, v_order.user_id, p_actor_user_id, 'payment_received',
      jsonb_build_object(
        'amount', p_amount,
        'category', 'Үлдэгдэл орлого',
        'entry_date', p_entry_date,
        'description', v_description,
        'unpaid_balance', v_remaining - p_amount
      )
    );

    return jsonb_build_object(
      'success', true, 'amount', p_amount,
      'unpaid_balance', v_remaining - p_amount,
      'message', 'Үлдэгдэл төлбөр бүртгэгдлээ.'
    );
  end if;

  if v_order.price is null or v_order.price <= 0 then
    raise exception 'Захиалгын нийт үнэ тодорхойгүй байна.';
  end if;

  select coalesce(sum(amount), 0) into v_prior_total
    from public.finance_entries
   where user_id = v_order.user_id
     and order_id = p_order_id
     and entry_type = 'income';

  if p_amount > greatest(0, v_order.price - v_prior_total) then
    raise exception 'Оруулах төлбөр нь захиалгын төлөгдөөгүй дүнгээс их байна.';
  end if;

  select count(*) into v_existing_count
    from public.finance_entries
   where user_id = v_order.user_id
     and order_id = p_order_id
     and entry_type = 'income'
     and category in ('Урьдчилгаа орлого', 'Бүтэн төлбөрийн орлого');

  if v_existing_count > 1 then
    raise exception 'Энэ захиалгад төлбөрийн олон үндсэн бүртгэл байна. Админ шалгана уу.';
  end if;

  if v_existing_count = 1 then
    select * into v_existing
      from public.finance_entries
     where user_id = v_order.user_id
       and order_id = p_order_id
       and entry_type = 'income'
       and category in ('Урьдчилгаа орлого', 'Бүтэн төлбөрийн орлого')
     for update;
    v_new_total := coalesce(v_existing.amount, 0) + p_amount;
  else
    v_new_total := p_amount;
  end if;

  v_new_total := v_prior_total + p_amount;
  v_category := case when v_new_total >= v_order.price
                     then 'Бүтэн төлбөрийн орлого'
                     else 'Урьдчилгаа орлого' end;

  if v_existing_count = 1 then
    update public.finance_entries
       set amount = coalesce(v_existing.amount, 0) + p_amount,
           category = v_category,
           description = left(coalesce(description, '') ||
             case when coalesce(description, '') = '' then '' else '; ' end || v_description, 1000),
           entry_date = p_entry_date,
           created_by = p_actor_user_id
     where id = v_existing.id;
  else
    insert into public.finance_entries (
      user_id, created_by, order_id, entry_type, amount, category, description, entry_date
    ) values (
      v_order.user_id, p_actor_user_id, p_order_id, 'income', p_amount,
      v_category, v_description, p_entry_date
    );
  end if;

  v_remaining := greatest(0, v_order.price - v_new_total);
  update public.orders
     set unpaid_balance = v_remaining
   where id = p_order_id and user_id = v_order.user_id;

  insert into public.order_history (
    order_id, user_id, actor_user_id, event_type, new_values
  ) values (
    p_order_id, v_order.user_id, p_actor_user_id, 'payment_received',
    jsonb_build_object(
      'amount', p_amount,
      'category', v_category,
      'entry_date', p_entry_date,
      'description', v_description,
      'total_received', v_new_total,
      'unpaid_balance', v_remaining
    )
  );

  return jsonb_build_object(
    'success', true, 'amount', p_amount,
    'total_received', v_new_total,
    'unpaid_balance', v_remaining,
    'message', 'Төлбөр амжилттай бүртгэгдлээ.'
  );
end;
$function$
```
### rls_auto_enable()
- Returns: `event_trigger`; language: `plpgsql`; owner: `postgres`; SECURITY DEFINER: **true**; ACL: `{postgres=X/postgres}`; settings: `["search_path=pg_catalog"]`.
```sql
CREATE OR REPLACE FUNCTION public.rls_auto_enable()
 RETURNS event_trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE
  cmd record;
BEGIN
  FOR cmd IN
    SELECT *
    FROM pg_event_trigger_ddl_commands()
    WHERE command_tag IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      AND object_type IN ('table','partitioned table')
  LOOP
     IF cmd.schema_name IS NOT NULL AND cmd.schema_name IN ('public') AND cmd.schema_name NOT IN ('pg_catalog','information_schema') AND cmd.schema_name NOT LIKE 'pg_toast%' AND cmd.schema_name NOT LIKE 'pg_temp%' THEN
      BEGIN
        EXECUTE format('alter table if exists %s enable row level security', cmd.object_identity);
        RAISE LOG 'rls_auto_enable: enabled RLS on %', cmd.object_identity;
      EXCEPTION
        WHEN OTHERS THEN
          RAISE LOG 'rls_auto_enable: failed to enable RLS on %', cmd.object_identity;
      END;
     ELSE
        RAISE LOG 'rls_auto_enable: skip % (either system schema or not in enforced list: %.)', cmd.object_identity, cmd.schema_name;
     END IF;
  END LOOP;
END;
$function$
```

## Explicit table grants
- `admin_monitor_reads`: `service_role` has `DELETE` (grantable=NO).
- `admin_monitor_reads`: `service_role` has `INSERT` (grantable=NO).
- `admin_monitor_reads`: `service_role` has `REFERENCES` (grantable=NO).
- `admin_monitor_reads`: `service_role` has `SELECT` (grantable=NO).
- `admin_monitor_reads`: `service_role` has `TRIGGER` (grantable=NO).
- `admin_monitor_reads`: `service_role` has `TRUNCATE` (grantable=NO).
- `admin_monitor_reads`: `service_role` has `UPDATE` (grantable=NO).
- `admin_users`: `anon` has `REFERENCES` (grantable=NO).
- `admin_users`: `anon` has `TRIGGER` (grantable=NO).
- `admin_users`: `anon` has `TRUNCATE` (grantable=NO).
- `admin_users`: `authenticated` has `REFERENCES` (grantable=NO).
- `admin_users`: `authenticated` has `SELECT` (grantable=NO).
- `admin_users`: `authenticated` has `TRIGGER` (grantable=NO).
- `admin_users`: `authenticated` has `TRUNCATE` (grantable=NO).
- `admin_users`: `service_role` has `INSERT` (grantable=NO).
- `admin_users`: `service_role` has `REFERENCES` (grantable=NO).
- `admin_users`: `service_role` has `SELECT` (grantable=NO).
- `admin_users`: `service_role` has `TRIGGER` (grantable=NO).
- `admin_users`: `service_role` has `TRUNCATE` (grantable=NO).
- `admin_users`: `service_role` has `UPDATE` (grantable=NO).
- `company_settings`: `authenticated` has `INSERT` (grantable=NO).
- `company_settings`: `authenticated` has `REFERENCES` (grantable=NO).
- `company_settings`: `authenticated` has `SELECT` (grantable=NO).
- `company_settings`: `authenticated` has `TRIGGER` (grantable=NO).
- `company_settings`: `authenticated` has `TRUNCATE` (grantable=NO).
- `company_settings`: `authenticated` has `UPDATE` (grantable=NO).
- `company_settings`: `service_role` has `REFERENCES` (grantable=NO).
- `company_settings`: `service_role` has `TRIGGER` (grantable=NO).
- `company_settings`: `service_role` has `TRUNCATE` (grantable=NO).
- `finance_entries`: `authenticated` has `DELETE` (grantable=NO).
- `finance_entries`: `authenticated` has `INSERT` (grantable=NO).
- `finance_entries`: `authenticated` has `SELECT` (grantable=NO).
- `finance_entries`: `authenticated` has `UPDATE` (grantable=NO).
- `finance_entries`: `service_role` has `DELETE` (grantable=NO).
- `finance_entries`: `service_role` has `INSERT` (grantable=NO).
- `finance_entries`: `service_role` has `REFERENCES` (grantable=NO).
- `finance_entries`: `service_role` has `SELECT` (grantable=NO).
- `finance_entries`: `service_role` has `TRIGGER` (grantable=NO).
- `finance_entries`: `service_role` has `TRUNCATE` (grantable=NO).
- `finance_entries`: `service_role` has `UPDATE` (grantable=NO).
- `messenger_order_items`: `anon` has `DELETE` (grantable=NO).
- `messenger_order_items`: `anon` has `INSERT` (grantable=NO).
- `messenger_order_items`: `anon` has `REFERENCES` (grantable=NO).
- `messenger_order_items`: `anon` has `SELECT` (grantable=NO).
- `messenger_order_items`: `anon` has `TRIGGER` (grantable=NO).
- `messenger_order_items`: `anon` has `TRUNCATE` (grantable=NO).
- `messenger_order_items`: `anon` has `UPDATE` (grantable=NO).
- `messenger_order_items`: `authenticated` has `DELETE` (grantable=NO).
- `messenger_order_items`: `authenticated` has `INSERT` (grantable=NO).
- `messenger_order_items`: `authenticated` has `REFERENCES` (grantable=NO).
- `messenger_order_items`: `authenticated` has `SELECT` (grantable=NO).
- `messenger_order_items`: `authenticated` has `TRIGGER` (grantable=NO).
- `messenger_order_items`: `authenticated` has `TRUNCATE` (grantable=NO).
- `messenger_order_items`: `authenticated` has `UPDATE` (grantable=NO).
- `messenger_order_items`: `service_role` has `DELETE` (grantable=NO).
- `messenger_order_items`: `service_role` has `INSERT` (grantable=NO).
- `messenger_order_items`: `service_role` has `REFERENCES` (grantable=NO).
- `messenger_order_items`: `service_role` has `SELECT` (grantable=NO).
- `messenger_order_items`: `service_role` has `TRIGGER` (grantable=NO).
- `messenger_order_items`: `service_role` has `TRUNCATE` (grantable=NO).
- `messenger_order_items`: `service_role` has `UPDATE` (grantable=NO).
- `messenger_order_photos`: `anon` has `REFERENCES` (grantable=NO).
- `messenger_order_photos`: `anon` has `TRIGGER` (grantable=NO).
- `messenger_order_photos`: `anon` has `TRUNCATE` (grantable=NO).
- `messenger_order_photos`: `authenticated` has `REFERENCES` (grantable=NO).
- `messenger_order_photos`: `authenticated` has `TRIGGER` (grantable=NO).
- `messenger_order_photos`: `authenticated` has `TRUNCATE` (grantable=NO).
- `messenger_order_photos`: `service_role` has `INSERT` (grantable=NO).
- `messenger_order_photos`: `service_role` has `REFERENCES` (grantable=NO).
- `messenger_order_photos`: `service_role` has `SELECT` (grantable=NO).
- `messenger_order_photos`: `service_role` has `TRIGGER` (grantable=NO).
- `messenger_order_photos`: `service_role` has `TRUNCATE` (grantable=NO).
- `messenger_sessions`: `anon` has `DELETE` (grantable=NO).
- `messenger_sessions`: `anon` has `INSERT` (grantable=NO).
- `messenger_sessions`: `anon` has `REFERENCES` (grantable=NO).
- `messenger_sessions`: `anon` has `SELECT` (grantable=NO).
- `messenger_sessions`: `anon` has `TRIGGER` (grantable=NO).
- `messenger_sessions`: `anon` has `TRUNCATE` (grantable=NO).
- `messenger_sessions`: `anon` has `UPDATE` (grantable=NO).
- `messenger_sessions`: `authenticated` has `DELETE` (grantable=NO).
- `messenger_sessions`: `authenticated` has `INSERT` (grantable=NO).
- `messenger_sessions`: `authenticated` has `REFERENCES` (grantable=NO).
- `messenger_sessions`: `authenticated` has `SELECT` (grantable=NO).
- `messenger_sessions`: `authenticated` has `TRIGGER` (grantable=NO).
- `messenger_sessions`: `authenticated` has `TRUNCATE` (grantable=NO).
- `messenger_sessions`: `authenticated` has `UPDATE` (grantable=NO).
- `messenger_sessions`: `service_role` has `DELETE` (grantable=NO).
- `messenger_sessions`: `service_role` has `INSERT` (grantable=NO).
- `messenger_sessions`: `service_role` has `REFERENCES` (grantable=NO).
- `messenger_sessions`: `service_role` has `SELECT` (grantable=NO).
- `messenger_sessions`: `service_role` has `TRIGGER` (grantable=NO).
- `messenger_sessions`: `service_role` has `TRUNCATE` (grantable=NO).
- `messenger_sessions`: `service_role` has `UPDATE` (grantable=NO).
- `order_history`: `authenticated` has `SELECT` (grantable=NO).
- `order_history`: `service_role` has `INSERT` (grantable=NO).
- `order_history`: `service_role` has `REFERENCES` (grantable=NO).
- `order_history`: `service_role` has `SELECT` (grantable=NO).
- `order_history`: `service_role` has `TRIGGER` (grantable=NO).
- `order_history`: `service_role` has `TRUNCATE` (grantable=NO).
- `order_history`: `service_role` has `UPDATE` (grantable=NO).
- `orders`: `anon` has `DELETE` (grantable=NO).
- `orders`: `anon` has `REFERENCES` (grantable=NO).
- `orders`: `anon` has `SELECT` (grantable=NO).
- `orders`: `anon` has `TRIGGER` (grantable=NO).
- `orders`: `anon` has `TRUNCATE` (grantable=NO).
- `orders`: `authenticated` has `DELETE` (grantable=NO).
- `orders`: `authenticated` has `INSERT` (grantable=NO).
- `orders`: `authenticated` has `REFERENCES` (grantable=NO).
- `orders`: `authenticated` has `SELECT` (grantable=NO).
- `orders`: `authenticated` has `TRIGGER` (grantable=NO).
- `orders`: `authenticated` has `TRUNCATE` (grantable=NO).
- `orders`: `service_role` has `DELETE` (grantable=NO).
- `orders`: `service_role` has `INSERT` (grantable=NO).
- `orders`: `service_role` has `REFERENCES` (grantable=NO).
- `orders`: `service_role` has `SELECT` (grantable=NO).
- `orders`: `service_role` has `TRIGGER` (grantable=NO).
- `orders`: `service_role` has `TRUNCATE` (grantable=NO).
- `orders`: `service_role` has `UPDATE` (grantable=NO).

## Default privileges
- Owner `postgres`, object type `S`: `{postgres=rwU/postgres}`
- Owner `postgres`, object type `f`: `{postgres=X/postgres}`
- Owner `postgres`, object type `r`: `{postgres=arwdDxtm/postgres,anon=Dxtm/postgres,authenticated=Dxtm/postgres,service_role=Dxtm/postgres}`
- Owner `supabase_admin`, object type `S`: `{postgres=rwU/supabase_admin,anon=rwU/supabase_admin,authenticated=rwU/supabase_admin,service_role=rwU/supabase_admin}`
- Owner `supabase_admin`, object type `f`: `{postgres=X/supabase_admin,anon=X/supabase_admin,authenticated=X/supabase_admin,service_role=X/supabase_admin}`
- Owner `supabase_admin`, object type `r`: `{postgres=arwdDxtm/supabase_admin,anon=arwdDxtm/supabase_admin,authenticated=arwdDxtm/supabase_admin,service_role=arwdDxtm/supabase_admin}`

## Important interpretation notes
- All nine public application tables had RLS enabled at capture time; FORCE RLS was false for each.
- Finance table policies distinguish admin-owned ledger access from employee read access to income on assigned orders with payment permission.
- The two payment RPCs are executable by `service_role` and `postgres`, not `anon` or `authenticated`, in the captured ACL.
- Default privileges are role-specific. The `supabase_admin` defaults shown here are broader than the explicit ACLs on current application tables; review before creating future objects under that owner.
- Snapshot is point-in-time and should not be treated as a substitute for a complete platform backup.
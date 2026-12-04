-- Synthetic PostgreSQL 17 privilege/RLS rehearsal.
-- This is deliberately NOT a production migration and does not connect to Supabase.
-- Run only in the disposable PostgreSQL service used by GitHub Actions.

\set ON_ERROR_STOP on

CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;

CREATE SCHEMA auth;
GRANT USAGE ON SCHEMA public, auth TO anon, authenticated, service_role;
CREATE FUNCTION auth.uid() RETURNS uuid
LANGUAGE sql STABLE
AS $$ SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;

CREATE TABLE public.admin_users (
  user_id uuid PRIMARY KEY,
  role text NOT NULL CHECK (role IN ('admin','employee'))
);
CREATE TABLE public.orders (
  id bigint PRIMARY KEY,
  user_id uuid NOT NULL,
  assigned_to uuid
);
CREATE TABLE public.company_settings (id bigint PRIMARY KEY, user_id uuid NOT NULL);
CREATE TABLE public.messenger_sessions (id bigint PRIMARY KEY, payload text);
CREATE TABLE public.messenger_order_items (id bigint PRIMARY KEY, payload text);
CREATE TABLE public.messenger_order_photos (id bigint PRIMARY KEY, payload text);

ALTER TABLE public.admin_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messenger_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messenger_order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messenger_order_photos ENABLE ROW LEVEL SECURITY;

CREATE POLICY admin_users_select_own ON public.admin_users
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
CREATE POLICY orders_member_select ON public.orders
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
CREATE POLICY company_settings_owner_select ON public.company_settings
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
CREATE POLICY messenger_sessions_admin_all ON public.messenger_sessions
  FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.admin_users au
                 WHERE au.user_id = (SELECT auth.uid()) AND au.role = 'admin'))
  WITH CHECK (EXISTS (SELECT 1 FROM public.admin_users au
                      WHERE au.user_id = (SELECT auth.uid()) AND au.role = 'admin'));
CREATE POLICY messenger_items_admin_all ON public.messenger_order_items
  FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.admin_users au
                 WHERE au.user_id = (SELECT auth.uid()) AND au.role = 'admin'))
  WITH CHECK (EXISTS (SELECT 1 FROM public.admin_users au
                      WHERE au.user_id = (SELECT auth.uid()) AND au.role = 'admin'));
CREATE POLICY messenger_photos_admin_all ON public.messenger_order_photos
  FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.admin_users au
                 WHERE au.user_id = (SELECT auth.uid()) AND au.role = 'admin'))
  WITH CHECK (EXISTS (SELECT 1 FROM public.admin_users au
                      WHERE au.user_id = (SELECT auth.uid()) AND au.role = 'admin'));

-- Rehearse broad legacy grants seen in the live catalog, but only in this disposable DB.
GRANT SELECT, INSERT, UPDATE, DELETE, TRUNCATE ON
  public.admin_users, public.orders, public.company_settings,
  public.messenger_sessions, public.messenger_order_items, public.messenger_order_photos
TO anon, authenticated;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role;
GRANT SELECT ON public.admin_users, public.orders, public.company_settings,
  public.messenger_sessions, public.messenger_order_items, public.messenger_order_photos
TO authenticated;

INSERT INTO public.admin_users(user_id, role) VALUES
 ('00000000-0000-0000-0000-000000000001','admin'),
 ('00000000-0000-0000-0000-000000000002','employee');
INSERT INTO public.orders(id,user_id,assigned_to) VALUES
 (1,'00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002'),
 (2,'00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000002');
INSERT INTO public.messenger_sessions(id,payload) VALUES (1,'synthetic-only');

-- Proposed Phase 1 hardening, applied only to this ephemeral database.
REVOKE TRUNCATE ON TABLE
  public.admin_users, public.orders, public.company_settings,
  public.messenger_sessions, public.messenger_order_items, public.messenger_order_photos
FROM anon, authenticated;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'admin_users','orders','company_settings',
    'messenger_sessions','messenger_order_items','messenger_order_photos'
  ] LOOP
    IF has_table_privilege('anon', 'public.' || t, 'TRUNCATE') THEN
      RAISE EXCEPTION 'anon still has TRUNCATE on %', t;
    END IF;
    IF has_table_privilege('authenticated', 'public.' || t, 'TRUNCATE') THEN
      RAISE EXCEPTION 'authenticated still has TRUNCATE on %', t;
    END IF;
    IF NOT has_table_privilege('service_role', 'public.' || t, 'TRUNCATE') THEN
      RAISE EXCEPTION 'service_role privilege unexpectedly changed on %', t;
    END IF;
  END LOOP;
END $$;

-- anon retains legacy row-level table grants in this phase, but RLS has no anon policies.
SET ROLE anon;
DO $$
DECLARE n bigint;
BEGIN
  SELECT count(*) INTO n FROM public.orders;
  IF n <> 0 THEN RAISE EXCEPTION 'anon unexpectedly read orders'; END IF;
  DELETE FROM public.orders;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN RAISE EXCEPTION 'anon unexpectedly deleted orders'; END IF;
END $$;
RESET ROLE;

-- Authenticated admin can see the admin row and Messenger rows.
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
DO $$
DECLARE n bigint;
BEGIN
  SELECT count(*) INTO n FROM public.admin_users;
  IF n <> 1 THEN RAISE EXCEPTION 'admin_users own-row policy failed'; END IF;
  SELECT count(*) INTO n FROM public.messenger_sessions;
  IF n <> 1 THEN RAISE EXCEPTION 'admin Messenger policy failed'; END IF;
END $$;
RESET ROLE;

-- Employee has own admin_users row but must not access admin-only Messenger data.
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false);
DO $$
DECLARE n bigint;
BEGIN
  SELECT count(*) INTO n FROM public.admin_users;
  IF n <> 1 THEN RAISE EXCEPTION 'employee own-row policy failed'; END IF;
  SELECT count(*) INTO n FROM public.messenger_sessions;
  IF n <> 0 THEN RAISE EXCEPTION 'employee unexpectedly accessed Messenger rows'; END IF;
END $$;
RESET ROLE;

-- Trusted server role retains service-side access.
SET ROLE service_role;
DO $$
DECLARE n bigint;
BEGIN
  SELECT count(*) INTO n FROM public.messenger_sessions;
  IF n <> 1 THEN RAISE EXCEPTION 'service_role access unexpectedly broken'; END IF;
END $$;
RESET ROLE;

SELECT 'PASS: synthetic grants and RLS rehearsal' AS result;


-- Candidate Phase 2: test server-only Messenger table access.
-- This is a rehearsal only. Do not apply to production until all browser/client
-- paths have been exhaustively checked and a rollback plan is approved.
REVOKE SELECT, INSERT, UPDATE, DELETE ON
  public.messenger_sessions, public.messenger_order_items, public.messenger_order_photos
FROM anon, authenticated;

DO $$
DECLARE t text;
DECLARE p text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'messenger_sessions','messenger_order_items','messenger_order_photos'
  ] LOOP
    FOREACH p IN ARRAY ARRAY['SELECT','INSERT','UPDATE','DELETE'] LOOP
      IF has_table_privilege('anon', 'public.' || t, p) THEN
        RAISE EXCEPTION 'anon retains % on % after candidate Phase 2', p, t;
      END IF;
      IF has_table_privilege('authenticated', 'public.' || t, p) THEN
        RAISE EXCEPTION 'authenticated retains % on % after candidate Phase 2', p, t;
      END IF;
      IF NOT has_table_privilege('service_role', 'public.' || t, p) THEN
        RAISE EXCEPTION 'service_role lost % on % after candidate Phase 2', p, t;
      END IF;
    END LOOP;
  END LOOP;
END $$;

-- The trusted server role still reads Messenger rows after public client grants are removed.
SET ROLE service_role;
DO $$
DECLARE n bigint;
BEGIN
  SELECT count(*) INTO n FROM public.messenger_sessions;
  IF n <> 1 THEN RAISE EXCEPTION 'service_role Messenger access failed after candidate Phase 2'; END IF;
END $$;
RESET ROLE;

SELECT 'PASS: candidate server-only Messenger grants rehearsal' AS result;


-- Rollback rehearsal for candidate Phase 2 only:
-- Restore the previously observed row-level CRUD grants on sessions/items.
-- Photos had no anon/authenticated CRUD grants in the live catalog.
-- Deliberately do NOT restore TRUNCATE; it remains excluded as a high-risk privilege.
GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.messenger_sessions, public.messenger_order_items
TO anon, authenticated;

DO $$
DECLARE t text;
DECLARE p text;
BEGIN
  FOREACH t IN ARRAY ARRAY['messenger_sessions','messenger_order_items'] LOOP
    FOREACH p IN ARRAY ARRAY['SELECT','INSERT','UPDATE','DELETE'] LOOP
      IF NOT has_table_privilege('anon', 'public.' || t, p) THEN
        RAISE EXCEPTION 'rollback rehearsal did not restore anon % on %', p, t;
      END IF;
      IF NOT has_table_privilege('authenticated', 'public.' || t, p) THEN
        RAISE EXCEPTION 'rollback rehearsal did not restore authenticated % on %', p, t;
      END IF;
    END LOOP;
  END LOOP;
END $$;

DO $$
BEGIN
  IF has_table_privilege('anon','public.messenger_sessions','TRUNCATE')
     OR has_table_privilege('authenticated','public.messenger_sessions','TRUNCATE') THEN
    RAISE EXCEPTION 'rollback rehearsal must not restore TRUNCATE';
  END IF;
END $$;

SELECT 'PASS: candidate Messenger CRUD rollback rehearsal (TRUNCATE remains revoked)' AS result;

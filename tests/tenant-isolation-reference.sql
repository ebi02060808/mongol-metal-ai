-- Disposable PostgreSQL reference model only. This is NOT a production migration.
\set ON_ERROR_STOP on

CREATE ROLE authenticated NOLOGIN;
CREATE SCHEMA auth;
CREATE SCHEMA tenant_test;

CREATE FUNCTION auth.uid() RETURNS uuid
LANGUAGE sql STABLE
AS $$ SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid $$;

CREATE TABLE tenant_test.page_integrations (
  page_id text PRIMARY KEY,
  owner_user_id uuid NOT NULL,
  active boolean NOT NULL DEFAULT true
);

CREATE TABLE tenant_test.messenger_sessions (
  page_id text NOT NULL REFERENCES tenant_test.page_integrations(page_id),
  sender_id text NOT NULL,
  owner_user_id uuid NOT NULL,
  step text NOT NULL,
  PRIMARY KEY (page_id, sender_id)
);

INSERT INTO tenant_test.page_integrations(page_id, owner_user_id, active) VALUES
  ('PAGE_A', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', true),
  ('PAGE_B', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', true);

INSERT INTO tenant_test.messenger_sessions(page_id, sender_id, owner_user_id, step) VALUES
  ('PAGE_A', 'SAME_SENDER', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'name'),
  ('PAGE_B', 'SAME_SENDER', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'phone');

ALTER TABLE tenant_test.messenger_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_test.messenger_sessions FORCE ROW LEVEL SECURITY;

CREATE FUNCTION tenant_test.can_access_page(p_page_id text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, tenant_test
AS $func$
  SELECT EXISTS (
    SELECT 1 FROM tenant_test.page_integrations p
    WHERE p.page_id = p_page_id
      AND p.owner_user_id = auth.uid()
      AND p.active = true
  )
$func$;
REVOKE ALL ON FUNCTION tenant_test.can_access_page(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION tenant_test.can_access_page(text) TO authenticated;

CREATE POLICY sessions_select_own_tenant ON tenant_test.messenger_sessions
  FOR SELECT TO authenticated
  USING (
    owner_user_id = auth.uid()
    AND tenant_test.can_access_page(page_id)
  );

CREATE POLICY sessions_insert_own_tenant ON tenant_test.messenger_sessions
  FOR INSERT TO authenticated
  WITH CHECK (
    owner_user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM tenant_test.page_integrations p
      WHERE p.page_id = messenger_sessions.page_id
        AND p.owner_user_id = auth.uid()
        AND p.active = true
    )
  );

GRANT USAGE ON SCHEMA tenant_test, auth TO authenticated;
GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;
GRANT SELECT, INSERT ON tenant_test.messenger_sessions TO authenticated;

-- Same sender on two Pages must remain two independent sessions.
SET ROLE authenticated;
SET request.jwt.claim.sub = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
DO $$
BEGIN
  IF (SELECT count(*) FROM tenant_test.messenger_sessions WHERE sender_id = 'SAME_SENDER') <> 1 THEN
    RAISE EXCEPTION 'Tenant A can see a foreign or missing session';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM tenant_test.messenger_sessions
    WHERE page_id = 'PAGE_A' AND sender_id = 'SAME_SENDER' AND step = 'name'
  ) THEN
    RAISE EXCEPTION 'Tenant A session state mismatch';
  END IF;
  BEGIN
    INSERT INTO tenant_test.messenger_sessions(page_id, sender_id, owner_user_id, step)
    VALUES ('PAGE_B', 'CROSS_TENANT_WRITE', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'name');
    RAISE EXCEPTION 'Cross-tenant insert unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END $$;

RESET ROLE;
SET ROLE authenticated;
SET request.jwt.claim.sub = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
DO $$
BEGIN
  IF (SELECT count(*) FROM tenant_test.messenger_sessions WHERE sender_id = 'SAME_SENDER') <> 1 THEN
    RAISE EXCEPTION 'Tenant B can see a foreign or missing session';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM tenant_test.messenger_sessions
    WHERE page_id = 'PAGE_B' AND sender_id = 'SAME_SENDER' AND step = 'phone'
  ) THEN
    RAISE EXCEPTION 'Tenant B session state mismatch';
  END IF;
END $$;
RESET ROLE;

-- A deactivated or unknown Page cannot be used to create a session.
SET ROLE authenticated;
SET request.jwt.claim.sub = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
DO $$
BEGIN
  BEGIN
    INSERT INTO tenant_test.messenger_sessions(page_id, sender_id, owner_user_id, step)
    VALUES ('UNKNOWN_PAGE', 'SENDER_X', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'name');
    RAISE EXCEPTION 'Unknown Page insert unexpectedly succeeded';
  EXCEPTION WHEN foreign_key_violation OR insufficient_privilege THEN
    NULL;
  END;
END $$;
RESET ROLE;

SELECT 'tenant isolation reference-model tests passed' AS result;

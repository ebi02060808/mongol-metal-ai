-- DISPOSABLE PostgreSQL 17 TEST FIXTURE ONLY.
-- NOT a production migration. Never apply this file to the live Supabase project.
\set ON_ERROR_STOP on

CREATE SCHEMA legacy_fixture;
CREATE SCHEMA messenger_v2;

-- Reproduce the important legacy identifier shapes found in production.
CREATE TABLE legacy_fixture.orders (
  id bigint PRIMARY KEY
);
CREATE TABLE legacy_fixture.messenger_sessions (
  sender_id text PRIMARY KEY,
  order_id text,
  step text
);
CREATE TABLE legacy_fixture.messenger_order_items (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id text,
  sender_id text
);
CREATE TABLE legacy_fixture.messenger_order_photos (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id uuid,
  sender_id text
);

-- New model: a Page ID is globally unique, even when inactive.
CREATE TABLE messenger_v2.page_integrations (
  id uuid PRIMARY KEY,
  page_id text NOT NULL UNIQUE,
  owner_user_id uuid NOT NULL,
  active boolean NOT NULL DEFAULT true,
  page_token_secret_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT page_owner_pair_unique UNIQUE (page_id, owner_user_id)
);

CREATE TABLE messenger_v2.sessions (
  session_id uuid PRIMARY KEY,
  page_id text NOT NULL,
  owner_user_id uuid NOT NULL,
  sender_id text NOT NULL,
  legacy_order_ref text,
  step text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sessions_page_sender_unique UNIQUE (page_id, sender_id),
  CONSTRAINT sessions_identity_unique UNIQUE (session_id, page_id, owner_user_id),
  CONSTRAINT sessions_page_owner_fk
    FOREIGN KEY (page_id, owner_user_id)
    REFERENCES messenger_v2.page_integrations(page_id, owner_user_id)
);

CREATE TABLE messenger_v2.order_items (
  id uuid PRIMARY KEY,
  session_id uuid NOT NULL,
  page_id text NOT NULL,
  owner_user_id uuid NOT NULL,
  sender_id text NOT NULL,
  legacy_order_ref text,
  item_description text NOT NULL,
  CONSTRAINT items_session_tenant_fk
    FOREIGN KEY (session_id, page_id, owner_user_id)
    REFERENCES messenger_v2.sessions(session_id, page_id, owner_user_id)
);

CREATE TABLE messenger_v2.order_photos (
  id uuid PRIMARY KEY,
  session_id uuid NOT NULL,
  page_id text NOT NULL,
  owner_user_id uuid NOT NULL,
  sender_id text NOT NULL,
  storage_path text NOT NULL,
  CONSTRAINT photos_session_tenant_fk
    FOREIGN KEY (session_id, page_id, owner_user_id)
    REFERENCES messenger_v2.sessions(session_id, page_id, owner_user_id),
  CONSTRAINT photos_tenant_path_check
    CHECK (storage_path LIKE owner_user_id::text || '/' || page_id || '/%')
);

-- Historical rows are quarantined without guessing a Page or tenant.
CREATE TABLE messenger_v2.legacy_quarantine (
  source_table text NOT NULL,
  source_key text NOT NULL,
  legacy_order_ref text,
  validated_uuid uuid,
  resolution_status text NOT NULL DEFAULT 'unresolved_legacy'
    CHECK (resolution_status IN ('unresolved_legacy','reconciled')),
  evidence text,
  quarantined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (source_table, source_key),
  CHECK (
    (resolution_status = 'unresolved_legacy' AND evidence IS NULL)
    OR
    (resolution_status = 'reconciled' AND evidence IS NOT NULL)
  )
);

INSERT INTO messenger_v2.page_integrations
  (id, page_id, owner_user_id, active, page_token_secret_id)
VALUES
  ('10000000-0000-4000-8000-000000000001','PAGE_A',
   'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true,
   '20000000-0000-4000-8000-000000000001'),
  ('10000000-0000-4000-8000-000000000002','PAGE_B',
   'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',true,
   '20000000-0000-4000-8000-000000000002');

-- The same sender on two Pages is represented by two independent sessions.
INSERT INTO messenger_v2.sessions
  (session_id,page_id,owner_user_id,sender_id,legacy_order_ref,step)
VALUES
  ('30000000-0000-4000-8000-000000000001','PAGE_A',
   'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','SAME_SENDER','legacy-a','name'),
  ('30000000-0000-4000-8000-000000000002','PAGE_B',
   'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','SAME_SENDER','legacy-b','phone');

DO $$
BEGIN
  IF (SELECT count(*) FROM messenger_v2.sessions WHERE sender_id='SAME_SENDER') <> 2 THEN
    RAISE EXCEPTION 'Same sender on different Pages did not create two sessions';
  END IF;

  -- Page ID uniqueness must reject even a second inactive mapping.
  BEGIN
    INSERT INTO messenger_v2.page_integrations
      (id,page_id,owner_user_id,active,page_token_secret_id)
    VALUES
      ('10000000-0000-4000-8000-000000000003','PAGE_A',
       'cccccccc-cccc-4ccc-8ccc-cccccccccccc',false,
       '20000000-0000-4000-8000-000000000003');
    RAISE EXCEPTION 'Duplicate Page mapping unexpectedly accepted';
  EXCEPTION WHEN unique_violation THEN
    NULL;
  END;

  -- A child row cannot claim Page/owner identity different from its session.
  BEGIN
    INSERT INTO messenger_v2.order_items
      (id,session_id,page_id,owner_user_id,sender_id,item_description)
    VALUES
      ('40000000-0000-4000-8000-000000000001',
       '30000000-0000-4000-8000-000000000001','PAGE_B',
       'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','SAME_SENDER','forbidden');
    RAISE EXCEPTION 'Cross-tenant item link unexpectedly accepted';
  EXCEPTION WHEN foreign_key_violation THEN
    NULL;
  END;

  BEGIN
    INSERT INTO messenger_v2.order_photos
      (id,session_id,page_id,owner_user_id,sender_id,storage_path)
    VALUES
      ('50000000-0000-4000-8000-000000000001',
       '30000000-0000-4000-8000-000000000001','PAGE_A',
       'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','SAME_SENDER',
       'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/PAGE_A/photo.jpg');
    RAISE EXCEPTION 'Foreign tenant storage path unexpectedly accepted';
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;

  -- A child row cannot reference a non-existent session.
  BEGIN
    INSERT INTO messenger_v2.order_items
      (id,session_id,page_id,owner_user_id,sender_id,item_description)
    VALUES
      ('40000000-0000-4000-8000-000000000002',
       '30000000-0000-4000-8000-000000000099','PAGE_A',
       'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','SENDER','orphan');
    RAISE EXCEPTION 'Orphan item unexpectedly accepted';
  EXCEPTION WHEN foreign_key_violation THEN
    NULL;
  END;
END $$;

-- Only demonstrably UUID-shaped legacy values are parsed; invalid values stay null.
INSERT INTO legacy_fixture.messenger_sessions(sender_id,order_id,step) VALUES
  ('LEGACY_VALID','60000000-0000-4000-8000-000000000001','name'),
  ('LEGACY_INVALID','not-a-uuid','phone');

INSERT INTO messenger_v2.legacy_quarantine
  (source_table,source_key,legacy_order_ref,validated_uuid)
SELECT
  'messenger_sessions',
  sender_id,
  order_id,
  CASE
    WHEN order_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    THEN order_id::uuid
    ELSE NULL
  END
FROM legacy_fixture.messenger_sessions;

DO $$
BEGIN
  IF (SELECT count(*) FROM messenger_v2.legacy_quarantine
      WHERE resolution_status='unresolved_legacy') <> 2 THEN
    RAISE EXCEPTION 'Legacy rows were not fully quarantined';
  END IF;
  IF (SELECT validated_uuid FROM messenger_v2.legacy_quarantine
      WHERE source_key='LEGACY_VALID') IS NULL THEN
    RAISE EXCEPTION 'Valid UUID legacy reference was not recognized';
  END IF;
  IF (SELECT validated_uuid FROM messenger_v2.legacy_quarantine
      WHERE source_key='LEGACY_INVALID') IS NOT NULL THEN
    RAISE EXCEPTION 'Malformed legacy UUID was incorrectly converted';
  END IF;
  IF (SELECT count(*) FROM messenger_v2.order_items) <> 0
     OR (SELECT count(*) FROM messenger_v2.order_photos) <> 0 THEN
    RAISE EXCEPTION 'Unexpected child rows were created during quarantine';
  END IF;
END $$;

SELECT 'Messenger Page migration reference tests passed' AS result;

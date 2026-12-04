-- Synthetic multi-company Messenger database boundary rehearsal.
-- Runs only in ephemeral CI PostgreSQL. NEVER apply to production.
-- Uses synthetic IDs and no Meta credentials or customer data.

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    CREATE ROLE service_role NOLOGIN BYPASSRLS;
  END IF;
END
$$;

CREATE SCHEMA IF NOT EXISTS auth;
CREATE OR REPLACE FUNCTION auth.uid()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
GRANT USAGE ON SCHEMA auth TO authenticated;
GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;

CREATE TEMP TABLE companies (
  id text PRIMARY KEY,
  status text NOT NULL CHECK (status IN ('active', 'suspended', 'closed'))
);

CREATE TEMP TABLE company_memberships (
  company_id text NOT NULL REFERENCES companies(id),
  user_id uuid NOT NULL,
  role text NOT NULL CHECK (role IN ('owner', 'admin', 'manager', 'employee')),
  status text NOT NULL CHECK (status IN ('active', 'suspended', 'removed')),
  PRIMARY KEY (company_id, user_id)
);

CREATE TEMP TABLE page_connections (
  id text NOT NULL,
  company_id text NOT NULL REFERENCES companies(id),
  facebook_page_id text NOT NULL,
  connection_status text NOT NULL CHECK (connection_status IN ('pending', 'active', 'revoked', 'error')),
  PRIMARY KEY (id),
  UNIQUE (company_id, id)
);

CREATE UNIQUE INDEX one_active_connection_per_facebook_page
  ON page_connections (facebook_page_id)
  WHERE connection_status = 'active';

CREATE TEMP TABLE messenger_event_receipts (
  id text PRIMARY KEY,
  company_id text NOT NULL,
  page_connection_id text NOT NULL,
  provider_event_key text NOT NULL,
  status text NOT NULL CHECK (status IN ('received', 'processing', 'processed', 'failed')),
  UNIQUE (company_id, page_connection_id, id),
  UNIQUE (page_connection_id, provider_event_key),
  FOREIGN KEY (company_id, page_connection_id)
    REFERENCES page_connections (company_id, id)
);

CREATE TEMP TABLE messenger_outbox (
  id text PRIMARY KEY,
  company_id text NOT NULL,
  page_connection_id text NOT NULL,
  event_receipt_id text NOT NULL,
  outbox_key text NOT NULL,
  status text NOT NULL CHECK (status IN ('pending', 'processing', 'sent', 'retryable_failed', 'dead_letter')),
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  lease_token text,
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  UNIQUE (company_id, page_connection_id, outbox_key),
  FOREIGN KEY (company_id, page_connection_id)
    REFERENCES page_connections (company_id, id),
  FOREIGN KEY (company_id, page_connection_id, event_receipt_id)
    REFERENCES messenger_event_receipts (company_id, page_connection_id, id)
);

INSERT INTO companies (id, status) VALUES
  ('company-a', 'active'),
  ('company-b', 'active');

INSERT INTO company_memberships (company_id, user_id, role, status) VALUES
  ('company-a', '00000000-0000-4000-8000-00000000000a', 'admin', 'active'),
  ('company-b', '00000000-0000-4000-8000-00000000000b', 'admin', 'active');

INSERT INTO page_connections (id, company_id, facebook_page_id, connection_status) VALUES
  ('page-a', 'company-a', 'fb-page-a', 'active'),
  ('page-b', 'company-b', 'fb-page-b', 'active');

INSERT INTO messenger_event_receipts (id, company_id, page_connection_id, provider_event_key, status) VALUES
  ('receipt-a', 'company-a', 'page-a', 'page:fb-page-a:message:mid-1', 'received'),
  ('receipt-b', 'company-b', 'page-b', 'page:fb-page-b:message:mid-1', 'received');

-- Same provider key text on two different Page connections is allowed.
INSERT INTO messenger_event_receipts (id, company_id, page_connection_id, provider_event_key, status) VALUES
  ('receipt-a2', 'company-a', 'page-a', 'page:fb-page-a:message:mid-2', 'received');

-- Cross-tenant Page/Company binding must fail at the composite foreign key.
DO $$
BEGIN
  BEGIN
    INSERT INTO messenger_event_receipts
      (id, company_id, page_connection_id, provider_event_key, status)
    VALUES ('bad-receipt', 'company-a', 'page-b', 'cross-tenant-key', 'received');
    RAISE EXCEPTION 'cross-tenant receipt reference unexpectedly succeeded';
  EXCEPTION WHEN foreign_key_violation THEN
    NULL;
  END;
END
$$;

-- A second active tenant connection for the same Facebook Page must fail.
DO $$
BEGIN
  BEGIN
    INSERT INTO page_connections (id, company_id, facebook_page_id, connection_status)
    VALUES ('page-duplicate', 'company-b', 'fb-page-a', 'active');
    RAISE EXCEPTION 'duplicate active Facebook Page unexpectedly succeeded';
  EXCEPTION WHEN unique_violation THEN
    NULL;
  END;
END
$$;

INSERT INTO messenger_outbox
  (id, company_id, page_connection_id, event_receipt_id, outbox_key, status, payload)
VALUES
  ('outbox-a', 'company-a', 'page-a', 'receipt-a', 'effect-a', 'pending',
   '{"text":"synthetic test only"}');

-- An outbox item cannot point at a receipt belonging to another tenant/Page.
DO $$
BEGIN
  BEGIN
    INSERT INTO messenger_outbox
      (id, company_id, page_connection_id, event_receipt_id, outbox_key, status, payload)
    VALUES
      ('bad-outbox', 'company-a', 'page-a', 'receipt-b', 'effect-b', 'pending', '{}');
    RAISE EXCEPTION 'cross-tenant outbox receipt unexpectedly succeeded';
  EXCEPTION WHEN foreign_key_violation THEN
    NULL;
  END;
END
$$;

-- RLS test: a company A admin can see only company A's active Page connection.
ALTER TABLE company_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE page_connections ENABLE ROW LEVEL SECURITY;

CREATE POLICY membership_self_read
  ON company_memberships FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

CREATE POLICY page_connection_member_read
  ON page_connections FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM company_memberships m
      WHERE m.company_id = page_connections.company_id
        AND m.user_id = (SELECT auth.uid())
        AND m.status = 'active'
    )
  );

GRANT SELECT ON company_memberships, page_connections TO authenticated;

SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000000a', true);
SET LOCAL ROLE authenticated;

SELECT CASE
  WHEN count(*) = 1 AND min(id) = 'page-a' THEN 'PASS: company A sees only its own Page connection'
  ELSE (1 / 0)::text
END
FROM page_connections;

SELECT CASE
  WHEN count(*) = 0 THEN 'PASS: company A cannot see company B Page connection'
  ELSE (1 / 0)::text
END
FROM page_connections
WHERE id = 'page-b';

RESET ROLE;

-- A revoked Page connection is not eligible for a dispatch-time active lookup.
UPDATE page_connections
SET connection_status = 'revoked'
WHERE id = 'page-a';

SELECT CASE
  WHEN count(*) = 0 THEN 'PASS: revoked Page is excluded from active dispatch lookup'
  ELSE (1 / 0)::text
END
FROM page_connections p
JOIN companies c ON c.id = p.company_id
WHERE p.id = 'page-a'
  AND p.connection_status = 'active'
  AND c.status = 'active';

ROLLBACK;

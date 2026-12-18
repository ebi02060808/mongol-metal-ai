-- Disposable PostgreSQL-only Messenger reservation candidate.
-- Synthetic IDs and records only. Never apply to the production Supabase project.
\set ON_ERROR_STOP on

DO $$ BEGIN
  CREATE ROLE reservation_test_server NOLOGIN;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  CREATE ROLE anon NOLOGIN;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  CREATE ROLE authenticated NOLOGIN;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE SCHEMA reservation_test;
CREATE TABLE reservation_test.companies (
  id uuid PRIMARY KEY
);
CREATE TABLE reservation_test.page_connections (
  id uuid PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES reservation_test.companies(id),
  active boolean NOT NULL DEFAULT true,
  UNIQUE (company_id, id)
);
CREATE TABLE reservation_test.drafts (
  id uuid PRIMARY KEY,
  company_id uuid NOT NULL,
  page_connection_id uuid NOT NULL,
  state text NOT NULL CHECK (state IN ('confirmable','confirmed','cancelled')),
  snapshot jsonb NOT NULL,
  UNIQUE (company_id, page_connection_id, id),
  FOREIGN KEY (company_id, page_connection_id)
    REFERENCES reservation_test.page_connections(company_id, id)
);
CREATE TABLE reservation_test.orders (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  company_id uuid NOT NULL,
  page_connection_id uuid NOT NULL,
  draft_id uuid NOT NULL,
  snapshot jsonb NOT NULL,
  UNIQUE (company_id, page_connection_id, draft_id),
  FOREIGN KEY (company_id, page_connection_id, draft_id)
    REFERENCES reservation_test.drafts(company_id, page_connection_id, id)
);
CREATE TABLE reservation_test.reservations (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  company_id uuid NOT NULL,
  page_connection_id uuid NOT NULL,
  draft_id uuid NOT NULL,
  snapshot jsonb NOT NULL,
  order_id bigint UNIQUE REFERENCES reservation_test.orders(id),
  UNIQUE (company_id, page_connection_id, draft_id),
  FOREIGN KEY (company_id, page_connection_id, draft_id)
    REFERENCES reservation_test.drafts(company_id, page_connection_id, id)
);
CREATE TABLE reservation_test.outbox (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  reservation_id bigint NOT NULL REFERENCES reservation_test.reservations(id),
  dedupe_key text NOT NULL UNIQUE,
  kind text NOT NULL,
  state text NOT NULL DEFAULT 'pending'
    CHECK (state IN ('pending','sending','sent','retryable_failure','permanent_failure'))
);

ALTER TABLE reservation_test.companies ENABLE ROW LEVEL SECURITY;
ALTER TABLE reservation_test.page_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE reservation_test.drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE reservation_test.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE reservation_test.reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE reservation_test.outbox ENABLE ROW LEVEL SECURITY;

CREATE POLICY server_companies ON reservation_test.companies
  TO reservation_test_server USING (true);
CREATE POLICY server_pages ON reservation_test.page_connections
  TO reservation_test_server USING (true);
CREATE POLICY server_drafts ON reservation_test.drafts
  TO reservation_test_server USING (true);
CREATE POLICY server_orders ON reservation_test.orders
  TO reservation_test_server USING (true) WITH CHECK (true);
CREATE POLICY server_reservations ON reservation_test.reservations
  TO reservation_test_server USING (true) WITH CHECK (true);
CREATE POLICY server_outbox ON reservation_test.outbox
  TO reservation_test_server USING (true) WITH CHECK (true);

GRANT USAGE ON SCHEMA reservation_test TO reservation_test_server;
GRANT SELECT ON reservation_test.companies, reservation_test.page_connections,
  reservation_test.drafts, reservation_test.reservations TO reservation_test_server;
GRANT INSERT, UPDATE ON reservation_test.drafts, reservation_test.orders,
  reservation_test.reservations, reservation_test.outbox TO reservation_test_server;
GRANT SELECT ON reservation_test.orders TO reservation_test_server;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA reservation_test TO reservation_test_server;

CREATE OR REPLACE FUNCTION reservation_test.reserve_order(
  p_company_id uuid,
  p_page_connection_id uuid,
  p_draft_id uuid,
  p_snapshot jsonb,
  p_inject_failure boolean DEFAULT false
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, reservation_test
AS $$
DECLARE
  v_active boolean;
  v_state text;
  v_draft_snapshot jsonb;
  v_reservation_id bigint;
  v_order_id bigint;
  v_created boolean := false;
BEGIN
  SELECT active INTO v_active
  FROM reservation_test.page_connections
  WHERE id = p_page_connection_id AND company_id = p_company_id;
  IF coalesce(v_active, false) IS NOT TRUE THEN
    RAISE EXCEPTION 'page_not_active' USING ERRCODE = 'P0001';
  END IF;

  SELECT state, snapshot INTO v_state, v_draft_snapshot
  FROM reservation_test.drafts
  WHERE id = p_draft_id
    AND company_id = p_company_id
    AND page_connection_id = p_page_connection_id
  FOR UPDATE;
  IF NOT FOUND OR v_state = 'cancelled' THEN
    RAISE EXCEPTION 'draft_not_confirmable' USING ERRCODE = 'P0001';
  END IF;
  IF v_draft_snapshot IS DISTINCT FROM p_snapshot THEN
    RAISE EXCEPTION 'snapshot_mismatch' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO reservation_test.reservations(company_id,page_connection_id,draft_id,snapshot)
  VALUES (p_company_id,p_page_connection_id,p_draft_id,p_snapshot)
  ON CONFLICT (company_id,page_connection_id,draft_id) DO NOTHING
  RETURNING id INTO v_reservation_id;
  v_created := v_reservation_id IS NOT NULL;

  IF NOT v_created THEN
    SELECT id, order_id, snapshot
    INTO v_reservation_id, v_order_id, v_draft_snapshot
    FROM reservation_test.reservations
    WHERE company_id = p_company_id
      AND page_connection_id = p_page_connection_id
      AND draft_id = p_draft_id
    FOR UPDATE;
    IF v_draft_snapshot IS DISTINCT FROM p_snapshot THEN
      RAISE EXCEPTION 'snapshot_conflict' USING ERRCODE = 'P0001';
    END IF;
    IF v_order_id IS NULL THEN
      RAISE EXCEPTION 'reservation_integrity_failure' USING ERRCODE = 'P0001';
    END IF;
    RETURN jsonb_build_object('status','existing','reservation_id',v_reservation_id,'order_id',v_order_id);
  END IF;

  IF v_state <> 'confirmable' THEN
    RAISE EXCEPTION 'confirmed_draft_without_reservation' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO reservation_test.orders(company_id,page_connection_id,draft_id,snapshot)
  VALUES (p_company_id,p_page_connection_id,p_draft_id,p_snapshot)
  RETURNING id INTO v_order_id;

  UPDATE reservation_test.reservations SET order_id = v_order_id WHERE id = v_reservation_id;

  INSERT INTO reservation_test.outbox(reservation_id,dedupe_key,kind)
  VALUES
    (v_reservation_id,v_reservation_id::text || ':admin','admin_notification'),
    (v_reservation_id,v_reservation_id::text || ':customer','customer_confirmation');

  IF p_inject_failure THEN
    RAISE EXCEPTION 'injected_failure_after_outbox' USING ERRCODE = 'P0001';
  END IF;

  UPDATE reservation_test.drafts SET state = 'confirmed'
  WHERE id = p_draft_id AND company_id = p_company_id
    AND page_connection_id = p_page_connection_id;

  RETURN jsonb_build_object('status','created','reservation_id',v_reservation_id,'order_id',v_order_id);
END;
$$;

REVOKE ALL ON FUNCTION reservation_test.reserve_order(uuid,uuid,uuid,jsonb,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION reservation_test.reserve_order(uuid,uuid,uuid,jsonb,boolean) TO reservation_test_server;

INSERT INTO reservation_test.companies(id) VALUES
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
INSERT INTO reservation_test.page_connections(id,company_id,active) VALUES
 ('11111111-1111-4111-8111-111111111111','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true),
 ('22222222-2222-4222-8222-222222222222','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',true),
 ('33333333-3333-4333-8333-333333333333','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',false);
INSERT INTO reservation_test.drafts(id,company_id,page_connection_id,state,snapshot) VALUES
 ('dddddddd-dddd-4ddd-8ddd-dddddddddd01','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','11111111-1111-4111-8111-111111111111','confirmable','{"version":1,"item":"window","amount":420000}'),
 ('dddddddd-dddd-4ddd-8ddd-dddddddddd02','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','11111111-1111-4111-8111-111111111111','confirmable','{"version":1,"item":"door","amount":840000}'),
 ('dddddddd-dddd-4ddd-8ddd-dddddddddd03','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','22222222-2222-4222-8222-222222222222','confirmable','{"version":1,"item":"sample","amount":1000}');

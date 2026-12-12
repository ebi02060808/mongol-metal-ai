-- Synthetic-only rehearsal for the Messenger order reservation contract.
-- Runs in ephemeral CI PostgreSQL. Uses TEMP objects; never targets application tables.
-- This validates constraints and sequential create-or-get semantics, not multi-session
-- concurrency or live Supabase RLS. Those require a separate database-backed rehearsal.

CREATE TEMP TABLE mmr_companies (
  id text PRIMARY KEY
);
CREATE TEMP TABLE mmr_pages (
  id text PRIMARY KEY,
  company_id text NOT NULL REFERENCES mmr_companies(id),
  active boolean NOT NULL DEFAULT true,
  UNIQUE (company_id, id)
);
CREATE TEMP TABLE mmr_drafts (
  id text PRIMARY KEY,
  company_id text NOT NULL,
  page_connection_id text NOT NULL,
  state text NOT NULL CHECK (state IN ('confirmable', 'confirmed', 'cancelled')),
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  UNIQUE (company_id, page_connection_id, id),
  FOREIGN KEY (company_id, page_connection_id)
    REFERENCES mmr_pages(company_id, id)
);
CREATE TEMP TABLE mmr_orders (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  company_id text NOT NULL,
  page_connection_id text NOT NULL,
  draft_id text NOT NULL,
  payload jsonb NOT NULL,
  UNIQUE (company_id, page_connection_id, draft_id),
  FOREIGN KEY (company_id, page_connection_id, draft_id)
    REFERENCES mmr_drafts(company_id, page_connection_id, id)
);
CREATE TEMP TABLE mmr_reservations (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  company_id text NOT NULL,
  page_connection_id text NOT NULL,
  draft_id text NOT NULL,
  payload_fingerprint text NOT NULL,
  order_id bigint UNIQUE REFERENCES mmr_orders(id),
  UNIQUE (company_id, page_connection_id, draft_id),
  FOREIGN KEY (company_id, page_connection_id, draft_id)
    REFERENCES mmr_drafts(company_id, page_connection_id, id)
);
CREATE TEMP TABLE mmr_outbox (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  reservation_id bigint NOT NULL REFERENCES mmr_reservations(id),
  effect_key text NOT NULL UNIQUE,
  state text NOT NULL DEFAULT 'pending'
    CHECK (state IN ('pending', 'sent', 'retryable_failed'))
);

CREATE FUNCTION pg_temp.mmr_reserve_order(
  p_company text,
  p_page text,
  p_draft text,
  p_payload jsonb,
  p_inject_failure boolean DEFAULT false
) RETURNS TABLE(order_id bigint, created boolean)
LANGUAGE plpgsql
AS $$
DECLARE
  v_draft mmr_drafts%ROWTYPE;
  v_reservation_id bigint;
  v_existing_fingerprint text;
  v_order_id bigint;
  v_created boolean := false;
BEGIN
  SELECT d.* INTO v_draft
  FROM mmr_drafts d
  JOIN mmr_pages p
    ON p.id = d.page_connection_id AND p.company_id = d.company_id
  WHERE d.id = p_draft
    AND d.company_id = p_company
    AND d.page_connection_id = p_page
    AND p.active = true
    AND d.state = 'confirmable';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'draft_not_confirmable_or_page_not_active' USING ERRCODE = 'P0001';
  END IF;

  IF p_payload IS DISTINCT FROM v_draft.payload THEN
    RAISE EXCEPTION 'payload_does_not_match_immutable_draft' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO mmr_reservations
    (company_id, page_connection_id, draft_id, payload_fingerprint)
  VALUES
    (p_company, p_page, p_draft, md5(p_payload::text))
  ON CONFLICT (company_id, page_connection_id, draft_id) DO NOTHING
  RETURNING id INTO v_reservation_id;

  IF v_reservation_id IS NOT NULL THEN
    v_created := true;
    INSERT INTO mmr_orders(company_id, page_connection_id, draft_id, payload)
    VALUES (p_company, p_page, p_draft, p_payload)
    RETURNING id INTO v_order_id;

    UPDATE mmr_reservations
    SET order_id = v_order_id
    WHERE id = v_reservation_id;

    INSERT INTO mmr_outbox(reservation_id, effect_key)
    VALUES (v_reservation_id, p_company || ':' || p_page || ':' || p_draft || ':confirmation');

    IF p_inject_failure THEN
      RAISE EXCEPTION 'injected_failure_after_order_and_outbox';
    END IF;
  ELSE
    SELECT r.id, r.payload_fingerprint, r.order_id
    INTO v_reservation_id, v_existing_fingerprint, v_order_id
    FROM mmr_reservations r
    WHERE r.company_id = p_company
      AND r.page_connection_id = p_page
      AND r.draft_id = p_draft;

    IF v_existing_fingerprint <> md5(p_payload::text) THEN
      RAISE EXCEPTION 'reservation_payload_conflict' USING ERRCODE = 'P0001';
    END IF;
    IF v_order_id IS NULL THEN
      RAISE EXCEPTION 'reservation_missing_order_integrity_error' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  RETURN QUERY SELECT v_order_id, v_created;
END;
$$;

INSERT INTO mmr_companies(id) VALUES ('company-a'), ('company-b');
INSERT INTO mmr_pages(id, company_id) VALUES ('page-a', 'company-a'), ('page-b', 'company-b');
INSERT INTO mmr_drafts(id, company_id, page_connection_id, state, payload)
VALUES
  ('draft-a', 'company-a', 'page-a', 'confirmable', '{"item":"window","amount":1000}'),
  ('draft-b', 'company-b', 'page-b', 'confirmable', '{"item":"window","amount":1000}');

DO $$
DECLARE
  first_result record;
  retry_result record;
  other_tenant_result record;
  caught boolean := false;
  order_count integer;
  reservation_count integer;
  outbox_count integer;
BEGIN
  SELECT * INTO first_result
  FROM pg_temp.mmr_reserve_order(
    'company-a', 'page-a', 'draft-a', '{"item":"window","amount":1000}'
  );
  IF first_result.created IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'first reservation was not marked created';
  END IF;

  SELECT * INTO retry_result
  FROM pg_temp.mmr_reserve_order(
    'company-a', 'page-a', 'draft-a', '{"item":"window","amount":1000}'
  );
  IF retry_result.created IS DISTINCT FROM false
     OR retry_result.order_id IS DISTINCT FROM first_result.order_id THEN
    RAISE EXCEPTION 'same-draft retry did not return the existing order';
  END IF;

  SELECT * INTO other_tenant_result
  FROM pg_temp.mmr_reserve_order(
    'company-b', 'page-b', 'draft-b', '{"item":"window","amount":1000}'
  );
  IF other_tenant_result.created IS DISTINCT FROM true
     OR other_tenant_result.order_id = first_result.order_id THEN
    RAISE EXCEPTION 'independent tenant draft was not isolated';
  END IF;

  BEGIN
    PERFORM * FROM pg_temp.mmr_reserve_order(
      'company-a', 'page-a', 'draft-a', '{"item":"window","amount":1200}'
    );
  EXCEPTION WHEN OTHERS THEN
    caught := SQLERRM = 'payload_does_not_match_immutable_draft'
      OR SQLERRM = 'reservation_payload_conflict';
  END;
  IF NOT caught THEN
    RAISE EXCEPTION 'changed payload was not rejected';
  END IF;

  caught := false;
  BEGIN
    PERFORM * FROM pg_temp.mmr_reserve_order(
      'company-b', 'page-a', 'draft-a', '{"item":"window","amount":1000}'
    );
  EXCEPTION WHEN OTHERS THEN
    caught := true;
  END;
  IF NOT caught THEN
    RAISE EXCEPTION 'cross-tenant Page/draft mismatch was accepted';
  END IF;

  caught := false;
  BEGIN
    PERFORM * FROM pg_temp.mmr_reserve_order(
      'company-a', 'page-a', 'draft-a', '{"item":"window","amount":1000}', true
    );
  EXCEPTION WHEN OTHERS THEN
    caught := SQLERRM = 'injected_failure_after_order_and_outbox';
  END;
  IF NOT caught THEN
    RAISE EXCEPTION 'fault injection did not raise expected error';
  END IF;

  SELECT count(*) INTO order_count FROM mmr_orders;
  SELECT count(*) INTO reservation_count FROM mmr_reservations;
  SELECT count(*) INTO outbox_count FROM mmr_outbox;
  IF order_count <> 2 OR reservation_count <> 2 OR outbox_count <> 2 THEN
    RAISE EXCEPTION
      'atomicity/idempotency invariant failed: orders %, reservations %, outbox %',
      order_count, reservation_count, outbox_count;
  END IF;
END;
$$;

SELECT 'synthetic Messenger order reservation rehearsal passed' AS result;

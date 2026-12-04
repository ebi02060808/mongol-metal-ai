-- Synthetic PostgreSQL rehearsal for durable, Page-scoped Meta event receipts.
-- Runs only in ephemeral CI PostgreSQL. Never apply this file to production.
-- Stores identifiers and processing state only; never raw payloads, message text, or tokens.

CREATE TEMP TABLE messenger_event_receipts_rehearsal (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  company_id text NOT NULL,
  page_connection_id text NOT NULL,
  provider_event_key text NOT NULL,
  status text NOT NULL DEFAULT 'received'
    CHECK (status IN ('received', 'processing', 'processed', 'failed')),
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  CONSTRAINT messenger_event_receipts_page_event_unique
    UNIQUE (page_connection_id, provider_event_key)
);

DO $$
DECLARE
  inserted_count integer;
  first_id bigint;
BEGIN
  -- First delivery claims the Page-scoped provider key.
  INSERT INTO messenger_event_receipts_rehearsal
    (company_id, page_connection_id, provider_event_key)
  VALUES ('company-a', 'page-connection-a', 'message:mid.001')
  ON CONFLICT (page_connection_id, provider_event_key) DO NOTHING;
  GET DIAGNOSTICS inserted_count = ROW_COUNT;
  IF inserted_count <> 1 THEN
    RAISE EXCEPTION 'first event receipt was not claimed';
  END IF;

  -- Retry of the same event must not create another receipt.
  INSERT INTO messenger_event_receipts_rehearsal
    (company_id, page_connection_id, provider_event_key)
  VALUES ('company-a', 'page-connection-a', 'message:mid.001')
  ON CONFLICT (page_connection_id, provider_event_key) DO NOTHING;
  GET DIAGNOSTICS inserted_count = ROW_COUNT;
  IF inserted_count <> 0 THEN
    RAISE EXCEPTION 'duplicate event receipt was inserted';
  END IF;

  SELECT id INTO first_id
  FROM messenger_event_receipts_rehearsal
  WHERE page_connection_id = 'page-connection-a'
    AND provider_event_key = 'message:mid.001';
  IF first_id IS NULL OR (
    SELECT count(*) FROM messenger_event_receipts_rehearsal
    WHERE page_connection_id = 'page-connection-a'
      AND provider_event_key = 'message:mid.001'
  ) <> 1 THEN
    RAISE EXCEPTION 'duplicate receipt invariant failed';
  END IF;

  -- Identical provider key on a different Page is a separate event scope.
  INSERT INTO messenger_event_receipts_rehearsal
    (company_id, page_connection_id, provider_event_key)
  VALUES ('company-b', 'page-connection-b', 'message:mid.001')
  ON CONFLICT (page_connection_id, provider_event_key) DO NOTHING;
  GET DIAGNOSTICS inserted_count = ROW_COUNT;
  IF inserted_count <> 1 THEN
    RAISE EXCEPTION 'same provider key on a different Page was incorrectly blocked';
  END IF;

  -- A conflicting company claim for an existing Page/key must not overwrite it.
  INSERT INTO messenger_event_receipts_rehearsal
    (company_id, page_connection_id, provider_event_key)
  VALUES ('company-b', 'page-connection-a', 'message:mid.001')
  ON CONFLICT (page_connection_id, provider_event_key) DO NOTHING;
  GET DIAGNOSTICS inserted_count = ROW_COUNT;
  IF inserted_count <> 0 THEN
    RAISE EXCEPTION 'cross-company duplicate Page/key was inserted';
  END IF;

  IF (SELECT company_id FROM messenger_event_receipts_rehearsal WHERE id = first_id) <> 'company-a' THEN
    RAISE EXCEPTION 'duplicate attempt changed the original company binding';
  END IF;

  -- State transitions remain explicit; completion is recorded once.
  UPDATE messenger_event_receipts_rehearsal
  SET status = 'processing'
  WHERE id = first_id AND status = 'received';
  GET DIAGNOSTICS inserted_count = ROW_COUNT;
  IF inserted_count <> 1 THEN
    RAISE EXCEPTION 'received -> processing transition failed';
  END IF;

  UPDATE messenger_event_receipts_rehearsal
  SET status = 'processed', processed_at = now()
  WHERE id = first_id AND status = 'processing';
  GET DIAGNOSTICS inserted_count = ROW_COUNT;
  IF inserted_count <> 1 THEN
    RAISE EXCEPTION 'processing -> processed transition failed';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM messenger_event_receipts_rehearsal
    WHERE id = first_id AND status = 'processed' AND processed_at IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'processed receipt timestamp missing';
  END IF;
END $$;

SELECT 'messenger event receipt rehearsal passed' AS result;

-- Synthetic PostgreSQL rehearsal for the Messenger outbound transactional outbox.
-- Runs only in ephemeral CI PostgreSQL. Never apply this file to production.
-- No Meta API calls, credentials, or production tables are used.

CREATE TEMP TABLE messenger_outbox_rehearsal (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  company_id text NOT NULL,
  page_connection_id text NOT NULL,
  event_receipt_id text NOT NULL,
  effect_type text NOT NULL CHECK (effect_type IN ('send_text', 'send_quick_reply', 'send_attachment')),
  recipient_id text NOT NULL,
  outbox_key text NOT NULL,
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'processing', 'sent', 'retryable_failed', 'dead_letter')),
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  next_attempt_at timestamptz,
  lease_expires_at timestamptz,
  lease_token text,
  sent_at timestamptz,
  last_error_code text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT messenger_outbox_scope_unique
    UNIQUE (company_id, page_connection_id, outbox_key)
);

CREATE INDEX messenger_outbox_claim_idx
  ON messenger_outbox_rehearsal (status, next_attempt_at, created_at);

DO $$
DECLARE
  inserted_count integer;
  item_id bigint;
  claimed_id bigint;
BEGIN
  -- A single intended effect is persisted as pending.
  INSERT INTO messenger_outbox_rehearsal
    (company_id, page_connection_id, event_receipt_id, effect_type,
     recipient_id, outbox_key, payload)
  VALUES
    ('company-a', 'page-a', 'receipt-1', 'send_text', 'psid-1',
     'company:company-a:page:page-a:receipt:receipt-1:effect:send_text:recipient:psid-1',
     '{"text":"Your quote is ready","locale":"mn"}')
  RETURNING id INTO item_id;

  -- Re-inserting the same effect is blocked by the scoped unique key.
  INSERT INTO messenger_outbox_rehearsal
    (company_id, page_connection_id, event_receipt_id, effect_type,
     recipient_id, outbox_key, payload)
  VALUES
    ('company-a', 'page-a', 'receipt-1', 'send_text', 'psid-1',
     'company:company-a:page:page-a:receipt:receipt-1:effect:send_text:recipient:psid-1',
     '{"text":"duplicate"}')
  ON CONFLICT (company_id, page_connection_id, outbox_key) DO NOTHING;
  GET DIAGNOSTICS inserted_count = ROW_COUNT;
  IF inserted_count <> 0 THEN
    RAISE EXCEPTION 'duplicate outbox effect was inserted';
  END IF;

  -- The same receipt/effect/recipient on another Page is a separate scope.
  INSERT INTO messenger_outbox_rehearsal
    (company_id, page_connection_id, event_receipt_id, effect_type,
     recipient_id, outbox_key, payload)
  VALUES
    ('company-b', 'page-b', 'receipt-1', 'send_text', 'psid-1',
     'company:company-b:page:page-b:receipt:receipt-1:effect:send_text:recipient:psid-1',
     '{"text":"separate Page"}');
  GET DIAGNOSTICS inserted_count = ROW_COUNT;
  IF inserted_count <> 1 THEN
    RAISE EXCEPTION 'different Page outbox effect was not inserted';
  END IF;

  -- Worker claim pattern: short transaction, deterministic ordering, SKIP LOCKED.
  WITH candidate AS (
    SELECT id
    FROM messenger_outbox_rehearsal
    WHERE status = 'pending'
      AND (next_attempt_at IS NULL OR next_attempt_at <= now())
    ORDER BY created_at, id
    FOR UPDATE SKIP LOCKED
    LIMIT 1
  )
  UPDATE messenger_outbox_rehearsal AS outbox
  SET status = 'processing',
      attempt_count = attempt_count + 1,
      lease_expires_at = now() + interval '2 minutes',
      lease_token = 'lease-1',
      next_attempt_at = NULL
  FROM candidate
  WHERE outbox.id = candidate.id
  RETURNING outbox.id INTO claimed_id;

  IF claimed_id IS NULL THEN
    RAISE EXCEPTION 'worker did not claim pending outbox item';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM messenger_outbox_rehearsal
    WHERE id = claimed_id AND status = 'processing'
      AND attempt_count = 1 AND lease_expires_at IS NOT NULL
      AND lease_token = 'lease-1'
  ) THEN
    RAISE EXCEPTION 'worker claim did not set processing lease and attempt';
  END IF;

  -- Expired lease recovery replaces the fencing token.
  UPDATE messenger_outbox_rehearsal
  SET lease_expires_at = now() - interval '1 second'
  WHERE id = claimed_id AND status = 'processing' AND lease_token = 'lease-1';

  UPDATE messenger_outbox_rehearsal
  SET attempt_count = attempt_count + 1,
      lease_expires_at = now() + interval '2 minutes',
      lease_token = 'lease-2'
  WHERE id = claimed_id AND status = 'processing'
    AND lease_expires_at <= now() AND lease_token = 'lease-1';
  GET DIAGNOSTICS inserted_count = ROW_COUNT;
  IF inserted_count <> 1 OR NOT EXISTS (
    SELECT 1 FROM messenger_outbox_rehearsal
    WHERE id = claimed_id AND status = 'processing'
      AND attempt_count = 2 AND lease_token = 'lease-2'
  ) THEN
    RAISE EXCEPTION 'expired lease was not safely recovered with a new token';
  END IF;

  -- The old worker's fencing token cannot commit a stale success.
  UPDATE messenger_outbox_rehearsal
  SET status = 'sent', sent_at = now(), lease_expires_at = NULL, lease_token = NULL
  WHERE id = claimed_id AND status = 'processing' AND lease_token = 'lease-1';
  GET DIAGNOSTICS inserted_count = ROW_COUNT;
  IF inserted_count <> 0 OR NOT EXISTS (
    SELECT 1 FROM messenger_outbox_rehearsal
    WHERE id = claimed_id AND status = 'processing' AND lease_token = 'lease-2'
  ) THEN
    RAISE EXCEPTION 'stale worker was able to update recovered outbox item';
  END IF;

  -- A retryable failure releases the current lease and schedules a retry.
  UPDATE messenger_outbox_rehearsal
  SET status = 'retryable_failed',
      lease_expires_at = NULL,
      lease_token = NULL,
      next_attempt_at = now() + interval '1 minute',
      last_error_code = 'META_TEMPORARY'
  WHERE id = claimed_id AND status = 'processing' AND lease_token = 'lease-2';
  GET DIAGNOSTICS inserted_count = ROW_COUNT;
  IF inserted_count <> 1 THEN
    RAISE EXCEPTION 'processing -> retryable_failed transition failed';
  END IF;

  -- Make the retry due, then claim it again.
  UPDATE messenger_outbox_rehearsal
  SET next_attempt_at = now() - interval '1 second'
  WHERE id = claimed_id AND status = 'retryable_failed';

  WITH candidate AS (
    SELECT id
    FROM messenger_outbox_rehearsal
    WHERE status = 'retryable_failed' AND next_attempt_at <= now()
    ORDER BY next_attempt_at, id
    FOR UPDATE SKIP LOCKED
    LIMIT 1
  )
  UPDATE messenger_outbox_rehearsal AS outbox
  SET status = 'processing',
      attempt_count = attempt_count + 1,
      lease_expires_at = now() + interval '2 minutes',
      lease_token = 'lease-3',
      next_attempt_at = NULL,
      last_error_code = NULL
  FROM candidate
  WHERE outbox.id = candidate.id
  RETURNING outbox.id INTO claimed_id;

  IF NOT EXISTS (
    SELECT 1 FROM messenger_outbox_rehearsal
    WHERE id = claimed_id AND status = 'processing' AND attempt_count = 3
  ) THEN
    RAISE EXCEPTION 'retry claim did not increment attempt count after lease recovery';
  END IF;

  -- Success clears the lease and records the accepted send time.
  UPDATE messenger_outbox_rehearsal
  SET status = 'sent', sent_at = now(), lease_expires_at = NULL, lease_token = NULL
  WHERE id = claimed_id AND status = 'processing' AND lease_token = 'lease-3';
  GET DIAGNOSTICS inserted_count = ROW_COUNT;
  IF inserted_count <> 1 OR NOT EXISTS (
    SELECT 1 FROM messenger_outbox_rehearsal
    WHERE id = claimed_id AND status = 'sent'
      AND sent_at IS NOT NULL AND lease_expires_at IS NULL AND lease_token IS NULL
  ) THEN
    RAISE EXCEPTION 'processing -> sent transition failed';
  END IF;

  -- Permanent failure is retained for operator review, not silently discarded.
  UPDATE messenger_outbox_rehearsal
  SET status = 'dead_letter',
      lease_expires_at = NULL,
      next_attempt_at = NULL,
      last_error_code = 'META_INVALID_RECIPIENT'
  WHERE id = (
    SELECT id FROM messenger_outbox_rehearsal
    WHERE page_connection_id = 'page-b' AND status = 'pending'
    LIMIT 1
  ) AND status = 'pending';
  GET DIAGNOSTICS inserted_count = ROW_COUNT;
  IF inserted_count <> 1 OR NOT EXISTS (
    SELECT 1 FROM messenger_outbox_rehearsal
    WHERE page_connection_id = 'page-b' AND status = 'dead_letter'
      AND last_error_code = 'META_INVALID_RECIPIENT'
  ) THEN
    RAISE EXCEPTION 'pending -> dead_letter transition failed';
  END IF;
END $$;

SELECT 'messenger transactional outbox rehearsal passed' AS result;

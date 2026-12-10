-- App channels review round 11: a provider-confirmed purchase is resolved
-- exactly once as credit or as a durable refund case. Production application
-- requires approval and keeps every app channel disabled by default.

BEGIN;

ALTER TABLE public.purchase_credit_operation
  ADD COLUMN IF NOT EXISTS provider_verified_at timestamptz;
ALTER TABLE public.purchase_credit_operation
  DROP CONSTRAINT IF EXISTS purchase_credit_operation_status_check;
ALTER TABLE public.purchase_credit_operation
  DROP CONSTRAINT IF EXISTS purchase_credit_operation_check1;
ALTER TABLE public.purchase_credit_operation
  ADD CONSTRAINT purchase_credit_operation_status_check CHECK (status IN (
    'VERIFYING', 'CREDITED', 'CANCELED', 'RECOVERY_REQUIRED', 'REFUND_PENDING', 'REFUNDED'
  )),
  ADD CONSTRAINT purchase_credit_operation_settled_check CHECK (
    (status IN ('CREDITED', 'CANCELED', 'REFUND_PENDING', 'REFUNDED')) =
      (settled_at IS NOT NULL)
  );

CREATE TABLE public.store_refund_case (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  purchase_id bigint NOT NULL UNIQUE
    REFERENCES public.store_purchase(id) ON DELETE RESTRICT,
  provider text NOT NULL CHECK (provider IN ('APPLE', 'GOOGLE_PLAY', 'TOSS_IAP')),
  resolution_method text NOT NULL CHECK (
    resolution_method IN ('GOOGLE_MANUAL', 'APPLE_MANUAL', 'TOSS_MANUAL', 'PROVIDER_CONFIRMED')
  ),
  reason text NOT NULL CHECK (
    reason IN ('GOAL_UNAVAILABLE', 'ACCOUNT_DELETION', 'CHANNEL_DISABLED', 'PROVIDER_REFUNDED')
  ),
  status text NOT NULL DEFAULT 'PENDING' CHECK (
    status IN ('PENDING', 'SUBMITTED', 'RETRY_REQUIRED', 'COMPLETED')
  ),
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  last_error_code text,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  retention_until timestamptz NOT NULL DEFAULT now() + interval '5 years',
  submitted_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.store_refund_case IS
  'Privacy-minimal refund queue. Personal profile data is not copied; purchase/provider IDs, amount, state, timestamps, and error code are retained for five years with the payment record.';
CREATE INDEX store_refund_case_work_idx
  ON public.store_refund_case(status, next_attempt_at)
  WHERE status IN ('PENDING', 'RETRY_REQUIRED');
ALTER TABLE public.store_refund_case ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.store_refund_case FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.store_refund_case TO service_role;

CREATE OR REPLACE FUNCTION public.protect_terminal_purchase_credit_operation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF (OLD.status = 'CREDITED' AND NEW.status <> 'CREDITED')
     OR (OLD.status = 'REFUND_PENDING' AND NEW.status NOT IN ('REFUND_PENDING', 'REFUNDED'))
     OR (OLD.status = 'REFUNDED' AND NEW.status <> 'REFUNDED') THEN
    RAISE EXCEPTION 'payment_confirmation_terminal' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS protect_terminal_purchase_credit_operation
  ON public.purchase_credit_operation;
CREATE TRIGGER protect_terminal_purchase_credit_operation
BEFORE UPDATE OF status ON public.purchase_credit_operation
FOR EACH ROW EXECUTE FUNCTION public.protect_terminal_purchase_credit_operation();

CREATE OR REPLACE FUNCTION public.account_deletion_reclaim_welcome_clover(
  p_member_id uuid
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_grant record;
  v_balance integer;
  v_reclaimed integer := 0;
  v_delta integer;
BEGIN
  INSERT INTO public.clover_balance(member_id, clover_count)
  VALUES (p_member_id, 0) ON CONFLICT (member_id) DO NOTHING;
  FOR v_grant IN
    SELECT ledger.ref_id AS cheer_id, ledger.clover_delta
    FROM public.clover_ledger AS ledger
    JOIN public.cheer AS welcome_cheer
      ON welcome_cheer.id = ledger.ref_id
     AND ledger.ref_type = 'cheer'
     AND welcome_cheer.is_welcome = true
    WHERE ledger.member_id = p_member_id
      AND ledger.entry_type = 'WELCOME_GRANT'
      AND NOT EXISTS (
        SELECT 1 FROM public.clover_ledger AS reversal
        WHERE reversal.entry_type = 'WELCOME_REVERSAL'
          AND reversal.ref_type = 'cheer'
          AND reversal.ref_id = ledger.ref_id
      )
    ORDER BY ledger.created_at, ledger.id
  LOOP
    SELECT clover_count INTO v_balance FROM public.clover_balance
    WHERE member_id = p_member_id FOR UPDATE;
    v_delta := LEAST(GREATEST(COALESCE(v_balance, 0), 0), v_grant.clover_delta);
    INSERT INTO public.clover_ledger(
      member_id, entry_type, clover_delta, ref_type, ref_id, balance_after
    ) VALUES (
      p_member_id, 'WELCOME_REVERSAL', -v_delta, 'cheer', v_grant.cheer_id,
      COALESCE(v_balance, 0) - v_delta
    );
    v_reclaimed := v_reclaimed + v_delta;
  END LOOP;
  RETURN v_reclaimed;
END;
$$;

CREATE OR REPLACE FUNCTION public.account_deletion_assert_nonpayment_clear(
  p_member_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_balance integer;
BEGIN
  -- Welcome clover cannot be cashed out. Forfeit that portion first, then
  -- preserve Q7 by blocking deletion if any earned balance remains.
  PERFORM public.account_deletion_reclaim_welcome_clover(p_member_id);
  SELECT COALESCE(clover_count, 0) INTO v_balance
  FROM public.clover_balance WHERE member_id = p_member_id FOR UPDATE;
  IF COALESCE(v_balance, 0) <> 0 THEN
    RAISE EXCEPTION 'account_balance_remaining' USING ERRCODE = '55000';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.cashout_request
    WHERE member_id = p_member_id
      AND status IN ('REQUESTED', 'KYC_PENDING', 'APPROVED', 'PAYOUT_SENT')
  ) THEN
    RAISE EXCEPTION 'cashout_in_progress' USING ERRCODE = '55000';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.clover_maturity
    WHERE member_id = p_member_id AND released_at IS NULL AND reversed_at IS NULL
  ) OR EXISTS (
    SELECT 1 FROM public.gift_exchange
    WHERE member_id = p_member_id
      AND status IN ('PROVIDER_PENDING', 'PENDING_RECONCILIATION')
  ) THEN
    RAISE EXCEPTION 'account_settlement_pending' USING ERRCODE = '55000';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.account_deletion_reconcile_pending_payment(
  p_member_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  -- Both the payer and the recipient get the same bounded verification lease.
  -- A later paid proof is still accepted by resolve_verified_store_purchase.
  UPDATE public.purchase_credit_operation AS operation
  SET status = 'CANCELED', settled_at = COALESCE(settled_at, now()),
      updated_at = now()
  FROM public.store_purchase_intent AS intent
  WHERE operation.store_intent_id = intent.id
    AND operation.channel IN ('APPLE', 'GOOGLE_PLAY', 'TOSS_IAP')
    AND operation.status = 'VERIFYING'
    AND operation.provider_verified_at IS NULL
    AND p_member_id IN (operation.supporter_member_id, operation.recipient_member_id)
    AND intent.expires_at + interval '24 hours' <= now();

  PERFORM public.account_deletion_expire_stale_purchase_intents(p_member_id);
  PERFORM public.expire_stale_cheer_payments();
  UPDATE public.purchase_credit_operation AS operation
  SET status = 'CANCELED', settled_at = COALESCE(settled_at, now()),
      updated_at = now()
  FROM public.payment AS terminal_payment
  WHERE operation.payment_id = terminal_payment.id
    AND operation.channel = 'WEB_TOSS'
    AND operation.status IN ('VERIFYING', 'RECOVERY_REQUIRED')
    AND terminal_payment.status IN ('FAILED', 'CANCELED', 'EXPIRED')
    AND p_member_id IN (operation.supporter_member_id, operation.recipient_member_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.resolve_verified_store_purchase(
  p_channel text,
  p_reference text,
  p_payload jsonb
)
RETURNS TABLE(
  operation_status text,
  purchase_id bigint,
  cheer_id bigint,
  member_id uuid,
  clover_amount integer,
  available_at timestamptz,
  is_replay boolean,
  report_status text,
  goal_title text,
  display_name text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_intent public.store_purchase_intent%ROWTYPE;
  v_goal public.goal%ROWTYPE;
  v_operation public.purchase_credit_operation%ROWTYPE;
  v_purchase public.store_purchase%ROWTYPE;
  v_credit record;
  v_operation_key text;
  v_fingerprint text;
  v_resolution_method text;
  v_reason text;
  v_eligible boolean;
  v_available_at timestamptz;
  v_supporter uuid;
  v_recipient uuid;
  v_first uuid;
  v_second uuid;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' AND current_user IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  IF p_channel NOT IN ('APPLE', 'GOOGLE_PLAY', 'TOSS_IAP') THEN
    RAISE EXCEPTION 'invalid_credit_operation' USING ERRCODE = '22023';
  END IF;
  BEGIN
    SELECT * INTO v_intent FROM public.store_purchase_intent
    WHERE id = p_reference::uuid;
  EXCEPTION WHEN invalid_text_representation THEN
    RAISE EXCEPTION 'purchase_intent_invalid' USING ERRCODE = '22023';
  END;
  IF v_intent.id IS NULL OR v_intent.provider <> p_channel THEN
    RAISE EXCEPTION 'purchase_intent_invalid' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_goal FROM public.goal WHERE id = v_intent.goal_id;
  v_supporter := v_intent.supporter_member_id;
  v_recipient := v_goal.member_id;
  IF v_supporter IS NULL OR v_supporter = v_recipient THEN
    v_first := v_recipient;
    v_second := NULL;
  ELSIF v_supporter::text < v_recipient::text THEN
    v_first := v_supporter;
    v_second := v_recipient;
  ELSE
    v_first := v_recipient;
    v_second := v_supporter;
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('member_settlement:' || v_first::text, 0)
  );
  IF v_second IS NOT NULL THEN
    PERFORM pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended('member_settlement:' || v_second::text, 0)
    );
  END IF;

  SELECT * INTO v_intent FROM public.store_purchase_intent
  WHERE id = p_reference::uuid FOR UPDATE;
  SELECT * INTO v_goal FROM public.goal WHERE id = v_intent.goal_id FOR UPDATE;
  IF v_intent.id IS NULL OR v_intent.provider <> p_channel
     OR v_intent.supporter_member_id IS DISTINCT FROM v_supporter
     OR v_goal.member_id IS DISTINCT FROM v_recipient THEN
    RAISE EXCEPTION 'purchase_intent_invalid' USING ERRCODE = '22023';
  END IF;
  IF NULLIF(p_payload->>'verified_member_id', '')::uuid IS DISTINCT FROM v_intent.supporter_member_id
     OR NULLIF(p_payload->>'account_binding', '')::uuid IS DISTINCT FROM v_intent.account_binding
     OR COALESCE(p_payload->>'request_key', '') <> v_intent.request_key
     OR NULLIF(p_payload->>'provider_transaction_id', '') IS NULL THEN
    RAISE EXCEPTION 'transaction_owner_mismatch' USING ERRCODE = '23514';
  END IF;

  SELECT * INTO v_purchase FROM public.store_purchase
  WHERE provider = p_channel
    AND provider_transaction_id = p_payload->>'provider_transaction_id'
  FOR UPDATE;
  IF FOUND THEN
    IF v_purchase.intent_id <> v_intent.id
       OR v_purchase.product_id <> p_payload->>'product_id'
       OR v_purchase.clover_amount <> (p_payload->>'clover_amount')::integer THEN
      RAISE EXCEPTION 'transaction_binding_mismatch' USING ERRCODE = '23505';
    END IF;
    IF v_purchase.status = 'CREDITED' THEN
      SELECT COALESCE(
        (SELECT maturity.available_at FROM public.clover_maturity AS maturity
         WHERE maturity.purchase_id = v_purchase.id),
        v_purchase.purchased_at
      ) INTO v_available_at;
      RETURN QUERY SELECT 'CREDITED', v_purchase.id, v_purchase.cheer_id,
        v_goal.member_id, v_purchase.clover_amount, v_available_at, true,
        NULL::text, v_goal.title, NULL::text;
    ELSE
      RETURN QUERY SELECT CASE WHEN v_purchase.status = 'REFUNDED'
          THEN 'REFUNDED' ELSE 'REFUND_PENDING' END,
        v_purchase.id, NULL::bigint,
        v_goal.member_id, v_purchase.clover_amount, NULL::timestamptz, true,
        refund_case.resolution_method, v_goal.title, NULL::text
      FROM public.store_refund_case AS refund_case
      WHERE refund_case.purchase_id = v_purchase.id;
    END IF;
    RETURN;
  END IF;

  v_operation_key := p_channel || ':' || p_reference;
  v_fingerprint := pg_catalog.encode(extensions.digest(pg_catalog.convert_to(
    p_channel || ':' || v_intent.id::text || ':' || v_intent.supporter_member_id::text || ':' ||
    v_goal.member_id::text || ':' || v_intent.account_binding::text || ':' || v_intent.request_key,
    'UTF8'), 'sha256'), 'hex');
  INSERT INTO public.purchase_credit_operation(
    operation_key, channel, reference_id, supporter_member_id,
    recipient_member_id, store_intent_id, status, ownership_fingerprint,
    provider_verified_at
  ) VALUES (
    v_operation_key, p_channel, p_reference, v_intent.supporter_member_id,
    v_goal.member_id, v_intent.id, 'RECOVERY_REQUIRED', v_fingerprint, now()
  ) ON CONFLICT (operation_key) DO NOTHING;
  SELECT * INTO v_operation FROM public.purchase_credit_operation
  WHERE operation_key = v_operation_key FOR UPDATE;
  IF v_operation.ownership_fingerprint <> v_fingerprint THEN
    RAISE EXCEPTION 'transaction_owner_mismatch' USING ERRCODE = '23514';
  END IF;
  UPDATE public.purchase_credit_operation
  SET status = 'RECOVERY_REQUIRED', provider_verified_at = COALESCE(provider_verified_at, now()),
      settled_at = NULL, updated_at = now()
  WHERE operation_key = v_operation_key
    AND status NOT IN ('CREDITED', 'REFUND_PENDING', 'REFUNDED');

  v_eligible := NOT COALESCE((p_payload->>'provider_refunded')::boolean, false)
    AND v_goal.status = 'ACTIVE'
    AND v_goal.deleted_at IS NULL
    AND EXISTS (
      SELECT 1 FROM public.member AS supporter
      WHERE supporter.id = v_intent.supporter_member_id AND supporter.deleted_at IS NULL
    )
    AND EXISTS (
      SELECT 1 FROM public.member AS recipient
      WHERE recipient.id = v_goal.member_id AND recipient.deleted_at IS NULL
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.account_deletion_job AS deletion_job
      WHERE deletion_job.member_id IN (v_intent.supporter_member_id, v_goal.member_id)
        AND deletion_job.status IN ('EXTERNAL_REVOKED', 'DATA_DELETED', 'AUTH_DELETED')
    )
    AND (
      p_payload->>'environment' = 'SANDBOX'
      OR EXISTS (
        SELECT 1 FROM public.app_channel_release_gate AS gate
        WHERE gate.channel = p_channel AND gate.production_enabled
      )
    );

  IF v_eligible THEN
    UPDATE public.store_purchase_intent
    SET status = 'CREATED', consumed_at = NULL,
        expires_at = GREATEST(expires_at, now() + interval '1 minute')
    WHERE id = v_intent.id AND status IN ('CREATED', 'EXPIRED', 'CANCELED');
    PERFORM * FROM public.credit_purchase(
      'PROVIDER_VERIFIED', p_channel, p_reference, p_payload, NULL
    );
    SELECT * INTO v_credit FROM public.credit_purchase(
      'CREDIT', p_channel, p_reference, p_payload, NULL
    );
    RETURN QUERY SELECT v_credit.operation_status, v_credit.purchase_id,
      v_credit.cheer_id, v_credit.member_id, v_credit.clover_amount,
      v_credit.available_at, v_credit.is_replay, v_credit.report_status,
      v_credit.goal_title, v_credit.display_name;
    RETURN;
  END IF;

  v_reason := CASE
    WHEN COALESCE((p_payload->>'provider_refunded')::boolean, false)
      THEN 'PROVIDER_REFUNDED'
    WHEN EXISTS (
      SELECT 1 FROM public.account_deletion_job AS deletion_job
      WHERE deletion_job.member_id IN (v_intent.supporter_member_id, v_goal.member_id)
        AND deletion_job.status IN ('EXTERNAL_REVOKED', 'DATA_DELETED', 'AUTH_DELETED')
    ) OR EXISTS (
      SELECT 1 FROM public.member AS deleted_member
      WHERE deleted_member.id IN (v_intent.supporter_member_id, v_goal.member_id)
        AND deleted_member.deleted_at IS NOT NULL
    ) THEN 'ACCOUNT_DELETION'
    WHEN p_payload->>'environment' <> 'SANDBOX' AND NOT EXISTS (
      SELECT 1 FROM public.app_channel_release_gate AS gate
      WHERE gate.channel = p_channel AND gate.production_enabled
    ) THEN 'CHANNEL_DISABLED'
    ELSE 'GOAL_UNAVAILABLE'
  END;
  v_resolution_method := CASE
    WHEN COALESCE((p_payload->>'provider_refunded')::boolean, false)
      THEN 'PROVIDER_CONFIRMED'
    ELSE CASE p_channel
    WHEN 'GOOGLE_PLAY' THEN 'GOOGLE_MANUAL'
    WHEN 'APPLE' THEN 'APPLE_MANUAL'
    ELSE 'TOSS_MANUAL'
    END
  END;

  INSERT INTO public.store_purchase(
    supporter_member_id, intent_id, goal_id, provider, provider_transaction_id,
    environment, product_id, currency, gross_amount_minor, clover_amount,
    status, request_key, policy_risk, purchased_at
  ) VALUES (
    v_intent.supporter_member_id, v_intent.id, v_intent.goal_id, p_channel,
    p_payload->>'provider_transaction_id', p_payload->>'environment',
    p_payload->>'product_id', upper(p_payload->>'currency'),
    (p_payload->>'gross_amount_minor')::integer,
    (p_payload->>'clover_amount')::integer,
    CASE WHEN COALESCE((p_payload->>'provider_refunded')::boolean, false)
      THEN 'REFUNDED' ELSE 'REFUND_PENDING' END,
    v_intent.request_key, NULLIF(p_payload->>'policy_risk', ''),
    (p_payload->>'purchased_at')::timestamptz
  ) RETURNING * INTO v_purchase;
  IF COALESCE((p_payload->>'provider_refunded')::boolean, false) THEN
    UPDATE public.store_purchase AS paid_purchase
    SET refunded_amount_minor = paid_purchase.gross_amount_minor,
        refunded_clover_amount = paid_purchase.clover_amount,
        refunded_at = now(), updated_at = now()
    WHERE paid_purchase.id = v_purchase.id RETURNING paid_purchase.* INTO v_purchase;
    INSERT INTO public.store_refund_case(
      purchase_id, provider, resolution_method, reason, status,
      submitted_at, completed_at
    ) VALUES (
      v_purchase.id, p_channel, v_resolution_method, v_reason, 'COMPLETED',
      now(), now()
    );
  ELSE
    INSERT INTO public.store_refund_case(
      purchase_id, provider, resolution_method, reason
    ) VALUES (v_purchase.id, p_channel, v_resolution_method, v_reason);
  END IF;
  UPDATE public.store_purchase_intent
  SET status = 'CONSUMED', consumed_at = COALESCE(consumed_at, now())
  WHERE id = v_intent.id;
  UPDATE public.purchase_credit_operation
  SET status = CASE
        WHEN COALESCE((p_payload->>'provider_refunded')::boolean, false)
          THEN 'REFUNDED' ELSE 'REFUND_PENDING' END,
      provider_verified_at = COALESCE(provider_verified_at, now()),
      settled_at = COALESCE(settled_at, now()), updated_at = now()
  WHERE operation_key = v_operation_key;

  RETURN QUERY SELECT CASE
      WHEN COALESCE((p_payload->>'provider_refunded')::boolean, false)
        THEN 'REFUNDED' ELSE 'REFUND_PENDING' END,
    v_purchase.id, NULL::bigint,
    v_goal.member_id, v_purchase.clover_amount, NULL::timestamptz, false,
    v_resolution_method, v_goal.title, NULL::text;
END;
$$;

CREATE OR REPLACE FUNCTION public.mark_store_refund_attempt(
  p_purchase_id bigint,
  p_status text,
  p_error_code text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' AND current_user IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  IF p_status NOT IN ('SUBMITTED', 'RETRY_REQUIRED', 'COMPLETED') THEN
    RAISE EXCEPTION 'invalid_refund_status' USING ERRCODE = '22023';
  END IF;
  UPDATE public.store_refund_case
  SET status = p_status, attempt_count = attempt_count + 1,
      last_error_code = LEFT(p_error_code, 120),
      next_attempt_at = CASE WHEN p_status = 'RETRY_REQUIRED'
        THEN now() + interval '1 hour' ELSE next_attempt_at END,
      submitted_at = CASE WHEN p_status = 'SUBMITTED'
        THEN COALESCE(submitted_at, now()) ELSE submitted_at END,
      completed_at = CASE WHEN p_status = 'COMPLETED'
        THEN COALESCE(completed_at, now()) ELSE completed_at END,
      updated_at = now()
  WHERE purchase_id = p_purchase_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'refund_case_not_found' USING ERRCODE = 'P0002';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.account_deletion_reclaim_welcome_clover(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.account_deletion_reclaim_welcome_clover(uuid)
  TO service_role;
REVOKE ALL ON FUNCTION public.resolve_verified_store_purchase(text,text,jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_verified_store_purchase(text,text,jsonb)
  TO service_role;
REVOKE ALL ON FUNCTION public.mark_store_refund_attempt(bigint,text,text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mark_store_refund_attempt(bigint,text,text)
  TO service_role;

-- Keep the migration-first web compatibility grant until the separately
-- scheduled post-transition privilege cleanup in RELEASE.md.
REVOKE ALL ON FUNCTION public.confirm_cheer_payment(
  text,text,integer,text,timestamptz,text,jsonb
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_cheer_payment(
  text,text,integer,text,timestamptz,text,jsonb
) TO service_role;

COMMIT;

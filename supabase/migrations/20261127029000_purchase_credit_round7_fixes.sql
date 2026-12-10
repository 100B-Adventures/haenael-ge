-- App channels review round 7: close legacy privilege, stale-intent,
-- retry, and terminal-state gaps. Production application requires approval.

BEGIN;

ALTER TABLE public.purchase_credit_operation
  ADD COLUMN IF NOT EXISTS provider_verified_at timestamptz;
COMMENT ON COLUMN public.purchase_credit_operation.provider_verified_at IS
  'Durable proof that the provider returned a purchased transaction before local crediting.';

CREATE OR REPLACE FUNCTION public.account_deletion_expire_stale_purchase_intents(
  p_member_id uuid
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_expired integer;
BEGIN
  UPDATE public.store_purchase_intent AS intent
  SET status = 'EXPIRED'
  FROM public.goal AS target_goal
  WHERE target_goal.id = intent.goal_id
    AND (intent.supporter_member_id = p_member_id
      OR target_goal.member_id = p_member_id)
    AND intent.status = 'CREATED'
    AND intent.expires_at <= now()
    AND NOT EXISTS (
      SELECT 1 FROM public.purchase_credit_operation AS operation
      WHERE operation.store_intent_id = intent.id
        AND operation.status IN ('VERIFYING', 'RECOVERY_REQUIRED', 'CREDITED')
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.alternative_payment_confirmation AS confirmation
      WHERE confirmation.intent_id = intent.id
        AND confirmation.status IN (
          'CONFIRMING', 'RECONCILIATION_REQUIRED', 'RECOVERY_REQUIRED', 'CREDITED'
        )
    );
  GET DIAGNOSTICS v_expired = ROW_COUNT;
  RETURN v_expired;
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
  -- An unverified store attempt created by somebody else gets one bounded
  -- delivery window. After that it cannot hold the goal owner hostage. The
  -- payer remains blocked, and a late real transaction can reopen the
  -- CANCELED operation through PROVIDER_VERIFIED before CREDIT.
  UPDATE public.purchase_credit_operation AS operation
  SET status = 'CANCELED', settled_at = COALESCE(settled_at, now()),
      updated_at = now()
  FROM public.store_purchase_intent AS intent
  WHERE operation.store_intent_id = intent.id
    AND operation.channel IN ('APPLE', 'GOOGLE_PLAY', 'TOSS_IAP')
    AND operation.status = 'VERIFYING'
    AND operation.provider_verified_at IS NULL
    AND operation.recipient_member_id = p_member_id
    AND operation.supporter_member_id IS DISTINCT FROM p_member_id
    AND intent.expires_at + interval '24 hours' <= now();

  PERFORM public.account_deletion_expire_stale_purchase_intents(p_member_id);
  -- Anonymous WEB_TOSS orders have no supporter attribution, so a remote
  -- caller could otherwise leave a goal owner's deletion blocked forever.
  -- Expire the bounded READY lease, then close its matching credit operation.
  PERFORM public.expire_stale_cheer_payments();
  UPDATE public.purchase_credit_operation AS operation
  SET status = 'CANCELED', settled_at = COALESCE(settled_at, now()),
      updated_at = now()
  FROM public.payment AS terminal_payment
  WHERE operation.payment_id = terminal_payment.id
    AND operation.channel = 'WEB_TOSS'
    AND operation.status IN ('VERIFYING', 'RECOVERY_REQUIRED')
    AND terminal_payment.status IN ('FAILED', 'CANCELED', 'EXPIRED')
    AND (operation.supporter_member_id = p_member_id
      OR operation.recipient_member_id = p_member_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.account_deletion_has_pending_payment(
  p_member_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.purchase_credit_operation AS operation
    LEFT JOIN public.store_purchase_intent AS intent
      ON intent.id = operation.store_intent_id
    WHERE (
        operation.supporter_member_id = p_member_id
        OR (
          operation.recipient_member_id = p_member_id
          AND (
            operation.channel = 'WEB_TOSS'
            OR operation.provider_verified_at IS NOT NULL
            OR operation.status = 'RECOVERY_REQUIRED'
            OR intent.expires_at + interval '24 hours' > now()
          )
        )
      )
      AND operation.status IN ('VERIFYING', 'RECOVERY_REQUIRED')
  ) OR EXISTS (
    SELECT 1
    FROM public.alternative_payment_confirmation AS confirmation
    WHERE confirmation.member_id = p_member_id
      AND confirmation.status IN (
        'CONFIRMING', 'RECONCILIATION_REQUIRED', 'RECOVERY_REQUIRED'
      )
  ) OR EXISTS (
    SELECT 1
    FROM public.store_purchase_intent AS intent
    JOIN public.goal AS target_goal ON target_goal.id = intent.goal_id
    WHERE (intent.supporter_member_id = p_member_id
        OR target_goal.member_id = p_member_id)
      AND intent.status = 'CREATED'
  ) OR EXISTS (
    SELECT 1
    FROM public.store_recovery_case AS recovery
    WHERE recovery.member_id = p_member_id
      AND recovery.status = 'OPEN'
  );
$$;

CREATE OR REPLACE FUNCTION public.credit_purchase(
  p_action text,
  p_channel text,
  p_reference text,
  p_payload jsonb DEFAULT '{}'::jsonb,
  p_secret bytea DEFAULT NULL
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
  v_payment public.payment%ROWTYPE;
  v_cheer public.cheer%ROWTYPE;
  v_goal public.goal%ROWTYPE;
  v_operation public.purchase_credit_operation%ROWTYPE;
  v_existing_purchase public.store_purchase%ROWTYPE;
  v_supporter uuid;
  v_recipient uuid;
  v_store_credit record;
  v_alt_credit record;
  v_web_credit record;
  v_operation_key text;
  v_fingerprint text;
  v_first uuid;
  v_second uuid;
  v_existing_available_at timestamptz;
  v_existing_report_status text;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' AND current_user IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  IF p_action NOT IN ('BEGIN', 'PROVIDER_VERIFIED', 'CREDIT', 'CANCELED', 'RECOVERY_REQUIRED')
     OR p_channel NOT IN ('APPLE', 'GOOGLE_PLAY', 'GOOGLE_ALTERNATIVE', 'TOSS_IAP', 'WEB_TOSS')
     OR length(COALESCE(p_reference, '')) < 1 THEN
    RAISE EXCEPTION 'invalid_credit_operation' USING ERRCODE = '22023';
  END IF;

  v_operation_key := p_channel || ':' || p_reference;
  IF p_channel = 'WEB_TOSS' THEN
    SELECT * INTO v_payment FROM public.payment
    WHERE order_id = p_reference;
    IF v_payment.id IS NULL THEN
      RAISE EXCEPTION 'payment_not_found' USING ERRCODE = 'P0002';
    END IF;
    SELECT * INTO v_cheer FROM public.cheer
    WHERE payment_id = v_payment.id;
    SELECT * INTO v_goal FROM public.goal
    WHERE id = v_cheer.goal_id;
    SELECT attribution.supporter_member_id INTO v_supporter
    FROM public.social_cheer_member_attribution AS attribution
    WHERE attribution.cheer_id = v_cheer.id;
    v_recipient := v_goal.member_id;
    v_fingerprint := pg_catalog.encode(extensions.digest(pg_catalog.convert_to(
      p_channel || ':' || v_payment.id::text || ':' || v_cheer.id::text || ':' || v_recipient::text || ':' || COALESCE(v_supporter::text, 'ANONYMOUS'),
      'UTF8'), 'sha256'), 'hex');
  ELSE
    BEGIN
      SELECT * INTO v_intent FROM public.store_purchase_intent
      WHERE id = p_reference::uuid;
    EXCEPTION WHEN invalid_text_representation THEN
      RAISE EXCEPTION 'purchase_intent_invalid' USING ERRCODE = '22023';
    END;
    IF v_intent.id IS NULL THEN
      RAISE EXCEPTION 'purchase_intent_invalid' USING ERRCODE = '22023';
    END IF;
    SELECT * INTO v_goal FROM public.goal WHERE id = v_intent.goal_id;
    IF v_intent.provider <> p_channel THEN
      RAISE EXCEPTION 'purchase_intent_invalid' USING ERRCODE = '22023';
    END IF;
    v_supporter := v_intent.supporter_member_id;
    v_recipient := v_goal.member_id;
    v_fingerprint := pg_catalog.encode(extensions.digest(pg_catalog.convert_to(
      p_channel || ':' || v_intent.id::text || ':' || v_supporter::text || ':' || v_recipient::text || ':' || v_intent.account_binding::text || ':' || v_intent.request_key,
      'UTF8'), 'sha256'), 'hex');
  END IF;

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

  IF p_channel = 'WEB_TOSS' THEN
    SELECT * INTO v_payment FROM public.payment
    WHERE order_id = p_reference FOR UPDATE;
    SELECT * INTO v_cheer FROM public.cheer
    WHERE payment_id = v_payment.id FOR UPDATE;
    SELECT * INTO v_goal FROM public.goal
    WHERE id = v_cheer.goal_id FOR UPDATE;
    IF v_payment.id IS NULL OR v_goal.member_id <> v_recipient THEN
      RAISE EXCEPTION 'transaction_owner_mismatch' USING ERRCODE = '23514';
    END IF;
  ELSE
    SELECT * INTO v_intent FROM public.store_purchase_intent
    WHERE id = p_reference::uuid FOR UPDATE;
    SELECT * INTO v_goal FROM public.goal WHERE id = v_intent.goal_id FOR UPDATE;
    IF v_intent.provider <> p_channel
       OR v_intent.supporter_member_id <> v_supporter
       OR v_goal.member_id <> v_recipient
       OR NULLIF(p_payload->>'verified_member_id', '')::uuid IS DISTINCT FROM v_supporter
       OR NULLIF(p_payload->>'account_binding', '')::uuid IS DISTINCT FROM v_intent.account_binding
       OR COALESCE(p_payload->>'request_key', '') <> v_intent.request_key THEN
      RAISE EXCEPTION 'transaction_owner_mismatch' USING ERRCODE = '23514';
    END IF;
  END IF;

  SELECT * INTO v_operation FROM public.purchase_credit_operation
  WHERE operation_key = v_operation_key FOR UPDATE;

  -- CREDITED is immutable. Every later action returns the original result.
  IF v_operation.status = 'CREDITED' THEN
    IF p_channel = 'WEB_TOSS' THEN
      RETURN QUERY SELECT 'CREDITED', v_payment.id, v_cheer.id,
        v_recipient, v_cheer.clover_amount, NULL::timestamptz,
        true, NULL::text, v_goal.title, v_cheer.display_name;
      RETURN;
    END IF;
    SELECT * INTO v_existing_purchase FROM public.store_purchase
    WHERE intent_id = v_intent.id;
    SELECT maturity.available_at INTO v_existing_available_at
    FROM public.clover_maturity AS maturity
    WHERE maturity.purchase_id = v_existing_purchase.id;
    IF p_channel = 'GOOGLE_ALTERNATIVE' THEN
      SELECT external_transaction.report_status INTO v_existing_report_status
      FROM public.google_external_transaction AS external_transaction
      WHERE external_transaction.purchase_id = v_existing_purchase.id;
    END IF;
    RETURN QUERY SELECT 'CREDITED', v_existing_purchase.id,
      v_existing_purchase.cheer_id, v_recipient,
      v_existing_purchase.clover_amount, v_existing_available_at,
      true, v_existing_report_status, v_goal.title, NULL::text;
    RETURN;
  END IF;

  IF p_action = 'BEGIN' THEN
    IF v_operation.operation_key IS NOT NULL THEN
      IF v_operation.ownership_fingerprint <> v_fingerprint THEN
        RAISE EXCEPTION 'transaction_owner_mismatch' USING ERRCODE = '23514';
      END IF;
      RETURN QUERY SELECT v_operation.status, NULL::bigint, NULL::bigint,
        v_recipient, NULL::integer, NULL::timestamptz,
        false, NULL::text, NULL::text, NULL::text;
      RETURN;
    END IF;
    -- A deletion job blocks only a new payment. An existing VERIFYING or
    -- RECOVERY_REQUIRED operation must remain resumable, otherwise both the
    -- payment and the deletion job can be stranded forever.
    IF NOT (p_channel = 'WEB_TOSS' AND v_payment.status = 'DONE') AND EXISTS (
      SELECT 1 FROM public.account_deletion_job AS deletion_job
      WHERE deletion_job.member_id IN (v_recipient, v_supporter)
    ) THEN
      RAISE EXCEPTION 'account_deletion_in_progress' USING ERRCODE = '55000';
    END IF;
    -- Standard store transactions can first reach the server after the
    -- client-created intent lease expires. BEGIN only opens verification;
    -- the provider result decides whether the intent may be revived.
    IF p_channel IN ('APPLE', 'GOOGLE_PLAY', 'TOSS_IAP')
       AND v_intent.status NOT IN ('CREATED', 'EXPIRED') THEN
      RAISE EXCEPTION 'purchase_intent_invalid' USING ERRCODE = '22023';
    END IF;
    IF p_channel = 'GOOGLE_ALTERNATIVE'
       AND (v_intent.status <> 'CREATED' OR v_intent.expires_at <= now()) THEN
      RAISE EXCEPTION 'purchase_intent_invalid' USING ERRCODE = '22023';
    END IF;
    INSERT INTO public.purchase_credit_operation(
      operation_key, channel, reference_id, supporter_member_id,
      recipient_member_id, store_intent_id, payment_id, status,
      ownership_fingerprint, settled_at
    ) VALUES (
      v_operation_key, p_channel, p_reference, v_supporter, v_recipient,
      CASE WHEN p_channel = 'WEB_TOSS' THEN NULL ELSE v_intent.id END,
      CASE WHEN p_channel = 'WEB_TOSS' THEN v_payment.id ELSE NULL END,
      CASE WHEN p_channel = 'WEB_TOSS' AND v_payment.status = 'DONE'
        THEN 'CREDITED' ELSE 'VERIFYING' END,
      v_fingerprint,
      CASE WHEN p_channel = 'WEB_TOSS' AND v_payment.status = 'DONE'
        THEN now() ELSE NULL END
    );
    IF p_channel = 'GOOGLE_ALTERNATIVE' THEN
      PERFORM public.begin_alternative_payment_confirmation(
        v_intent.id, v_supporter, v_intent.request_key
      );
    END IF;
    RETURN QUERY SELECT CASE WHEN p_channel = 'WEB_TOSS' AND v_payment.status = 'DONE'
        THEN 'CREDITED' ELSE 'VERIFYING' END,
      NULL::bigint, NULL::bigint,
      v_recipient, NULL::integer, NULL::timestamptz,
      false, NULL::text, NULL::text, NULL::text;
    RETURN;
  END IF;

  IF v_operation.operation_key IS NULL
     OR v_operation.ownership_fingerprint <> v_fingerprint THEN
    RAISE EXCEPTION 'payment_confirmation_not_started' USING ERRCODE = '55000';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.account_deletion_job AS deletion_job
    WHERE deletion_job.member_id IN (v_recipient, v_supporter)
      AND deletion_job.status <> 'BLOCKED_PENDING_PAYMENT'
      AND NOT (
        p_action = 'PROVIDER_VERIFIED'
        AND p_channel IN ('APPLE', 'GOOGLE_PLAY', 'TOSS_IAP')
        AND deletion_job.status IN ('REQUESTED', 'EXTERNAL_REVOKED')
      )
  ) THEN
    RAISE EXCEPTION 'account_deletion_in_progress' USING ERRCODE = '55000';
  END IF;

  IF p_action = 'PROVIDER_VERIFIED' THEN
    IF p_channel NOT IN ('APPLE', 'GOOGLE_PLAY', 'TOSS_IAP')
       OR NULLIF(p_payload->>'provider_transaction_id', '') IS NULL
       OR v_operation.status NOT IN ('VERIFYING', 'RECOVERY_REQUIRED', 'CANCELED') THEN
      RAISE EXCEPTION 'provider_verification_invalid' USING ERRCODE = '55000';
    END IF;
    UPDATE public.purchase_credit_operation
    SET status = 'RECOVERY_REQUIRED',
        provider_verified_at = COALESCE(provider_verified_at, now()),
        settled_at = NULL,
        updated_at = now()
    WHERE operation_key = v_operation_key;
    UPDATE public.account_deletion_job
    SET status = 'BLOCKED_PENDING_PAYMENT',
        blocked_reason = 'account_settlement_pending', updated_at = now()
    WHERE account_deletion_job.member_id IN (v_recipient, v_supporter)
      AND status IN (
        'REQUESTED', 'BLOCKED_PENDING_PAYMENT', 'EXTERNAL_REVOKED'
      );
    RETURN QUERY SELECT 'RECOVERY_REQUIRED', NULL::bigint, NULL::bigint,
      v_recipient, NULL::integer, NULL::timestamptz,
      false, NULL::text, NULL::text, NULL::text;
    RETURN;
  END IF;

  IF p_action IN ('CANCELED', 'RECOVERY_REQUIRED') THEN
    IF p_action = 'CANCELED' AND p_channel = 'GOOGLE_ALTERNATIVE' THEN
      PERFORM public.settle_alternative_payment_confirmation(
        v_intent.id, v_supporter, 'CANCELED'
      );
    ELSIF p_action = 'CANCELED' AND p_channel <> 'WEB_TOSS' THEN
      UPDATE public.store_purchase_intent
      SET status = 'CANCELED'
      WHERE id = v_intent.id AND status IN ('CREATED', 'EXPIRED');
    ELSIF p_action = 'RECOVERY_REQUIRED'
       AND p_channel = 'GOOGLE_ALTERNATIVE'
       AND NULLIF(p_payload->>'payment_key', '') IS NOT NULL
       AND NULLIF(p_payload->>'order_id', '') IS NOT NULL THEN
      PERFORM public.record_alternative_payment_recovery(
        v_intent.id,
        v_supporter,
        p_payload->>'payment_key',
        p_payload->>'order_id',
        v_intent.request_key
      );
    END IF;
    UPDATE public.purchase_credit_operation
    SET status = p_action,
        settled_at = CASE WHEN p_action = 'CANCELED' THEN now() ELSE NULL END,
        updated_at = now()
    WHERE operation_key = v_operation_key;
    RETURN QUERY SELECT p_action, NULL::bigint, NULL::bigint,
      v_recipient, NULL::integer, NULL::timestamptz,
      false, NULL::text, NULL::text, NULL::text;
    RETURN;
  END IF;

  IF v_operation.status = 'RECOVERY_REQUIRED'
     AND p_channel NOT IN ('APPLE', 'GOOGLE_PLAY', 'TOSS_IAP')
     AND NOT (
       p_channel = 'WEB_TOSS'
       AND COALESCE((p_payload->>'provider_verified')::boolean, false)
     ) THEN
    RAISE EXCEPTION 'payment_confirmation_state_invalid' USING ERRCODE = '55000';
  END IF;
  IF v_operation.status NOT IN ('VERIFYING', 'RECOVERY_REQUIRED') THEN
    RAISE EXCEPTION 'payment_confirmation_state_invalid' USING ERRCODE = '55000';
  END IF;

  IF p_channel IN ('APPLE', 'GOOGLE_PLAY', 'TOSS_IAP') THEN
    -- This call is reached only after the Edge verified the provider. Reopen
    -- an expired lease here (never at BEGIN) so a paid transaction is not
    -- lost merely because its first server delivery arrived after 30 minutes.
    UPDATE public.store_purchase_intent
    SET status = 'CREATED',
        expires_at = GREATEST(expires_at, now() + interval '1 minute')
    WHERE id = v_intent.id AND status IN ('CREATED', 'EXPIRED');
    SELECT * INTO v_store_credit FROM public.credit_store_purchase(
      v_intent.id,
      (p_payload->>'verified_member_id')::uuid,
      (p_payload->>'account_binding')::uuid,
      p_channel,
      p_payload->>'provider_transaction_id',
      p_payload->>'environment',
      p_payload->>'product_id',
      p_payload->>'currency',
      (p_payload->>'gross_amount_minor')::integer,
      (p_payload->>'clover_amount')::integer,
      COALESCE(p_payload->>'message', ''),
      COALESCE((p_payload->>'is_anonymous')::boolean, false),
      p_payload->>'request_key',
      (p_payload->>'purchased_at')::timestamptz,
      NULLIF(p_payload->>'policy_risk', '')
    );
    UPDATE public.purchase_credit_operation SET status = 'CREDITED',
      settled_at = COALESCE(settled_at, now()), updated_at = now()
    WHERE operation_key = v_operation_key;
    RETURN QUERY SELECT 'CREDITED', v_store_credit.purchase_id,
      v_store_credit.cheer_id, v_recipient, v_store_credit.clover_amount,
      v_store_credit.available_at, v_store_credit.is_replay,
      NULL::text, v_goal.title, NULL::text;
    RETURN;
  ELSIF p_channel = 'GOOGLE_ALTERNATIVE' THEN
    SELECT * INTO v_alt_credit FROM public.credit_alternative_store_purchase(
      v_intent.id,
      (p_payload->>'verified_member_id')::uuid,
      (p_payload->>'account_binding')::uuid,
      p_payload->>'payment_key',
      p_payload->>'order_id',
      p_payload->>'product_id',
      p_payload->>'environment',
      COALESCE(p_payload->>'message', ''),
      COALESCE((p_payload->>'is_anonymous')::boolean, false),
      p_payload->>'request_key',
      (p_payload->>'purchased_at')::timestamptz,
      p_secret,
      p_payload->>'user_tax_region'
    );
    UPDATE public.purchase_credit_operation SET status = 'CREDITED',
      settled_at = COALESCE(settled_at, now()), updated_at = now()
    WHERE operation_key = v_operation_key;
    RETURN QUERY SELECT 'CREDITED', v_alt_credit.purchase_id,
      v_alt_credit.cheer_id, v_recipient, v_alt_credit.clover_amount,
      v_alt_credit.available_at, v_alt_credit.is_replay,
      v_alt_credit.report_status, v_goal.title, NULL::text;
    RETURN;
  ELSE
    SELECT * INTO v_web_credit FROM public.confirm_cheer_payment(
      p_reference,
      p_payload->>'payment_key',
      (p_payload->>'amount_krw')::integer,
      p_payload->>'method',
      NULLIF(p_payload->>'approved_at', '')::timestamptz,
      p_payload->>'receipt_url',
      COALESCE(p_payload->'raw_response', '{}'::jsonb)
    );
    UPDATE public.purchase_credit_operation SET status = 'CREDITED',
      settled_at = COALESCE(settled_at, now()), updated_at = now()
    WHERE operation_key = v_operation_key;
    RETURN QUERY SELECT 'CREDITED', v_payment.id,
      v_web_credit.cheer_id, v_web_credit.member_id,
      v_cheer.clover_amount, NULL::timestamptz,
      (v_payment.status = 'DONE'), NULL::text,
      v_web_credit.goal_title, v_web_credit.display_name;
    RETURN;
  END IF;
END;
$$;

-- Revoke every current and future-known public credit helper through one catalog rule.
DO $$
DECLARE
  v_function regprocedure;
BEGIN
  FOR v_function IN
    SELECT procedure.oid::regprocedure
    FROM pg_proc AS procedure
    JOIN pg_namespace AS namespace ON namespace.oid = procedure.pronamespace
    WHERE namespace.nspname = 'public'
      AND (
        procedure.proname LIKE 'credit%'
        OR procedure.proname IN (
          'begin_alternative_payment_confirmation',
          'settle_alternative_payment_confirmation',
          'record_alternative_payment_recovery'
        )
      )
      AND procedure.proname NOT IN ('credit_purchase', 'confirm_cheer_payment')
  LOOP
    EXECUTE format(
      'REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated, service_role',
      v_function
    );
  END LOOP;
END;
$$;

-- Migration-first compatibility: the currently deployed main toss-confirm
-- still calls this RPC directly. Revoke it only in a later migration after all
-- payment functions have been observed on credit_purchase in production.
GRANT EXECUTE ON FUNCTION public.confirm_cheer_payment(
  text,text,integer,text,timestamptz,text,jsonb
) TO service_role;

REVOKE ALL ON FUNCTION public.account_deletion_expire_stale_purchase_intents(uuid)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.account_deletion_reconcile_pending_payment(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.account_deletion_reconcile_pending_payment(uuid)
  TO service_role;
REVOKE ALL ON FUNCTION public.credit_purchase(text,text,text,jsonb,bytea)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.credit_purchase(text,text,text,jsonb,bytea)
  TO service_role;

COMMIT;

BEGIN;
SELECT plan(18);

SELECT is(
  (SELECT count(*)::integer
   FROM pg_proc AS procedure
   JOIN pg_namespace AS namespace ON namespace.oid = procedure.pronamespace
   WHERE namespace.nspname = 'public'
     AND procedure.proname LIKE 'credit%'
     AND procedure.proname <> 'credit_purchase'
     AND has_function_privilege('service_role', procedure.oid, 'EXECUTE')),
  0,
  'TC-APP-09-14 공통 적립 RPC 외 credit 계열 함수는 service_role 실행 권한이 없다'
);
SELECT ok(NOT has_function_privilege('service_role',
  'public.credit_alternative_store_purchase_v1(uuid,uuid,uuid,text,text,text,text,text,boolean,text,timestamptz,bytea,text)',
  'EXECUTE'), 'TC-APP-09-14 구버전 대체결제 적립 함수 우회 권한을 회수한다');
SELECT is(
  (SELECT count(*)::integer
   FROM pg_proc AS procedure
   JOIN pg_namespace AS namespace ON namespace.oid = procedure.pronamespace
   WHERE namespace.nspname = 'public'
     AND procedure.proname IN (
       'begin_alternative_payment_confirmation',
       'settle_alternative_payment_confirmation',
       'record_alternative_payment_recovery'
     )
     AND has_function_privilege('service_role', procedure.oid, 'EXECUTE')),
  0,
  'TC-APP-09-14 공통 RPC 내부 대체결제 확인·복구 함수는 service_role 직접 실행 권한이 없다'
);
SELECT ok(has_function_privilege('service_role',
  'public.confirm_cheer_payment(text,text,integer,text,timestamptz,text,jsonb)',
  'EXECUTE'),
  'TC-APP-09-14 migration-first 동안 운영 main toss-confirm 호환 권한을 보존한다');
SELECT ok(has_function_privilege('service_role',
  'public.credit_purchase(text,text,text,jsonb,bytea)', 'EXECUTE'),
  'TC-APP-09-14 service_role은 공통 적립 RPC만 실행한다');
SELECT ok(NOT has_function_privilege('anon',
  'public.credit_purchase(text,text,text,jsonb,bytea)', 'EXECUTE'),
  'TC-APP-09-14 anon은 공통 적립 RPC를 실행하지 못한다');
SELECT ok(NOT has_function_privilege('authenticated',
  'public.credit_purchase(text,text,text,jsonb,bytea)', 'EXECUTE'),
  'TC-APP-09-14 authenticated는 공통 적립 RPC를 실행하지 못한다');

INSERT INTO auth.users(id,email) VALUES
  ('00000000-0000-0000-0000-000000000231','round7-expired-supporter@test.local'),
  ('00000000-0000-0000-0000-000000000232','round7-expired-owner@test.local'),
  ('00000000-0000-0000-0000-000000000233','round7-credit-supporter@test.local'),
  ('00000000-0000-0000-0000-000000000234','round7-credit-owner@test.local');
INSERT INTO public.member(id,nickname) VALUES
  ('00000000-0000-0000-0000-000000000231','만료 결제자'),
  ('00000000-0000-0000-0000-000000000232','만료 목표 소유자'),
  ('00000000-0000-0000-0000-000000000233','멱등 결제자'),
  ('00000000-0000-0000-0000-000000000234','멱등 목표 소유자');
INSERT INTO public.goal(member_id,slug,title,due_date) VALUES
  ('00000000-0000-0000-0000-000000000232','round7-expired-goal','만료 intent 목표',current_date + 30),
  ('00000000-0000-0000-0000-000000000234','round7-credit-goal','멱등 상태 목표',current_date + 30);
UPDATE public.clover_balance SET clover_count=0 WHERE member_id IN (
  '00000000-0000-0000-0000-000000000231',
  '00000000-0000-0000-0000-000000000232',
  '00000000-0000-0000-0000-000000000233',
  '00000000-0000-0000-0000-000000000234'
);
-- Idempotency assertions count real earning ledger rows; sandbox has a separate no-cashout contract.
UPDATE public.app_channel_release_gate
SET sandbox_enabled=true, production_enabled=true, approval_reference='test-production-credit'
WHERE channel='APPLE';

INSERT INTO public.store_purchase_intent(
  id,supporter_member_id,goal_id,provider,product_id,clover_amount,
  account_binding,request_key,expires_at
) VALUES
  ('10000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000231',
    (SELECT id FROM public.goal WHERE slug='round7-expired-goal'),
    'APPLE','haenael.cheer.clover.1',1,'20000000-0000-0000-0000-000000000011',
    'round7-expired-0001',now()-interval '1 minute'),
  ('10000000-0000-0000-0000-000000000012','00000000-0000-0000-0000-000000000233',
    (SELECT id FROM public.goal WHERE slug='round7-credit-goal'),
    'APPLE','haenael.cheer.clover.1',1,'20000000-0000-0000-0000-000000000012',
    'round7-credit-00001',now()+interval '30 minutes'),
  ('10000000-0000-0000-0000-000000000013','00000000-0000-0000-0000-000000000233',
    (SELECT id FROM public.goal WHERE slug='round7-credit-goal'),
    'APPLE','haenael.cheer.clover.1',1,'20000000-0000-0000-0000-000000000013',
    'round7-recovery-0001',now()+interval '30 minutes');

SET LOCAL ROLE service_role;
SELECT set_config('request.jwt.claim.role','service_role',true);

SELECT is(public.request_account_deletion('00000000-0000-0000-0000-000000000232'),
  'REQUESTED', 'TC-APP-09-15 타인이 만든 만료 미결제 intent는 목표 소유자 탈퇴를 막지 않는다');
SELECT is((SELECT status FROM public.store_purchase_intent
  WHERE id='10000000-0000-0000-0000-000000000011'),
  'EXPIRED', 'TC-APP-09-15 삭제 검사 전에 만료 미시작 intent를 EXPIRED로 종결한다');

SELECT * FROM public.credit_purchase(
  'BEGIN','APPLE','10000000-0000-0000-0000-000000000012',
  jsonb_build_object(
    'verified_member_id','00000000-0000-0000-0000-000000000233',
    'account_binding','20000000-0000-0000-0000-000000000012',
    'request_key','round7-credit-00001'
  ),NULL
);
CREATE TEMP TABLE round7_first_credit AS
SELECT * FROM public.credit_purchase(
  'CREDIT','APPLE','10000000-0000-0000-0000-000000000012',
  jsonb_build_object(
    'verified_member_id','00000000-0000-0000-0000-000000000233',
    'account_binding','20000000-0000-0000-0000-000000000012',
    'request_key','round7-credit-00001',
    'provider_transaction_id','round7-apple-transaction-0001',
    'environment','PRODUCTION','product_id','haenael.cheer.clover.1',
    'currency','KRW','gross_amount_minor',1200,'clover_amount',1,
    'message','멱등 상태 시험','is_anonymous',false,'purchased_at',now()
  ),NULL
);
SELECT is((SELECT operation_status FROM round7_first_credit), 'CREDITED',
  'TC-APP-09-17 최초 적립이 CREDITED로 종결된다');

CREATE TEMP TABLE round7_replay_begin AS
SELECT * FROM public.credit_purchase(
  'BEGIN','APPLE','10000000-0000-0000-0000-000000000012',
  jsonb_build_object(
    'verified_member_id','00000000-0000-0000-0000-000000000233',
    'account_binding','20000000-0000-0000-0000-000000000012',
    'request_key','round7-credit-00001'
  ),NULL
);
SELECT is((SELECT operation_status FROM round7_replay_begin), 'CREDITED',
  'TC-APP-09-17 응답 유실 뒤 BEGIN 재전송은 CREDITED를 반환한다');
SELECT ok((SELECT purchase_id IS NOT NULL AND is_replay FROM round7_replay_begin),
  'TC-APP-09-17 CREDITED 재전송은 공급자 재조회 없이 기존 구매 결과를 반환한다');
SELECT is((SELECT operation_status FROM public.credit_purchase(
  'RECOVERY_REQUIRED','APPLE','10000000-0000-0000-0000-000000000012',
  jsonb_build_object(
    'verified_member_id','00000000-0000-0000-0000-000000000233',
    'account_binding','20000000-0000-0000-0000-000000000012',
    'request_key','round7-credit-00001'
  ),NULL
)), 'CREDITED', 'TC-APP-09-17 CREDITED는 복구 필요 상태로 역전되지 않는다');
SELECT is((SELECT status FROM public.purchase_credit_operation
  WHERE operation_key='APPLE:10000000-0000-0000-0000-000000000012'),
  'CREDITED', 'TC-APP-09-17 원장의 CREDITED 종결 상태를 보존한다');
SELECT is((SELECT count(*)::integer FROM public.clover_ledger
  WHERE ref_type='store_purchase' AND member_id='00000000-0000-0000-0000-000000000234'),
  1, 'TC-APP-09-17 멱등 재전송 뒤 적립 원장은 한 건이다');

SELECT * FROM public.credit_purchase(
  'BEGIN','APPLE','10000000-0000-0000-0000-000000000013',
  jsonb_build_object(
    'verified_member_id','00000000-0000-0000-0000-000000000233',
    'account_binding','20000000-0000-0000-0000-000000000013',
    'request_key','round7-recovery-0001'
  ),NULL
);
SELECT is((SELECT operation_status FROM public.credit_purchase(
  'RECOVERY_REQUIRED','APPLE','10000000-0000-0000-0000-000000000013',
  jsonb_build_object(
    'verified_member_id','00000000-0000-0000-0000-000000000233',
    'account_binding','20000000-0000-0000-0000-000000000013',
    'request_key','round7-recovery-0001'
  ),NULL
)), 'RECOVERY_REQUIRED', 'TC-APP-09-16 승인 뒤 적립 실패는 복구 필요 상태로 기록한다');
SELECT is((SELECT operation_status FROM public.credit_purchase(
  'CREDIT','APPLE','10000000-0000-0000-0000-000000000013',
  jsonb_build_object(
    'verified_member_id','00000000-0000-0000-0000-000000000233',
    'account_binding','20000000-0000-0000-0000-000000000013',
    'request_key','round7-recovery-0001',
    'provider_transaction_id','round7-apple-transaction-0002',
    'environment','PRODUCTION','product_id','haenael.cheer.clover.1',
    'currency','KRW','gross_amount_minor',1200,'clover_amount',1,
    'message','복구 시험','is_anonymous',false,'purchased_at',now()
  ),NULL
)), 'CREDITED', 'TC-APP-09-16 복구 필요 거래 재전송은 단일 적립으로 회복한다');
SELECT is((SELECT count(*)::integer FROM public.clover_ledger
  WHERE ref_type='store_purchase' AND member_id='00000000-0000-0000-0000-000000000234'),
  2, 'TC-APP-09-16 복구 완료 뒤 거래별 적립 원장은 한 건씩이다');

RESET ROLE;
SELECT * FROM finish();
ROLLBACK;

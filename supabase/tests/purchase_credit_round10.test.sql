BEGIN;
SELECT plan(16);

INSERT INTO auth.users(id,email) VALUES
  ('00000000-0000-0000-0000-000000000251','round10-supporter@test.local'),
  ('00000000-0000-0000-0000-000000000252','round10-owner@test.local'),
  ('00000000-0000-0000-0000-000000000253','round10-payer@test.local'),
  ('00000000-0000-0000-0000-000000000254','round10-owner-two@test.local'),
  ('00000000-0000-0000-0000-000000000255','round10-retry-owner@test.local');
INSERT INTO public.member(id,nickname) VALUES
  ('00000000-0000-0000-0000-000000000251','늦은 결제자'),
  ('00000000-0000-0000-0000-000000000252','늦은 목표 소유자'),
  ('00000000-0000-0000-0000-000000000253','실제 결제자'),
  ('00000000-0000-0000-0000-000000000254','두 번째 목표 소유자'),
  ('00000000-0000-0000-0000-000000000255','재시도 목표 소유자');
INSERT INTO public.goal(member_id,slug,title,due_date) VALUES
  ('00000000-0000-0000-0000-000000000252','round10-late-goal','늦은 거래 목표',current_date + 30),
  ('00000000-0000-0000-0000-000000000254','round10-payer-goal','결제자 보호 목표',current_date + 30),
  ('00000000-0000-0000-0000-000000000255','round10-retry-goal','재시도 거래 목표',current_date + 30);
UPDATE public.clover_balance SET clover_count=0 WHERE member_id IN (
  '00000000-0000-0000-0000-000000000251',
  '00000000-0000-0000-0000-000000000252',
  '00000000-0000-0000-0000-000000000253',
  '00000000-0000-0000-0000-000000000254',
  '00000000-0000-0000-0000-000000000255'
);
-- Retry cases assert a real earning ledger, so use production purchase semantics.
UPDATE public.app_channel_release_gate
SET sandbox_enabled=true, production_enabled=true, approval_reference='test-production-credit'
WHERE channel IN ('APPLE','GOOGLE_PLAY');

INSERT INTO public.store_purchase_intent(
  id,supporter_member_id,goal_id,provider,product_id,clover_amount,
  account_binding,request_key,expires_at
) VALUES
  ('10000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000251',
    (SELECT id FROM public.goal WHERE slug='round10-late-goal'),
    'APPLE','haenael.cheer.clover.1',1,'20000000-0000-0000-0000-000000000021',
    'round10-late-00001',now()-interval '25 hours'),
  ('10000000-0000-0000-0000-000000000022','00000000-0000-0000-0000-000000000253',
    (SELECT id FROM public.goal WHERE slug='round10-payer-goal'),
    'APPLE','haenael.cheer.clover.1',1,'20000000-0000-0000-0000-000000000022',
    'round10-payer-0001',now()-interval '25 hours'),
  ('10000000-0000-0000-0000-000000000023','00000000-0000-0000-0000-000000000251',
    (SELECT id FROM public.goal WHERE slug='round10-retry-goal'),
    'GOOGLE_PLAY','haenael.cheer.clover.1',1,'20000000-0000-0000-0000-000000000023',
    'round10-retry-0001',now()+interval '30 minutes');

SET LOCAL ROLE service_role;
SELECT set_config('request.jwt.claim.role','service_role',true);

SELECT * FROM public.credit_purchase(
  'BEGIN','APPLE','10000000-0000-0000-0000-000000000021',
  jsonb_build_object(
    'verified_member_id','00000000-0000-0000-0000-000000000251',
    'account_binding','20000000-0000-0000-0000-000000000021',
    'request_key','round10-late-00001'
  ),NULL
);
SELECT is(public.request_account_deletion('00000000-0000-0000-0000-000000000252'),
  'REQUESTED', 'TC-APP-09-18 공급자 미확인 작업은 만료+24시간 뒤 목표 주인 탈퇴를 막지 않는다');
SELECT is((SELECT status FROM public.purchase_credit_operation
  WHERE operation_key='APPLE:10000000-0000-0000-0000-000000000021'),
  'CANCELED', 'TC-APP-09-18 기한 지난 미확인 작업을 종결한다');
SELECT is(public.mark_account_deletion_external_revoked(
  '00000000-0000-0000-0000-000000000252'),
  'EXTERNAL_REVOKED', 'TC-APP-09-18 공급자 미확인 상태면 탈퇴 외부 해제 단계까지 진행한다');

SELECT is((SELECT operation_status FROM public.credit_purchase(
  'PROVIDER_VERIFIED','APPLE','10000000-0000-0000-0000-000000000021',
  jsonb_build_object(
    'verified_member_id','00000000-0000-0000-0000-000000000251',
    'account_binding','20000000-0000-0000-0000-000000000021',
    'request_key','round10-late-00001',
    'provider_transaction_id','round10-apple-transaction-0001'
  ),NULL
)), 'RECOVERY_REQUIRED', 'TC-APP-01-4 늦은 정상 거래의 공급자 확인 흔적을 복구 상태로 남긴다');
SELECT ok((SELECT provider_verified_at IS NOT NULL FROM public.purchase_credit_operation
  WHERE operation_key='APPLE:10000000-0000-0000-0000-000000000021'),
  'TC-APP-01-4 공급자 확인 시각은 적립 시도보다 먼저 지속된다');
SELECT is((SELECT status FROM public.account_deletion_job
  WHERE member_id='00000000-0000-0000-0000-000000000252'),
  'BLOCKED_PENDING_PAYMENT', 'TC-APP-09-18 늦은 실제 거래가 확인되면 탈퇴를 다시 결제 대기로 막는다');
SELECT is((SELECT operation_status FROM public.credit_purchase(
  'CREDIT','APPLE','10000000-0000-0000-0000-000000000021',
  jsonb_build_object(
    'verified_member_id','00000000-0000-0000-0000-000000000251',
    'account_binding','20000000-0000-0000-0000-000000000021',
    'request_key','round10-late-00001',
    'provider_transaction_id','round10-apple-transaction-0001',
    'environment','PRODUCTION','product_id','haenael.cheer.clover.1',
    'currency','KRW','gross_amount_minor',1200,'clover_amount',1,
    'message','늦은 거래 적립','is_anonymous',false,'purchased_at',now()
  ),NULL
)), 'CREDITED', 'TC-APP-01-4 만료 뒤 도착한 정상 거래를 적립으로 종결한다');
SELECT is((SELECT count(*)::integer FROM public.clover_ledger
  WHERE ref_type='store_purchase' AND member_id='00000000-0000-0000-0000-000000000252'),
  1, 'TC-APP-01-4 늦은 정상 거래 적립 원장은 한 건이다');

SELECT * FROM public.credit_purchase(
  'BEGIN','APPLE','10000000-0000-0000-0000-000000000022',
  jsonb_build_object(
    'verified_member_id','00000000-0000-0000-0000-000000000253',
    'account_binding','20000000-0000-0000-0000-000000000022',
    'request_key','round10-payer-0001'
  ),NULL
);
SELECT is(public.request_account_deletion('00000000-0000-0000-0000-000000000253'),
  'REQUESTED', 'TC-APP-09-18 결제자 본인의 미확인 작업도 만료+24시간 뒤 탈퇴를 막지 않는다');
SELECT is((SELECT status FROM public.purchase_credit_operation
  WHERE operation_key='APPLE:10000000-0000-0000-0000-000000000022'),
  'CANCELED', 'TC-APP-09-18 결제자 소유 미확인 작업도 같은 만료 규칙으로 종결한다');

SELECT is((SELECT operation_status FROM public.credit_purchase(
  'BEGIN','GOOGLE_PLAY','10000000-0000-0000-0000-000000000023',
  jsonb_build_object(
    'verified_member_id','00000000-0000-0000-0000-000000000251',
    'account_binding','20000000-0000-0000-0000-000000000023',
    'request_key','round10-retry-0001'
  ),NULL
)), 'VERIFYING', 'TC-APP-01-4 Google 503 뒤 작업은 VERIFYING으로 남는다');
SELECT is((SELECT operation_status FROM public.credit_purchase(
  'BEGIN','GOOGLE_PLAY','10000000-0000-0000-0000-000000000023',
  jsonb_build_object(
    'verified_member_id','00000000-0000-0000-0000-000000000251',
    'account_binding','20000000-0000-0000-0000-000000000023',
    'request_key','round10-retry-0001'
  ),NULL
)), 'VERIFYING', 'TC-APP-01-4 PENDING 뒤 재검증도 같은 작업을 이어받는다');
SELECT is((SELECT operation_status FROM public.credit_purchase(
  'PROVIDER_VERIFIED','GOOGLE_PLAY','10000000-0000-0000-0000-000000000023',
  jsonb_build_object(
    'verified_member_id','00000000-0000-0000-0000-000000000251',
    'account_binding','20000000-0000-0000-0000-000000000023',
    'request_key','round10-retry-0001',
    'provider_transaction_id','round10-google-token-0001'
  ),NULL
)), 'RECOVERY_REQUIRED', 'TC-APP-01-4 재시도 PURCHASED는 공급자 확인 흔적을 먼저 남긴다');
SELECT is((SELECT operation_status FROM public.credit_purchase(
  'CREDIT','GOOGLE_PLAY','10000000-0000-0000-0000-000000000023',
  jsonb_build_object(
    'verified_member_id','00000000-0000-0000-0000-000000000251',
    'account_binding','20000000-0000-0000-0000-000000000023',
    'request_key','round10-retry-0001',
    'provider_transaction_id','round10-google-token-0001',
    'environment','PRODUCTION','product_id','haenael.cheer.clover.1',
    'currency','KRW','gross_amount_minor',1200,'clover_amount',1,
    'message','재시도 적립','is_anonymous',false,'purchased_at',now()
  ),NULL
)), 'CREDITED', 'TC-APP-01-4 503·PENDING 뒤 PURCHASED 재시도는 적립으로 종결한다');
SELECT is((SELECT operation_status FROM public.credit_purchase(
  'CREDIT','GOOGLE_PLAY','10000000-0000-0000-0000-000000000023',
  jsonb_build_object(
    'verified_member_id','00000000-0000-0000-0000-000000000251',
    'account_binding','20000000-0000-0000-0000-000000000023',
    'request_key','round10-retry-0001',
    'provider_transaction_id','round10-google-token-0001',
    'environment','PRODUCTION','product_id','haenael.cheer.clover.1',
    'currency','KRW','gross_amount_minor',1200,'clover_amount',1,
    'message','재시도 적립','is_anonymous',false,'purchased_at',now()
  ),NULL
)), 'CREDITED', 'TC-APP-01-4 동시 새로고침의 후속 적립은 CREDITED를 재사용한다');
SELECT is((SELECT count(*)::integer
  FROM public.clover_ledger AS ledger
  JOIN public.store_purchase AS purchase ON purchase.id=ledger.ref_id
  WHERE ledger.ref_type='store_purchase'
    AND purchase.provider='GOOGLE_PLAY'
    AND purchase.provider_transaction_id='round10-google-token-0001'),
  1, 'TC-APP-01-4 503·PENDING·동시 새로고침 뒤 적립 원장은 한 건이다');

RESET ROLE;
SELECT * FROM finish();
ROLLBACK;

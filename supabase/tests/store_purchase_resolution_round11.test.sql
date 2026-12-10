BEGIN;
SELECT plan(18);

SELECT has_table('public', 'store_refund_case',
  'TC-APP-01-5 공급자 결제 증명을 적립 또는 환불 기록으로 종결한다');
SELECT ok(
  has_function_privilege('service_role',
    'public.resolve_verified_store_purchase(text,text,jsonb)', 'EXECUTE')
  AND NOT has_function_privilege('anon',
    'public.resolve_verified_store_purchase(text,text,jsonb)', 'EXECUTE')
  AND NOT has_function_privilege('authenticated',
    'public.resolve_verified_store_purchase(text,text,jsonb)', 'EXECUTE'),
  'TC-APP-01-5 결제 종결 RPC는 service_role만 실행한다');

INSERT INTO auth.users(id,email) VALUES
  ('11000000-0000-0000-0000-000000000001','r11-active-supporter@test.local'),
  ('11000000-0000-0000-0000-000000000002','r11-active-owner@test.local'),
  ('11000000-0000-0000-0000-000000000003','r11-closed-supporter@test.local'),
  ('11000000-0000-0000-0000-000000000004','r11-closed-owner@test.local'),
  ('11000000-0000-0000-0000-000000000005','r11-delete-supporter@test.local'),
  ('11000000-0000-0000-0000-000000000006','r11-delete-owner@test.local'),
  ('11000000-0000-0000-0000-000000000007','r11-welcome-owner@test.local'),
  ('11000000-0000-0000-0000-000000000008','r11-expired-supporter@test.local'),
  ('11000000-0000-0000-0000-000000000009','r11-expired-owner@test.local');
INSERT INTO public.member(id,nickname) VALUES
  ('11000000-0000-0000-0000-000000000001','취소 의도 결제자'),
  ('11000000-0000-0000-0000-000000000002','정상 목표 소유자'),
  ('11000000-0000-0000-0000-000000000003','마감 결제자'),
  ('11000000-0000-0000-0000-000000000004','마감 목표 소유자'),
  ('11000000-0000-0000-0000-000000000005','삭제 후 결제자'),
  ('11000000-0000-0000-0000-000000000006','삭제 목표 소유자'),
  ('11000000-0000-0000-0000-000000000007','웰컴 잔액 소유자'),
  ('11000000-0000-0000-0000-000000000008','만료 결제자'),
  ('11000000-0000-0000-0000-000000000009','만료 목표 소유자');

INSERT INTO public.goal(member_id,slug,title,due_date,status) VALUES
  ('11000000-0000-0000-0000-000000000002','r11-active','정상 목표',current_date+30,'ACTIVE'),
  ('11000000-0000-0000-0000-000000000004','r11-closed','마감 목표',current_date-1,'CLOSED'),
  ('11000000-0000-0000-0000-000000000006','r11-deleted','삭제 목표',current_date+30,'DELETED'),
  ('11000000-0000-0000-0000-000000000007','r11-welcome','웰컴 목표',current_date+30,'ACTIVE'),
  ('11000000-0000-0000-0000-000000000009','r11-expired','만료 목표',current_date+30,'ACTIVE');

UPDATE public.clover_balance SET clover_count=0 WHERE member_id IN (
  '11000000-0000-0000-0000-000000000002',
  '11000000-0000-0000-0000-000000000004',
  '11000000-0000-0000-0000-000000000006',
  '11000000-0000-0000-0000-000000000009'
);
-- Round 11 invariants include real credit and refund recovery; reviewer sandbox isolation is round 13.
UPDATE public.app_channel_release_gate
SET sandbox_enabled=true, production_enabled=true, approval_reference='test-production-credit'
WHERE channel IN ('APPLE','GOOGLE_PLAY','TOSS_IAP');

INSERT INTO public.store_purchase_intent(
  id,supporter_member_id,goal_id,provider,product_id,clover_amount,
  account_binding,request_key,status,expires_at
) VALUES
  ('11100000-0000-0000-0000-000000000001','11000000-0000-0000-0000-000000000001',
    (SELECT id FROM public.goal WHERE slug='r11-active'),'APPLE','haenael.cheer.clover.1',1,
    '11200000-0000-0000-0000-000000000001','r11-active-0001','CANCELED',now()-interval '1 hour'),
  ('11100000-0000-0000-0000-000000000002','11000000-0000-0000-0000-000000000003',
    (SELECT id FROM public.goal WHERE slug='r11-closed'),'GOOGLE_PLAY','haenael.cheer.clover.1',1,
    '11200000-0000-0000-0000-000000000002','r11-closed-0001','EXPIRED',now()-interval '1 hour'),
  ('11100000-0000-0000-0000-000000000003','11000000-0000-0000-0000-000000000005',
    (SELECT id FROM public.goal WHERE slug='r11-deleted'),'TOSS_IAP','haenael.cheer.clover.1',1,
    '11200000-0000-0000-0000-000000000003','r11-delete-0001','CANCELED',now()-interval '1 hour'),
  ('11100000-0000-0000-0000-000000000004','11000000-0000-0000-0000-000000000008',
    (SELECT id FROM public.goal WHERE slug='r11-expired'),'APPLE','haenael.cheer.clover.1',1,
    '11200000-0000-0000-0000-000000000004','r11-expired-001','CREATED',now()-interval '25 hours'),
  ('11100000-0000-0000-0000-000000000005','11000000-0000-0000-0000-000000000001',
    (SELECT id FROM public.goal WHERE slug='r11-active'),'TOSS_IAP','haenael.cheer.clover.1',1,
    '11200000-0000-0000-0000-000000000005','r11-refunded-001','CREATED',now()+interval '30 minutes');

INSERT INTO public.account_deletion_job(member_id,status,data_deleted_at)
VALUES ('11000000-0000-0000-0000-000000000006','DATA_DELETED',now());

SET LOCAL ROLE service_role;
SELECT set_config('request.jwt.claim.role','service_role',true);

CREATE TEMP TABLE r11_active AS SELECT * FROM public.resolve_verified_store_purchase(
  'APPLE','11100000-0000-0000-0000-000000000001',jsonb_build_object(
    'verified_member_id','11000000-0000-0000-0000-000000000001',
    'account_binding','11200000-0000-0000-0000-000000000001',
    'request_key','r11-active-0001','provider_transaction_id','r11-apple-paid-0001',
    'environment','PRODUCTION','product_id','haenael.cheer.clover.1','currency','KRW',
    'gross_amount_minor',1200,'clover_amount',1,'message','늦은 정상 결제',
    'is_anonymous',false,'purchased_at',now()
  ));
SELECT is((SELECT operation_status FROM r11_active),'CREDITED',
  'TC-APP-01-5 CANCELED 의도도 정상 결제 증명이 오면 적립한다');
SELECT is((SELECT status FROM public.store_purchase_intent
  WHERE id='11100000-0000-0000-0000-000000000001'),'CONSUMED',
  'TC-APP-01-5 취소된 의도를 결제 완료 상태로 되살린다');
SELECT is((SELECT count(*)::integer FROM public.clover_ledger
  WHERE member_id='11000000-0000-0000-0000-000000000002'
    AND ref_type='store_purchase'),1,
  'TC-APP-01-5 늦은 정상 거래의 적립 원장은 한 건이다');

CREATE TEMP TABLE r11_closed AS SELECT * FROM public.resolve_verified_store_purchase(
  'GOOGLE_PLAY','11100000-0000-0000-0000-000000000002',jsonb_build_object(
    'verified_member_id','11000000-0000-0000-0000-000000000003',
    'account_binding','11200000-0000-0000-0000-000000000002',
    'request_key','r11-closed-0001','provider_transaction_id','r11-google-paid-0001',
    'environment','PRODUCTION','product_id','haenael.cheer.clover.1','currency','KRW',
    'gross_amount_minor',1200,'clover_amount',1,'purchased_at',now()
  ));
SELECT is((SELECT operation_status FROM r11_closed),'REFUND_PENDING',
  'TC-APP-01-5 마감 목표의 정상 결제는 환불 처리 기록으로 종결한다');
SELECT is((SELECT reason FROM public.store_refund_case
  WHERE purchase_id=(SELECT purchase_id FROM r11_closed)),'GOAL_UNAVAILABLE',
  'TC-APP-01-5 마감 사유와 Google 수동 환불 처리 대기를 기록한다');

SELECT * FROM public.resolve_verified_store_purchase(
  'GOOGLE_PLAY','11100000-0000-0000-0000-000000000002',jsonb_build_object(
    'verified_member_id','11000000-0000-0000-0000-000000000003',
    'account_binding','11200000-0000-0000-0000-000000000002',
    'request_key','r11-closed-0001','provider_transaction_id','r11-google-paid-0001',
    'environment','PRODUCTION','product_id','haenael.cheer.clover.1','currency','KRW',
    'gross_amount_minor',1200,'clover_amount',1,'purchased_at',now()
  ));
SELECT is((SELECT count(*)::integer FROM public.store_refund_case
  WHERE purchase_id=(SELECT purchase_id FROM r11_closed)),1,
  'TC-APP-01-5 동시 새로고침에 해당하는 재전송도 환불 기록 한 건이다');

CREATE TEMP TABLE r11_deleted AS SELECT * FROM public.resolve_verified_store_purchase(
  'TOSS_IAP','11100000-0000-0000-0000-000000000003',jsonb_build_object(
    'verified_member_id','11000000-0000-0000-0000-000000000005',
    'account_binding','11200000-0000-0000-0000-000000000003',
    'request_key','r11-delete-0001','provider_transaction_id','r11-toss-paid-000001',
    'environment','PRODUCTION','product_id','haenael.cheer.clover.1','currency','KRW',
    'gross_amount_minor',1200,'clover_amount',1,'purchased_at',now()
  ));
SELECT is((SELECT operation_status FROM r11_deleted),'REFUND_PENDING',
  'TC-APP-09-4 개인정보 삭제 완료 뒤 정상 거래도 유실하지 않는다');
SELECT is((SELECT reason FROM public.store_refund_case
  WHERE purchase_id=(SELECT purchase_id FROM r11_deleted)),'ACCOUNT_DELETION',
  'TC-APP-09-4 탈퇴 뒤 Toss 수동 환불 처리 대기를 기록한다');

CREATE TEMP TABLE r11_refunded AS SELECT * FROM public.resolve_verified_store_purchase(
  'TOSS_IAP','11100000-0000-0000-0000-000000000005',jsonb_build_object(
    'verified_member_id','11000000-0000-0000-0000-000000000001',
    'account_binding','11200000-0000-0000-0000-000000000005',
    'request_key','r11-refunded-001','provider_transaction_id','r11-toss-refunded-001',
    'environment','PRODUCTION','product_id','haenael.cheer.clover.1','currency','KRW',
    'gross_amount_minor',1200,'clover_amount',1,'purchased_at',now(),
    'provider_refunded',true
  ));
SELECT is((SELECT operation_status FROM r11_refunded),'REFUNDED',
  'TC-APP-01-5 공급자가 이미 환불한 정상 거래는 환불 완료로 종결한다');
SELECT is((SELECT status FROM public.store_refund_case
  WHERE purchase_id=(SELECT purchase_id FROM r11_refunded)),'COMPLETED',
  'TC-APP-01-5 공급자 환불 증명을 완료 기록으로 보존한다');

SELECT * FROM public.credit_purchase(
  'BEGIN','APPLE','11100000-0000-0000-0000-000000000004',jsonb_build_object(
    'verified_member_id','11000000-0000-0000-0000-000000000008',
    'account_binding','11200000-0000-0000-0000-000000000004',
    'request_key','r11-expired-001'
  ),NULL);
SELECT is(public.request_account_deletion('11000000-0000-0000-0000-000000000008'),
  'REQUESTED','TC-APP-09-15 결제자 본인의 미확인 작업도 24시간 뒤 탈퇴를 막지 않는다');
SELECT is((SELECT status FROM public.purchase_credit_operation
  WHERE operation_key='APPLE:11100000-0000-0000-0000-000000000004'),'CANCELED',
  'TC-APP-09-15 만료된 본인 미확인 작업을 재검증 가능한 CANCELED로 닫는다');

INSERT INTO public.clover_ledger(
  member_id,entry_type,clover_delta,ref_type,ref_id,balance_after
) VALUES (
  '11000000-0000-0000-0000-000000000007','EARN',2,'test',NULL,5
);
SELECT is(public.account_deletion_reclaim_welcome_clover(
  '11000000-0000-0000-0000-000000000007'),3,
  'TC-APP-09-2 탈퇴 전에 환전 불가 웰컴 몫만 회수한다');
SELECT is((SELECT clover_count FROM public.clover_balance
  WHERE member_id='11000000-0000-0000-0000-000000000007'),2,
  'TC-APP-09-2 실제 번 잔액은 보존한다');
SELECT throws_ok(
  $$SELECT public.request_account_deletion('11000000-0000-0000-0000-000000000007')$$,
  '55000','account_balance_remaining',
  'TC-APP-09-2 실제 번 잔액이 남으면 Q7 정책대로 탈퇴를 막는다');

SELECT is((SELECT count(*)::integer FROM public.store_purchase
  WHERE provider_transaction_id LIKE 'r11-%'
    AND status NOT IN ('CREDITED','REFUND_PENDING','REFUNDED')),0,
  'TC-APP-01-5 공급자 정상 결제는 모두 적립 또는 환불 기록으로 끝난다');

RESET ROLE;
SELECT * FROM finish();
ROLLBACK;

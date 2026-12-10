BEGIN;
SELECT plan(18);

INSERT INTO auth.users(id,email) VALUES
  ('12000000-0000-0000-0000-000000000001','r12-expired-supporter@test.local'),
  ('12000000-0000-0000-0000-000000000002','r12-expired-owner@test.local'),
  ('12000000-0000-0000-0000-000000000003','r12-blocked-supporter@test.local'),
  ('12000000-0000-0000-0000-000000000004','r12-blocked-owner@test.local'),
  ('12000000-0000-0000-0000-000000000005','r12-refund-supporter@test.local'),
  ('12000000-0000-0000-0000-000000000006','r12-refund-owner@test.local'),
  ('12000000-0000-0000-0000-000000000007','r12-start-supporter@test.local'),
  ('12000000-0000-0000-0000-000000000008','r12-start-owner@test.local');
INSERT INTO public.member(id,nickname) VALUES
  ('12000000-0000-0000-0000-000000000001','기한 지난 목표 결제자'),
  ('12000000-0000-0000-0000-000000000002','기한 지난 목표 주인'),
  ('12000000-0000-0000-0000-000000000003','탈퇴 보류 결제자'),
  ('12000000-0000-0000-0000-000000000004','탈퇴 보류 목표 주인'),
  ('12000000-0000-0000-0000-000000000005','환불 결제자'),
  ('12000000-0000-0000-0000-000000000006','환불 목표 주인'),
  ('12000000-0000-0000-0000-000000000007','구매 시작 결제자'),
  ('12000000-0000-0000-0000-000000000008','구매 시작 목표 주인');

INSERT INTO public.goal(member_id,slug,title,due_date,status) VALUES
  ('12000000-0000-0000-0000-000000000002','r12-expired-active','기한 지난 활성 목표',current_date-3,'ACTIVE'),
  ('12000000-0000-0000-0000-000000000004','r12-blocked-active','탈퇴 보류 활성 목표',current_date+3,'ACTIVE'),
  ('12000000-0000-0000-0000-000000000006','r12-refund-active','환불 대기 목표',current_date+3,'ACTIVE'),
  ('12000000-0000-0000-0000-000000000008','r12-start-active','구매 시작 활성 목표',current_date-3,'ACTIVE'),
  ('12000000-0000-0000-0000-000000000008','r12-start-closed','구매 시작 마감 목표',current_date+3,'CLOSED');

-- Round 12 verifies real credit and a production-channel shutdown refund path.
UPDATE public.app_channel_release_gate
SET sandbox_enabled=true, production_enabled=true, approval_reference='test-production-credit'
WHERE channel IN ('APPLE','GOOGLE_PLAY');
INSERT INTO public.account_deletion_job(member_id,status,blocked_reason)
VALUES ('12000000-0000-0000-0000-000000000004','BLOCKED_PENDING_PAYMENT','account_settlement_pending');
UPDATE public.clover_balance SET clover_count=3
WHERE member_id='12000000-0000-0000-0000-000000000006';

INSERT INTO public.store_purchase_intent(
  id,supporter_member_id,goal_id,provider,product_id,clover_amount,
  account_binding,request_key,status,expires_at
) VALUES
  ('12100000-0000-0000-0000-000000000001','12000000-0000-0000-0000-000000000001',
    (SELECT id FROM public.goal WHERE slug='r12-expired-active'),'APPLE','haenael.cheer.clover.1',1,
    '12200000-0000-0000-0000-000000000001','r12-expired-0001','EXPIRED',now()-interval '1 hour'),
  ('12100000-0000-0000-0000-000000000002','12000000-0000-0000-0000-000000000003',
    (SELECT id FROM public.goal WHERE slug='r12-blocked-active'),'APPLE','haenael.cheer.clover.1',1,
    '12200000-0000-0000-0000-000000000002','r12-blocked-0001','CANCELED',now()-interval '1 hour'),
  ('12100000-0000-0000-0000-000000000003','12000000-0000-0000-0000-000000000005',
    (SELECT id FROM public.goal WHERE slug='r12-refund-active'),'GOOGLE_PLAY','haenael.cheer.clover.1',1,
    '12200000-0000-0000-0000-000000000003','r12-refund-00001','CREATED',now()+interval '30 minutes');
CREATE TEMP TABLE r12_goal_ids AS
SELECT slug,id FROM public.goal WHERE slug LIKE 'r12-%';
GRANT SELECT ON r12_goal_ids TO authenticated;

SET LOCAL ROLE service_role;
SELECT set_config('request.jwt.claim.role','service_role',true);

CREATE TEMP TABLE r12_expired AS SELECT * FROM public.resolve_verified_store_purchase(
  'APPLE','12100000-0000-0000-0000-000000000001',jsonb_build_object(
    'verified_member_id','12000000-0000-0000-0000-000000000001',
    'account_binding','12200000-0000-0000-0000-000000000001',
    'request_key','r12-expired-0001','provider_transaction_id','r12-apple-paid-0001',
    'environment','PRODUCTION','product_id','haenael.cheer.clover.1','currency','KRW',
    'gross_amount_minor',1200,'clover_amount',1,'purchased_at',now()
  ));
SELECT is((SELECT operation_status FROM r12_expired),'CREDITED',
  'TC-APP-01-6 기한이 지났어도 ACTIVE 목표의 정상 결제는 적립한다');
SELECT is((SELECT count(*)::integer FROM public.clover_ledger
  WHERE member_id='12000000-0000-0000-0000-000000000002'
    AND ref_type='store_purchase'),1,
  'TC-APP-01-6 기한 지난 ACTIVE 목표 적립 원장은 한 건이다');

CREATE TEMP TABLE r12_blocked AS SELECT * FROM public.resolve_verified_store_purchase(
  'APPLE','12100000-0000-0000-0000-000000000002',jsonb_build_object(
    'verified_member_id','12000000-0000-0000-0000-000000000003',
    'account_binding','12200000-0000-0000-0000-000000000002',
    'request_key','r12-blocked-0001','provider_transaction_id','r12-apple-paid-0002',
    'environment','PRODUCTION','product_id','haenael.cheer.clover.1','currency','KRW',
    'gross_amount_minor',1200,'clover_amount',1,'purchased_at',now()
  ));
SELECT is((SELECT operation_status FROM r12_blocked),'CREDITED',
  'TC-APP-09-19 탈퇴가 결제로 보류됐고 데이터가 남은 회원의 정상 결제는 적립한다');
SELECT is((SELECT count(*)::integer FROM public.clover_ledger
  WHERE member_id='12000000-0000-0000-0000-000000000004'
    AND ref_type='store_purchase'),1,
  'TC-APP-09-19 탈퇴 보류 회원의 적립 원장은 한 건이다');

RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.role','authenticated',true);
SELECT set_config('request.jwt.claim.sub','12000000-0000-0000-0000-000000000007',true);
SELECT isnt((SELECT intent_id FROM public.create_store_purchase_intent(
  (SELECT id FROM r12_goal_ids WHERE slug='r12-start-active'),
  'APPLE','haenael.cheer.clover.1',1,'r12-start-allow01')),NULL,
  'TC-APP-01-6 웹 Toss와 같이 기한 지난 ACTIVE 목표도 구매 시작을 허용한다');
SELECT throws_ok(
  format('SELECT * FROM public.create_store_purchase_intent(%s,%L,%L,%s,%L)',
    (SELECT id FROM r12_goal_ids WHERE slug='r12-start-closed'),
    'APPLE','haenael.cheer.clover.1',1,'r12-start-closed1'),
  'P0002','goal_not_found',
  'TC-APP-01-6 마감 목표는 공급자 결제 전에 구매 시작을 거절한다');

RESET ROLE;
INSERT INTO public.account_deletion_job(member_id,status,external_revoked_at)
VALUES ('12000000-0000-0000-0000-000000000008','EXTERNAL_REVOKED',now());
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.role','authenticated',true);
SELECT set_config('request.jwt.claim.sub','12000000-0000-0000-0000-000000000007',true);
SELECT throws_ok(
  format('SELECT * FROM public.create_store_purchase_intent(%s,%L,%L,%s,%L)',
    (SELECT id FROM r12_goal_ids WHERE slug='r12-start-active'),
    'APPLE','haenael.cheer.clover.1',1,'r12-start-deleted1'),
  '55000','account_deletion_in_progress',
  'TC-APP-09-19 되돌릴 수 없는 탈퇴 단계는 공급자 결제 전에 구매 시작을 거절한다');

RESET ROLE;
SET LOCAL ROLE service_role;
SELECT set_config('request.jwt.claim.role','service_role',true);
UPDATE public.app_channel_release_gate SET production_enabled=false
WHERE channel='GOOGLE_PLAY';
CREATE TEMP TABLE r12_refund AS SELECT * FROM public.resolve_verified_store_purchase(
  'GOOGLE_PLAY','12100000-0000-0000-0000-000000000003',jsonb_build_object(
    'verified_member_id','12000000-0000-0000-0000-000000000005',
    'account_binding','12200000-0000-0000-0000-000000000003',
    'request_key','r12-refund-00001','provider_transaction_id','r12-google-paid-001',
    'environment','PRODUCTION','product_id','haenael.cheer.clover.1','currency','KRW',
    'gross_amount_minor',1200,'clover_amount',1,'purchased_at',now()
  ));
SELECT is((SELECT operation_status FROM r12_refund),'REFUND_PENDING',
  'TC-APP-03-7 채널을 켰다가 꺼도 결제 증명은 환불 처리 대기로 기록한다');
SELECT is((SELECT report_status FROM r12_refund),'GOOGLE_MANUAL',
  'TC-APP-03-7 Google도 사람 승인 방식으로 기록한다');
SELECT is((SELECT status FROM public.store_refund_case
  WHERE purchase_id=(SELECT purchase_id FROM r12_refund)),'PENDING',
  'TC-APP-03-7 사람 승인 전 환불 처리는 PENDING이다');
SELECT is((SELECT attempt_count FROM public.store_refund_case
  WHERE purchase_id=(SELECT purchase_id FROM r12_refund)),0,
  'TC-APP-03-7 사람 승인 전 자동 환불 시도 횟수는 0이다');
SELECT is((SELECT count(*)::integer FROM public.store_purchase_event
  WHERE purchase_id=(SELECT purchase_id FROM r12_refund)),0,
  'TC-APP-03-7 사람 승인 전 공급자 환불 이벤트는 없다');
SELECT throws_ok(
  $$UPDATE public.purchase_credit_operation SET status='RECOVERY_REQUIRED'
    WHERE operation_key='GOOGLE_PLAY:12100000-0000-0000-0000-000000000003'$$,
  '55000','payment_confirmation_terminal',
  'TC-APP-01-6 환불 대기 종결은 통신 오류 복구 상태로 되돌릴 수 없다');

CREATE TEMP TABLE r12_reversed AS SELECT * FROM public.reverse_store_purchase(
  'GOOGLE_PLAY','r12-google-paid-001','r12-google-refund-001',repeat('a',64),
  'r12-google-refund-tx-001',1200,1,'KRW','FULL',now());
SELECT is((SELECT status FROM r12_reversed),'REFUNDED',
  'TC-APP-03-7 공급자 환불 증명 뒤 미적립 거래는 환불 완료가 된다');
SELECT is((SELECT clover_count FROM public.clover_balance
  WHERE member_id='12000000-0000-0000-0000-000000000006'),3,
  'TC-APP-03-7 미적립 거래 환불은 목표 주인의 기존 클로버를 차감하지 않는다');
SELECT is((SELECT count(*)::integer FROM public.clover_ledger
  WHERE member_id='12000000-0000-0000-0000-000000000006'
    AND entry_type='REFUND_REVERSAL'),0,
  'TC-APP-03-7 미적립 거래 환불은 환불 회수 원장을 만들지 않는다');
SELECT is((SELECT status FROM public.store_refund_case
  WHERE purchase_id=(SELECT purchase_id FROM r12_refund)),'COMPLETED',
  'TC-APP-03-7 공급자 환불 증명은 환불 처리 대기 기록을 완료한다');
SELECT is((SELECT status FROM public.purchase_credit_operation
  WHERE operation_key='GOOGLE_PLAY:12100000-0000-0000-0000-000000000003'),'REFUNDED',
  'TC-APP-03-7 공급자 환불 증명은 검증 작업도 환불 완료로 맞춘다');

RESET ROLE;
SELECT * FROM finish();
ROLLBACK;

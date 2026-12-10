BEGIN;
SELECT plan(16);

INSERT INTO auth.users(id,email) VALUES
  ('00000000-0000-0000-0000-000000000241','round8-supporter@test.local'),
  ('00000000-0000-0000-0000-000000000242','round8-owner@test.local'),
  ('00000000-0000-0000-0000-000000000243','round8-expired-supporter@test.local'),
  ('00000000-0000-0000-0000-000000000244','round8-expired-owner@test.local'),
  ('00000000-0000-0000-0000-000000000245','round8-web-owner@test.local'),
  ('00000000-0000-0000-0000-000000000246','round8-stale-owner@test.local'),
  ('00000000-0000-0000-0000-000000000247','round9-fresh-owner@test.local');
INSERT INTO public.member(id,nickname) VALUES
  ('00000000-0000-0000-0000-000000000241','8회차 결제자'),
  ('00000000-0000-0000-0000-000000000242','8회차 목표 주인'),
  ('00000000-0000-0000-0000-000000000243','만료 결제자'),
  ('00000000-0000-0000-0000-000000000244','만료 목표 주인'),
  ('00000000-0000-0000-0000-000000000245','웹훅 목표 주인'),
  ('00000000-0000-0000-0000-000000000246','미종결 목표 주인'),
  ('00000000-0000-0000-0000-000000000247','새 주문 목표 주인');
UPDATE public.clover_balance SET clover_count=0 WHERE member_id IN (
  '00000000-0000-0000-0000-000000000241',
  '00000000-0000-0000-0000-000000000242',
  '00000000-0000-0000-0000-000000000243',
  '00000000-0000-0000-0000-000000000244',
  '00000000-0000-0000-0000-000000000245',
  '00000000-0000-0000-0000-000000000246',
  '00000000-0000-0000-0000-000000000247'
);
INSERT INTO public.goal(member_id,slug,title,due_date) VALUES
  ('00000000-0000-0000-0000-000000000242','round8-resume-goal','재개 목표',current_date+30)
RETURNING id AS resume_goal_id \gset
INSERT INTO public.goal(member_id,slug,title,due_date) VALUES
  ('00000000-0000-0000-0000-000000000244','round8-expired-goal','만료 목표',current_date+30)
RETURNING id AS expired_goal_id \gset
INSERT INTO public.goal(member_id,slug,title,due_date) VALUES
  ('00000000-0000-0000-0000-000000000245','round8-webhook-goal','웹훅 목표',current_date+30)
RETURNING id AS webhook_goal_id \gset
INSERT INTO public.goal(member_id,slug,title,due_date) VALUES
  ('00000000-0000-0000-0000-000000000246','round8-stale-goal','미종결 목표',current_date+30)
RETURNING id AS stale_goal_id \gset
INSERT INTO public.goal(member_id,slug,title,due_date) VALUES
  ('00000000-0000-0000-0000-000000000247','round9-fresh-goal','새 주문 목표',current_date+30)
RETURNING id AS fresh_goal_id \gset
UPDATE public.clover_balance SET clover_count=0 WHERE member_id IN (
  '00000000-0000-0000-0000-000000000242',
  '00000000-0000-0000-0000-000000000244',
  '00000000-0000-0000-0000-000000000245',
  '00000000-0000-0000-0000-000000000246',
  '00000000-0000-0000-0000-000000000247'
);
-- These settlement cases exercise production credit and deletion blocking.
UPDATE public.app_channel_release_gate
SET sandbox_enabled=true, production_enabled=true, approval_reference='test-production-credit';

INSERT INTO public.store_purchase_intent(
  id,supporter_member_id,goal_id,provider,product_id,clover_amount,
  account_binding,request_key,expires_at
) VALUES
  ('10000000-0000-0000-0000-000000000041','00000000-0000-0000-0000-000000000241',:resume_goal_id,'APPLE','haenael.cheer.clover.1',1,'20000000-0000-0000-0000-000000000041','round8-resume-apple-01',now()+interval '30 minutes'),
  ('10000000-0000-0000-0000-000000000042','00000000-0000-0000-0000-000000000243',:expired_goal_id,'APPLE','haenael.cheer.clover.1',1,'20000000-0000-0000-0000-000000000042','round8-expired-apple1',now()-interval '1 minute');

SET LOCAL ROLE service_role;
SELECT set_config('request.jwt.claim.role','service_role',true);

SELECT is((SELECT operation_status FROM public.credit_purchase(
  'BEGIN','APPLE','10000000-0000-0000-0000-000000000041',
  jsonb_build_object('verified_member_id','00000000-0000-0000-0000-000000000241','account_binding','20000000-0000-0000-0000-000000000041','request_key','round8-resume-apple-01')
)), 'VERIFYING', 'TC-APP-R8-M1 기존 결제 검증 작업을 시작한다');
SELECT is((SELECT operation_status FROM public.credit_purchase(
  'RECOVERY_REQUIRED','APPLE','10000000-0000-0000-0000-000000000041',
  jsonb_build_object('verified_member_id','00000000-0000-0000-0000-000000000241','account_binding','20000000-0000-0000-0000-000000000041','request_key','round8-resume-apple-01')
)), 'RECOVERY_REQUIRED', 'TC-APP-R8-M1 응답 유실 작업을 복구 대기로 남긴다');
SELECT is(public.request_account_deletion('00000000-0000-0000-0000-000000000241'),
  'BLOCKED_PENDING_PAYMENT', 'TC-APP-R8-M1 결제자 탈퇴는 진행 중 결제가 끝날 때까지 보류한다');
SELECT is(public.request_account_deletion('00000000-0000-0000-0000-000000000242'),
  'BLOCKED_PENDING_PAYMENT', 'TC-APP-R8-M1 목표 주인 탈퇴도 진행 중 결제가 끝날 때까지 보류한다');
SELECT is((SELECT operation_status FROM public.credit_purchase(
  'BEGIN','APPLE','10000000-0000-0000-0000-000000000041',
  jsonb_build_object('verified_member_id','00000000-0000-0000-0000-000000000241','account_binding','20000000-0000-0000-0000-000000000041','request_key','round8-resume-apple-01')
)), 'RECOVERY_REQUIRED', 'TC-APP-R8-M1 탈퇴 보류 중에도 기존 검증 작업은 재개한다');
SELECT is((SELECT operation_status FROM public.credit_purchase(
  'CREDIT','APPLE','10000000-0000-0000-0000-000000000041',
  jsonb_build_object('verified_member_id','00000000-0000-0000-0000-000000000241','account_binding','20000000-0000-0000-0000-000000000041','request_key','round8-resume-apple-01','provider_transaction_id','round8-m1-tx','environment','PRODUCTION','product_id','haenael.cheer.clover.1','currency','KRW','gross_amount_minor',1200,'clover_amount',1,'message','','is_anonymous',false,'purchased_at',now())
)), 'CREDITED', 'TC-APP-R8-M1 공급자 확인 뒤 적립해 탈퇴 영구 보류를 해소한다');

INSERT INTO public.payment(order_id,amount_krw,status,pg_customer_key)
VALUES ('round8-webhook-order',1000,'READY','anonymous-round8') RETURNING id AS webhook_payment_id \gset
INSERT INTO public.cheer(goal_id,payment_id,is_anonymous,clover_amount,status)
VALUES (:webhook_goal_id,:webhook_payment_id,true,1,'PENDING');
SELECT is((SELECT operation_status FROM public.credit_purchase('BEGIN','WEB_TOSS','round8-webhook-order','{}')), 'VERIFYING',
  'TC-APP-R8-M2 웹 Toss 확인 작업을 시작한다');
SELECT is((SELECT operation_status FROM public.credit_purchase('RECOVERY_REQUIRED','WEB_TOSS','round8-webhook-order','{}')), 'RECOVERY_REQUIRED',
  'TC-APP-R8-M2 승인 응답 유실을 복구 대기로 남긴다');
SELECT is((SELECT operation_status FROM public.credit_purchase(
  'CREDIT','WEB_TOSS','round8-webhook-order',
  jsonb_build_object('provider_verified',true,'payment_key','round8-webhook-key','amount_krw',1000,'method','카드','approved_at',now(),'receipt_url','https://example.test/receipt','raw_response',jsonb_build_object('source','webhook'))
)), 'CREDITED', 'TC-APP-R8-M2 공급자 조회 웹훅이 복구 대기 주문을 확정한다');

SELECT is((SELECT operation_status FROM public.credit_purchase(
  'BEGIN','APPLE','10000000-0000-0000-0000-000000000042',
  jsonb_build_object('verified_member_id','00000000-0000-0000-0000-000000000243','account_binding','20000000-0000-0000-0000-000000000042','request_key','round8-expired-apple1')
)), 'VERIFYING', 'TC-APP-R8-M4 만료된 첫 검증도 공급자 조회 전에는 거절하지 않는다');
SELECT is((SELECT operation_status FROM public.credit_purchase(
  'CREDIT','APPLE','10000000-0000-0000-0000-000000000042',
  jsonb_build_object('verified_member_id','00000000-0000-0000-0000-000000000243','account_binding','20000000-0000-0000-0000-000000000042','request_key','round8-expired-apple1','provider_transaction_id','round8-m4-tx','environment','PRODUCTION','product_id','haenael.cheer.clover.1','currency','KRW','gross_amount_minor',1200,'clover_amount',1,'message','','is_anonymous',false,'purchased_at',now())
)), 'CREDITED', 'TC-APP-R8-M4 공급자가 확인한 만료 거래는 한 번만 적립한다');

INSERT INTO public.payment(order_id,amount_krw,status,pg_customer_key,created_at)
VALUES ('round8-stale-order',1000,'READY','anonymous-stale',now()-interval '31 minutes') RETURNING id AS stale_payment_id \gset
INSERT INTO public.cheer(goal_id,payment_id,is_anonymous,clover_amount,status)
VALUES (:stale_goal_id,:stale_payment_id,true,1,'PENDING');
SELECT is((SELECT operation_status FROM public.credit_purchase('BEGIN','WEB_TOSS','round8-stale-order','{}')), 'VERIFYING',
  'TC-APP-R8-M3 익명 웹 주문 확인 작업을 시작한다');
SELECT is(public.request_account_deletion('00000000-0000-0000-0000-000000000246'), 'REQUESTED',
  'TC-APP-R8-M3 30분 지난 익명 미종결 주문은 목표 주인 탈퇴를 막지 않는다');
SELECT is((SELECT status::text FROM public.payment WHERE id=:stale_payment_id), 'EXPIRED',
  'TC-APP-R8-M3 오래된 READY 결제를 종결한다');
SELECT is((SELECT status FROM public.purchase_credit_operation WHERE operation_key='WEB_TOSS:round8-stale-order'), 'CANCELED',
  'TC-APP-R8-M3 오래된 웹 확인 작업도 함께 종결한다');

INSERT INTO public.payment(order_id,amount_krw,status,pg_customer_key,created_at)
VALUES ('round9-fresh-order',1000,'READY','anonymous-fresh',now()-interval '29 minutes') RETURNING id AS fresh_payment_id \gset
INSERT INTO public.cheer(goal_id,payment_id,is_anonymous,clover_amount,status)
VALUES (:fresh_goal_id,:fresh_payment_id,true,1,'PENDING');
SELECT is(public.request_account_deletion('00000000-0000-0000-0000-000000000247'), 'REQUESTED',
  'TC-APP-R9-M9-3 공급자 확인 작업이 없는 29분 READY 주문은 목표 주인 탈퇴를 막지 않는다');

RESET ROLE;
SELECT * FROM finish();
ROLLBACK;

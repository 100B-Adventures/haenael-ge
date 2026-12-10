BEGIN;
SELECT plan(13);

INSERT INTO auth.users(id,email) VALUES
  ('13000000-0000-0000-0000-000000000001','r13-sandbox-supporter@test.local'),
  ('13000000-0000-0000-0000-000000000002','r13-sandbox-owner@test.local');
INSERT INTO public.member(id,nickname) VALUES
  ('13000000-0000-0000-0000-000000000001','심사 시험 결제자'),
  ('13000000-0000-0000-0000-000000000002','심사 시험 목표 주인');
INSERT INTO public.goal(member_id,slug,title,due_date,status) VALUES
  ('13000000-0000-0000-0000-000000000002','r13-sandbox','심사 시험 목표',current_date+30,'ACTIVE');
UPDATE public.clover_balance SET clover_count=0
WHERE member_id='13000000-0000-0000-0000-000000000002';

CREATE TEMP TABLE r13_matrix(
  case_id integer PRIMARY KEY,
  sandbox_enabled boolean NOT NULL,
  production_enabled boolean NOT NULL,
  intent_id uuid NOT NULL,
  account_binding uuid NOT NULL,
  provider_transaction_id text NOT NULL
);
INSERT INTO r13_matrix VALUES
  (1,false,false,'13100000-0000-0000-0000-000000000001','13200000-0000-0000-0000-000000000001','r13-apple-sandbox-0001'),
  (3,true, false,'13100000-0000-0000-0000-000000000003','13200000-0000-0000-0000-000000000003','r13-apple-sandbox-0003'),
  (4,true, true, '13100000-0000-0000-0000-000000000004','13200000-0000-0000-0000-000000000004','r13-apple-sandbox-0004');

INSERT INTO public.store_purchase_intent(
  id,supporter_member_id,goal_id,provider,product_id,clover_amount,
  account_binding,request_key,status,expires_at
)
SELECT intent_id,'13000000-0000-0000-0000-000000000001',
  (SELECT id FROM public.goal WHERE slug='r13-sandbox'),
  'APPLE','haenael.cheer.clover.1',1,account_binding,
  'r13-matrix-' || lpad(case_id::text,8,'0'),'CREATED',now()+interval '30 minutes'
FROM r13_matrix;

CREATE TEMP TABLE r13_results(
  case_id integer,
  sandbox_enabled boolean,
  production_enabled boolean,
  operation_status text,
  purchase_id bigint,
  cheer_id bigint,
  available_at timestamptz
);
GRANT SELECT ON r13_matrix TO service_role;
GRANT ALL ON r13_results TO service_role;

SET LOCAL ROLE service_role;
SELECT set_config('request.jwt.claim.role','service_role',true);
DO $matrix$
DECLARE
  matrix_case r13_matrix%ROWTYPE;
  result record;
BEGIN
  FOR matrix_case IN SELECT * FROM r13_matrix ORDER BY case_id LOOP
    UPDATE public.app_channel_release_gate
    SET sandbox_enabled=matrix_case.sandbox_enabled,
        production_enabled=matrix_case.production_enabled,
        approval_reference=CASE WHEN matrix_case.production_enabled
          THEN 'r13-test-approval' ELSE NULL END
    WHERE channel='APPLE';
    SELECT * INTO result FROM public.resolve_verified_store_purchase(
      'APPLE',matrix_case.intent_id::text,jsonb_build_object(
        'verified_member_id','13000000-0000-0000-0000-000000000001',
        'account_binding',matrix_case.account_binding::text,
        'request_key','r13-matrix-' || lpad(matrix_case.case_id::text,8,'0'),
        'provider_transaction_id',matrix_case.provider_transaction_id,
        'environment','SANDBOX','product_id','haenael.cheer.clover.1',
        'currency','KRW','gross_amount_minor',1200,'clover_amount',1,
        'purchased_at',now()
      )
    );
    INSERT INTO r13_results VALUES (
      matrix_case.case_id,matrix_case.sandbox_enabled,matrix_case.production_enabled,
      result.operation_status,result.purchase_id,result.cheer_id,result.available_at
    );
  END LOOP;
END;
$matrix$;

SELECT is((SELECT count(*)::integer FROM r13_results WHERE operation_status='CREDITED'),3,
  'TC-APP-01-7 시험 구매는 허용되는 출시 설정 세 조합 모두 심사 성공으로 종결한다');
SELECT is((SELECT count(*)::integer FROM public.store_refund_case
  WHERE purchase_id IN (SELECT purchase_id FROM r13_results)),0,
  'TC-APP-01-7 시험 구매는 환불 처리 대기로 보이지 않는다');
SELECT is((SELECT count(*)::integer FROM public.store_purchase
  WHERE id IN (SELECT purchase_id FROM r13_results) AND environment='SANDBOX' AND status='CREDITED'),3,
  'TC-APP-01-7 시험 구매 세 건은 SANDBOX 적립 완료 기록이다');
SELECT is((SELECT count(*)::integer FROM public.cheer
  WHERE id IN (SELECT cheer_id FROM r13_results) AND status='CONFIRMED'),3,
  'TC-APP-01-7 심사자는 응원 완료 결과를 본다');
SELECT is((SELECT count(*)::integer FROM public.payment
  WHERE id IN (SELECT payment_id FROM public.store_purchase WHERE id IN (SELECT purchase_id FROM r13_results))
    AND status='DONE'),3,
  'TC-APP-01-7 시험 결제는 결제 완료 기록을 남긴다');
SELECT is((SELECT clover_count FROM public.clover_balance
  WHERE member_id='13000000-0000-0000-0000-000000000002'),0,
  'TC-APP-01-7 시험 구매는 환전할 수 있는 클로버 잔액을 늘리지 않는다');
SELECT is((SELECT count(*)::integer FROM public.clover_ledger
  WHERE member_id='13000000-0000-0000-0000-000000000002' AND ref_type='store_purchase'),0,
  'TC-APP-01-7 시험 구매는 수익 원장을 만들지 않는다');
SELECT is((SELECT count(*)::integer FROM public.clover_maturity
  WHERE purchase_id IN (SELECT purchase_id FROM r13_results)),0,
  'TC-APP-01-7 시험 구매는 환전 가능 시점을 만들지 않는다');
SELECT is((SELECT count(*)::integer FROM r13_results WHERE available_at IS NOT NULL),3,
  'TC-APP-01-7 시험 구매도 앱 성공 응답 계약을 지킨다');

CREATE TEMP TABLE r13_replay AS SELECT * FROM public.resolve_verified_store_purchase(
  'APPLE','13100000-0000-0000-0000-000000000001',jsonb_build_object(
    'verified_member_id','13000000-0000-0000-0000-000000000001',
    'account_binding','13200000-0000-0000-0000-000000000001',
    'request_key','r13-matrix-00000001','provider_transaction_id','r13-apple-sandbox-0001',
    'environment','SANDBOX','product_id','haenael.cheer.clover.1','currency','KRW',
    'gross_amount_minor',1200,'clover_amount',1,'purchased_at',now()
  ));
SELECT ok((SELECT is_replay AND available_at IS NOT NULL FROM r13_replay),
  'TC-APP-01-7 시험 구매 재전송도 성공 응답으로 멱등 종결한다');

UPDATE public.clover_balance SET clover_count=5
WHERE member_id='13000000-0000-0000-0000-000000000002';
CREATE TEMP TABLE r13_refund AS SELECT * FROM public.reverse_store_purchase(
  'APPLE','r13-apple-sandbox-0001','r13-apple-refund-0001',repeat('b',64),
  'r13-apple-refund-tx-0001',1200,1,'KRW','FULL',now());
SELECT is((SELECT clover_count FROM public.clover_balance
  WHERE member_id='13000000-0000-0000-0000-000000000002'),5,
  'TC-APP-01-7 시험 구매 환불은 실제 클로버 잔액을 차감하지 않는다');
SELECT is((SELECT clover_recovered FROM r13_refund),0,
  'TC-APP-01-7 시험 구매 환불은 회수할 수익이 없다');

INSERT INTO public.store_purchase_intent(
  id,supporter_member_id,goal_id,provider,product_id,clover_amount,
  account_binding,request_key,status,expires_at
) VALUES (
  '13100000-0000-0000-0000-000000000005','13000000-0000-0000-0000-000000000001',
  (SELECT id FROM public.goal WHERE slug='r13-sandbox'),'APPLE','haenael.cheer.clover.1',1,
  '13200000-0000-0000-0000-000000000005','r13-production-off','CREATED',now()+interval '30 minutes'
);
UPDATE public.app_channel_release_gate SET production_enabled=false WHERE channel='APPLE';
CREATE TEMP TABLE r13_production_off AS SELECT * FROM public.resolve_verified_store_purchase(
  'APPLE','13100000-0000-0000-0000-000000000005',jsonb_build_object(
    'verified_member_id','13000000-0000-0000-0000-000000000001',
    'account_binding','13200000-0000-0000-0000-000000000005',
    'request_key','r13-production-off','provider_transaction_id','r13-apple-production-0001',
    'environment','PRODUCTION','product_id','haenael.cheer.clover.1','currency','KRW',
    'gross_amount_minor',1200,'clover_amount',1,'purchased_at',now()
  ));
SELECT is((SELECT operation_status FROM r13_production_off),'REFUND_PENDING',
  'TC-APP-01-7 운영 채널이 꺼진 실결제는 D-064대로 적립하지 않는다');

RESET ROLE;
SELECT * FROM finish();
ROLLBACK;

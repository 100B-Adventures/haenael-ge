BEGIN;

SELECT plan(14);

SELECT has_table('public', 'member_acquisition', 'ACQ-DB-01: 가입 출처 표가 있다');
SELECT ok(
  (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.member_acquisition'::regclass),
  'ACQ-DB-02: RLS 가 켜져 있다'
);
SELECT is(
  (SELECT count(*)::int FROM pg_policies WHERE schemaname = 'public' AND tablename = 'member_acquisition'),
  0,
  'ACQ-DB-03: 정책이 없다(service_role 외에는 어떤 경로로도 읽지 못한다)'
);

INSERT INTO auth.users (
  id, instance_id, aud, role, email,
  encrypted_password, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new,
  raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_anonymous
)
VALUES
  ('ad000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'acq-a@test.local', '', now(), now(), '', '', '', '{}'::jsonb, '{}'::jsonb, false, false),
  ('ad000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'acq-b@test.local', '', now(), now(), '', '', '', '{}'::jsonb, '{}'::jsonb, false, false);

INSERT INTO public.member(id, nickname)
VALUES
  ('ad000000-0000-0000-0000-000000000001', '출처A'),
  ('ad000000-0000-0000-0000-000000000002', '출처B');

-- service_role: 가입 직후 한 줄을 넣을 수 있다.
SET LOCAL ROLE service_role;
SELECT lives_ok(
  $$INSERT INTO public.member_acquisition
      (member_id, utm_source, utm_medium, utm_campaign, referrer_host, first_source, first_medium)
    VALUES
      ('ad000000-0000-0000-0000-000000000001', 'threads', 'social', 'haenaelge-paid-2.4.7', 'l.threads.com', 'threads', 'social'),
      ('ad000000-0000-0000-0000-000000000002', NULL, NULL, NULL, NULL, 'direct', 'none')$$,
  'ACQ-DB-04: service_role 은 가입 출처를 저장한다'
);
SELECT throws_ok(
  $$INSERT INTO public.member_acquisition(member_id, first_source, first_medium)
    VALUES ('ad000000-0000-0000-0000-000000000001', 'x', 'y')$$,
  '23505',
  NULL,
  'ACQ-DB-05: 회원당 한 줄이다(덮어쓰지 않는다)'
);
SELECT throws_ok(
  $$UPDATE public.member_acquisition SET first_source = 'hacked'$$,
  '42501',
  NULL,
  'ACQ-DB-06: service_role 도 고치지 못한다(첫 유입은 바뀌지 않는다)'
);

-- 값 검증: URL·공백·긴 값은 DB 가 막는다.
SELECT throws_ok(
  $$INSERT INTO public.member_acquisition(member_id, utm_source, first_source, first_medium)
    SELECT id, 'https://evil.example/?paymentKey=abc', 'x', 'y' FROM public.member WHERE nickname = '출처B'$$,
  '23514',
  NULL,
  'ACQ-DB-07: URL 모양 값은 저장되지 않는다'
);
SELECT throws_ok(
  $$INSERT INTO public.member_acquisition(member_id, first_source, first_medium)
    SELECT id, repeat('a', 61), 'y' FROM public.member WHERE nickname = '출처B'$$,
  '23514',
  NULL,
  'ACQ-DB-08: 61자 값은 저장되지 않는다'
);

-- 본인·타인(anon 포함)은 읽지도 쓰지도 못한다.
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config(
  'request.jwt.claims',
  '{"role":"authenticated","sub":"ad000000-0000-0000-0000-000000000001","iss":"supabase-demo"}',
  true
);
SELECT throws_ok(
  $$SELECT * FROM public.member_acquisition$$,
  '42501',
  NULL,
  'ACQ-DB-09: 본인도 읽지 못한다'
);
SELECT throws_ok(
  $$SELECT * FROM public.member_acquisition WHERE member_id = 'ad000000-0000-0000-0000-000000000002'$$,
  '42501',
  NULL,
  'ACQ-DB-10: 타인 행도 읽지 못한다'
);
SELECT throws_ok(
  $$INSERT INTO public.member_acquisition(member_id, first_source, first_medium)
    VALUES ('ad000000-0000-0000-0000-000000000001', 'x', 'y')$$,
  '42501',
  NULL,
  'ACQ-DB-11: 로그인 사용자는 직접 쓰지 못한다'
);
RESET ROLE;
SET LOCAL ROLE anon;
SELECT throws_ok(
  $$SELECT * FROM public.member_acquisition$$,
  '42501',
  NULL,
  'ACQ-DB-12: 비로그인(anon)도 읽지 못한다'
);
RESET ROLE;

-- 공개 뷰·함수 정의에 이 표가 실리지 않았다.
SELECT is(
  (SELECT count(*)::int FROM pg_views WHERE schemaname = 'public' AND definition ILIKE '%member_acquisition%'),
  0,
  'ACQ-DB-13: 공개 뷰에 노출되지 않는다'
);

-- 탈퇴: member 가 지워지면 함께 지워진다.
DELETE FROM public.member WHERE id = 'ad000000-0000-0000-0000-000000000001';
SELECT is(
  (SELECT count(*)::int FROM public.member_acquisition WHERE member_id = 'ad000000-0000-0000-0000-000000000001'),
  0,
  'ACQ-DB-14: 회원이 지워지면 가입 출처도 함께 지워진다'
);

SELECT * FROM finish();
ROLLBACK;

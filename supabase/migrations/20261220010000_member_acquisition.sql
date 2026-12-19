-- 가입 출처(첫 유입) 저장 — 추가만 하는 마이그레이션(2026-12-20, 그로스 측정).
-- 기존 열·데이터·정책을 바꾸거나 지우지 않는다.
--
-- 새 회원이 카카오 가입으로 만들어지는 순간 auth-kakao 가 service_role 로 한 줄만 넣는다.
-- 저장하는 것은 utm 3값과 referrer 호스트, 거기서 정한 first_source·first_medium 뿐이다.
-- 전체 URL·토큰·결제 키·이메일·전화는 저장하지 않는다(값은 영숫자와 . _ - 60자 이내로 DB 도 다시 막는다).
--
-- 읽기·쓰기: service_role 만. anon·authenticated 는 본인 행도 읽지 못한다(RLS 켬 + 정책 없음 + 권한 회수).
-- 공개 뷰(goal_public·cheer_public 등)와 RPC 에 싣지 않는다.
-- 탈퇴: member 행이 지워질 때(auth.users → member) ON DELETE CASCADE 로 함께 지워진다.

BEGIN;

CREATE TABLE public.member_acquisition (
  member_id uuid PRIMARY KEY REFERENCES public.member(id) ON DELETE CASCADE,
  utm_source text,
  utm_medium text,
  utm_campaign text,
  referrer_host text,
  first_source text NOT NULL,
  first_medium text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT member_acquisition_utm_source_check
    CHECK (utm_source IS NULL OR utm_source ~ '^[A-Za-z0-9._-]{1,60}$'),
  CONSTRAINT member_acquisition_utm_medium_check
    CHECK (utm_medium IS NULL OR utm_medium ~ '^[A-Za-z0-9._-]{1,60}$'),
  CONSTRAINT member_acquisition_utm_campaign_check
    CHECK (utm_campaign IS NULL OR utm_campaign ~ '^[A-Za-z0-9._-]{1,60}$'),
  CONSTRAINT member_acquisition_referrer_host_check
    CHECK (referrer_host IS NULL OR referrer_host ~ '^[A-Za-z0-9._-]{1,60}$'),
  CONSTRAINT member_acquisition_first_source_check
    CHECK (first_source ~ '^[A-Za-z0-9._-]{1,60}$'),
  CONSTRAINT member_acquisition_first_medium_check
    CHECK (first_medium ~ '^[A-Za-z0-9._-]{1,60}$')
);

COMMENT ON TABLE public.member_acquisition IS
  '신규 가입 회원의 첫 유입 출처(utm·referrer 호스트). service_role 전용. 탈퇴 시 cascade 삭제. 개인정보·전체 URL 저장 금지.';

ALTER TABLE public.member_acquisition ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.member_acquisition FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT ON TABLE public.member_acquisition TO service_role;

COMMIT;

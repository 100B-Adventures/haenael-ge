# 독립 코드리뷰 2회차: 분석·광고 측정 기본 켜기 (D-065)

- 대상: `haenael-ge-pixel` `feat/meta-pixel-20261205`, 범위는 `git diff cfdd55c..9fd46ea`(수정 커밋 1개). 1회차 문서는 v1.0.0(cfdd55c)이다.
- REVIEW_ROUND: 2. 판정 범위는 직전 MAJOR 해소, 그 수정이 만든 회귀, 위임문이 지목한 3개 질문이다.
- 리뷰 모델: Claude Opus 5.5. 작성 모델: Claude Sonnet 5.5. 같은 계열이라 맹점 상쇄는 제한적이다.
- 방법: 코드 판독. 빌드·브라우저 구동은 안 했다(지시). 설치된 `@supabase/auth-js` 의 오류 이름은 직접 확인했다.
- 기반 포맷: v1.0.0 동일 문서

## 결론

**REVIEW_VERDICT: PASS** (MAJOR 0, MINOR 5)

직전 MAJOR 2건은 코드상 닫혔다. 새 거부 우선 로직과 계정 전환 로직은 시나리오 9개를 돌려 봤고 개인정보 쪽 결함이 없었다. 조회 실패 때 싣지 않는 규칙은 비로그인 첫 방문 로드를 막지 않는다. 남은 것은 측정이 덜 되는 방향의 결함과 운영 설정 확인뿐이다.

배포 전제가 하나 있다. `NEXT_PUBLIC_META_PIXEL_ID` 와 `NEXT_PUBLIC_CLARITY_ID` 가 이제 운영 필수 env 다(`web/qa/contracts/deploy-env.contract.json`). Vercel Production 에 두 값을 넣기 전에 main 에 합치면 prebuild 계약 검사에서 운영 배포가 막힌다. 그 사이 핫픽스도 같이 막힌다. env 를 먼저 넣고 합쳐야 한다.

## 직전 MAJOR 해소 확인

| 항목 | 판정 | 근거 |
|---|---|---|
| MAJOR-1 autoConfig | 닫힘 | `web/src/lib/analytics/meta-pixel.ts:71` `fbq("set","autoConfig",false,pixelId)` 가 72행 `fbq("init")` 앞에 있다. 같은 `if` 블록이라 init 이 처음 한 번 걸릴 때 항상 먼저 나간다. 테스트(`meta-pixel.test.ts`)가 호출 순서 `[set autoConfig] → [init] → [track PageView]` 를 단언한다 |
| MAJOR-2 자동 PageView | 닫힘 | `meta-pixel.ts:66` `fbq.disablePushState = true` 는 스텁을 만드는 순간 설정된다. 스텁 생성 시점은 `MetaPixel.tsx:23`(렌더 중, `<Script>` 를 반환하기 직전)이다. `afterInteractive` 스크립트는 하이드레이션 뒤에 붙으므로 fbevents.js 로드보다 반드시 앞선다. 먼저 불릴 수 있는 다른 경로(가입 전환 `trackMetaPixelEvent` → `initMetaPixel`)도 같은 함수를 지나서 순서가 같다. fbevents.js 는 같은 `window.fbq` 객체에 `callMethod` 를 붙이므로 속성이 유지된다. `window._fbq` 별칭도 추가됐다(68행). 실제 운영 로드에서 PageView 가 화면 이동마다 1건인지는 미검증이고, 배포 뒤 Events Manager 테스트 이벤트로 확인한다 |
| 1회차 MINOR 1~4, 6, 9 | 반영 | 아래 시나리오 표, `deploy-env.contract.json`, `meta-pixel.ts:1-9`·`conversions.ts:1` 주석 정정 |

## 거부 우선·계정 전환 로직 (`account-consent.ts:59-81`, 출처 키 `haenael_analytics_consent_source_v1`)

| # | 시나리오 | 결과 | 판정 |
|---|---|---|---|
| 1 | 비로그인 첫 방문(저장값 없음) | `getUser` 가 `AuthSessionMissingError` 를 돌려준다. 36행에서 missing 으로 보고 41-43행이 `null` 을 반환하므로 로드된다. 설치본 `auth-js/dist/main/lib/errors.js:117` 의 이름이 같고, 테스트 77행 목도 같은 이름을 쓴다 | 맞음 |
| 2 | 비로그인이 끈 뒤 회원 A(계정 켜짐)로 로그인 | 출처가 anon 이라 A 계정을 denied 로 갱신하고 출처를 A로 바꾼다 | 맞음(거부 우선) |
| 3 | A(거부, 출처 A) 로그아웃 → 같은 기기 비로그인 | denied 를 유지해서 측정하지 않는다 | 보수적, 허용 |
| 4 | 3번 다음 B(계정 null) 로그인 | 80행: 이 기기에서만 denied 이고 B 계정에는 쓰지 않는다 | 맞음(1회차 MINOR-1 해소) |
| 5 | 3번 다음 B(계정 켜짐) 로그인 | 80행이 계정 켜짐(81행)보다 먼저라서 이 기기에서는 denied 다. B가 "다시 켜기"를 누르면 출처가 B로 바뀌어 풀린다 | 보수적, 허용 |
| 6 | A가 기기2에서 다시 켬 → 기기1(denied, 출처 A) | 출처가 A 본인이라 61·62행 모두 거짓이고, 계정 켜짐(81행)으로 바뀐다 | 맞음 |
| 7 | 계정 denied, 새 기기 | 63-66행에서 denied 로 맞춘다 | 맞음 |
| 8 | 로그인 상태에서 `member` 조회 실패 | 54행: 거부값이 없으면 `undefined` 라 아무것도 싣지 않는다 | 맞음(1회차 MINOR-2 해소) |
| 9 | 켜진 사람 로그아웃 | `consent.ts:65-76` 은 granted 키와 출처 키만 지운다. gtag denied 전송·쿠키 삭제는 하지 않는다 | 맞음(1회차 MINOR-3 해소) |

## MINOR

1. **[축2 회귀, 측정 손실] `web/src/lib/analytics/account-consent.ts:37-39` 세션 갱신이 실패한 방문자는 그 화면에서 측정되지 않는다.**
   - 경로: `/auth/logout` 은 `scope: "global"`(`app/auth/logout/route.ts:29`)이다. 그래서 한 기기에서 로그아웃하면 다른 기기의 갱신 토큰이 무효가 된다. 그 기기의 다음 방문에서 `getUser` 는 `AuthSessionMissingError` 가 아니라 갱신 실패 오류(`refresh_token_not_found` 등)를 돌려준다. 그래서 `undefined` 가 된다. 네트워크 오류, 삭제된 회원(`user_not_found`)도 같은 결과다.
   - `AnalyticsConsentProvider.tsx` 에는 재시도가 없다. auth-js 가 세션을 지우며 보내는 SIGNED_OUT 으로 상태가 먼저 켜져도, 늦게 끝난 resolve 가 `undefined` 로 덮을 수 있다(순서는 판독상 추정이고 미검증). 그러면 그 SPA 세션 내내 GA·Clarity·픽셀이 꺼진다.
   - 이 동안 `/privacy` 의 두 버튼도 비활성이다(`AnalyticsConsentControls.tsx:37,45`). 다만 아무것도 싣지 않으니 개인정보 피해는 없다.
   - 고치는 법: `refresh_token_not_found`·`session_expired`·`user_not_found` 같은 "세션 없음" 계열 코드를 `isMissingSession` 에 넣는다. 재시도 가능한 오류는 짧은 백오프로 한두 번 다시 확인한다.
2. **[⑤] `web/src/lib/analytics/consent.ts:28-35` 출처 키가 없는 옛 거부값은 anon 으로 취급된다.** 이 커밋 이전에 로그인 상태에서 저장된 denied 에는 출처 키가 없다. 그래서 그 기기에서 다음에 로그인하는 다른 회원의 계정에 denied 가 쓰인다(1회차 MINOR-1 의 잔여). 대상은 배포 전에 기기에 남은 값뿐이라 적다. 고치는 법: 출처 키가 없고 값이 denied 이면 "알 수 없음"으로 보고 계정에 쓰지 않는다.
3. **[③] `web/src/lib/copy/generated/app-privacy-page.ts:107` 내부 방문 "분석에서 제외"는 GA4 필터가 활성일 때만 참이다.** 코드는 `traffic_type=internal` 만 단다(`index.ts:112`). GA4 관리자 화면 데이터 필터의 상태가 "테스트"이면 제외되지 않는다. 확인하지 못했다(미검증). 배포 전에 관리자 화면에서 확인해 기록할 것.
4. **[③] 같은 줄 "닉네임 … 계좌번호 등 입력란 값은 Meta 픽셀의 자동 수집을 꺼서 보내지 않습니다"는 Meta 에 대해서만 근거가 있다.** Clarity 세션 리플레이는 대시보드의 마스킹 모드(Strict/Balanced/Relaxed)에 따라 입력란과 화면에 보이는 닉네임 글자를 기록할 수 있다. 운영 프로젝트의 마스킹 모드는 확인하지 못했다(미검증). 고치는 법: Clarity 를 Strict 로 두거나 `data-clarity-mask` 를 환전 폼에 붙이고, 그 상태를 결정 원장에 적는다. 그렇게 못 하면 문구에서 Clarity 범위를 밝힌다.
5. **[배포 전제] `web/qa/contracts/deploy-env.contract.json` 운영 필수 env 2개 추가.** 결론 절의 순서(env 먼저, 합치기는 나중)를 지키지 않으면 운영 배포가 막힌다. 1회차 MINOR-6 의 처방대로라 결함은 아니다. 합치는 쪽이 해야 할 일로 남긴다.

## 이번 회차 판정 밖 (`NEXT_RELEASE:`)

- 1회차에서 미처리로 남은 것: MINOR-5 후반(GA4 세션 도중 `?internal=1`), MINOR-7(제3자 제공 법률 판단), MINOR-8(켜짐 조건 세 곳 분산).
- 1회차 NEXT_RELEASE: 초대 화면 토큰 주소 제거(`replaceState`), GA4 향상된 측정의 기록 기반 페이지뷰 확인.
- 렌더 중 부수효과: `MetaPixel.tsx:23` 의 `initMetaPixel()`, `MicrosoftClarity.tsx` 의 `syncInternalMarker()`. 멱등이라 동작 문제는 없다.

## 6축 판정

| 축 | 판정 |
|---|---|
| 1 승인 시안 이탈 | 해당 없음. 화면 변경 없음(처리방침 문구 1개) |
| 2 회귀 위험 | 지적 2건(MINOR-1, 2) |
| 3 디자인 토큰 | 해당 없음. UI 변경 없음 |
| 4 무기록 삭제 | 문제없음. Clarity ID 상수 삭제는 env 로 옮긴 것이고 `docs/구현현황.md` 에 적혀 있다 |
| 5 DB 안전 | 해당 없음. 스키마 변경 없음. `member.analytics_consent` 쓰기 경로는 기존과 같다 |
| 6 구조 | 문제없음. 이번 diff 가 키운 큰 파일 없음(`account-consent.ts` 114줄). 1회차 MINOR-8 은 미처리로 이월 |

## 셀프심문

- "PASS 를 줬는데 회장이 운영에서 볼 가장 그럴듯한 문제는?"
  - 첫째, env 를 안 넣고 합쳐 운영 배포가 실패하는 것. 결론 절과 MINOR-5 에 적었다.
  - 둘째, 다른 기기에서 로그아웃한 뒤 GA 세션이 덜 잡히는 것(MINOR-1). 사용자 피해(돈·개인정보·가입·결제·데이터 손실)가 아니라서 2회차 규칙상 MAJOR 로 올리지 않았다.
- "MAJOR-2 해소가 틀렸다면?" fbevents.js 가 로드될 때 `fbq` 객체를 새로 만들면 플래그가 사라진다. 공식 스니펫과 Meta 가이드는 스텁 객체에 플래그를 두는 방식을 전제로 하고, fbevents 는 기존 `window.fbq` 를 재사용한다. 그래서 근거 확인 등급으로 두고, 실물 확인(Events Manager)을 배포 뒤 첫 일로 남긴다.

REVIEW_VERDICT: PASS

SKILLS_USED: 없음
SKILLS_SKIPPED: review(gstack). 이 역할은 수정 금지인데 그 스킬은 자동 수정 흐름을 포함한다. 6축 형식은 code-reviewer 역할 정의를 따랐다.
KNOWLEDGE_QUERY: v1.0.0 리뷰 문서, D-065, `@supabase/auth-js` 설치본 errors.js, Meta 픽셀 SPA·Advanced 문서(1회차 조회 재사용)
HITS_USED: auth-js 오류 이름(AuthSessionMissingError) 확인, Meta disablePushState·autoConfig 원문
HITS_REJECTED: 없음
CONFLICTS: 없음
SOURCES/MODEL: claude-opus-5-5 / git diff cfdd55c..9fd46ea, web/src/lib/analytics/{account-consent,consent,meta-pixel}.ts, web/src/components/analytics/{MetaPixel,MicrosoftClarity,AnalyticsConsentControls}.tsx, web/src/app/auth/logout/route.ts, web/node_modules/@supabase/auth-js/dist/main/lib/errors.js

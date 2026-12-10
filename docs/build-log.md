# 해낼게 V2 소셜 바이럴 루프 build 로그

## 2026-12-10 앱 채널 브랜치를 운영 2.4.7 위로 병합

- `origin/main 7ee754d`를 rebase 없이 병합했다. 분석 구현과 시험, `web/src/app/layout.tsx`는 운영 2.4.7을 그대로 채택했고 자동 병합됐던 `GoogleConsentDefaults.tsx`는 제거했다. `https://www.google.com` CSP 허용과 `VERSION=2.4.7`도 보존했다.
- 충돌은 `RELEASE.md`, `docs/구현현황.md`, `web/qa/contracts/deploy-env.contract.json`, `GoogleAnalytics.tsx`, `web/src/lib/analytics/index.ts` 5개였다. 앞의 두 문서는 앱 채널 이력과 2.4.7 이력을 모두 보존했고, 환경 계약은 앱 채널 구조에 `NEXT_PUBLIC_META_PIXEL_ID`와 `NEXT_PUBLIC_CLARITY_ID`를 추가했다. 분석 파일 2개는 main을 채택했다.
- 환전 화면의 미승인 `기프티콘으로 받기 · 준비 중` 카드는 제거했다. main 대비 남은 화면 파일 차이는 아래 세 파일뿐이다.

| main 대비 화면 파일 | 남은 차이 | 앱 채널 운영 비활성 때 회원에게 보이는 차이 |
|---|---|---|
| `web/src/app/(receiver)/cashout/page.tsx` | 앱 결제 지급 제한 수량과 다음 지급 가능일을 응답에서 읽어 화면 컴포넌트로 전달 | 0. 채널이 꺼져 정상 앱 결제 기록이 없으면 값은 `0`과 `null`이다 |
| `web/src/components/cashout/CashoutPageView.tsx` | 지급 제한 수량이 0보다 클 때만 `앱 결제분 (30일 뒤 지급 가능)` 행 표시 | 0. 수량 0이면 DOM을 만들지 않으며 미승인 기프티콘 카드는 삭제했다 |
| `web/src/lib/copy/generated/components-cashout-cashoutpageview.ts` | 위 조건부 행 문구 1개 보존 | 0. 조건부 행이 없으면 문구도 렌더되지 않는다 |

- `node scripts/qa/check-deploy-env.mjs --static-only`는 환경변수 85개 전부 분류, 미분류 0으로 통과했다. 웹 단위·보안 타입 검사와 분석·CSP·환전 표적 Vitest 12파일 86건이 통과했다. 채널 비활성 값에 해당하는 환전 화면 시험 1건을 추가해 조건부 행과 기프티콘 카드가 모두 없는 것을 고정했다. 로그는 `.goal/runs/app-channels-main-247-merge/`다.
- 전체 회귀, CI, 실제 운영 데이터와 브라우저 화면은 컨트롤러 검증 범위로 남겼다. 앱 결제 운영 설정은 D-064대로 비활성이고 자동 환불은 D-066대로 없다.

> STAMP: 2026-12-10 KST · model=GPT-5 Codex · agent=code-builder · skills=haenael-supabase-build · 근거=D-060·D-064·D-065·D-066, 14회차 병합 조건, 16회차 PASS, origin/main 7ee754d, 로컬 타입·계약·단위 시험 · 고민=운영 분석 동작은 main과 완전히 같게 두면서 앱 결제 데이터가 실제로 생길 때만 필요한 환전 표시를 보존했다.

## 2026-12-10 앱 채널 결제 정확성 15회차 수정

- 환불 처리 대기와 환불 완료 안내는 회원 ID와 구매 결과 ID에 묶어 기기 보안 저장소에 먼저 기록한다. 기록이 끝나면 복구 함수는 사용자 확인을 기다리지 않고 Apple 거래와 해당 구매 대기 항목을 종결한다.
- 공용 화면 안내 영역은 현재 로그인 회원의 가장 오래된 안내 한 건과 `확인했어요` 동작을 표시한다. 자동 확인 효과는 제거했다. 확인 전 재실행하면 다시 표시되고, 확인한 한 건만 지워 다음 안내가 이어진다. 로그아웃과 다른 회원 로그인에서는 이전 회원 안내를 숨긴다.
- 스토어 구매 대기열의 추가·영수증 갱신·제거를 한 직렬화 경로로 모았다. 복구는 시작 시점 목록을 통째로 덮어쓰지 않고 처리한 구매 의도만 제거하므로 그사이 시작한 새 구매를 보존한다.
- 모바일 Vitest 6파일 34건과 TypeScript 검사가 통과했다. 로그는 `.goal/runs/app-channels-round15/`이다. iOS 실기기 재실행, 실제 StoreKit 거래, 전체 회귀, 독립 QA, 운영 반영은 미검증이다.

> STAMP: 2026-12-10 KST · model=GPT-5 Codex · agent=code-builder · skills=haenael-supabase-build · 근거=D-064·D-066, 15회차 리뷰, 기존 SecureStore 구매 대기열 패턴, 로컬 렌더·저장소·동시성 단위 시험 · 고민=사용자 확인은 화면 수명에 맡기되 돈 거래 복구는 기다리지 않고, 두 수명 사이를 영속 안내로 연결했다.

## 2026-12-10 앱 채널 결제 정확성 14회차 수정

- Apple 구매 거래의 `appAccountToken`은 설치된 `expo-iap 4.2.0`과 OpenIAP Apple `2.1.0`의 `UUID.uuidString` 형식을 기준으로 대소문자를 정규화해 구매 의도의 소문자 UUID와 비교한다. 새 구매 리스너와 재실행 복구가 같은 비교 함수를 쓴다.
- 재실행 복구가 `REFUND_PENDING`을 받으면 서버 기록 확인 뒤 기존 공용 화면 안내 영역에 환불 절차를 표시하고, 화면 반영 뒤에만 Apple 거래 완료와 로컬 대기열 제거를 진행한다. `REFUNDED`도 같은 순서로 안내한다.
- Apps in Toss 환불 안내는 사용자가 토스 앱에서 먼저 요청하고 해낼게가 확인 뒤 승인하는 공식 절차로 바꿨다. 이미 환불된 주문은 로컬 대기열에서 제거하고 다음 주문 복구를 계속한다.
- 표적 시험은 모바일 Vitest 4파일 30건, Apps in Toss Vitest 2파일 13건, 두 TypeScript 검사와 Apps in Toss lint가 통과했다. 로그는 `.goal/runs/app-channels-round14/`이다. iOS 실기기 구매와 재실행 렌더, 실제 공급자 거래, 전체 회귀, 운영 반영은 미검증이다.

> STAMP: 2026-12-10 KST · model=GPT-5 Codex · agent=code-builder · skills=haenael-supabase-build · 근거=D-064·D-066, 14회차 리뷰, 설치된 expo-iap·OpenIAP 2.1.0 원본, Apps in Toss 공식 문서, 로컬 계약 시험 · 고민=환불 대기 안내가 실제로 화면에 반영되기 전에 거래와 대기열이 사라지지 않도록 비동기 완료 순서를 고정했다.

## 2026-12-10 앱 채널 결제 정확성 13회차 수정

- Apple 환불 처리 대기는 서버 기록 성공 뒤 StoreKit 거래를 finish하고 로컬 큐를 지운다. 새 구매 중에는 상품 ID와 `appAccountToken`이 모두 현재 구매 의도와 맞는 거래만 받는다. 안내 문구는 Apple 본인 신청과 Google Play·Apps in Toss 사람 확인 뒤 환불을 구분한다.
- 앱과 웹 결제는 두 회원 UUID를 정렬한 `member_settlement` advisory lock을 먼저 잡고 행 잠금을 잡는다. 역방향 역할로 시작한 로컬 DB 두 세션이 같은 순서로 잠금을 얻고 각각 `ROLLBACK`했으며 교착과 잠금 시간 초과는 없었다.
- Apple sandbox 구매는 허용되는 출시 설정 3조합에서 모두 `CREDITED` 응원으로 보인다. 다만 잔액, 수익 원장, 환전 가능 시점은 만들지 않고 sandbox 환불도 실제 잔액을 차감하지 않는다. 운영 채널 OFF 실결제는 D-064대로 환불 처리 대기에 남는다.
- 환불 처리 대기 재생은 Slack 알림을 다시 보내지 않는다. 알림 sender가 `false`를 반환하면 함수 로그에 실패를 남긴다. 운영 문서는 Apple 공식 신청 경로와 사람 승인 뒤 `mark_store_refund_attempt` 실행 순서를 적는다.
- 표적 시험은 모바일 Vitest 24/24, Apps in Toss Vitest 5/5, Deno 13/13, 모바일·Apps in Toss TypeScript, purchase·account_deletion·store pgTAP 10파일 180/180 PASS다. DB 시험은 현재 마이그레이션과 시험을 한 트랜잭션에서 실행하고 매번 `ROLLBACK`했다. 로그는 `.goal/runs/app-channels-round13/`이다. 전체 회귀, 초기화 DB, 실기기, 실제 공급자 거래, 운영 배포는 미검증이다.

> STAMP: 2026-12-10 KST · model=GPT-5 Codex · agent=code-builder · skills=haenael-supabase-build · 근거=D-064·D-066, PRD AC-APP-01·09, 13회차 리뷰, Apple 공식 환불·StoreKit 문서, Google Play 시험 결제 문서, 로컬 계약 시험 · 고민=심사 성공은 보존하면서 무료 거래가 실제 수익 잔액에 섞이지 않도록 결제 기록과 환전 원장을 분리했다.

## 2026-12-10 앱 채널 결제 정확성 12회차 수정

- 확정 거절 분류를 `_shared/purchase-provider-error.ts` 한 곳에 모았다. Apple API의 HTTP 오류와 온라인 인증서 확인 통신 오류, Google·Toss의 HTTP 오류, 결제 대기는 재검증 대상으로 남긴다. 공급자 서명 또는 응답 본문이 명시한 취소·실패·거래 귀속 불일치만 종결한다.
- 공급자가 정상 결제를 증명하면 취소·만료 의도도 `resolve_verified_store_purchase`가 한 트랜잭션에서 적립 또는 환불 처리 기록으로 종결한다. 기한만 지난 `ACTIVE` 목표와 실제 삭제되지 않은 회원은 적립한다. 마감 목표, 채널 비활성, 되돌릴 수 없는 탈퇴 뒤 거래는 개인정보 최소 `store_refund_case`로 보존하며 Google·Apple·Apps in Toss 모두 사람 승인 전에는 환불 API를 호출하지 않는다.
- 탈퇴는 별도 트랜잭션에서 환전 불가 웰컴 클로버만 먼저 회수한다. 실제로 번 잔액이 남으면 PRD v0.4.0 Q7대로 계속 차단한다. 공급자 확인 전 작업은 결제자와 목표 소유자 모두 intent 만료 24시간 뒤 닫되, 뒤늦은 정상 결제 증명은 다시 처리한다.
- `confirm_cheer_payment`는 migration-first 호환을 위해 이번 릴리스에서 service_role만 실행할 수 있다. 호출 0건을 관찰한 뒤 별도 순방향 권한 회수 마이그레이션을 적용하는 절차를 `RELEASE.md`에 예고했다. 웹훅 선행 적립도 기존 응원 알림을 한 번 보낸다.
- 표적 시험: Deno 28/28, 모바일 Vitest 22/22, 앱인토스 Vitest 5/5, 각 클라이언트 TypeScript, 자동 환불 호출 정적 검색 0건을 확인했다. purchase·account_deletion·store 계열 pgTAP 9파일 167/167은 현재 029·030 마이그레이션과 각 시험을 한 바깥 트랜잭션에서 적용한 뒤 모두 `ROLLBACK`했다. 로그는 `.goal/runs/app-channels-round12/`이다. 전체 회귀, 초기화 DB, 실제 공급자 거래, 운영 배포는 미검증이다.

> STAMP: 2026-12-10 KST · model=GPT-5 Codex · agent=code-builder · skills=haenael-supabase-build · 근거=D-063·D-064, PRD AC-APP-01·09·v0.4.0 Q7, 12회차 리뷰, Apple·Google·Apps in Toss 공식 문서, 로컬 표적 시험 · 고민=자동 환불을 없애면서 정상 결제는 적립하고 적립 불가능 거래만 사람 승인 대기로 보내는 경계를 고정했다.

## 2026-12-10 앱 채널 결제 정확성 10회차 수정

- 스토어 확정 거절 종결 진입점은 `verify-store-purchase → creditFailureAction → credit_purchase(CANCELED)` 한 곳으로 모았다. Google·Apple·Toss IAP의 HTTP/거래 상태를 타입으로 보존하고 일시 오류·PENDING을 재시도 가능하게 유지한다.
- DB는 `provider_verified_at`을 추가하고, 목표 주인을 막는 미확인 작업에는 intent 만료+24시간의 유한 임대를 적용한다. 결제자 작업은 만료시키지 않으며, 늦게 확인된 정상 거래는 `PROVIDER_VERIFIED → CREDIT`으로 적립한다.
- 환경 계약은 웹 운영과 앱 채널 대상을 분리했다. Apple 로그인·탈퇴 값, Toss 로그인 mTLS, 각 스토어 결제·환불·reconcile 값은 앱 채널 검사에서만 필수다. `TOSS_ALTERNATIVE_MID`는 D-064로 꺼 둔 `app-google-alternative`에서만 필수다.
- 배포는 결제 잠금→migration→Edge Functions→웹→결제 열기 순서다. migration이 먼저 들어가도 운영 main의 직접 RPC가 깨지지 않도록 `confirm_cheer_payment` 호환 권한을 임시 보존한다.
- 취소된 웹 주문은 승인 전에 거절하고 DONE 웹훅이면 공급자 취소를 시도한다. 동시 새로고침의 재생 응답은 알림을 다시 보내지 않으며, Toss 조회 404는 `NOT_FOUND_PAYMENT`일 때만 종결한다. GlitchTip 릴리스는 배포 환경값을 쓰고 고정 2.4.5 문자열을 제거했다.
- 표적 시험: Deno 34/34, Vitest 웹훅 9/9, pgTAP 기존 18/18+신규 16/16(각각 migration 적용과 함께 단일 트랜잭션에서 ROLLBACK), 환경 계약 기대 결과 10/10, 변경 Edge Deno check와 Node·JSON·diff check PASS. 로그는 `.goal/runs/app-channels-round10/`의 `deno-*.log`, `vitest-toss-webhook-direct.log`, `pgtap-round7-transaction.log`, `pgtap-round10-transaction.log`, `deploy-env-targets.log`, `*-check-*.log`다. 전체 회귀·운영 배포·실제 공급자 응답은 컨트롤러/독립 QA 몫으로 미검증이다.

> STAMP: 2026-12-10 KST · model=GPT-5 Codex · agent=code-builder · skills=haenael-supabase-build · 근거=D-063·D-064, PRD AC-APP-01·09, 10회차 리뷰, Google Play Billing 공식 문서, 로컬 표적 시험 · 고민=미확인 공격성 작업은 유한하게 만들되 실제 결제는 탈퇴와 경합해도 적립 또는 복구 상태로 남겨야 한다.

## 2026-11-27 2.4.5 응원 문구 표시·GlitchTip

- 운영 2.4.4 실측에서 390×664 응원 문구 bottom 538.9~548.6px가 고정 액션 top 482px 뒤에 가려진 것을 재현했다. 공개 목표 전용 CSS 모듈에서 커버·WHY·워드맵 예산을 8pt 계열로 축소해 전역 CSS를 늘리지 않았다.
- Next.js browser·server·edge runtime은 `@sentry/nextjs@11.18.0`, Supabase Edge Functions 16개는 `@sentry/deno@11.18.0` 공통 래퍼를 사용한다. DSN 없음=비활성, 5xx·미처리 예외 전량, tracing·session 0, PII 제거, `production|preview`, `haenael-ge@2.4.5`를 계약으로 고정했다.
- 현재 증거: 로컬 데이터 3개 이상 화면에서 Playwright 4/4(390×664·360×640, 일반·줄임 동작), 웹 계약 3/3, Edge 계약 3/3, 웹 TypeScript, Edge 진입점 16개 Deno check PASS. 전체 회귀·build·스모크는 아래 최종 보고에 갱신한다.
- 경계: GlitchTip 프로젝 생성·DSN 등록·실수신, push·배포·운영 DB 쓰기는 실행하지 않았다.

> STAMP: 2026-11-27 KST · model=GPT-5 Codex · agent=code-builder · skills=haenael-supabase-build · 근거=운영 좌표 실측, GlitchTip·Sentry·Deno 공식 문서, 로컬 Vitest·Deno·Playwright · 고민=DSN 없는 배포의 무오류 동작과 오류 원문의 PII 제거를 런타임 두 계층에서 같이 고정했다.

## 2026-11-27 앱 채널을 운영 main 2.4.4 위로 이관

- 기준: `origin/main 24166f9`에서 `feat/app-channels-on-main-20261127`을 만들고 iOS·Android·앱인토스 공통 서버와 클라이언트 구현을 옮겼다. 웹 2.4.4의 분석·알림·친구 화면 변경은 보존했다.
- DB: 앱 채널 마이그레이션 10개를 main 이후 번호로 재배치했다. 결제 적립은 `credit_purchase`로 단일화하고 `service_role`의 내부 `confirm_cheer_payment` 직접 실행권은 회수했다. fresh reset과 pgTAP 37파일·689건, Deno 175건이 통과했다.
- Android 1차: `EXPO_PUBLIC_GOOGLE_USER_CHOICE_BILLING_ENABLED=false`를 기본으로 고정하고 Play 결제만 반환하는 기존 계약과 환경 예제 회귀 시험을 함께 통과했다. 토스 대체결제 코드는 플래그 뒤에 유지한다.
- 클라이언트: 웹 Vitest 112파일·671건, 모바일 4파일·25건, 앱인토스 2파일·11건이 통과했다. 앱인토스 Vite production build와 `haenael-ge.ait` 패키지를 만들었다. headless Chromium은 웹 `/updates`, Expo Web, 앱인토스에서 각각 HTTP 200·console error 0을 관찰했다. 웹·모바일 production build 결과는 `.goal/runs/app-channels-main-20261127/` 최종 로그에 둔다.
- 경계: 앱 식별자 `app.haenael`은 코드에만 있으며 콘솔 생성·제출을 하지 않았다. push·배포·운영 DB·외부 콘솔·실결제도 건드리지 않았다. 실기기와 독립 QA는 별도 관문이다.
- 자원 차단: 웹 production build와 Expo Android export는 공용 heavy slot에서 30분 대기했으나 다른 Gradle 2건이 끝나지 않아 실행 전 종료코드 75로 종료됐다. 앱인토스 build는 PASS이며, 웹·iOS·Android production build는 슬롯 해소 뒤 같은 커밋에서 재실행해야 한다.

> STAMP: 2026-11-27 KST · model=GPT-5 Codex · agent=code-builder · skills=haenael-supabase-build · 근거=PRD v0.2.0, 충돌 지도, main 24166f9, fresh reset·pgTAP·Deno·Vitest · 고민=main의 최신 소셜 fixture와 내부 결제 최소권한을 보존하면서 옛 앱 채널 migration을 순방향으로 옮겼다.

## 2026-11-27 2.4.4 친구 목표 앱 안 알림

- 구현: 생성 화면 → draft → 5인자 `create_goal`이 공개범위를 같은 INSERT에 저장한다. 목표 AFTER INSERT 트리거는 ACTIVE 친구별 `FRIEND_GOAL_CREATED` INAPP을 기록하며 `(수신자, 타입, 목표)` 멱등과 실패 격리를 적용했다. 알림 목록·배지·친구 목표 딥링크까지 연결했다.
- 화면: 업로드 세로 표지는 공통 커버에서 상단 초점을 사용한다. 운영에서 빈 상자로 보인 원인은 워드맵 항목이 JavaScript 좌표 계산 전 `opacity:0`이던 CSS였다. 계산 전 정적 폴백을 표시하고 계산 뒤 기존 모션 배치로 전환한다.
- 검증: `.goal/runs/2.4.4-friend-goal-inapp/`에 신규 pgTAP 16/16, 기존 `create_goal` 10/10, 전체 TypeScript·Vitest 111파일 667/667, production build, 4경로 HTTP 200, 디자인 토큰 345파일 신규 위반 0, 독립 교차 리뷰 PASS를 보관했다.
- 미검증: headless Playwright와 9개 모바일 폭 측정은 공용 heavy-slot 첫 순번에서 1,802초 대기했으나 다른 Gradle 2건의 점유가 끝나지 않아 실행 전 종료코드 75로 끝났다. 로그 `playwright-final.log`; 슬롯 해소 뒤 `run-headless-e2e.sh` 재실행이 필요하다.
- 경계: 로컬 공유 Supabase의 migration 이력이 운영 기준과 달라 reset·repair하지 않고 전용 임시 DB에 현재 스키마를 복제해 검증했다. 운영 DB·push·배포는 건드리지 않았다.

> STAMP: 2026-11-27 KST · model=GPT-5 Codex · agent=code-builder · skills=haenael-supabase-build · 근거=D-063, PostgreSQL 공식 trigger·exception 문서, 로컬 pgTAP·Vitest·headless 계약·Claude Sonnet 5.5 교차 리뷰 · 고민=비공개 전환 전에 알림이 나가는 교차 리뷰 결함을 공개범위 생성 원자화로 닫았다.

## 2026-11-27 2.4.3 통합 릴리스 후보

- 병합: 운영 2.4.2 `c4ce291` 위에 카카오 인앱 로그인·결제·소셜(`1852251`), iOS Safari 15(`c5bd7d7`, `c4f7548`), 초대 OG C1(`73af93e`)을 merge commit으로 결합했다. 신규 migration 8개는 운영 적용분 뒤 `20261126090000`~`20261126140000` 순방향으로 재번호화했다.
- 추가 수정: 공통 `GoalCover`의 업로드 사진만 `object-position: center 25%`를 적용하고, 카카오 프로필 HTTP URL을 저장·표시·별도 비파괴 UPDATE migration에서 HTTPS로 승격했다. Slack 관리자 링크 기본값은 운영 주소로 교체했다.
- 검증: 전체 TypeScript·Vitest 111파일 663건, Deno 124건, pgTAP 30파일 537건, production build·Storybook build·Supabase 서버 계약 4종을 통과했다. 헤드리스 `/updates`는 HTTP 200·console error 0, 업로드 세로 사진 Storybook은 `object-position: 50% 25%`·console error 0을 관찰했다. 증거는 `.goal/runs/2.4.3-bundle/`에 있다.
- 경계: 관련 Playwright는 공용 heavy slot 대기 중이다. 독립 QA 승인·push·운영 migration·Edge Function·Vercel 배포·실기기·실결제·Slack 실제 수신은 미검증이다. pipeline artifact lint는 이번 변경과 무관한 기존 대용량 승인 핀 요약층 4건 누락으로 차단됐다.

> STAMP: 2026-11-27 KST · model=GPT-5 Codex · agent=code-builder · skills=haenael-supabase-build · 근거=standard-dev, standard-qa-methodology, 병합 대상 3브랜치, 리뷰 PASS/MINOR 5건, Next Image 공식 문서, 로컬 Vitest·Deno·pgTAP·build·headless smoke · 고민=운영 migration 이력보다 과거인 병합 파일을 그대로 두지 않고 모두 순방향 번호로 정렬했다.

## 2026-11-26 2.4.2 목표 등록 전용 알림톡

- 구현: 목표 생성 알림을 `CHEER_RECEIVED`에서 `GOAL_CREATED`로 교체했다. 인증된 원자 claim RPC가 회원 닉네임·전화번호와 목표 slug를 함께 반환하며 기존 목표당 1회 claim과 실패 흡수를 유지한다.
- 회귀 경계: 전용 템플릿 환경 변수가 없으면 목표 등록 타입만 INAPP으로 강등한다. 기존 응원 도착·환전 템플릿 설정 판정은 바꾸지 않았다.
- 검증: 표적 Deno 21건·Vitest 16건·pgTAP 13건, 전체 Deno 111건, 전체 TypeScript·Vitest 100파일/607건, 환경 계약 변이 51건, Deno check, 로컬 typegen, Next 2.4.2 production build를 통과했다. 헤드리스 `/onboarding`은 HTTP 200·console/page error 0, 비로그인 신규 API는 401이다. 증거는 `.goal/runs/2.4.2-goal-created/`에 있다.
- 로컬 전체 pgTAP은 기존 stack migration 이력 불일치와 잔존 social fixture 때문에 3건이 실패했다. 이번 목표 등록 2파일 13건은 base migration을 로컬에 직접 적용한 뒤 별도 실행해 전부 통과했다. 운영 DB에는 쓰지 않았다.
- 경계: 운영 배포·시크릿 등록·운영 migration·실 알림톡 수신은 하지 않았다. 독립 QA 판정 전 build 증거다.

> STAMP: 2026-11-26 KST · model=GPT-5 Codex · agent=code-builder · skills=haenael-supabase-build · 근거=standard-dev, 승인된 GOAL_CREATED_V1 계약, 기존 notify·welcome claim 경로 · 고민=한 통 원칙과 기존 타입 회귀 방지를 함께 지키도록 템플릿 설정을 타입별로 격리했다.

## 2026-11-26 2.4.1 목표 생성 웰컴 응원 알림톡

- 목적: 목표를 만든 회원이 시스템 첫 응원을 즉시 알림톡으로 받되, 알림 장애가 목표 생성을 막지 않게 한다. 이웃 영향 후보는 `create_goal`·웰컴 응원 트리거·기존 결제 응원 알림·notification 폴백이었고, 기존 결제 경로는 변경하지 않았다.
- 구현: 비공개 claim 테이블·`claim_welcome_cheer_notification` RPC, `/api/notifications/welcome-cheer`, `welcome-cheer-notification.ts` 템플릿 선택점, 온보딩 성공 후 best-effort 호출을 추가했다. 타인 목표·생성 5분 초과·중복 claim은 DB가 빈 결과로 거부한다.
- 증거: `.goal/runs/2.4.1-welcome-cheer/` 아래 표적 Vitest 6/6, 전체 TypeScript·Vitest 100파일/604건, pgTAP 8/8, Next 2.4.1 production build 통과. 로컬 Supabase env로 dev 서버를 올려 `/onboarding` HTTP 200·console/page error 0, 비로그인 API 401을 관찰했다.
- 경계: 첫 production-start smoke는 로컬 Supabase env 미주입으로 500이었고 제품 코드 결함으로 판정하지 않았다. env를 메모리로만 주입한 dev smoke로 재검증했다. 운영·staging 배포, 운영 DB 쓰기, 실 알림톡 수신은 수행하지 않았다.
- 산출물 린트는 이 변경과 무관한 기존 승인 핀 4건의 대용량 요약 층 누락으로 차단됐다(PRD 1건, design prototype 3건). 본 build의 코드·릴리스 변경이 만든 결손은 아니며, 단계 승격 시 컨트롤러가 핀 재계산과 함께 별도 해소해야 한다. 근거 `.goal/runs/2.4.1-welcome-cheer/pipeline-artifact-lint.log`.

> STAMP: 2026-11-26 16:4x KST · model=GPT-5 Codex · agent=code-builder · skills=haenael-supabase-build · 근거=standard-dev, Supabase 공식 server auth 문서, 기존 notify·cashout·welcome trigger, 로컬 Vitest·pgTAP·build·headless smoke · 고민=클라이언트 입력을 slug 하나로 제한하고 권한·시간·멱등은 DB 원자 claim으로 구속했다.
## 2026-11-26 2.4.x 목표 사진 사후 검토와 환영 응원 주인 화면 정합

- 오래된 `REVIEW` 사진보다 새 활성 `APPROVED` 사진이 늦게 만들어졌으면 관리자 승인을 `asset_stale`로 거부한다. 관리자 목록은 120초 만료 격리 저장소 서명 URL 또는 공개 URL로 사진을 보여 주고, 오래된 사진에는 승인 불가 상태를 표시한다.
- 목표 사진 Slack 알림에는 서명값 없이 `/admin` 링크만 포함한다. 자동 공개와 관리자 승인은 `review_source`로 구분하고, 관리자가 사진을 내리면 공개본과 격리 원본을 저장소 정리 대기열에 넣는다.
- 주인 화면의 목표 응원 수, 응원자 아바타, 응원자 목록에 환영 응원을 한 사람으로 포함한다. 클로버 금액, 환전, 업적 집계와 보낸 응원 관계 판정은 바꾸지 않았다.
- 증거: production build 종료코드 0, Vitest 106파일·643건, 변경 RPC pgTAP 3파일·84건, Playwright 소셜 2/2·분석 5/5, Deno 타입 검사 2개 함수. push·배포·운영 DB 쓰기는 실행하지 않았다.

> STAMP: 2026-11-26 14:12 KST · model=GPT-5 Codex · agent=code-builder · skills=haenael-supabase-build · 근거=독립 리뷰 1771a5e, D-060·D-061, 로컬 Vitest·pgTAP·Chromium Playwright·build · 고민=사후 검토가 새 자동 공개 사진을 되돌리지 못하게 DB와 관리자 화면을 동시에 잠갔다.

## 2026-11-26 2.4.x 마감된 친구 목표의 최근 응원 복원

- 내가 응원한 친구 목표가 `CLOSED`로 바뀌어 활성 목표 배열에서 사라져도 최근 응원을 없다고 표시하지 않는다. 목록과 상세 모두 `내가 보냄 · ‘목표명’`과 메시지를 표시한다.
- 상세의 `친구가 보냄 · 내 목표` 문구를 `PRODUCT_COPY`로 옮겼다. 기본 `npm run test:e2e`는 Chromium만 실행하고 WebKit은 CI의 명시적 프로젝트 실행으로 유지한다.
- 증거: production build 종료코드 0, Vitest 105파일·642건, pgTAP 28파일·511건, Chromium Playwright 1/1. `QA-TC-FL-04` 수치는 pgTAP 1/1, Playwright 2/2이다. push·배포·운영 DB 쓰기는 실행하지 않았다.

> STAMP: 2026-11-26 01:55 KST · model=GPT-5 Codex · agent=code-builder · skills=haenael-supabase-build · 근거=독립 리뷰 e75ac29, 로컬 Vitest·pgTAP·Chromium Playwright·build · 고민=활성 목표의 기존 표시는 유지하고 마감된 최근 응원일 때만 목표명 맥락을 복원했다.

## 2026-11-26 2.4.x 친구가 보낸 최근 응원 맥락 복원

- `my_friend_goals`가 최근 응원의 목표 제목을 반환한다. 방향이 `RECEIVED`면 응원 목표가 친구의 활성 목표 목록에 없어도 카드와 상세에 `친구가 보냄 · 내 목표 ‘목표명’`을 표시한다.
- `SENT` 방향의 대표 목표 정렬은 유지한다. 친구에게 활성 목표가 없더라도 받은 최근 응원은 카드에서 사라지지 않는다.
- pgTAP은 친구가 로그인 회원 목표에 보낸 응원의 방향·목표 ID·제목·메시지를 한 계약으로 고정했다. 환영 응원 제외 시험은 목표 생성 트리거의 환영 응원을 명시적 픽스처로 사용한다. 프로필 아바타 숫자 리터럴은 디자인 토큰으로 옮겼다.
- 증거: production build 종료코드 0, Vitest 105파일·640건, pgTAP 28파일·510건, Chromium Playwright 1/1, 디자인 토큰 337파일·신규 위반 0. WebKit 전용 프로젝트는 등록했으나 이 호스트의 런타임 의존성 부재로 미검증이며 CI 대상이다. 운영 배포·운영 DB 쓰기·push는 실행하지 않았다.

> STAMP: 2026-11-26 01:36 KST · model=GPT-5 Codex · agent=code-builder · skills=haenael-supabase-build · 근거=독립 리뷰 6b6b491·cc62374, D-050, 로컬 Vitest·pgTAP·Chromium Playwright·build · 고민=최근 응원 목표가 친구 목표 배열 밖이어도 방향과 내 목표명을 함께 보여 주어 사실을 숨기지 않되 친구 대표 목표 링크는 유지했다.

## 2026-11-26 2.4.x 분석 동의 계정 격리와 결제 오류 보정

- D-054에 따라 비회원 분석 동의 배너를 제거하고, 로그인 회원의 인증·동의 조회를 루트 Provider 한 곳으로 합쳤다. 브라우저 거부만 계정에 이전하며 허용은 복사하지 않는다. 로그아웃은 브라우저 동의와 분석 쿠키를 함께 지운다.
- 배너 규칙을 전용 CSS 파일로 분리해 `globals.css`를 5,116줄로 제한했다. 정의된 글자 크기·그림자 토큰을 사용하고 Meta 픽셀 제거 결정 D-059를 유지했다.
- 주문 생성 전 일반 오류는 출금 가능성 문구 없이 재시도를 안내한다. 회원 닉네임이 비어 있으면 익명 응원만 가능하고 익명 선택을 해제할 수 없다.
- 증거: production build 종료코드 0, Vitest 105파일·638건, Deno 15파일·119건, pgTAP 28파일·509건, Playwright 분석 동의 5/5와 친구 정합 1/1, 디자인 토큰 337파일·신규 위반 0. 비회원 배너·Google·Microsoft·Facebook 요청은 모두 0, 공용 기기 B 계정 동의는 null이었다. 운영 배포·운영 DB 쓰기·push·실결제는 실행하지 않았다.

> STAMP: 2026-11-26 01:17 KST · model=GPT-5 Codex · agent=code-builder · skills=haenael-supabase-build · 근거=독립 리뷰 51e462d·80ad061, D-054·D-059, 로컬 Vitest·Deno·pgTAP·Playwright·build · 고민=브라우저의 허용 선택을 다른 계정으로 복사하지 않으면서도 명시적 거부는 계정 전환 전까지 보수적으로 유지했다.

## 2026-11-26 2.4.x 친구 목표·응원·프로필 이미지 정합

- `my_friend_goals`가 `recent_message_goal_id`를 반환하고 해당 목표를 대표 카드 첫 항목으로 정렬한다. 최근 메시지가 없는 경우 최근 확정 응원 시각, 목표 생성 시각 순으로 대표 목표를 고른다. `my_friend_page`도 같은 계약을 상속한다.
- 상세 최근 응원은 현재 목표와 같은 경우에만 표시하고, 양방향 응원 이력에 `goal_id`와 `goal_title`을 추가했다. 응원 수, 아바타, 워드맵은 모두 환영 응원을 제외한다.
- 카카오 `http` 프로필 주소는 OAuth 저장, 웹 렌더, 기존 데이터 백필에서 `https`로 바꾼다. 이미지 로드 오류는 이니셜로 대체한다. 시안 이탈 사유: 실사용자 세로 사진. 상세 가로 띠를 88px 원형 아바타와 이름으로 교체했다.
- PRD v0.5.1 E18은 Deno에서 목표 재조회 없이 승인 RPC 호출, pgTAP에서 주문 뒤 목표 `CLOSED` 전환 뒤 payment `DONE`, cheer `CONFIRMED`, 원장 `EARN` 1건으로 고정했다.
- 증거: 로컬 production 모드 build 종료코드 0, Vitest 105파일 632건, Deno 15파일 119건, pgTAP 28파일 509건, Playwright 1/1과 아바타 `naturalWidth=480`, `currentSrc https=true`, 디자인 토큰 336파일·신규 위반 0. 운영 배포·운영 DB 쓰기·push·실결제는 실행하지 않았다.

> STAMP: 2026-11-26 00:40 KST · model=GPT-5 Codex · agent=code-builder · skills=haenael-supabase-build · 근거=운영 DB 재현 독립 조사, 승인 시안 belong clean frame, PRD v0.5.1 E18, 로컬 pgTAP·Vitest·Deno·Playwright·build · 고민=친구 단위 최근 메시지를 목표 단위 카드에 섞지 않고, 실사용자 세로 사진을 잘라 보이는 시안 구조만 승인 사유를 남겨 교체했다.

## 2026-11-25 2.4.x 간편결제·응원 신뢰 경계와 소셜 화면 보정

- `TossClient`가 결제수단 원문과 `easyPay`를 보존하고, `toss-confirm`·webhook이 카드와 provider가 확인된 간편결제를 같은 응원 확정 경로로 처리한다. 미지원 수단의 자동 취소·감사 기록은 유지하고, 취소 또는 감사 기록 실패는 `SLACK_FEEDBACK_WEBHOOK_URL` 우선 운영 알림에 주문번호·금액·사유를 보낸다.
- `cheer-order`는 요청 본문의 표시 이름을 폐기하고 인증 회원의 `member.nickname`만 RPC에 전달한다. 화면은 이름 입력 대신 고정 이름과 익명 체크박스를 렌더링한다.
- 결제 오류 문구는 승인 전 취소·거절, 승인 상태 불명·네트워크, 자동 취소 완료, 수동 대사가 필요한 상태를 구분한다. 결제 성공 주소가 이미 목표 URL로 정리된 뒤 Next.js 내부 링크가 같은 URL 이동을 생략하던 원인을 확인해 목표 복귀를 문서 이동 링크로 바꿨다.
- 친구 목록은 최근 응원 메시지까지 단일 상세 링크다. 초대 공유 안내의 `margin-top:-2.5625rem`을 제거했다. social E2E의 시각 검증 도우미를 `e2e/support/visual-assertions.ts`로 분리해 5천 줄 파일은 19줄 줄였다.
- 증거: `npm test` 101파일·613건, Deno 15/15, `npm run build` 종료코드 0, design-token 검사 파일 327개·신규 위반 0, 로컬 Playwright 1/1, 360·390·430px 캡처 3장, fixture DB·Auth·Storage 잔존 0. 운영 결제·운영 DB·배포·push는 실행하지 않았다.

> STAMP: 2026-11-25 20:47 KST · model=GPT-5 Codex · agent=code-builder · skills=haenael-supabase-build · 근거=운영 주문 29 관찰, 토스페이먼츠 결제 승인·간편결제 공식 문서, 로컬 단위·Deno·build·헤드리스 Chromium · 고민=승인 완료와 응원 확정을 분리해 보상 실패를 숨기지 않고, 표시 이름 신뢰 경계를 서버 회원 데이터로 닫았다.

## 2026-11-25 2.4.x 카카오톡 인앱 로그인 복귀

- 카카오 로그인 진입을 `KakaoLoginLink`·`startKakaoLogin`으로 통합했다. `KAKAOTALK` UA는 외부 브라우저 안내 뒤 `openExternal` 스킴을 시도하며, 실패 시 `external_browser=1` 기존 OAuth로 진행한다. `/auth/kakao/start`도 직접 접근을 외부 안내 화면으로 보낸다.
- `claim_kakao_oauth_callback` service-role RPC와 SHA-256 claim 테이블을 추가했다. 동일 code의 두 번째 callback은 EF·`verifyOtp`를 호출하지 않고 원래 화면으로 복귀한다.
- 온보딩은 Auth 초기·갱신 이벤트와 focus·visibility 복귀에 세션을 재조회하고, 기존 save intent 자동 저장을 정확히 한 번 실행한다.
- 증거: TypeScript·전체 Vitest 101파일 609건, pgTAP 8건, DB 동시 claim 8건 중 true 1·false 7, Playwright 2건, design-token 신규 위반 0, lint exit 0, Next production build exit 0. 운영 배포·main push는 하지 않았다.

> STAMP: 2026-11-25 17:57 KST · model=GPT-5 Codex · agent=code-builder · skills=haenael-supabase-build · 근거=운영 edge_logs 원인 증거, Supabase Auth 공식 문서, Kakao UA 공식 문서, 로컬 pgTAP·동시성·헤드리스 E2E · 고민=공식 문서에 없는 스킴을 단독 성공 경로로 두지 않고 기존 OAuth fallback을 보존했다.
## 2026-11-25 운영 배포 관측·읽기 전용 회귀 계약

- Vercel provider 검사는 `env pull`로 Production 값을 임시 메모리 경로에 받아 필수값의 빈 문자열과 암호문 블롭 형태를 이름·사유만으로 거절한다. Kakao JS 키도 필수 계약에 편입했고 변조 시험은 암호문 샘플을 `INVALID ... reason=encrypted_blob`으로 검출했다.
- 운영 읽기 전용 E2E는 `/api/health` 2.4.0, 공개 목표의 결제 CTA 활성·결제 시트 반응, Kakao SDK 초기화, iPhone·Android KakaoTalk UA hydration, 기존 환전 무쓰기 경로를 한 회차에서 검사한다. 최종 운영 실행은 3/3 통과했고 실결제·제품 쓰기는 없었다.
- 브라우저 Supabase 요청에 `x-app-version`과 `x-app-deploy`를 붙였다. REST·Auth·Storage gateway preflight가 두 헤더를 허용함을 운영에서 관찰했고, 브라우저가 호출하는 goal-cover·profile Edge Function 공용 CORS와 회귀 시험을 함께 갱신했다.
- GitHub Actions 실패 시 `SLACK_WEBHOOK_URL`로 실행 SHA·URL을 알리는 단계를 추가했다. 현재 권한으로 저장소 secret 목록 조회가 403이라 실제 secret 존재와 알림 전송은 미검증이며, push·배포는 하지 않았다.
- 검증: production build·Safari 15 postbuild PASS, Vitest 99파일·600건, QA mutation 52/52, Deno CORS 12/12, 운영 E2E 3/3, 로컬 dev `/how` HTTP 200·console error 0. Vercel provider 실조회는 이 worktree에 `.vercel/project.json`이 없어 미검증이다.

> STAMP: 2026-11-25 23:43 KST · model=gpt-codex/GPT-5 · agent=code-builder · skill=haenael-supabase-build · 근거=Vercel env pull 계약·운영 Playwright·Supabase CORS preflight·Vitest·Deno·headless smoke·Supabase/Playwright 공식 문서 · 고민=비밀값을 출력하지 않으면서 값 손상과 배포 식별을 자동 검출하고, 실제 결제 없이 운영 공개 경로의 반응만 관찰했다.

## 2026-11-25 iOS Safari 15 번들 호환성

- Next.js 16.4.6 기본 타깃 Safari 16.4+를 유지하던 수정 전 production 번들에서 class static block `static{` 1건을 재현했다. 이 구문은 Safari 16.4 미만에서 파싱 실패하여 hydration 전체를 막는다.
- Next.js 공식 Supported Browsers 방식대로 `web/package.json` `browserslist`를 Chrome 111·Edge 111·Firefox 111·Safari 15·iOS Safari 15로 고정했다. 런타임 폴리필이 필요한 신규 API는 없어 공식 폴리필 진입점은 추가하지 않았다.
- `postbuild` 문법 계약을 추가해 `.next/static` 전체에 `static{`·정규식 lookbehind가 다시 들어오면 빌드를 실패시킨다. 검사기는 수정 전 번들을 대상으로 exit 1, 수정 후 36개 청크를 대상으로 forbidden 0·exit 0을 냈다.
- 검증: production build·postbuild exit 0, Vitest 98파일·598건, 단위·보안 typecheck, oxlint exit 0. 로컬 dev `/how`는 HTTP 200·headless Chromium console error 0. 로컬 랜딩 `/`는 Supabase public 환경변수 미설정으로 HTTP 500이어서 실제 로그인·응원 화면과 iOS Safari 15 실기기는 미검증이다. push·배포는 하지 않았다.

> STAMP: 2026-11-25 22:22 KST · model=gpt-codex/GPT-5 · agent=code-builder · skills=investigate·verify · 근거=Next.js Supported Browsers(https://nextjs.org/docs/architecture/supported-browsers)·WebKit Safari 15 JS 기능(https://webkit.org/blog/11989/new-webkit-features-in-safari-15/)·수정 전후 번들·Vitest·headless smoke · 고민=Next 공식 타깃 설정만으로 문법을 낮추고, 재발은 산출 청크 전수 계약으로 차단했다.

## 2026-11-21 2.3.2 카카오톡 초대 수정

- web/next.config.ts CSP connect-src 에 https://kapi.kakao.com 추가(043203e), form-action 에 sharer.kakao.com·accounts.kakao.com 추가(11-21, staging 실측으로 043203e 만으로는 공유창 미열림 확인). security-headers 단위 시험 07·08.
- e2e QA-TC-INV-KAKAO-01 추가, VERSION·package 2.3.2, RELEASE.md 2.3.2 매니페스트, CHANGELOG 2.1.2~2.3.1 보충(34c3dd1). Vitest 98파일·596건, tsc 0.
- staging 은 카카오 JS 키를 build-env 로 넣어 배포(공용 Preview env 미변경). 기록 공백: 이 로그는 11-12 이후 2.2.1~2.3.1 을 적지 않았다. 그 기간 기록은 RELEASE.md 와 session-state.v2.md 에 있다.

> STAMP: 2026-11-21 KST · model=Claude Opus 5.5 · agent=controller · 근거=회장 11-20·11-21 카카오 초대 지적, vercel env ls, red run

## 2026-11-12 독립 검증 8차 F-3·F-4 보정

- 성장 화면 목표 문맥 소제목의 강제 왼쪽 정렬을 제거해 승인 시안처럼 가운데 정렬하고, `SMOKE-01`에 computed `text-align:center` 단언을 추가했다.
- Vercel preview 빌드는 `robots.txt`를 전체 `Disallow: /`로 반환하고 production은 기존 공개·비공개 경로 정책과 sitemap을 유지한다. `/privacy` 목차·본문 링크는 `--tap-min-size` 44px를 사용한다.
- source `a74f33ba132176f32003104ab3456406e7d99a0d`를 격리 staging에 배포했다. health sourceSha 일치, staging robots HTTP 200·전체 차단, `/privacy` 9폭 누름·글자·넘침·콘솔 위반 0을 확인했다.
- Vitest 93파일·565건, design-token lint 신규 0, 전체 staging 회귀 45/45가 통과했다. 결제 기능 비활성 복구 HTTP 503과 DB·Auth·Storage fixture 잔존 0을 확인했다. 운영 배포·main push·독립 검증은 하지 않았다.

> STAMP: 2026-11-12 14:26 KST · model=GPT-5 Codex · agent=code-builder · skills=haenael-supabase-build · 근거=독립 검증 8차 F-3·F-4, staging health·robots, `/privacy` 9폭, 전체 회귀 · 고민=production 검색 정책을 보존하면서 preview의 색인만 확실히 막고 승인 시안의 가운데 정렬을 자동 회귀 계약으로 고정했다.

## 2026-11-12 검색 노출 제어·GA4 제품 이벤트 전달 보정

- Next.js App Router metadata route로 `robots.txt`와 `sitemap.xml`을 추가했다. 검색 허용은 랜딩·이용안내·이용약관·개인정보처리방침·아동 안전 정책으로 한정하고, 인증·관리자·API·결제·환전·친구·마이페이지·온보딩·워드맵과 공개 목표 `/g/<slug>`는 차단했다. 공개 목표는 닉네임·목표·응원 메시지 노출 정책 결정 전까지 sitemap에서도 제외한다.
- 루트 metadata에 네이버 사이트 소유 확인 값을 추가했다. GA4의 `wordmap_shared`, `wordmap_viewed`, `cashout_initiated`는 초기 React effect가 GA `config`보다 먼저 실행되면 목적지 없이 `dataLayer`에 들어가던 것이 미전송 원인이었다. 이벤트를 측정 ID 설정 완료 전 전용 대기열에 보관하고 `config` 직후 flush하도록 고쳤으며, 분석 동의 거부 시 대기열을 비우고 전송하지 않는 기존 계약을 유지했다.
- 가입과 로그인 callback은 GA4 권장 이벤트 `sign_up`, `login`을 각각 한 번만 표시하고, 동의가 있는 안전 경로에서만 전송한다. 검색 metadata와 다섯 이벤트 호출·초기화 순서·동의 거부 경계를 단위 시험으로 고정했다.
- 제품 커밋 `c67cde47349aa496d20c756b93c6b3d6b33a8d7f`에서 Vitest 93파일·563건, TypeScript, design-token lint 신규 위반 0이 통과했다. Vercel staging의 health `sourceSha`가 같은 값을 반환했고 `/robots.txt`, `/sitemap.xml`, `/`가 HTTP 200으로 정확한 차단 목록·공개 URL 5개·네이버 확인 meta를 제공했다.
- 전체 staging 회귀 첫 실행은 제품 assertion 없이 `OPS-ALERT-01` 30초, `QA-TC-LG-01` 45초 timeout으로 43/45였다. 허용된 환경성 재실행은 45/45, unexpected 0, flaky 0이며 결제 복구 HTTP 503과 DB·Auth·Storage fixture 잔존 0을 확인했다. 운영 배포·main push·Search Console 및 네이버 Search Advisor 제출·독립 검증은 하지 않았다.

> STAMP: 2026-11-12 14:53 KST · model=GPT-5 Codex · agent=code-builder · skills=haenael-supabase-build · 근거=그로스 검색등록·이벤트 점검표 해낼게 행, 제품 호출 경로·단위시험, staging curl·health, 전체 회귀 r2 · 고민=공개 검색 표면을 법적 정적 페이지로 제한하면서 분석 동의 이전 초기 이벤트도 유실 없이 보류하도록 했다.

## 2026-11-09 W-12 격리 staging 환전 환경 게이트

- 일반 Vercel Preview는 계속 환전을 거부한다. 정확한 격리 Supabase origin, 서버 전용 opt-in, 전용 회원 allowlist, 전용 암호화 키와 지문 키가 모두 맞을 때만 신청 경로를 연다.
- 격리 staging은 운영 이름의 키를 읽거나 fallback하지 않고, Production과 로컬은 기존 키 이름과 allowlist 동작을 유지한다. 운영 Supabase origin, 잘못된 protocol·host, 부분 설정, 빈 allowlist, 타 회원은 기본 거부다.
- 격리 staging의 환전 요청은 기존 `create_cashout_request` RPC로 `REQUESTED`까지만 만들며 외부 notify Edge Function은 호출하지 않는다. 지급 승인·정산 동작과 DB schema·RPC는 변경하지 않았다.
- 전용 값은 후속 staging 배포 한 건의 process environment에만 일회 주입하고 Vercel 프로젝트의 공용 Preview 환경에는 등록하지 않는다. 이 구현 단위에서는 키 생성·등록, 배포, 운영 DB 쓰기를 하지 않았다.

> STAMP: 2026-11-09 KST · model=gpt-5-codex · agent=code-builder · skills=haenael-supabase-build·verify · 근거=D-053, W-12 기존 서버 환경 게이트, 환전 Server Action·알림 경계, 관련 단위시험·격리 로컬 Supabase 실패 관찰 · 고민=일반 Preview 차단과 Production 키 경계를 보존하면서 특정 staging 배포만 최소 예외로 분리했다. 실제 로컬 신청은 동의 배너 상태 전환 실패로 미검증이다.

## 2026-11-09 G7 친구 fixture 순서 독립성과 결제 성공·단어 성장 상태 분리

- 동시 친구 수락 검사는 실행 전 owner와 두 수락 계정 사이의 관계 행을 각각 저장한다. 성공 1건·사용 처리 1건·관계 1건·정확한 `accepted_by`와 `accepted_at` 단언은 유지하고, `finally`에서 이번 초대가 만든 관계만 삭제하거나 원래 필드를 정확히 복원한다. 제품의 자동 친구 연결은 변경하지 않았다.
- 결제 성공과 단어 성장 화면을 한 페이지의 동시 카드에서 두 개의 실제 UI 상태로 분리했다. 성공 화면의 기존 친구 목표 링크를 누르면 단어 성장 상태로 전환하며, 새 route나 결제 처리는 추가하지 않았다.
- 단어 성장 상태는 승인 prototype의 back header, 목표 커버, 실제 누적 워드맵과 수치, `조용히 응원하기` CTA, 피드백, 하단 4탭을 기존 목표·응원·탭 경로에 연결했다. 방금 보낸 실제 문구와 확정 응원의 단어 적립은 그대로 표시한다.
- 로컬 관련 Vitest 7/7, TypeScript, Next.js production build가 모두 종료코드 0이다. 실제 Next.js·Supabase에서 `CC-01 → QA-TC-FD-03 → ORDER-ATTR-01 → G4-FRIEND-HISTORY-01`을 workers 1·retries 0으로 실행해 4/4 통과했고 DB·Auth·Storage fixture 잔존은 0이었다.
- 로컬 DONE 결제 fixture의 390px 화면에서 성공 상태만 먼저 보이고 클릭 뒤 성장 상태만 보이는 전환을 관찰했다. 목표 커버 HTTP 200·`complete=true`·`naturalWidth=390`, 실제 워드맵·응원 문구·기존 CTA 링크·하단 탭, 가로 overflow 0, console error 0을 확인했다. Auth·member·goal·payment·cheer fixture는 전부 0건으로 정리했다. 전체 45건 회귀와 1024·1440px 판정은 후속 동결 QA 범위라 실행하지 않았다.

> STAMP: 2026-11-09 17:00 KST · model=gpt-5-codex · agent=code-builder · skills=haenael-supabase-build · 근거=D-051, 승인 prototype paysuccess·dopamine, G7 최종 QA 실패 로그, 로컬 Vitest·TypeScript·Next.js build·Playwright·DONE fixture·390px 동일폭 대조 · 고민=결제 계약과 자동 친구 연결은 그대로 두고 테스트 fixture와 승인된 UI 상태 전환만 보정했다.

## 2026-11-07 G4 social Playwright 분석 동의 상태 격리

- `social-web-first.spec.ts`만 현재 분석 동의 저장 키와 타입을 재사용해 테스트 시작 전 `denied`를 설정한다. Playwright 기본 context, 인증용 context, 비회원 page 생성 경계를 중앙 initializer로 연결했다. 분석 동의 자체를 검증하는 `analytics-consent.spec.ts`와 제품 코드는 변경하지 않았다.
- staging 표적 실행은 `MY-01`, `QA-TC-LG-03`, `QA-REVERIFY-FLOW-01A` 3/3, retries 0이다. 종료 로그에서 fixture DB/Auth/Storage/cleanup queue 전 범주 0을 관찰했고 TypeScript 검사도 종료코드 0이다.
- staging 재배포·push·전체 social 43건 재실행은 하지 않았다.

> STAMP: 2026-11-07 07:09 KST · model=gpt-5 · agent=code-builder · skills=haenael-supabase-build · 근거=G4 staging 재QA 40/43 보고, 제품 consent 저장 계약, staging Playwright 표적 3건·fixture cleanup · 고민=분석 동의 기능 검증은 그대로 두고 관계없는 social suite만 결정된 동의 상태로 격리했다.

## 2026-11-07 G4 staging QA 결함 3종 로컬 보정

- 분석 동의 배너의 개인정보 상세 링크를 44px 이상 touch target으로 만들고, 배너가 receiver 하단 탭의 높이·safe-area·16px 간격만큼 위에 위치하도록 실제 레이아웃을 수정했다. 배너를 닫거나 강제 클릭하지 않은 상태에서도 하단 탭과 상세 링크를 함께 조작할 수 있다.
- GA4 로더는 `NEXT_PUBLIC_GA_MEASUREMENT_ID`가 없으면 fail-closed하는 기존 구현을 유지했다. Vercel Production에는 키가 있고 Preview에는 없음을 값 출력 없이 확인했으며 `.env.example`에 public 환경변수 이름을 추가했다. Meta·Microsoft Clarity의 기존 동의 후 로드와 민감 경로 차단은 변경하지 않았다.
- 검증은 전체 단위·타입 검사 87파일·517건, 표적 단위 2파일·12건, QA mutation 51/51, headless Chromium 분석 동의 E2E 3/3, 360·390·412·600·700·780·820·900·1000px ergonomics 9/9, Next production build 종료코드 0이다. 9개 폭에서 44px 미만 누름 0, 가로 overflow 0, active coverage 100%, fixed overlap 0을 관찰했다.
- staging 배포·재QA·push·운영 변경은 실행하지 않았다. staging의 `NEXT_PUBLIC_GA_MEASUREMENT_ID` 설정과 재배포 뒤 정식 회차 재검증이 남아 있다.

> STAMP: 2026-11-07 06:37 KST · model=gpt-5 · agent=code-builder · skills=haenael-supabase-build · 근거=staging QA first failures, Vercel 환경변수 이름 대조, Vitest·QA contracts·Next build·headless Chromium·mobile ergonomics · 고민=분석 기대값을 낮추지 않고 제품 레이아웃 결함과 Preview public 설정 누락을 분리했다.

## 2026-11-07 G4 로컬 통합

- `integration/g4-release`에서 G4 기준선 `ab0cedd2beece83672f2bc6d51bc2b1404c089d2`와 `origin/main` `e0a9f30c0cd991bdd53fab97b15d8b7c54573b83`을 `--no-ff`로 통합했다. 충돌은 CHANGELOG, RELEASE, package manifest·lockfile, 결제 성공 화면, 개인정보처리방침 6곳이었다.
- 릴리스 문서는 미승인 `2.1.0` 후보와 운영 `2.0.1` 광고 전환 패치를 시간순으로 모두 보존했다. package version은 상위 후보인 `2.1.0`을 유지했다.
- 결제 성공 화면은 G4의 오류 코드 매핑과 main의 `PurchaseConversion`을 결합했다. 개인정보처리방침은 중앙 카피 모듈을 유지하면서 GA4·Clarity·Meta의 수집 항목, 목적, 거부 방법, 국외 처리를 추가했다.
- 독립 코드리뷰가 찾은 결제·분석 경계를 보정했다. `lease_payment_conversion`은 DONE·`paymentKey` 검증과 비관적 락(`SELECT ... FOR UPDATE`) 뒤 만료 가능한 pending을 발급한다. 브라우저의 gtag/fbq 로컬 큐 적재는 provider transport receipt가 아니므로 `ack_payment_conversion`을 호출하지 않는다. 실패·성공 미확인 pending은 만료 후 재예약하고 주문별 event id를 고정한다. 전달 계약은 at-least-once transport와 GA4 `transaction_id`·Meta `eventID` provider dedupe이며 외부 exactly-once를 주장하지 않는다. `ack_payment_conversion`은 transport receipt를 검증할 수 있는 미래의 신뢰 가능한 서버 전송자만 사용한다.
- GA4·Microsoft Clarity·Meta 픽셀은 명시적 분석 동의 뒤에만 안전 경로에서 로드·전송한다. 동의 상태 저장·철회·분석 쿠키 삭제를 지원하며 `/payment`·`/invite` 민감 경로의 새 document navigation 차단을 유지한다. 개인정보처리방침은 도구별 전송 항목, 수령자 연락처, 국가·시기·방법, 목적, 보유기간, 거부·철회 방법을 현재 구현 범위로 고지한다.
- 검증 수치는 pgTAP 23파일·460건, lease 동시 호출 2라운드·20건에서 각 true 1·false 9·error 0, assertion 의도적 실패 fixture 내부 종료코드 1·fixture 1/1, `toss-confirm` Deno 5/5, QA 계약 mutation 51/51, 프론트 단위·타입 검사 87파일·517건, Next production build 종료코드 0, headless Chromium consent 2/2다. 독립 재리뷰는 아직 실행하지 않았다.
- 로컬 Supabase를 연결한 `npm run dev`에서 headless Chromium으로 `/privacy`, 위조 결제 성공 URL, `/invite/private-token`을 열었다. 모두 HTTP 200, console error 0, page error 0, 외부 분석 요청 0이고 각각 개인정보방침·결제 오류·무효 초대 UI를 렌더했다. 개발 서버와 로컬 Supabase는 종료했고 DB backup은 보존했다.
- GitHub Actions, 운영 배포, 운영 DB 쓰기, Kakao·Toss 외부 callback은 실행하지 않았다.

> STAMP: 2026-11-07 04:43 KST · model=gpt-codex/gpt-5 · agent=code-builder · skills=haenael-supabase-build · 근거=D-049·D-044, delegate-g4-integration, 독립 코드리뷰, pgTAP·동시성·QA contracts·Vitest·Next build·headless Chromium · 고민=양쪽 릴리스 신원을 보존하면서 결제 전환의 원자 claim과 민감 URL 비수집 경계를 배포 계약까지 일치시켰다.

## 2026-11-06 G4-QA 독립 코드리뷰 반려 보정

- 법적 링크가 화면에는 있었지만 `LEGAL_EXPOSURE.my="none"`을 우회해 직접 렌더링되던 P1을 수정했다. 승인 prototype 계약대로 정본을 `link`로 바꾸고, `MyPageOverview`가 그 모드일 때만 `LegalLinkList`를 렌더링한다.
- 환전 계약 lint가 소비 컴포넌트와 생성 카피를 합친 문자열만 검색하던 P2를 수정했다. 최초 실패 9건의 생성 카피 key와 실제 `PRODUCT_COPY` binding을 소스별·JSX 위치별로 검증하고, baseline·binding 제거 6건·유효 key 교환 1건·생성 카피 훼손 6건을 각각 기대한 FAIL id까지 대조한다.
- G4-QA-02 exact verify exit 0, Vitest 82파일·484건, mutation 22/22, staging 환경 production build exit 0이다. staging DB를 연결한 로컬 production Chromium에서 계약이 충돌하던 `QA-TC-LG-02|QA-TC-LG-03`을 함께 통과시키고 fixture cleanup 0을 확인했다.
- production/main 배포, 운영 DB 변경, CI 실행은 없다.

> STAMP: 2026-11-06 17:30 KST · model=gpt-codex/gpt-5 · agent=code-builder · skills=haenael-supabase-build, verify, review · 근거=독립 code-reviewer P1/P2, 승인 prototype v3, current HEAD Vitest·mutation·Next build·Playwright · 고민=정본 값과 소비 binding을 각각 끊어도 계약 위반이 검출되게 했다.

## 2026-11-06 G4-QA first sweep batch fix

- `test:qa-contracts`의 카피 9건은 제품 문구 누락이 아니라 `f79a7e3` 카피 중앙화 이후 검사기가 생성 카피 모듈을 읽지 않은 것이 원인이었다. 검사 입력과 status template binding을 보정했고, 뒤이어 드러난 `selection-check` prefix 레지스트리 누락도 정본에 등록했다.
- PW-02는 fixture 23명과 승인 계약의 8/20 접기 정책에 맞췄다. MY-01은 기대 문구가 fixture에 없던 데이터를 보정했다. LG-03은 제품 누락이어서 마이페이지에 법적 링크 3개를 복구했다. SP-04는 로딩 스피너의 회전 경계를 32px wrapper로 containment했다.
- `cd web && npm run test:qa-contracts && npm test` exit 0, 82파일·483건 통과. staging env production build exit 0. staging DB 연결 로컬 production Playwright `PW-02|MY-01|QA-TC-LG-03|QA-TC-SP-04` 4/4 통과, cleanup 0. dev landing smoke는 HTTP 200, CTA visible, horizontal overflow 0, console error 0이다.
- 승인 캡처와 current HEAD의 landing·goal management·my page를 대조했다. 기능·상태 누락은 보정했고, 배치·간격·색·형태·폰트 차이는 `.goal/demos.md`에 추천과 캡처 쌍을 남겨 회장 판정 대기로 분리했다. 전역 13px 확대와 baseline 재작성은 하지 않았다.
- production/main 배포, 운영 DB 변경, CI 실행은 없다. G4-AUTH/G4-PAY 상태도 건드리지 않았다.

> STAMP: 2026-11-06 16:50 KST · model=gpt-codex/gpt-5 · agent=code-builder · skills=haenael-supabase-build, verify · 근거=승인 prototype v3, current HEAD 로컬 Playwright·Vitest·Next build, first sweep summary · 고민=제품 누락과 stale fixture·검사기 누락을 분리해 승인 표현을 자동 복구하지 않았다.

## 2026-10-28 S3 독립 코드검토 P1 보완, 독립 QA 대기

- 친구 목표 상세 UI 클릭 직전의 인증 HTTP 사전 요청을 제거했다. 01A는 친구 목록 DOM, 실제 Link 클릭, 최종 URL, 상세 DOM과 목표 제목으로 cold UI navigation을 검증한다.
- F6 정식 verify에 staging `PAYMENTS_ENABLED` 활성화, 전체 Playwright 실행, 종료 처리의 비활성화, HTTP 503 `payments_disabled` 검사를 한 수명주기로 고정했다.
- 최종 E2E SHA-256은 `a5b18a71ed2e3601ed2f29a5e427e5e7ec85c354c0f50a80c76b462598922234`다. 전체 Chromium 17/17, 실패 0, skip 0, exit 0이며 테스트 실행 식별자 `1793117012267` 정리 계수는 모두 0이다.
- 결제 설정 복구 rc 0, 비활성화 확인 503, 외부 결제 호출 0이다. 제품 `web/src`, staging deployment, 운영 환경은 변경하지 않았다.
- v9는 실행 위치를 `web`로 잘못 지정해 정식 명령의 `cd web`이 테스트 시작 전에 실패했다. staging 설정은 바뀌지 않았고, 저장소 루트에서 재실행한 v10만 최종 증거로 채택했다.
- 로그는 `docs/qa/evidence/v2-goal-20261027/S3/logs/haenael-s3-f6-full-v10-gpt-codex-20261028-0055.log`, 데모 허브는 같은 S3 폴더의 `index.html`이다. 독립 QA 전 S3 closed를 선언하지 않는다.

> STAMP: 생성 2026-10-28 01:11 KST. 모델 gpt-codex. 에이전트 code-builder. 스킬 haenael-supabase-build. 근거는 S3 독립 코드검토 P1, staging Playwright·Supabase, prototype v3.0.0이다. 독립 QA 대기, production 미반영.

## 2026-10-27 S3 친구 초대 전체 E2E, 독립 QA 대기

- 기존 `web/e2e/social-web-first.spec.ts` 안에서 S3 happy path와 거부 경계를 분리했다. happy path는 초대 생성·링크·다른 계정 수락·친구 목록·친구 목표를 실제 UI/API/DB로 검증하고 5단계 PNG를 남긴다. 거부 경계는 잘못된 owner·PRIVATE·REMOVED의 HTTP 404와 비인증 307→landing 200·금지 DOM 0을 보존한다.
- F5 명시 verify는 7/7, skip 0, exit 0이다. 최신 전체 Chromium 회차는 17/17, 실패 0, skip 0, exit 0이다. 최종 namespace `1793090343902`는 DB/Auth/Storage/profile cleanup 전 항목 0이다.
- 관리자 검수 locator는 고정 제목을 버리고 DB의 현재 goal title·owner와 exact asset ID 검증을 연결했다. 최종 회차는 `goalId 669`, asset `102dd934-0c78-4c2a-bbd5-47b3907ba11f`, 승인 CTA visible, 승인 뒤 같은 asset `APPROVED`와 public Storage 69,612 bytes를 확인했다.
- 정리 실패 원인은 승인 asset보다 reviewer member 삭제가 먼저 처리돼 `reviewed_by=NULL`이 상태 제약을 깨뜨린 것이었다. teardown이 namespace goal cover asset을 먼저 삭제하도록 바꿨고, 실패 namespace `1793089655551`도 exact email/goal/payment/asset 범위로 Auth·DB·Storage 0을 재확인했다.
- staging `PAYMENTS_ENABLED`는 ORDER-ATTR 검증 동안만 임시 활성화했다. 종료 시 false 복구 rc 0과 HTTP 503 `payments_disabled`를 확인했고 Toss 호출·실결제는 없었다.
- S3는 제품 `web/src`를 변경하지 않았다. 제품 SHA는 S2 최종 staging과 같아 78파일·439/439 회귀를 재사용했으며 unit 전량을 다시 돌리지 않았다. E2E SHA-256은 `0798c5770875d0eb43801eddd4084f6c5eb15160fcdbbcfdeb6a2f4f34011d7a`다.
- 증거 허브는 `docs/qa/evidence/v2-goal-20261027/S3/index.html`, source manifest는 같은 폴더의 `source-manifest.json`이다. builder 판정은 독립 QA 대기이며 S3 closed가 아니다. production·운영 DB·과금·커밋·STATE 수정은 없다.

> STAMP: 생성 2026-10-27 17:46 KST. 모델 gpt-codex. 에이전트 code-builder. 스킬 haenael-supabase-build. 근거는 prototype v3.0.0, staging Playwright·Supabase Auth/API/DB/Storage, S2 최종 제품 소스와 회귀다. 독립 QA 대기, production 미반영.

## 2026-10-27 S2 프로필·커버 실제 쓰기 검증, 독립 QA 재검수 대기

- 기존 구현을 확인한 결과 `/my` 프로필 이름·소개·사진, semantic preset 커버, 실제 Storage 커버 업로드와 관리자 승인 경로가 이미 제품에 연결돼 있었다. 제품 소스는 바꾸지 않고 `web/e2e/social-web-first.spec.ts`에 실제 흐름의 영속성·DB·Storage assertion과 단계별 캡처만 보강했다.
- F3는 MY-01과 PW-03 2/2, skip 0이다. MY-01은 이름·소개 저장과 reload, 실제 사진 sign→PUT→finalize, preset 복귀를 검증했다. PW-03은 건강 preset의 저장 완료, reload, 공개 목표 반영을 검증했다.
- F4는 PW-04와 PW-05 2/2, skip 0이다. 실제 69,612 byte JPEG를 quarantine Storage에 올리고 finalize 200·DB `REVIEW`·active cover 불변을 확인했다. 관리자 승인 뒤 DB `APPROVED`, goal active asset, public Storage 69,612 bytes, owner·public 이미지 완전 로드를 확인했다.
- `/my`와 인증된 `/me/goal/{id}`를 각각 360·390·412·600·700·780·820·900·1000px에서 측정했다. 18/18 모두 13px 미만 0, 본문 토큰 16px, 44px 미만 누름 0, active 100%, 가로 overflow 0, fixed overlap 0, 하단 clearance 80px다. 중앙값 13px은 참고값으로만 기록했다.
- 승인 prototype과 실제 제품을 프로필 display와 건강 커버 display 각각 같은 390×844, scroll top 0, 이미지 완전 로드 상태로 대조했다. 픽셀 변화율은 프로필 21.53%, 커버 44.60%이며 fixture 데이터 차이 경계를 JSON에 함께 기록했다.
- 현재 `web/src`는 staging deployment `dpl_2QeUAd65Qn4Tcfs9SvCuZaFWmbC3`의 S1 올바른 snapshot과 diff exit 0이다. S2 제품 소스 변경과 재배포가 없으므로 S1 04:03 전체 회귀 78파일 439/439를 재사용했다. E2E TypeScript 보강은 최종 `npx tsc --noEmit --pretty false` exit 0으로 확인했지만 empty-success stdout은 별도 로그 파일로 남기지 못했다.
- 실패 이력은 MY-01 timeout 1회, PW-03 저장 완료 전 reload race 1회, PW-05 닫힌 context locator 로깅 1회다. 모두 테스트 계약·증거 수명 문제로 기존 E2E 안에서 고쳤고 동일 항목 3회 실패는 없었다.
- 증거 허브는 `docs/qa/evidence/v2-goal-20261027/S2/index.html`, source manifest는 같은 폴더의 `source-manifest.json`이다. builder가 S2 PASS를 자가 선언하지 않으며 독립 qa-verifier 재검수 대기다. S1 보존, S3 미수정, production·운영 DB·과금·커밋·상태 파일 수정 없음.
- 데모 허브는 headless Chromium으로 1회 렌더했다. 표시 이미지 19개가 모두 완전 로드됐고 console error 0, 가로 overflow 0, 상태 배지 `독립 QA 재검수 대기`를 확인했다.

증거: `docs/qa/evidence/v2-goal-20261027/S2/logs/F3-MY-01-PW-03-attempt-3.log`, `F4-PW-04-PW-05-attempt-2.log`, `env-check.log`, `served-source-diff.log`, `captures/flow/`, `source-manifest.json`.

> STAMP: 생성 2026-10-27 04:49 KST. 모델 gpt-codex(API model ID 미노출). 에이전트 code-builder. 스킬 haenael-supabase-build. 근거는 승인 prototype v3.0.0, staging Playwright·Supabase Auth/API/DB/Storage, 정본 mobile ergonomics 기준, S1 전체 회귀다. production 미반영, 독립 QA 재검수 대기.

## 2026-10-27 S1 독립 QA 반려 보완, 재검수 PASS

- 독립 QA의 QAS1-01~04를 대상으로 S1만 보완했다. `web/e2e/social-web-first.spec.ts`의 PW-02 한 실행에서 owner 로그인, 목표 관리 상단, 편집 입력, 저장, reload 제목 보존, 응원자 8명 preview, 18명 전개와 pill 18개 assertion을 연속 검증하고 단계별 PNG 6장을 남겼다.
- 인증된 `/me/goal/{id}` 화면을 360·390·412·600·700·780·820·900·1000px에서 측정했다. 9폭 모두 13px 미만 글자 0, 본문 토큰 `.font-designer-14r` 16px, 44px 미만 누름 0, active coverage 100%(27개 규칙), 가로 overflow 0, 하단 clearance 80px다. 글자 중앙값 13px은 참고값이며 정본 판정 축이 아니다.
- 승인 prototype과 staging을 같은 390×844 viewport, 같은 응원자 목록 전개 상태, 첫 card top 72px로 캡처했다. prototype은 11행, 실제 fixture는 18행이며 이름·횟수 데이터도 달라 픽셀 변화율은 22.14%, 평균 채널 차이는 10.42다. 이 데이터 차이를 숨기지 않고 manifest에 기록했다.
- 응원자 pill의 기존 정합 수정과 실제 active 누락 보완은 유지했다. 정본에 없는 `median_font >= 16` 기준으로 이름·메시지·날짜를 16px로 키운 CSS 3곳은 기존 `text-label-small`·`text-meta-micro` 토큰으로 복구했다. 잘못된 snapshot `/private/tmp/haenael-s1-remediation-20261027-mCP7b6`은 staging alias에 연결하지 않았고 증거에서도 제외했다.
- 올바른 snapshot을 Vercel preview `dpl_2QeUAd65Qn4Tcfs9SvCuZaFWmbC3`로 build·배포해 staging alias에 연결했다. health는 HTTP 정상, version 2.0.0, database ok, Supabase project `ezzklgotgydwxqebfoys`다. production 배포는 하지 않았다.
- 기능 검증은 F1 PW-02 1/1, skip 0이다. F2 2/2는 독립 QA 통과 증거를 재사용했으며 인증 로직은 바뀌지 않았다. active CSS 변경 때문에 QA 계약과 전체 Vitest를 1회 재실행해 78파일 439/439를 통과했다.
- F1 연속 실패는 1회다. 제품 결함이 아니라 정본과 충돌하는 median assertion을 새로 만든 테스트 계약 오류였다. 검사 범위를 축소한 것이 아니라 정본 `fontBelow13=0`과 본문 토큰 16px, tap·active·overflow·fixed-bottom 축으로 복원했다.
- 공식 build-log 미기록은 이 항목으로 해소했다. 독립 qa-verifier가 현재 staging F1을 1회 재실행해 1/1 PASS, skip 0과 QAS1-01~04 해소를 확인했고 S1을 closed로 판정했다. 04 reload 캡처의 cover loading은 비차단 데모 품질 제한으로 기록했다. S2/S3, 상태 파일, 운영, 과금, 커밋은 건드리지 않았다.

증거: `docs/qa/evidence/v2-goal-20261027/S1/logs/F1-PW-02-remediation-corrected.log`, `full-regression-remediation.log`, `staging-remediation-correct-deploy.log`, `staging-remediation-correct-alias.log`, `staging-remediation-health.json`, `captures/flow/`, `source-manifest.json`.

> STAMP: 생성 2026-10-27 04:15 KST. 모델 gpt-codex(API model ID 미노출). 에이전트 code-builder. 스킬 haenael-supabase-build. 근거는 독립 QA 반려보고, 승인 prototype v3.0.0, 정본 mobile ergonomics 측정기, staging Playwright·Vercel build·Vitest 실측이다. 운영 미반영, builder 제출 시 독립 재검수 대기.

> 독립 재검수 STAMP: 2026-10-27 04:23 KST. 모델 gpt-codex(API model ID 미노출). 에이전트 qa-verifier. 스킬 qa·review. 근거는 독립 F1, 캡처 01~08, source manifest, 정본 측정기, 회귀·배포 로그다. 판정 PASS, S1 closed, production 미반영.

## 2026-10-25 승인 프로토타입 v3 구현과 free staging 실제 검증

- `docs/design/prototypes/social-viral-loop-v3-opus5.html`을 화면·상태의 SSOT로 삼아 목표 관리, 마이페이지, 친구 목록·상세, 초대, 공개 목표, 랜딩, 관리자 화면을 다시 맞췄다. 최종 독립 source review와 390px 승인본 9장 대 제품 9장 직접 대조는 신규 finding 0으로 종료됐다.
- free Supabase staging `ezzklgotgydwxqebfoys`와 Vercel preview alias에서 실제 Auth·DB·Storage·Edge Function 쓰기 경로를 실행했다. 운영 Supabase·운영 Vercel·실결제·실은행 송금은 건드리지 않았다.
- 원격 E2E는 한 번의 전체 PASS로 과장하지 않는다. 이전 고유 10건, 최신 소스 영향 재검증 `PW-02`·`MY-01`, `SMOKE-01`, viewport, `PW-05`, `PW-06`·`PW-07`·`CC-01`·`ORDER-ATTR-01`의 분할 로그를 합쳐 고유 17건을 닫았다. 마지막 4건은 4/4, 커버 승인은 1/1, viewport는 1/1이다. 각 wrapper는 테스트 뒤 `PAYMENTS_ENABLED=false` 복구와 무인증 요청 503 `payments_disabled`를 확인했다.
- 데이터가 있는 공개 목표에서 360·390·412·600·700·780·820·900·1000px 모바일 사용성은 9/9 통과했다. 캡처 폴더에는 승인 390px 9장, 제품 기본 화면 390·1024·1280 각 9장과 마이페이지 하위 상태 2장, 총 39장이 있다.
- 최종 앱 회귀는 Vitest 78파일 439건, Next.js production build, TypeScript를 통과했다. Storybook 정적 build는 21 stories·9 titles로 통과했고, title 누락 0건이다. 컴포넌트 인벤토리는 HEAD 직접 7/42(16.7%)에서 현재 직접 8/46(17.4%)로 증가했다. 새 공용 `WordmapCloudLayout`은 병설 스토리의 Default·Empty·LongWords와 기존 `Wordmap` 렌더 트리 양쪽에서 확인한다.
- 디자인 lint는 기존 전역 부채를 숨기지 않는다. 신규 디자인 토큰 위반은 0건이지만 기존 10px·inline style·off-token hex 경고는 남아 있다. 실제 Kakao OAuth, Toss Payments 승인 API, 실은행 송금, production 배포와 production QA는 아직 하지 않았다.

증거: `docs/qa/evidence/v2-ssot-20261025/web-unit-full-v9-final-20261025.log`, `web-build-v9-final-why-weight-20261025.log`, `staging-e2e-20261025-{122808,123617,124755,125645,125815}.log`, `staging-e2e-control-20261025-{123617,124755,125645,125815}.json`, `captures-v10-staging-20261025-124745/`, `storybook-build-v10-final-naming-20261025.log`, `storybook-typecheck-v10-final-20261025.log`, `docs/design/component-inventory-v1.0.0.md`.

> STAMP: 생성 2026-10-25 13:15 KST. 모델 gpt-5.6-sol. 에이전트 code-builder. 스킬 haenael-supabase-build. 근거는 승인 프로토타입 v3, DESIGN.md, free Supabase staging, Vercel preview, Playwright, Vitest, Next.js, Storybook 실측이다. 운영 미반영.

## 2026-10-25 V2 승인 시안 재정렬·로컬 production 검증 종료

- Next.js는 보안 패치 버전 `16.4.1`로 고정했고 `sharp`는 `0.35.5`를 유지했다. 최종 production build는 컴파일·TypeScript·정적 페이지 18/18을 통과했다.
- 승인 FDD v1.2.5의 AU-03에 따라 비로그인 `/me/goal/<양의 정수>`만 권한 안내 화면까지 통과한다. 익명 화면의 목표 관리 본문·응원·잔액·소유자 데이터·법적 고지 DOM은 0건이고, 다른 `/me` 경로는 계속 인증으로 보호된다.
- 승인 프로토타입 v3의 공개 화면 순서, 목표 커버 기본 접힘, 목표·WHY 인라인 편집, 목표·친구 워드맵 순서, 관리자 핵심 큐 우선순위, D-031-A 마이페이지 구조를 제품에 반영했다. 친구 응원자 사진은 서버 응답에 신원 데이터가 없으므로 중립 아이콘으로 바꾸고 실제 응원 수 0·1·2·4를 단위 테스트로 고정했다.
- `/my`는 `마이페이지`·하단 탭 `마이`로 맞추고 중복 목표 블록을 제거했다. 기존 `member.nickname`과 `member.profile_image`만 사용해 이름과 4개 승인 프리셋 사진의 저장·새로고침·실패 후 재시도를 구현했다. 사진 선택기의 세로 이미지는 실제 DOM에서 44px 버튼 밖으로 11.328px 늘어나는 결함을 발견해 절대 배치 40×40, 넘침 0으로 고정했다.
- `/my` 390px 실측은 본문 토큰 16px, 13px 미만 글자 0건, 44px 미만 터치 대상 0건, 눌림 상태 적용률 100%, 가로 넘침 0건, console error 0건이다. 이름 버튼의 첫 production CSS에는 source의 `min-width`가 빠져 실제 41.2×44px로 렌더됐다. 제거 주체는 규명하지 못했으며, logical sizing으로 바꾼 served CSS와 짧은·긴 이름 DOM을 재검증했다.
- 데이터가 있는 공개 목표에서 공식 모바일 측정기를 360·390·412·600·700·780·820·900·1000px로 실행해 9/9 통과했다. 최종 캡처는 390·1280 기본 화면 18장과 390 이름 편집·사진 선택 2장, 합계 20장이다. 전부 DPR 3이며 물리 크기와 SHA-256은 `captures-ui-rework-final-all-20261025-0245/manifest.tsv`에 기록했다. 목표 상세 캡처는 cover·인라인 목표/WHY·워드맵·잔액을 기다린 뒤 저장해 skeleton을 증거로 쓰지 않았다.
- 기능·반응형 검증 통과는 승인 시안과의 디자인 전체 일치를 뜻하지 않는다. 승인 목표 관리 화면은 작은 사진 커버 안의 편집 overlay, 제목 1회, inline WHY 구조인데 제품은 별도 대형 커버 카드와 하단 편집 버튼, 제목 중복, 독립 WHY 박스로 남아 있다. 마이페이지도 승인 시안과 간격·아이콘 표현이 다르다. 승인 시안 `approved-goal-detail.png`·`approved-mypage.png`와 최종 제품 `dev-goal-detail-390.png`·`dev-mypage-390.png`를 직접 대조한 결과이므로 디자인 출고는 보류한다.
- Playwright는 소셜 15/15와 다중 목표 2/2를 별도 실행해 합계 17건의 미실행이 0이다. 최종 CSS 뒤 MY-01과 390·1280 캡처 회귀도 통과했다. 신규 주문 201·재실행 200·최초 회원 귀속, Storage upload/finalize, 관리자 승인, 공개범위, 동시 초대, 경보를 포함한다.
- 전체 Vitest 실행은 72파일 407건 중 406건 통과, 승인된 커버 선택기 기본 접힘을 반영하지 않은 기존 카피 테스트 1건 실패였다. 테스트가 `배너 바꾸기`를 누른 뒤 사용자 라벨을 검사하도록 교정했고 해당 파일 3/3을 표적 재검증했다. 제품 소스는 그 사이 바뀌지 않았다. 기존 React `act(...)` 경고는 남아 있다.
- 최종 backend 회귀는 pgTAP 22파일 412건을 통과했다. Storage cleanup 출고 조건 5개 명령과 `create_goal` 동시 세션도 통과했으며, 동시 생성은 1건 성공·1건 상한 거절·ACTIVE 목표 총 3건을 관찰했다. E2E fixture는 실행별 UUID·run ID·Storage prefix만 정리하며 최종 잔여는 0이다.
- 후속 backend slice에서 프로필 한 줄 소개와 실제 사진 sign→PUT→finalize, 친구 목록의 최근 비익명 직접 메시지, 승인 프로토타입 semantic 8개 커버와 legacy `c1..c6` 호환을 구현했다. 받은·보낸 응원 내역, supporter별 횟수·최신 메시지·고유 인원수, owner-only 목표 종료, 고객센터 탈퇴 사전 확인도 같은 migration 계약으로 연결했다.
- 프로필 사진은 5 MiB·JPEG/PNG/WebP·magic bytes·SHA-256·owner를 검증한다. 동시 정상/오류 finalize에서 ACTIVE Storage object와 member metadata가 일치했고, 타인 asset은 404, 잘못된 bytes는 415, signed upload URL 재사용은 차단됐다. 실패·교체·member 삭제 자산은 token 만료 뒤 cleanup worker가 회수한다.
- 실제 로컬 HTTP 경로에서 sign 200, Storage PUT 200, 정상 finalize 200, 동시 오류 hash 422, 타인 finalize 404, 잘못된 magic bytes 415를 관찰했다. cleanup worker는 profile queue 1건을 claim해 Storage object를 삭제하고 DB를 `DONE`으로 전이했으며, 동시 claim·cron·재시도 경계도 통과했다.
- Kakao 재로그인은 기존 사용자 nickname과 profile image를 원자적으로 보존하고 빈 값만 provider 기본값으로 채운다. client의 `member.profile_image` 직접 UPDATE 권한은 회수하고 service-role activation으로 단일화했다.
- 운영 배포와 운영 Supabase 쓰기는 실행하지 않았다. free Supabase staging에는 54번째 migration과 서버 Edge Functions 16개를 배포했고 신규 RPC 존재·EXECUTE 권한을 실측했다. staging의 실제 sign→Storage PUT→finalize 쓰기 경로는 frontend E2E 판정 전까지 미검증이며 production에는 적용하지 않았다.

증거: `docs/qa/evidence/v2-goal-20261024/web-build-ui-rework-final4-20261025-0254.log`, `e2e-ui-rework-final2-20261025-0226.log`, `e2e-ui-rework-final2-multigoal-20261025-0229.log`, `e2e-ui-rework-my-capture-final4-20261025-0256.log`, `e2e-ui-rework-capture-final-all-20261025-0245.log`, `unit-final-ui-rework-20261025-0258.log`, `unit-user-facing-copy-target-20261025-0243.log`, `captures-ui-rework-final-all-20261025-0245/`, `docs/qa/evidence/v2-ssot-20261025/server-contract-final/server-contract-handoff-v1.0.0-gpt-codex.md`.

> STAMP: 생성 2026-10-25 KST. 모델 gpt-5.6-sol, gpt-codex. 에이전트 code-builder. 스킬 haenael-supabase-build. 근거는 승인 프로토타입 v3·DESIGN.md·FDD v1.2.5·로컬 Next production 서버·Playwright·Vitest·Supabase DB·Storage runtime. 운영 미반영.

## 2026-10-22 core 감사 재오픈 P0/P1 보정

- D-017 환전 경계를 서버 전용 `CASHOUT_ALLOWED_MEMBER_IDS` allowlist로 옮겼다. 값이 없거나 잘못됐거나 preview이면 기본 거부하고, Server Action 직접 호출도 DB 쓰기 전에 같은 판정을 다시 한다.
- 일반 계정은 기존 잔액·진행 중 신청·이력을 회수할 수 있지만 신규 신청 폼은 열리지 않는다. 승인된 읽기 상태를 삭제했던 1차 구현은 Claude 교차 리뷰 BLOCK 뒤 되살렸다.
- 아동·청소년 보호 정책 실본문과 개인정보처리방침의 카카오·솔라피 운영 정합을 반영했다. 환전 조회 4종, 상태, 이력의 오류 위장 회귀 테스트를 추가했다.
- 실제 Next production 서버 기반 환전 Playwright는 허용 계정 쓰기와 **일반 계정 화면 비노출**을 포함해 13/13 통과했다. 브라우저 검사가 단언한 것은 화면에 신청 폼이 없다는 것이고, 화면을 거치지 않은 Server Action 직접 호출의 거부는 `__tests__/actions.real-gate.test.ts` 가 게이트를 목으로 치환하지 않고 환경변수부터 판정까지 실제로 실행해 5/5 로 단언한다(교차 리뷰 MAJOR-2 정정). 웹 전체 회귀는 70파일 387/387, 로컬 pgTAP은 21파일 369/369, 환경·돈 계약 mutation은 8/8 통과했다. Next production build와 Storybook 정적 build도 통과했다.
- 환경 계약 검사는 `qa/contracts/deploy-env.contract.json`의 `sourceRoots`인 `web/src`와 `supabase/functions`를 재귀 순회한다. 이번 실행은 코드 환경변수 39개를 발견해 39개 전부 분류했고, 한 파일만 읽는 축소 검사가 아니다.
- 감사 레지스트리 P0/P1 17행 가운데 15행을 닫았다. `supporter_name_visibility`·`message_visibility`와 1회 `thanks_message` 채널은 스키마·정책 결정이 승인되지 않아 회수 필요로 남겼다.
- 워커는 운영 Supabase 쓰기와 운영 배포를 실행하지 않았다. 그 뒤 컨트롤러가 회장 승인으로 웹을 운영에 배포했다.

- 비활성 안내 본문을 "환전 기능이 열리면 여기에서 바로 알려드릴게요" 에서 "쌓인 클로버는 그대로 보관됩니다" 로 바꿨다. 허용 목록 밖 계정에게 알림을 약속할 근거가 없기 때문이다. 승인 프로토타입에 준비 중 상태가 없어 대조 정본이 없으므로 이 줄로 사유를 남긴다(교차 리뷰 지적).
- 자격 조회가 오류 없이 빈 응답을 주는 경우도 실패로 센다. `loadFailed` 에 자격 부재를 더하고 빈 응답 주입 테스트를 넣었다. 전화번호 조회 실패는 폼 프리필 전용이라 전체 실패로 승격하지 않는다(교차 리뷰 MAJOR-1).
- 전역 스위치가 켜졌는데 허용 목록이 비면 전원 거부이므로 그 조합을 경고로 드러낸다. 배포 환경 계약에도 조건부 필수로 표기했다(값은 Secret 이라 검사가 차단하지 못하고 목록으로만 드러낸다).

> STAMP: 생성 2026-10-22 KST. 모델 gpt-6.1-sol 과 claude-opus-5[1m](교차 리뷰 지적 반영분). 에이전트 code-builder. 스킬 haenael-supabase-build·review. 근거는 감사 v1.0.0, D-017, 로컬 Supabase·Vitest·Next·Playwright, Claude 교차 리뷰. 운영 반영됨(커밋 44b38e8 이 main 에 머지돼 웹이 배포됐다).

## 2026-10-21 6차 회수 R21~R25

- R21은 정상 시각으로 404·403 실패를 주입한 뒤 임시 감시 cron의 실제 실행 `succeeded`와 그 실행 이후 정체 경보를 관찰했다. 손 호출만으로 인과를 대신하지 않는다.
- R22는 `/admin`이 실제 `ops_event` WARN/ERROR를 읽도록 연결하고 헤드리스 Chromium E2E 1/1로 수신을 관찰했다. 감시 cron 최근 실행과 큐 비어 있음 경보도 계약에 포함했다.
- R24는 `/my` 1단 목록과 `/my/legal` 2단 사업자 전문이 `LEGAL_EXPOSURE`를 직접 소비한다. 제품 코드와 충돌하던 `DESIGN.md`의 과거 `/how=biz` 설명도 D-041대로 정정했다.
- R25는 migration 본문에서 실제 대시보드 질의를 추출한다. 실행되지 않은 plan node를 제외해 기본 플래너에서 최근 분기 60행→3행을 다시 관찰했다.
- 로컬 회귀는 tsc·lint rc=0, QA mutation 8/8, Vitest 66파일 372/372, pgTAP 21파일 369/369다. 스케줄·동시성·런타임·인덱스 검증도 모두 rc=0이다.
- R23은 공식 GHCR mirror를 함수 런타임 검증에 고정해 ECR 익명 pull 한도를 제거했다. 원격 run `39570467103`의 4잡이 모두 성공했고 서버 잡은 pgTAP·스케줄·동시성·함수 런타임·인덱스 효과를 연속 통과했다.
- 운영 Supabase 쓰기와 운영 배포는 실행하지 않았다.

> STAMP: 생성 2026-10-21 17:39 KST. 모델 gpt-6.1-sol. 에이전트 code-builder. 스킬 haenael-supabase-build. 근거는 5차 반려 레지스트리, 로컬 Supabase·pg_cron·Vitest·pgTAP·헤드리스 Chromium, Actions run 39570467103. 운영 미반영.

## 2026-10-21 4차 회수 R10·R11·R18·R19 종료

- R10은 스케줄 검증 직전·직후 Vault 3종과 전체 `ops_event` fingerprint 동일, 파괴적 DELETE 0건을 다시 관찰했다.
- R11은 `pg_net`에 잘못된 함수 URL과 잘못된 내부 토큰을 각각 주입해 실제 HTTP 404·403을 만들었다. 디스패치 결과와 독립된 큐 배수 감시가 두 경우 모두 `STORAGE_CLEANUP_DRAIN_STALLED`를 기록했다.
- R18은 `ops_event` INSERT를 강제로 막았다. 직접 호출의 PostgreSQL warning·error, cron `failed`를 모두 관찰했다.
- R19는 `/my` 본문에 정책 링크 3개, `/my/legal` 본문에 법정 기재 6항목과 통신판매업 신고번호 `확인 중`을 구현했다. 전역 푸터는 이 두 경로의 내용을 더 이상 소유하지 않는다.
- dev 390×844에서 `/my/legal` HTTP 200, console·page error 0, 본문 6/6 첫 화면 노출을 확인했다. 모바일 360·390·412·600·700·780·820·900·1000은 9/9 통과했다.
- 최신 소스에서 TypeScript·lint·QA 계약, Vitest 370/370, pgTAP 369/369, Next build, Storybook build가 통과했다. 디자인 토큰 신규 위반은 0건이다.
- 운영 Supabase 쓰기와 운영 배포는 실행하지 않았다.

> STAMP: 생성 2026-10-21 04:38 KST. 모델 gpt-codex(API model ID 미노출). 에이전트 code-builder. 스킬 haenael-supabase-build. 근거는 4차 회수 레지스트리, 로컬 Supabase·pg_net·pg_cron·Vitest·pgTAP·Next·헤드리스 Chromium. 운영 미반영.

## 2026-10-21 3차 교차 코드리뷰 R10~R18

- R10은 스케줄 검증을 읽기 전용으로 바꾸고 Vault 3종과 `ops_event`의 실행 전후 fingerprint 동일성, 파괴적 DELETE 0건을 관찰했다.
- R11은 HTTP enqueue 성공과 분리된 큐 배수 감시 함수를 추가했다. 21분 정체 PENDING 1건과 `STORAGE_CLEANUP_DRAIN_STALLED` 감사 이벤트 1건을 실제 DB에서 확인했다.
- R12~R13은 `ClampText`의 `Collapsible` 단일 집행자 경유와 custom class 접두사 계약을 고정했다. 미등재 `reviewnew` fixture는 반려되고 실제 접두사 20개는 누락 0이다.
- R14는 pgTAP과 서버 런타임 4종을 PR #11 자동 검사에 연결했다. 원격 계약·단위·빌드 잡은 통과했지만 서버 잡이 깨끗한 DB의 기존 권한 드리프트 5건을 발견했다. 교정 migration은 로컬 pgTAP 369/369를 통과했으나 승인 게이트가 후속 branch push를 막아 원격 재실행은 미검증이다.
- R15~R18은 중첩 보호 라우트, 실제 migration 함수 본문 EXPLAIN, 초대 카드 반복 안정성, 감사 기록 실패 시 PostgreSQL warning과 cron 실패 상태를 각각 실행 출력으로 고정했다.
- 전체 로컬 회귀는 TypeScript rc=0, lint rc=0, `test:qa-contracts` 8 mutation PASS, Vitest 369/369, pgTAP 369/369, Next build 18화면, dev HTTP 200·console/page error 0, 모바일 9폭 9/9다.
- 운영 Supabase와 운영 Vercel에는 쓰거나 배포하지 않았다. Mermaid SVG도 다시 렌더하지 않았다.

> STAMP: 생성 2026-10-21 01:53 KST. 모델 gpt-6.1-sol. 에이전트 code-builder. 스킬 haenael-supabase-build. 근거는 3차 리뷰 레지스트리, 로컬 Supabase·Vitest·pgTAP·Next·헤드리스 Chromium, PR #11 Actions. 운영 미반영, R14 원격 재실행 미검증.

## 2026-10-21 2차 교차 코드리뷰 R1~R9

- R1은 `(receiver)` 실제 폴더를 역스캔한다. 미등재 폴더 반려, 제거 후 통과, 명시적 public 통과를 각각 관찰했다.
- R2는 Vault 누락 상태의 실제 pg_cron 실행이 `ops_event.runtime_secret_missing`을 남긴다. 배포 env 검사도 Vault 3종을 fail-closed로 확인하고, provisioner는 2회 재실행된다.
- R3은 pgTAP과 런타임 검증 3종을 CI와 AGENTS 출고 조건에 올렸다. actionlint와 동일 명령 로컬 실행은 통과했고, 원격 GitHub Actions는 push 전이라 미검증이다.
- R4는 실제 대시보드 CTE를 goal별 최근 3건 LATERAL 질의로 바꿨다. 기본 플래너에서 최근 분기 60행에서 3행, 최종 실행 shared hit 119에서 87을 관찰했다.
- R5~R9는 legal 노출 단일정본, CSS class 경계·AST 수집, legacy 초대 변환 통합, 메시지별 ARIA·첫 렌더, 두 DB 세션 실행 구간 겹침을 테스트와 실제 브라우저·DB 출력으로 고정했다.
- TypeScript, oxlint, `test:qa-contracts`, Vitest 65파일 369/369, pgTAP 21파일 365/365, Next build 18/18, Storybook build, dev `/how` 200·console error 0을 관찰했다.
- 운영 Supabase·Vercel 쓰기와 배포는 하지 않았다. Mermaid SVG도 다시 렌더하지 않았다.

> STAMP: 생성 2026-10-21 KST. 모델 gpt-6.1-sol. 에이전트 code-builder. 스킬 haenael-supabase-build. 근거는 2차 리뷰 레지스트리와 로컬 pg_cron·Vault·병렬 DB·EXPLAIN·브라우저·전체 회귀 로그. 운영 미반영.

## 2026-10-20 교차 코드리뷰 BLOCK 해소

- 레지스트리 15행 중 1~14를 코드·테스트·로컬 런타임으로 닫았다. 15번 Mermaid renderer는 P3 건너뜀 허용과 재렌더 금지에 따라 변경하지 않았다.
- 배너 업로드 실패 4단계, clamp 측정, cron·Vault 실패 관측, 6필드 초대 배포 창, 보호 라우트 정본, Auth fail-closed, 저장 lease, 포이즌 격리, CheerList 회귀, 무효 class, 실제 병렬 claim, migration 멱등, cheer index, 죽은 legal key를 각각 회귀 계약으로 고정했다.
- 로컬 Storage 정리 실제 호출은 CV-09~13과 EA-01~04를 통과했다. 객체 부재, cron HTTP 200, Authorization 미전송, 버킷+경로 쌍 격리를 관찰했다.
- TypeScript와 lint, Vitest 65파일 367건, pgTAP 21파일 365건, Next build와 Storybook build가 통과했다.
- Next dev `/`→`/how`는 HTTP 200과 console error 0이다. CheerList Storybook은 390×844에서 2줄 clamp와 셰브론을 보였고, 360~1000 아홉 폭 ergonomics가 모두 통과했다.
- 운영 Supabase·Vercel에는 쓰거나 배포하지 않았다. Mermaid SVG 15개도 다시 렌더하지 않았다.

> STAMP: 생성 2026-10-20 20:36 KST. 모델 gpt-6.1-sol. 에이전트 code-builder. 스킬 haenael-supabase-build. 근거는 교차리뷰 레지스트리와 로컬 런타임·전체 회귀 로그. 상태 local build 일치, 운영 미반영.

## 2026-10-20 1차 슬라이스 실구동

- Storage 정리 worker와 점유·settle RPC, 중단 업로드 정리 함수, tombstone 재등록 함수를 구현했다. 버킷과 객체 경로를 쌍으로 비교한다.
- CV-09~13과 EA-01~04를 로컬 Supabase에서 실구동했다. 객체 부재, stale lease 재점유, 늦은 settle 거부, 부분 성공 1:1, tombstone 재등록, 동일 경로의 버킷 격리를 관찰했다.
- `drain-storage-cleanup-queue`를 로컬 `pg_cron`으로 1회 발사했다. run 89 succeeded, HTTP 200, 함수 로그 +1이며 cron은 원래 10분 주기로 원복했다.
- 커버는 sign 200, Presigned PUT 200, finalize 200, REVIEW 행·격리 객체 존재까지 확인했다. 실패 시도와 성공 시도의 로컬 fixture는 0건으로 정리했다.
- TypeScript·lint, Vitest 358/358, pgTAP 361/361, Next.js build, dev 헤드리스 smoke, 360~1000 아홉 폭 사용성 검사를 통과했다.
- 문서 contradiction 차단축과 요구 커버리지 결손은 0이며 H축은 14/14다. Mermaid는 이번 판에서 다시 렌더하지 않았다.
- 운영 Supabase·Vercel에는 쓰거나 배포하지 않았다. 운영 배너 장애와 로컬 Presigned URL origin 결함이 같은 원인인지는 미확인이다.

> STAMP: 생성 2026-10-20 19:27 KST. 모델 gpt-6.1-sol. 에이전트 code-builder. 스킬 haenael-supabase-build. 근거는 승인 기술설계 v1.2.5와 로컬 런타임·테스트 로그. 상태 local build 일치, 운영 미반영.

## 2026-10-15 응원 키워드·희소 데이터 2차

- 한국어 응원 문장을 `Intl.Segmenter`와 조사·어미·불용어·승인 표현 규칙으로 정규화했다. `건넬게요`, `저희가`, `차례예요`, `클로버는`은 워드맵에서 0건이고, 빈도 가중·전체 표시는 유지했다.
- 친구 1명에는 초대 유도 카드를 추가했다. 목표 0개, 받은·보낸 응원 0건, 초대 가능한 목표 0개에는 단일 다음 행동을 연결했다.
- 승인 프로토타입에 `희소·빈 상태` 토글을 추가하고, 390px production-mode 8화면과 HTML 보드를 다시 렌더했다. 8/8 HTTP 200, console·page error 0, overflow X 0이다.
- Vitest 59파일 346/346, pgTAP 19파일 336/336, Next.js 정적 생성 17/17, Storybook build, 환전 Playwright 12/12, 360~1000 아홉 폭 모바일 사용성 검사를 통과했다.
- 운영 DB 쓰기와 운영 배포는 실행하지 않았다. 상세: `docs/qa/v2-directive-build-v2-gpt-codex.md`.

> STAMP: 생성 2026-10-15 22:58 KST. 모델 gpt-codex/gpt-6.1-sol. 에이전트 code-builder. 스킬 haenael-supabase-build. 상태 local build 검증 통과, 운영 미반영.

## 2026-10-15 v1.2.1 대 v2.0.0 화면 결정 보드

- tag `v1.2.1`을 별도 git worktree에 체크아웃해 v1과 현재 v2의 production build를 각각 통과시켰다. 정적 생성은 v1 16/16, v2 17/17이다.
- 같은 local Supabase fixture를 두 production server가 읽게 하고 공통 5화면을 각각 390×844로 캡처했다. v2 신규 5화면도 같은 fixture로 캡처했다.
- 캡처 15장은 HTTP 200, console error 0, page error 0, 가로 overflow 0이며 실제 이미지를 열어 판정했다.
- 결정 보드는 5쌍 크기·좌우 순서·통짜 덤프 검사와 Chromium 렌더를 통과했다. 기본 추천은 절충 3, v1 유지 2다.
- local fixture와 v1 worktree를 정리했다. 운영 DB 쓰기·배포·롤백은 실행하지 않았다. 상세: `docs/qa/v1-vs-v2-decision-v1-gpt-codex.md`.

> STAMP: 생성 2026-10-15 18:59 KST. 모델 gpt-codex/gpt-6.1-sol. 에이전트 code-builder. 스킬 haenael-supabase-build. 운영 미반영, 회장 화면 선택 대기.

## 2026-10-15 승인 시안 재정렬 5차 최종 정합

- 보고서 뒤 남았던 공개 목표 utility 충돌, 초대 수락 cover 좌표, 계약 테스트와 재캡처 변경을 모두 포함한 상태에서 390×844 이미지 14장을 다시 열었다. 데이터 자체 차이를 제외한 판정은 일치 7·불일치 0·미확인 0이다.
- 대조 보드는 7쌍 크기·순서 검사와 Chromium 렌더를 통과했다. 이미지 14개, 깨진 이미지 0개, 콘솔 오류 0개다.
- Vitest 59파일 337/337, pgTAP 19파일 336/336, Next.js 정적 생성 17/17, 환전 Playwright 12/12를 통과했다.
- 데이터가 있는 공개 목표에서 360~1000 아홉 폭 모바일 사용성 검사가 모두 통과했다. 디자인 토큰 검사는 신규 위반 0건이다.
- 운영 DB 쓰기와 운영 배포는 실행하지 않았다. 상세: `docs/qa/v2-approved-build-realignment-v5-gpt-codex.md`.

> STAMP: 생성 2026-10-15 11:28 KST. 모델 gpt-codex/gpt-6.1-sol. 에이전트 code-builder. 스킬 haenael-supabase-build. 최종 작업트리 로컬 회귀 통과, 디자인 일치 7·불일치 0·미확인 0, 운영 미반영.

## 2026-10-15 승인 시안 재정렬 4차 마무리

- 승인 시안과 로컬 구현을 390×844로 다시 캡처하고 이미지 14장을 직접 열었다. 데이터 자체 차이를 제외한 판정은 일치 2·불일치 5·미확인 0이다.
- 대조 보드는 7쌍 크기·순서 검사와 Chromium 렌더를 통과했다. 이미지 14개, 깨진 이미지 0개, 콘솔 오류 0개다.
- Vitest 59파일 336/336, pgTAP 19파일 336/336, Next.js 정적 생성 17/17, 환전 Playwright 12/12를 통과했다.
- 데이터가 있는 공개 목표에서 360~1000 아홉 폭 모바일 사용성 검사가 모두 통과했다. 디자인 토큰 검사는 신규 위반 0건이다.
- 운영 DB 쓰기와 운영 배포는 실행하지 않았다. 상세: `docs/qa/v2-approved-build-realignment-v4-gpt-codex.md`.

> STAMP: 생성 2026-10-15 09:26 KST. 모델 gpt-codex/gpt-6.1-sol. 에이전트 code-builder. 스킬 haenael-supabase-build. 로컬 회귀 통과, 디자인 일치 2·불일치 5, 운영 미반영.

## 2026-10-15 승인 시안 재정렬 3차

- D-023에 따라 승인 프로토타입의 사용자 노출 글자를 13px 이상으로 올리고, D-022가 금지한 연속 기록·`N번 함께`·활동 타임라인을 제거했다.
- 로컬 대조 fixture를 친구 3명·진행 목표 2·완료 목표 2·확정 응원 18·연결 친구 3으로 맞췄다. 제품 기본 데이터는 바꾸지 않았다.
- 카카오 미리보기 중앙 아바타, 초대 수락 cover 위 아바타, 목표명 접미사 중복과 일부 간격을 고쳤다.
- 승인 시안 7장과 dev 7장을 실제로 열어 본 판정은 일치 0·불일치 7·미확인 0이다. 개선된 항목을 화면 전체 일치로 승격하지 않았다.
- Vitest 336/336, pgTAP 336/336, Next.js 정적 생성 17/17, 환전 Playwright 12/12를 통과했다.
- 데이터가 있는 공개 목표에서 360~1000 아홉 폭 모바일 사용성 검사가 모두 통과했다.
- 운영 DB 쓰기와 운영 배포는 실행하지 않았다. 상세: `docs/qa/v2-approved-build-realignment-v3-gpt-codex.md`.

> STAMP: 생성 2026-10-15 08:06 KST. 모델 gpt-codex/gpt-6.1-sol. 에이전트 code-builder. 스킬 haenael-supabase-build. 로컬 회귀 통과, 디자인 픽셀대조 불일치, 운영 미반영.

## 2026-10-15 승인 시안 재정렬 2차 픽셀대조 정정

- 승인 프로토타입 7장과 dev 7장을 실제 이미지로 각각 연 뒤 판정을 정정했다. 결과는 일치 0, 불일치 7, 미확인 0이다.
- 대조 보드의 7쌍은 크기·좌우 순서·통짜 덤프 검사에서 통과했지만, 이 검사는 화면 내용 일치를 보장하지 않는다.
- Vitest 335/335, pgTAP 336/336, Next.js production build 17/17, 환전 Playwright 12/12를 통과했다.
- 환전 제출 중 높이는 D-023 적용 후 로컬 실측 622.8125px로 기준만 갱신했다. ±4px 허용 오차, 계좌 마스킹, 수수료 공식은 그대로다.
- 데이터가 있는 공개 목표에서 360~1000 아홉 폭 모바일 사용성 검사가 모두 통과했다.
- 운영 DB 쓰기와 운영 배포는 실행하지 않았다. 테스트 삭제·skip 추가·7일 초대 만료 추가는 0건이다.
- 상세: `docs/qa/v2-approved-build-realignment-v2-gpt-codex.md`.

> STAMP: 생성 2026-10-15 KST. 모델 gpt-codex/gpt-6.1-sol. 에이전트 code-builder. 스킬 haenael-supabase-build. 디자인 픽셀대조 불일치, 운영 미반영.

## 2026-10-15 D-024와 승인 시안 재대조

- D-024 migration을 로컬 reset에 적용했다. 확정 응원 양방향 친구, 과거 이력 소급, attribution·status 경합을 pgTAP 13건과 실제 DB 세션 2순서로 검증했다.
- 전체 pgTAP 336/336, Vitest 334/334, Next.js production build 정적 생성 17/17 PASS다.
- 9개 실제 경로를 390px·1280px에서 열어 HTTP 200, 콘솔 오류 0, 가로 넘침 0을 확인했다.
- 공개 목표에 확정 응원 3건 fixture를 넣고 360~1000 아홉 폭 모바일 사용성 검사를 모두 통과했다.
- 승인 시안 대 로컬 구현은 6화면 불일치, 1화면 미확인이다. 이미지 규격 14쌍은 검사기를 통과했지만 디자인 게이트는 미통과다.
- 운영 DB·운영 배포는 실행하지 않았다. 테스트 파일 삭제 0, skip 증가 0이다.
- 상세: `docs/qa/v2-approved-build-realignment-v1-gpt-codex.md`.

> STAMP: 생성 2026-10-15 02:05 KST. 모델 gpt-codex. 에이전트 code-builder. 스킬 haenael-supabase-build. 운영 미반영.

## 2026-10-13 V2 전체 회귀 테스트 하네스 복구

- 제품 코드 변경 없이 Playwright 환경·local seed·pgTAP fixture만 수정했다.
- production build PASS, cashout 12/12, cheer 2/2, multi-goal·release 4/4, 전체 pgTAP 323/323 PASS.
- 전체 Playwright는 62 PASS / 운영 read-only 자격증명 1 FAIL / 0 SKIP이다.
- 테스트 삭제·skip 추가·계좌 마스킹·수수료 단정 약화는 0건이다.
- 상세: `docs/qa/v2-regression-harness-fix-v1.0.0-gpt-codex-20261013-1943.md`.

> STAMP: 생성 2026-10-13 19:43 KST. 모델 gpt-6.1-sol. 에이전트 code-builder. 스킬 haenael-supabase-build. 운영 DB·운영 배포 미실행.

## 2026-10-13 QA 반려 뒤 증거 범위 정정

QA-V2-COVERAGE-01에 따라 기존 `11/11 PASS`는 승인 test plan 84건 전체가 아니라 `social-web-first.spec.ts`에 당시 구현돼 있던 선별 11건만 뜻한다고 정정한다. QA 기준 집계는 통과 47, 부분 8, 실패 2, 미검증 27이었다. 미검증 27건은 PG-14, CT-04·05·08·10·11·12, PW-01·08~17, CC-02·03, ST-01~05, REG-CASH-01, REG-PUB-03이다. 이 항목들은 테스트가 추가되거나 QA가 실제로 재실행하기 전까지 PASS로 해석하지 않는다.

production-mode 로컬 QA의 `/my`는 당시 CSP가 local Supabase를 차단해 콘솔 오류 2건이 발생했다. 아래 390×844 `콘솔 오류 0` 증거는 이전 dev-mode 선별 실행에 한정한다. 수정 라운드에서 loopback Supabase origin만 환경별 CSP에 추가했지만, production-mode 브라우저 재실행 전까지 QA-V2-QA-01은 `미검증`이다.

| 항목 | 값 |
|---|---|
| 라인 | `v2` |
| build | 2차 슬라이스, 마이페이지·반증 가능한 업적·소속감 큐 |
| 기준 설계 | `docs/eng-design/{fdd,erd,api-contract,architecture,test-plan}-social-viral-loop-web-first-v1.1.0.md` |
| 승인 디자인 | `docs/design/prototypes/social-viral-loop-v2-opus48.html` |
| 기록 시각 | 2026-10-13 15:54 KST |
| 운영 반영 | 하지 않음. `20261013050000`, `20261013060000` 모두 운영 DB 미적용 |

> STAMP: 생성 2026-10-13 15:54 KST. 모델 gpt-5-codex. 에이전트 code-builder. 스킬 haenael-supabase-build, review. 근거는 v1.1.0 설계 5종, 승인 프로토타입, 로컬 Supabase pgTAP, Chromium Playwright, Storybook 실측이다. 가장 오래 고민한 지점은 업적을 과장된 배지가 아니라 DB 원장에서 다시 계산 가능한 세 지표로 제한하면서도 마이페이지의 성취감을 유지하는 일이었다.

## 1. 구현 결론

마이페이지 `/my`는 프로필 요약, 내 목표, ACTIVE 친구 수, 업적 3종, 아직 응원하지 않은 친구 목표를 한 화면에 제공한다. 업적은 달성 목표 수, 받은 확정 응원 수, ACTIVE 친구 수만 집계한다. 자기신고, 금액, 사용자 간 순위, 연속 기록은 응답과 화면에 없다.

비로그인 `/me/goal/[id]`는 권한없음 상태를 렌더하고 로그아웃 버튼을 노출하지 않는다. 하단탭 마이는 `/my`로 분리되고 현재 pathname으로 활성 상태를 판정한다.

## 2. DB·서버 변경

| 변경 | 구현 | 경계 |
|---|---|---|
| 마이페이지 read model | `my_social_dashboard()` | `authenticated`만 실행, 본인 데이터만 집계 |
| 응원 회원 귀속 | `social_cheer_member_attribution` | client 직접 접근 차단, `service_role`만 기록 |
| 소속감 큐 | ACTIVE 친구의 공개 가능 목표 중 본인이 아직 응원하지 않은 목표 | `due_date`, `goal_id` 순으로 결정적 정렬, 최대 20건 |
| 업적 | CLOSED 목표, 본인 목표의 non-welcome CONFIRMED 응원, ACTIVE 친구 | 원장 count만 사용, 별도 업적 저장·자기신고 없음 |
| 커버 D-019 | FRIENDS는 private object 유지 | ACTIVE 친구 재확인 뒤 Presigned URL, PUBLIC만 공개 버킷 |

신규 additive migration은 `supabase/migrations/20261013060000_social_my_page_achievements.sql`이다. 운영 DB에는 적용하지 않았다.

## 3. 직접 실행 증거

| 증거 등급 | 명령·경로 | 결과 |
|---|---|---|
| 테스트됨 | `supabase db reset --local` | `20261013050000`, `20261013060000` 순서 적용 성공 |
| 테스트됨 | `supabase test db` | 18 files, 322 tests, PASS |
| 테스트됨 | `vitest ...contracts.test.ts` | CT-01 포함 7/7 PASS |
| 테스트됨 | Playwright 선별 social spec | PW-02~07, CC-01, AUTH-GOAL-01, MY-01, SMOKE-01, ORDER-ATTR-01 11/11 PASS, 36.7초. 승인 test plan 84건 전체 PASS가 아님 |
| 테스트됨 | Playwright 독립 재실행 | PW-05, CC-01, ORDER-ATTR-01 3/3 PASS, 순서 의존 없음 |
| 관찰됨 | Chromium 390×844 `/my` | 프로필·목표 1건·업적 3종·소속감 큐 2건·마이 활성 렌더 |
| 관찰됨 | Chromium 390×844 `/my` dev-mode 선별 실행 | 13px 미만 0, 본문 중앙값 16px, 44px 미만 누름 0, active 커버 100%, 가로 넘침 0, 콘솔 오류 0. production-mode는 당시 CSP 오류 2건으로 실패 |
| 테스트됨 | `npx tsc --noEmit` | 오류 0 |
| 테스트됨 | `npm test` | 52 files, 311 tests, PASS |
| 테스트됨 | `deno check supabase/functions/cheer-order/index.ts` | PASS |
| 테스트됨 | 환경변수 정적 계약 | 35/35 분류, 미분류 0 |
| 테스트됨 | `npm run build` | Next.js production build, TypeScript, static generation 17/17 PASS, `/my` 포함 |
| 테스트됨 | `npm run build-storybook` | build 성공, `MyPageOverview` 번들 포함 |
| 테스트됨 | Storybook `MyPageOverview/Normal` 360·390·412·600·700·780·820·900·1000 | 아홉 폭 모두 font·tap·active·overflow·fixed PASS |
| 근거 확인 | `pipeline-artifact-lint.sh` | 상태파일 2개 핀 실체·슬롯키·버전 정합 PASS, 기존 핀 위생 경고 8건 |

Storybook 실측 fixture는 목표 카드 1건, 업적 카드 3건, 소속감 큐 2건을 포함하며 오류 상태가 아니다.

## 4. 프로토타입 대 구현 수치 대조

프로토타입은 형태와 정보 위계를 계승하고, 구현 수치는 `standard-design.md` §17의 모바일 사용성 기준과 `globals.css` 토큰을 우선했다.

| 항목 | 승인 프로토타입 | 구현 | 판정 |
|---|---:|---:|---|
| 프로필 아바타 | 52×52px | 52×52px | 일치 |
| 프로필 이름 | 16px | 16px | 일치 |
| 프로필 내부 간격 | 13px | 12px `gap-3` | 토큰 스케일로 1px 축소 |
| 프로필 카드 padding | 14px | 16px `social-card` | 토큰 스케일로 2px 확대 |
| 프로필 보조문구 | 11.5px | 16px | 모바일 본문 기준으로 확대 |
| 업적 열 수 | 3열 | 3열 | 일치 |
| 업적 grid gap | 10px | 8px `gap-2` | 토큰 스케일로 2px 축소 |
| 업적 카드 padding | 세로 14px, 가로 6px | 세로 16px, 가로 8px | 토큰 스케일로 확대 |
| 업적 아이콘 | emoji 26px | 40px 컨테이너, SVG 20px | 공용 아이콘 구조로 변경 |
| 업적 이름 | 11px | 16px | 모바일 본문 기준으로 확대 |
| 업적 설명 | 9.5px | 16px | 13px 하한과 본문 중앙값 기준으로 확대 |
| 업적 의미 | 횟수·연속·마일스톤 배지 | 달성 목표·받은 확정 응원·ACTIVE 친구 count | D-022에 따라 반증 가능한 원장 집계로 교체 |
| 소속감 큐 위치 | 별도 화면 | `/my` 하위 섹션 | 회장 지시에 따라 마이페이지에서 즉시 행동 가능하게 통합 |
| 하단탭 높이 | 64px | 64px | 일치 |
| 하단탭 아이콘 | 23px, stroke 1.9 | 23px, stroke 1.9 | 일치 |
| 하단탭 라벨 | 10px | 13px | 13px 하한 기준으로 확대 |
| 누름 영역 | 별도 수치 없음 | 최소 44×44px | 모바일 접근성 기준 추가 |

형태상의 차이는 임의 재해석이 아니다. 11.5px 이하 축소 텍스트와 44px 미만 누름 영역을 그대로 복제하면 필수 모바일 실측을 통과할 수 없어, 동일 정보 구조를 유지한 채 정본 토큰으로 올렸다.

## 5. 기존 기능 보존

- 환전 수수료 공식, A안 advisory lock, 계좌 마스킹 코드와 테스트를 변경하지 않았다.
- 기존 목표 관리의 응원 명단, 잔액, 링크, 편집은 PW-02에서 실렌더로 보존을 확인했다.
- FRIENDS 커버는 공개 버킷으로 복사하지 않는다.
- 운영 DB와 운영 환전 데이터에 쓰기 작업을 하지 않았다.

## 6. 남은 경계

- 운영 migration 적용은 회장 승인과 QA 승인 뒤의 별도 비가역 작업이다.
- v1.1.0 설계 5종은 워커가 작성했으며 `pipeline-state.v2.md`의 승인 핀 변경은 컨트롤러가 `/approve` 절차에서 수행해야 한다.
- attribution은 신규 주문에만 기록해 다른 회원의 replay 선점을 차단했다. 정상 경로는 실 Edge Function 왕복으로 확인했다. 주문 생성과 attribution insert의 원자성은 기존 `create_cheer_order` API를 바꾸는 기술설계 의사결정이 필요해 후속 설계 위험으로 남긴다.
- 도입 이전 응원에는 회원 식별 원본이 없어 안전한 backfill이 불가능하다. 소속감 큐의 “응원함” 제외는 이 migration 이후 회원 응원부터 정확하다.
- 이 문서는 build 증거다. 운영 배포 완료를 뜻하지 않는다.

## 7. 벤치마크·자기심문·레드팀

- Supabase Database Functions의 `SECURITY DEFINER`·`search_path` 권고를 차용하고, 함수 execute grant를 인증 역할로 제한했다. https://supabase.com/docs/guides/database/functions
- Supabase SSR 인증의 서버 측 세션 검증 방식을 참고하되, 응원 attribution은 브라우저 신뢰가 아니라 Edge Function의 `auth.getUser(token)` 결과로만 기록했다. https://supabase.com/docs/guides/auth/server-side/creating-a-client?environment=route-handler&framework=nextjs
- 이 결론이 틀릴 가장 그럴듯한 이유는 응원 귀속 누락으로 받은 응원 수가 과소집계되는 경우다. 그래서 집계값을 성취 점수로 저장하지 않고 원장과 attribution에서 매번 계산하며, 누락은 과대 성취가 아니라 보수적 과소표시로 실패하게 했다.
- 까다로운 사용자는 “프로토타입보다 글자가 커서 덜 세련됐다”고 공격할 수 있다. 390px 실제 제품에서 중앙값 16px와 44px 누름 영역을 충족해야 확대 없이 쓸 수 있으므로 가독성을 우선했고, 구조·열 수·핵심 크기는 대조표로 계승 여부를 분리했다.

SKILLS_USED: haenael-supabase-build(Next.js·Supabase 수직 슬라이스와 검증 순서), review(최종 diff 독립 점검), docs(Markdown 산출물 렌더·검수)
SKILLS_SKIPPED: 없음
SOURCES/MODEL: gpt-5-codex · `pipeline-state.v2.md` · FDD/ERD/API/architecture/test-plan v1.1.0 · `DESIGN.md` · 승인 프로토타입 · Supabase Functions/Auth 공식 문서
PRESENTATION_CHECK: 내부 태그 잔재 없음 확인 · 정본 Markdown 10종 HTML 렌더 확인
KNOWLEDGE_QUERY: BRAIN `wiki/*/index.md`에서 해낼게·social·achievement 관련 허브를 좁혀 조회하고, Supabase Functions·SSR Auth 공식 문서를 검색했다.
HITS_USED: 승인 v2 프로토타입은 화면 위계와 수치 대조에, Supabase 공식 문서는 함수 권한과 서버 토큰 검증에 채택했다.
HITS_REJECTED: BRAIN 인덱스에는 이 벤처의 이번 build를 직접 바꿀 신규 정본이 없어 제품 ADR·승인 설계를 우선했다.
CONFLICTS: 프로토타입의 9.5~11.5px 텍스트와 10px 탭 라벨은 모바일 13px 하한·본문 중앙값 16px 기준과 충돌해 토큰 기준으로 확대했다.

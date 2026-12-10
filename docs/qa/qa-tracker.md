# QA Tracker — haenael-ge

## 2026-12-10 앱 채널 결제 정확성 15회차 보정 (🔧 builder 시험 PASS, 독립 QA 대기)

- **❌ NG 등록**: 14회차 구현은 환불 안내를 렌더 직후 자동 확인해 약 9ms 만에 지웠다. 사용자가 내용을 읽거나 확인할 수 없고, 복구 함수가 시작 시점의 구매 대기열을 마지막에 통째로 다시 써 복구 중 시작한 새 구매를 지울 수 있었다.
- **🔧 표시와 기기 저장 보정**: 환불 안내를 회원 ID와 구매 결과 ID에 묶어 기기 보안 저장소에 중복 없이 누적한다. 현재 로그인 회원의 첫 안내만 공용 화면 안내 영역에 표시하고 `확인했어요`를 누른 한 건만 지운다. 로그아웃과 다른 회원 로그인에서는 이전 회원 안내를 표시하지 않는다.
- **🔧 복구 동시성 보정**: 복구는 사용자 확인을 기다리지 않는다. 안내 저장 완료 뒤 Apple 거래를 끝내고, 처리한 구매 의도만 직렬화해 제거한다. 복구 중 추가된 새 구매는 보존한다.
- **테스트됨**: 모바일 Vitest 6파일 34건과 TypeScript 검사가 통과했다. 렌더 시험은 자동 확인 없음과 명시적 확인 동작을, 저장소 시험은 재실행·계정 분리·여러 건 순차 제거를, 복구 시험은 동시 새 구매 보존을 확인한다. 로그는 `.goal/runs/app-channels-round15/`이다.
- **⚠️ 미검증**: iOS 실기기 재실행 렌더, 실제 StoreKit 거래, 전체 회귀, 운영 반영, 독립 QA는 미검증이다. 최종 판정은 NG를 유지한다.

## 2026-12-10 앱 채널 결제 정확성 13회차 보정 (builder 시험 PASS, 독립 QA 대기)

- **✅ 차단, 환불 안내와 거래 종결**: Apple은 `reportaproblem.apple.com`에서 구매자가 직접 환불을 신청하도록 안내하고, Google Play와 Apps in Toss는 해낼게 확인 뒤 환불된다고 안내한다. 서버의 환불 처리 대기 기록이 성공한 뒤 Apple 거래를 finish하고 로컬 큐를 지운다. 새 구매는 Apple `appAccountToken`이 일치하는 거래만 받는다.
- **✅ M-1, 결제 잠금 순서**: 앱과 웹 모두 두 회원 UUID를 정렬한 `member_settlement` advisory lock을 먼저 잡고 결제·목표 행을 잠근다. 역할 순서를 반대로 준 로컬 DB 두 세션이 모두 잠금 2개를 얻고 각각 `ROLLBACK`했으며 교착과 잠금 시간 초과는 0건이다.
- **✅ M-2, 시험 구매 적립**: 허용되는 출시 설정 3조합에서 Apple sandbox 거래는 모두 응원 성공으로 끝나고 환불 처리 대기 0건이다. `store_purchase.environment=SANDBOX`는 잔액, 수익 원장, 환전 가능 시점을 만들지 않으며 공급자 환불도 실제 잔액을 차감하지 않는다. 운영 채널 OFF 실결제는 D-064대로 적립하지 않는다.
- **✅ minor**: 환불 처리 대기 재생 요청의 Slack 중복을 막고, Slack 전달 실패를 구조화 로그에 남기며, 사람 승인 뒤 상태 변경 명령과 Apple 공식 절차를 운영 문서에 추가했다.
- **✅ 로컬 증거**: 모바일 Vitest 24/24, Apps in Toss Vitest 5/5, Deno 13/13, 두 클라이언트 TypeScript, purchase·account_deletion·store pgTAP 10파일 180/180 PASS. 각 DB 시험은 현재 마이그레이션을 한 트랜잭션에 적용한 뒤 `ROLLBACK`했고 로컬 DB를 029 시작 상태로 재확인했다. 독립 QA와 운영 반영 전까지 최종 판정은 NG다.

## 2026-12-10 앱 채널 결제 정확성 12회차 보정 (builder 시험 PASS, 독립 QA 대기)

- **✅ 차단 1, 미적립 거래 환불**: `cheer_id`가 없는 거래는 구매·검증 작업·환불 처리 대기 기록만 종결하고 목표 주인의 잔액과 원장은 건드리지 않는다.
- **✅ 차단 2, 앱 결과 표시**: 모바일과 앱인토스는 `CREDITED`만 성공으로 처리한다. `REFUND_PENDING`은 기존 구매 문제 안내로 보내며 Apple 거래를 완료하거나 대기열에서 지우지 않는다.
- **✅ 차단 3, 정상 결제 적립**: 기한이 지났지만 `ACTIVE`인 목표와 실제 삭제되지 않은 회원의 정상 결제는 적립한다. 구매 시작은 마감 목표와 되돌릴 수 없는 탈퇴 상태를 공급자 결제 전에 거절한다.
- **✅ major**: `CREDITED`, `REFUND_PENDING`, `REFUNDED` 종결 상태를 복구 대기로 덮지 못하게 막았고, 수동 환불 대기는 기존 Slack 알림과 구조화 로그에 남긴다.
- **✅ 로컬 증거**: Deno 28/28, 모바일 22/22, 앱인토스 5/5, 관련 TypeScript, 자동 환불 호출 0건, purchase·account_deletion·store 계열 pgTAP 9파일 167/167 PASS. 각 DB 시험은 바깥 트랜잭션에서 `ROLLBACK`했다. 독립 QA와 운영 반영 전까지 최종 판정은 NG다.

## 2026-12-10 앱 채널 결제 정확성 11회차 보정 (builder 시험 PASS, 독립 QA 대기)

- **✅ `TC-APP-01-4` 공급자 판정**: HTTP 404·503, Apple 온라인 인증서 확인 통신 오류, Google·Toss 결제 대기는 재검증 대상으로 남는다. 공급자 서명 또는 본문이 명시한 실패와 거래 귀속 불일치만 확정 거절한다. Deno 표적 시험 38/38 PASS.
- **✅ `TC-APP-01-5` 적립 또는 환불 종결**: 취소 의도 정상 결제는 적립 1건, 마감 목표 Google 결제와 탈퇴 완료 뒤 Toss 결제는 수동 환불 처리 대기 1건, 공급자 환불 증명은 완료 기록 1건이다. 신규 pgTAP 18/18 PASS.
- **✅ `TC-APP-09-2·15` 탈퇴 경계**: 웰컴 몫을 먼저 회수하고 실제 수익 잔액은 Q7대로 탈퇴를 막는다. 결제자 본인의 미확인 작업도 intent 만료 24시간 뒤 해제되며 늦은 정상 거래는 다시 처리된다.
- **✅ 권한·웹훅 회귀**: `confirm_cheer_payment`는 anon·authenticated 불가, service_role 한시 허용이다. 공통 적립 pgTAP 18/18, 알림 폴백 8/8, 웹훅 Vitest 11/11, 보안 TypeScript PASS.
- **⚠️ 미검증**: 초기화 DB 전체 회귀, 실제 공급자 sandbox 거래와 Google 환불, Apple·Apps in Toss 운영자 환불 처리, 독립 QA, push·배포·운영 DB 반영은 수행하지 않았다. 앱 production gate는 D-064대로 꺼져 있다.

## 2026-11-27 2.4.5 공개 목표 응원 문구·GlitchTip (🔧 builder 보정 · 독립 QA 대기)

- **🔧 `QA-TC-245-CHEERWORD-01`**: 로컬 응원 문구 4개 화면을 일반·줄임 동작으로 측정했다. 390×664 최하단 447.5px < 고정 액션 482px, 360×640 447.5px < 458px, `scrollY=0`, 4/4 PASS. 운영 2.4.5 배포 후 동일 slug 재확인은 독립 QA 항목이다.
- **🔧 `QA-TC-245-GLITCHTIP-01~03`**: 웹 DSN 미설정 비활성·오류 100%·tracing 0·환경·릴리스·PII 제거 3/3 PASS. **🔧 `QA-TC-245-EDGE-01~03`**: Edge 동일 계약·5xx 전용 보고 3/3 PASS. Edge 진입점 16개 Deno check PASS.
- **⚠️ 외부 수신 미검증**: GlitchTip 프로젝·DSN이 없으므로 실제 이벤트 수신을 완료로 표시하지 않는다. 운영 배포·push·운영 DB 쓰기·GlitchTip 프로젝 생성은 실행하지 않았다.

## 2026-11-27 앱 채널 `main 24166f9` 이관 (시험 PASS · production build 자원 차단)

- **✅ 기존 회귀 3건 해소**: 앱 채널 구브랜치의 `social_my_page_achievements` 1건과 `v2_prototype_contract_completion` 2건은 제품 로직 결함이 아니라 최신 main의 환영 응원·고유 응원자 fixture 계약을 옛 브랜치가 덮어쓴 결과였다. 최신 main 시험을 보존한 이관판에서 세 항목 모두 통과한다.
- **✅ 결제 권한 충돌 해소**: 재번호화한 앱 채널 마이그레이션 10개를 `20261127020000`~`20261127029000`으로 main 뒤에 배치했다. `service_role`은 외부 단일 진입점 `credit_purchase`만 실행하고 내부 `confirm_cheer_payment`는 직접 실행하지 못한다. 웹 Toss Deno·pgTAP도 같은 계약으로 바꿨다.
- **✅ DB·함수·클라이언트 계약**: 깨끗한 로컬 reset 뒤 pgTAP 37파일·689건, Deno 175건, 웹 Vitest 112파일·671건, 모바일 Vitest 4파일·25건, 앱인토스 Vitest 2파일·11건이 통과했다. Android 대체결제 환경값 기본 `false` 계약을 별도 시험으로 고정했다.
- **증거**: `.goal/runs/app-channels-main-20261127/`의 `db-reset.log`, `pgtap-full-pass.log`, `deno-full-pass.log`, `web-test-pass.log`, `mobile-test.log`, `miniapp-test-pass.log`. 앱인토스 production·AIT build와 웹 `/updates`·Expo Web·앱인토스 headless HTTP 200·console error 0도 같은 폴더에 있다.
- **⚠️ 자원 차단**: 앱인토스 build는 PASS했지만 웹 production build와 Expo Android export는 공용 heavy slot을 30분 기다린 뒤 다른 Gradle 2건의 장기 점유로 실행 전 종료코드 75가 됐다. 제품 실패가 아니라 미실행이며 `web-build.log`, `mobile-build.log`가 증거다.
- **현재 판정**: 로컬 시험·headless 렌더 계약은 충족했다. 웹·iOS·Android production build 재실행, 독립 QA, 실기기, Toss Sandbox, 스토어 콘솔, 실결제·push·배포 전에는 build 단계를 PASS로 올리지 않는다.

## 2026-11-27 2.4.4 친구 목표 앱 안 알림 (builder PASS · 독립 QA 대기)

- **✅ INAPP 생성 계약**: `PUBLIC`·`FRIENDS` 목표는 ACTIVE 친구에게 목표당 한 번, `PRIVATE` 목표는 0건이다. 공개범위는 생성 화면·draft·5인자 `create_goal`의 같은 INSERT에서 확정해 비공개 전환 전 알림 누출을 막았다. 알림 저장 실패는 목표 INSERT를 되돌리지 않는다.
- **✅ 표시 회귀**: 알림 목록은 저장 문구를 표시하고 친구의 해당 목표로 이동한다. 업로드 세로 표지는 공통 `GoalCover`에서 상단 초점을 사용하며, 응원 문구는 레이아웃 스크립트가 늦거나 없어도 정적 폴백을 먼저 표시한다.
- **✅ builder 증거**: 격리 DB 신규 pgTAP 16/16 + 기존 `create_goal` 10/10, 전체 TypeScript·Vitest 111파일 667/667, production build, 로컬 `/api/health`·`/updates`·`/onboarding`·`/g/knirdtaq` HTTP 200, 디자인 토큰 신규 위반 0. Claude Sonnet 5.5 교차 리뷰는 이전 개인정보 MAJOR 해소 후 PASS다.
- **⚠️ 미검증 — 브라우저 계약**: 관련 headless Playwright와 9개 모바일 폭 측정은 heavy-slot 첫 순번에서 1,802초 기다렸지만 다른 Gradle 2건이 슬롯을 계속 점유해 실행 전 종료코드 75로 끝났다. 제품 실패가 아니라 시험 미실행이며, 슬롯 해소 뒤 동일 스크립트를 다시 돌려야 한다.
- 운영 migration·push·배포·운영 DB 쓰기는 하지 않았다. 독립 QA와 실제 친구 2계정 알림·배지·딥링크 확인 전 단계 판정은 미승인이다.

## 2026-11-27 2.4.3 CI 수리 (builder PASS · 원격 CI 재실행 대기)

- **✅ PASS — 카카오 callback claim 최소 권한**: 운영 경로가 `service_role` 클라이언트의 `claim_kakao_oauth_callback` RPC임을 확인했다. 마이그레이션에서 claim 테이블 직접 권한을 명시 회수하고 RPC 실행권만 유지했으며, pgTAP은 RPC 정상·중복 거절·잘못된 hash 거절·직접 조회 거절·hash 2건 저장을 9/9로 검증했다.
- **✅ PASS — 환전 overflow 캡처 응원자 목록**: 제품 코드는 `GoalSupporterList`를 한 번만 렌더한다. CI의 2개 관찰은 `waitForURL`이 App Router 화면 교체보다 먼저 끝난 전환 구간이었으므로 locator가 단일 DOM으로 수렴할 때까지 기다리게 했다. 재시도의 전화번호 누락은 복합 캡처 시험이 프리필에 의존하지 않도록 필수 입력을 명시했다. Playwright 13/13 PASS.
- **✅ 회귀 증거**: 전체 Vitest 111 files·663 tests PASS, Next production build·TypeScript·23개 정적 페이지·Safari 15 문법 검사 PASS. 로그는 `.goal/runs/2.4.3-ci-fix/`에 보관했다.
- 범위: 로컬 수정·검증·커밋까지만 한다. 원격 CI 재실행·push·배포·운영 DB 반영은 컨트롤러가 한다.

## 2026-11-27 2.4.3 묶음 신규 결함 (builder 증거 충족·독립 QA 대기)

- **❌ NG 등록 — 목표 사진 크롭**: 운영 `/g/ym7gh6kb`에서 세로 목표 사진을 가로 배너로 표시할 때 중앙 기준 크롭으로 얼굴이 잘린다. 공개 목표·친구 상세·내 목표의 동일 배너 경로를 함께 보정하고 직접 렌더로 재검증해야 한다.
- **❌ NG 등록 — 프로필 사진 혼합 콘텐츠**: 회원 `profile_image`가 `http://k.kakaocdn.net/...` 형태로 저장·표시될 수 있다. 저장 경계와 표시 경계에서 HTTPS로 정규화하고, 기존 운영 데이터는 별도 비파괴 `UPDATE` 마이그레이션으로 교정해야 한다.
- **🔧 builder 보정**: 업로드 사진에만 상단 25% 초점을 적용하는 공통 커버 계약과 단위 시험을 추가했다. 카카오 프로필은 OAuth·프로필 저장, 웹 표시, 별도 비파괴 UPDATE 마이그레이션 세 경계에서 HTTPS로 승격한다. 목표 사진 Slack 기본 관리자 링크도 운영 주소로 바꿨다.
- builder 증거: 표적 Vitest 5파일 30/30·Deno 2파일 22/22, 전체 TypeScript·Vitest 111파일 663/663, Deno 124/124, pgTAP 30파일 537/537, production build·Storybook build·Supabase 서버 계약 4종 PASS. 헤드리스 `/updates` HTTP 200·콘솔 오류 0, 업로드 세로 사진 Storybook `object-position: 50% 25%`·콘솔 오류 0을 관찰했다. 관련 Playwright는 공용 heavy slot 대기 중이다.
- 현재 판정: builder의 정적·통합·렌더 증거는 충족했다. 관련 Playwright와 독립 QA 승인 전이므로 단계 판정은 **NG 유지**다.
- 운영 배포·운영 DB 반영·push는 이 builder 범위 밖이며 컨트롤러가 수행한다.

## 2026-11-26 2.4.2 목표 등록 알림톡 템플릿 교체 (독립 QA 미수행)

- **❌ NG 등록**: 운영 2.4.1의 목표 생성 경로는 `CHEER_RECEIVED` 템플릿과 “해낼게” 표시명을 쓴다. 2026-11-26 검수 승인된 목표 등록 전용 `GOAL_CREATED_V1`의 회원 닉네임·목표 slug·공개 목표 링크 계약과 다르다.
- **🔧 builder 보정**: 2.4.2 후보에서 `GOAL_CREATED` 한 통으로 교체하고 닉네임·전화번호·slug를 인증된 원자 claim RPC 반환값으로 고정했다. 표적 Deno 21건·Vitest 16건·pgTAP 13건, 전체 Deno 111건, 전체 TypeScript·Vitest 607건, 환경 계약 변이 51건, Deno check, 로컬 typegen, build, 헤드리스 렌더 200·콘솔 오류 0을 확인했다.
- 현재 판정: build 증거는 충족했다. 독립 QA PASS·운영 시크릿·migration·Edge Function 적용과 실 수신은 미검증이다.
- 증거: `.goal/runs/2.4.2-goal-created/{deno-targeted.log,vitest-targeted.log,pgtap-targeted.log,deno-full.log,deno-check.log,full-vitest.log,qa-contracts.log,typegen.log,build.log,dev-server.log,headless-smoke.json,api-unauth.log}`. 전체 pgTAP은 기존 stack migration 이력 불일치와 잔존 social fixture 3건 때문에 실패했으며 이번 2파일 13건과 분리해 기록했다.

## 2026-11-26 2.4.1 build 결함 등록·보정 (독립 QA 미수행)

- **NG 등록**: 운영 2.4.0은 응원 도착 `CHEER_RECEIVED` 알림톡은 보내지만, 목표 생성 시 DB가 웰컴 응원을 만들어도 notify 호출이 없어 알림톡은 0건이었다.
- **🔧 builder 보정**: 2.4.1 후보에 본인 소유·최근 목표·웰컴 응원·1회 claim 검증과 best-effort notify를 추가했다. 표적 단위 6/6, 전체 Vitest·TypeScript 604/604, pgTAP 8/8, build, 헤드리스 렌더 200·콘솔 오류 0이다. 이는 build 증거이며 독립 QA PASS·운영 배포·실 알림톡 수신 판정은 아니다.
- 증거: `.goal/runs/2.4.1-welcome-cheer/{targeted-vitest.log,full-vitest.log,pgtap-targeted.log,build.log,smoke-curl.log,headless-smoke.json}`.
> ✅ 독립 리뷰 1회차 보정 (2026-11-26 14:12 KST): 관리자 승인을 기다리던 오래된 목표 사진보다 새 활성 사진이 늦게 만들어졌으면 DB가 `asset_stale`로 승인을 거부하고, `/admin`은 짧은 만료 서명 썸네일과 `더 새 사진이 이미 공개됨`을 표시하며 승인 버튼을 비활성화한다. Slack 알림에는 서명값 없이 `/admin` 링크만 싣는다. 주인 화면의 `my_social_dashboard` 응원 수·아바타와 `my_goal_cheer_summary.total_count`도 환영 응원을 한 사람으로 포함하고 금액·환전·업적 집계는 유지했다. pgTAP 3파일 84건, Playwright 소셜 2건·분석 5건, 전체 Vitest 106파일 643건, production build 종료코드 0을 확인했다.

> ✅ 로컬 보정 (2026-11-26 13:38 KST): 친구 카드·상세에 친구의 프로필 사진·이름·소개를 표시하고 최근 응원을 보조 줄로 유지했다. 환영 응원은 카드·상세 응원 수와 아바타에서 한 사람으로 다시 센다. 분석 동의 배너와 Clarity 진입점을 제거했으며 회원·비회원 모두 외부 분석 요청 0을 확인했다. 목표 사진은 자동 파일 검사 뒤 즉시 활성 커버가 되고 Slack 운영 알림을 호출하며 `/admin`에서 내릴 수 있다. pgTAP 37/37, 관련 Playwright 친구 1/1·분석 5/5, 관련 Vitest 32/32, production build 종료코드 0, 디자인 토큰 신규 위반 0이다. 운영 Slack 실제 수신과 운영 반영은 범위 밖이라 미검증이다.

| 케이스번호 | 무엇을 확인 | 기대 | 현재 판정 |
|---|---|---|---|
| `QA-TC-FRIEND-PROFILE-01` | 친구 목록·상세 프로필 | 친구 사진·이름·소개, 그 아래 최근 응원 | ✅ 테스트됨 |
| `QA-TC-WELCOME-CHEER-01` | 환영 응원 집계 | 주인·친구 화면의 응원 수·아바타·카드에 1명으로 포함, 금액·환전·업적 제외 유지 | ✅ 테스트됨 |
| `QA-TC-ANALYTICS-HIDDEN-01` | 분석 동의 화면·외부 요청 | 회원·비회원 배너 0, 동의 전 Google·Microsoft·Facebook 요청 0 | ✅ 테스트됨 |
| `QA-TC-GOAL-COVER-01` | 목표 사진 업로드·즉시 공개·알림·관리자 내리기 | 검사 통과 직후 업로드 사진 노출, 실패 문구, Slack 알림, `/admin` 내리기 | ✅ 테스트됨, Slack 실제 수신 미검증 |
| `QA-TC-GOAL-COVER-02` | 오래된 검수 사진과 새 활성 사진의 승인 순서 | 관리자 썸네일 표시, 오래된 사진 승인 거부, 새 활성 사진 유지 | ✅ 테스트됨 |

> 🔧 로컬 보정 (2026-11-26 01:55 KST): 내가 응원한 친구 목표가 마감·완료로 활성 목표 목록에서 빠져도 친구 카드와 상세에 `내가 보냄 · ‘목표명’ · 메시지`를 표시한다. pgTAP `QA-TC-FL-04` 1/1, Chromium Playwright `QA-TC-FL-04` 2/2, 전체 pgTAP 511/511, Vitest 642/642, production build 종료코드 0을 통과했다. `npm run test:e2e`는 Chromium으로 고정했고 WebKit 프로젝트는 CI 명시 실행에서만 사용한다.

> 🔧 로컬 보정 (2026-11-26 01:36 KST): 친구가 로그인 회원의 목표에 보낸 최근 응원도 숨기지 않고 친구 카드와 상세에서 `친구가 보냄 · 내 목표 ‘…’` 맥락을 붙여 표시한다. `my_friend_goals`는 최근 응원 목표 제목을 함께 반환한다. pgTAP은 `QA-TC-FL-03` 1/1과 환영 응원 픽스처가 있는 `FD-08` 2/2, 전체 510/510을 통과했다. Chromium Playwright `QA-TC-FL-02·03·FD-04~08` 1/1, Vitest 640/640, production build 종료코드 0, 디자인 토큰 신규 위반 0이다. WebKit 프로젝트는 등록했으나 이 호스트의 브라우저 런타임 의존성 부재로 미검증이며 아래 CI 항목을 열어 둔다.

> 🔧 로컬 보정 (2026-11-26 01:17 KST): D-054에 맞춰 비회원 분석 동의 배너를 제거하고, 로그인 회원만 계정 동의를 조회하는 단일 Provider로 통합했다. 브라우저의 `granted`는 계정으로 복사하지 않고 `denied`만 이전하며 로그아웃 때 로컬 동의와 분석 쿠키를 지운다. 배너 CSS를 전용 파일로 분리해 `globals.css`를 5,116줄로 맞췄고 토큰 밖 글자 크기·그림자를 제거했다. 주문 생성 전 일반 오류는 출금 가능성 문구 없이 재시도만 안내하고, 빈 닉네임은 익명 응원만 허용한다. production build 종료코드 0, Vitest 638/638, Deno 119/119, pgTAP 509/509, Playwright 분석 동의 5/5와 친구 회귀 1/1, 디자인 토큰 신규 위반 0을 확인했다. 독립 개인정보 리뷰와 운영 반영은 열어 둔다.

> ❌ NG (2026-11-26 01:0x KST): 독립 리뷰에서 분석 동의 배너가 비회원에게 노출되는 D-054 위반, 5천 줄 전역 CSS 재비대, 공용 브라우저의 다른 회원 동의가 계정에 복사되는 개인정보 무결성 결함을 확인했다. 정의되지 않은 글자 크기 토큰과 그림자 리터럴, 중복 동의 조회, 주문 생성 전 오류의 결제 후 문구, 빈 닉네임의 비익명 응원 경로도 함께 수정하고 비회원 요청 0건 및 공용 기기 A→B 미승계 회귀 시험을 통과하기 전에는 2.4.x 운영 반영을 승인하지 않는다.

> 🔧 로컬 보정 (2026-11-26 00:40 KST): 친구 최근 메시지의 `goal_id`를 응답 계약에 추가하고 그 목표를 카드 대표로 정렬했다. 상세 응원 이력은 목표 제목을 표시하며, 환영 응원은 응원 수와 아바타 양쪽에서 제외한다. 카카오 `http` 프로필 주소는 로그인 저장·렌더·기존 데이터 마이그레이션에서 `https`로 바꾸고 이미지 오류 시 이니셜을 표시한다. 시안 이탈 사유: 실사용자 세로 사진. 큰 원형 아바타와 이름으로 변경했다. 로컬 production 모드 build 종료코드 0, 전체 Vitest 632/632, Deno 119/119, pgTAP 509/509, Playwright `QA-TC-FL-02·FD-04~08` 1/1, 디자인 토큰 신규 위반 0을 확인했다. 운영 반영과 실기기 항목은 열어 둔다.

> ❌ NG (2026-11-26 00:4x KST): 친구 목록의 대표 목표와 최근 응원 메시지가 서로 다른 목표를 가리키고, 친구 상세의 응원 기록에 목표 구분이 없으며, 카카오 `http` 프로필 사진은 보안 정책에 막혀 표시되지 않는 결함을 운영 재현으로 확인했다. 환영 응원 포함 기준도 응원 수와 아바타 목록에서 달랐다. `QA-TC-FL-01·02`, `QA-TC-FD-04~08`과 결제 승인 뒤 목표 마감 회귀 시험이 통과하기 전에는 2.4.x 소셜 화면과 결제 확정 변경을 출고하지 않는다.

## 2.4.x 운영 반영 전 선행 조건

- [ ] `ALIMTALK-LIVE-01` 기존 알림톡 3종이 실제 단말에 도착하고 Solapi 메시지 상태 조회 결과가 성공 코드 `4000`인지 확인한다.
- [ ] `KAKAO-INAPP-LIVE-05` iOS와 Android 카카오톡 인앱 로그인 실기기 5개 경로를 완료하고 기기, 운영체제, 카카오톡 버전, callback 뒤 로그인 상태를 기록한다.
- [x] `PAY-CONFIRM-CLOSED-GOAL-01` 주문 생성 뒤 목표가 마감돼도 Toss 승인 완료 주문의 `confirm_cheer_payment`가 결제, 응원, 원장을 정확히 확정한다. PRD v0.5.1 E18. Deno 1건과 pgTAP 4단언으로 payment `DONE`, cheer `CONFIRMED`, 원장 `EARN` 1건을 확인했다.
- [ ] `QA-TC-FD-05-WEBKIT-CI` CI WebKit 프로젝트에서 친구 목록·상세의 카카오 아바타 `naturalWidth>0`과 `currentSrc=https`를 확인한다. 로컬 호스트는 WebKit 런타임 의존성이 없어 `env-blocked`다.

> 시안 이탈 사유: 실사용자 세로 사진. 친구 상세의 가로 사진 띠를 큰 원형 아바타와 이름으로 바꾸며, 승인 시안의 정보 구조는 유지한다.

> 🔧 로컬 보정 (2026-11-26 00:20 KST): 분석 정보 국외 이전 동의 UI를 작은 하단 띠로 줄이고 로그인 회원 선택을 `member` 계정에 저장했다. Meta 픽셀 로드·전환 경로는 광고 집행 전까지 제거했다. production Playwright 4/4에서 선택 뒤 배너 소멸, 재방문·새 브라우저 계정 복원, 동의 전 Google 0·Microsoft 0·Facebook 0 요청과 동의 뒤 Facebook 0 요청을 확인했다. pgTAP 9/9, 순차 Deno 117/117, 전체 Vitest 630/630, build 종료코드 0, 디자인 토큰 신규 위반 0이다. 개인정보·마이그레이션 독립 리뷰와 운영 반영은 열어 둔다.

## 분석 정보 국외 이전 동의 열린 항목

- [ ] `AN-CONSENT-REVIEW-01` 다른 모델이 동의 계정 저장 마이그레이션, RLS, 동의 전 무전송 계약을 독립 리뷰한다.
- [ ] `AN-CONSENT-STAGING-01` staging 로그인 계정으로 선택 뒤 다른 브라우저에서 배너가 다시 뜨지 않고 Google·Microsoft·Facebook 동의 전 요청이 0인지 확인한다.
- [ ] `AN-CONSENT-PRODUCTION-01` 운영 반영 뒤 실제 호스트에서 미선택·거부·허용·철회 네 상태와 Meta 요청 0을 확인한다.

> ❌ NG (2026-11-25 23:1x KST): `684f807` 독립 리뷰에서 결제 경보의 잘못된 Slack 환경변수, 사용자 취소의 출금 가능성 오안내, 친구 응원 메시지 펼치기 기능 삭제, 전역 CSS 비대화를 확인했다. 권고 항목을 포함한 회귀 시험과 build, Vitest, Deno, Playwright, 디자인 토큰 검사가 통과하기 전에는 결제·친구 화면 보정을 출고하지 않는다.

> 🔧 로컬 보정 (2026-11-25 23:44 KST): 결제 경보를 운영 `SLACK_WEBHOOK_URL`과 3초 제한시간으로 고정하고, 허용 간편결제·terminal 주문 재진입·오류 문구·익명 이름 예외·성장 결과 뒤 복귀·친구 카드 접기·초대 안내 회귀 시험을 추가했다. production build 종료코드 0, 전체 Vitest 628/628, Deno 20/20, 헤드리스 Playwright 1/1, 디자인 토큰 신규 위반 0, fixture 잔존 0을 확인했다. 실결제와 운영 Slack 수신 항목은 계속 열어 둔다.

> ❌ NG (2026-11-25 22:33 KST): `087dd96` 재리뷰에서 JavaScript가 실행되지 않으면 `/auth/kakao/pending`이 세션을 확인하지 못하고, `/auth/kakao/external`의 외부 브라우저 링크도 생성되지 않는 막다른 화면을 확인했다. 서버 세션 판정·서버 렌더 링크·`<noscript>` 일반 링크와 JavaScript 비활성 Playwright가 통과하기 전에는 출고하지 않는다.

> 🔧 로컬 보정 (2026-11-25 23:00 KST): pending 서버 세션 판정과 redirect, external 서버 렌더 링크, `<noscript>` 일반 링크를 구현했다. JavaScript 비활성 Playwright를 포함한 카카오 범위 6/6, 전체 Vitest 623/623, production build 종료코드 0을 확인했다. iOS·Android 실기기 항목과 운영 반영은 계속 열어 둔다.

> ❌ NG (2026-11-25 18:47 KST): 카카오 로그인 세션 2건이 발급됐지만 이후 사용이 0건이어서 인앱 브라우저에 세션이 적용되지 않은 재발로 판정했다. `16f37df` 독립 리뷰도 callback 응답 경쟁, 조용한 인앱 fallback, 진단 로그 부족, 초안 이관 안내 부족, claim 장애 차단을 배포 차단 결함으로 판정했다. 아래 실기기 항목과 callback 세션 확인이 닫히기 전에는 카카오 인앱 로그인 수정을 운영에 배포하지 않는다.

## 카카오 인앱 로그인 열린 항목

- [ ] `KAKAO-LIVE-IOS-01` iOS 카카오톡 최신 버전에서 목표 작성, 외부 Safari 전환, 카카오 로그인, callback 뒤 로그인 상태, 목표 저장까지 확인.
- [ ] `KAKAO-LIVE-ANDROID-01` Android 카카오톡 최신 버전에서 목표 작성, 외부 기본 브라우저 전환, 카카오 로그인, callback 뒤 로그인 상태, 목표 저장까지 확인.
- [ ] `KAKAO-FALLBACK-IOS-01` iOS에서 외부 전환 스킴 실패 시 안내 화면에 머물고 `공유 버튼 → Safari로 열기` 수동 절차가 보이는지 확인.
- [ ] `KAKAO-FALLBACK-ANDROID-01` Android에서 외부 전환 스킴 실패 시 안내 화면에 머물고 `⋮ → 다른 브라우저로 열기` 수동 절차가 보이는지 확인.
- [ ] `KAKAO-DIAG-01` 운영 로그에 브라우저 요청 특성, callback claim 결과, 최종 응답 종류가 남고 code·token 원문은 남지 않는지 확인.
- [ ] `KAKAO-COPY-IOS-01` iOS 카카오톡 실기기에서 `공유 버튼 → Safari로 열기` 안내가 실제 메뉴와 일치하는지 확인. 현재 문구는 실기기 미검증.

### 카카오톡 실기기 확인 절차

1. iOS와 Android 각각 카카오톡 최신 버전에서 새 목표 제목과 마감일을 입력하고 `저장하고 내 링크 받기`를 누른다.
2. 카카오 로그인 버튼을 누른 직후 초안이 외부 브라우저로 옮겨지지 않을 수 있다는 안내를 확인한다.
3. 자동 전환 성공 경로는 iOS Safari 또는 Android 기본 브라우저에서 카카오 로그인을 마치고, callback 세션 확인 화면을 거쳐 로그인 상태가 적용되는지 확인한다.
4. 자동 전환 실패 경로는 인앱 OAuth로 자동 이동하지 않고 안내 화면에 머무는지 확인한다. iOS는 `공유 버튼 → Safari로 열기`, Android는 `⋮ → 다른 브라우저로 열기` 문구와 잠시 뒤 나타나는 보조 링크를 확인한다.
5. 목표 저장은 한 건만 생성되는지 확인하고, 다른 탭을 함께 열어도 중복 목표가 생기지 않는지 확인한다.
6. 실패 경로는 `/?auth_error=...`에서 로그인 실패와 미진행 사실, 재시도 행동이 보이는지 확인한다.
7. 같은 시각 서버 로그에서 user-agent, `sec-fetch-*`, `sec-purpose`, `x-requested-with`, claim 결과, 최종 응답 종류를 대조한다. OAuth code와 session token 원문은 로그에 없어야 한다.
8. 실기기 모델, 운영체제, 카카오톡 버전, 시각, callback 뒤 로그인 상태, 생성된 목표 수, 캡처 경로를 각 항목의 종료 증거로 기록한다.

> ❌ NG (2026-11-25): 운영 주문 29에서 토스 간편결제(카카오페이)는 승인됐지만 `toss-confirm`이 카드 외 결제로 오판했고, 보상 취소도 IP 정책으로 실패해 `manual_reconcile_required`와 `cheer PENDING`이 남았다. 같은 회차에 응원 표시 이름 임의 입력, 결제 실패 안내 부족, 결제 뒤 목표 복귀 실패, 친구 카드 일부 비활성, 초대 공유 안내 겹침을 확인했다. 운영 결제는 아래 결제수단별 실결제·보상·화면·알림 항목이 모두 닫히기 전까지 켜지 않는다.

## 운영 결제 재활성화 전 열린 항목

- [ ] `PAY-LIVE-CARD-01` 카드 실결제 1회, 응원·결제·원장 확정과 전액 취소 보상 확인.
- [ ] `PAY-LIVE-KAKAOPAY-01` 카카오페이 실결제 1회, 응원·결제·원장 확정과 전액 취소 보상 확인.
- [ ] `PAY-LIVE-TOSSPAY-01` 토스페이 실결제 1회, 응원·결제·원장 확정과 전액 취소 보상 확인.
- [ ] `PAY-LIVE-NAVERPAY-01` 네이버페이 실결제 1회, 응원·결제·원장 확정과 전액 취소 보상 확인.
- [ ] `PAY-FAIL-UI-01` 승인 거절·사용자 취소·승인 상태 불명·네트워크 오류 화면에서 출금 가능성과 다음 행동 확인.
- [ ] `PAY-COMP-ALERT-01` 자동 취소 실패 시 운영 Slack에 주문번호·금액·사유가 즉시 도착하는지 확인.
- [ ] `CHEER-NAME-01` 응원은 로그인 필수, 비익명 표시 이름은 회원 프로필 이름 고정, 익명은 토글로만 선택되는지 확인.
- [ ] `PAY-RETURN-01` 결제 완료 화면의 목표 복귀 버튼이 원래 목표 화면을 열고 빈 화면이나 창 닫힘이 없는지 확인.
- [ ] `FRIEND-CARD-01` 친구 카드 본문을 누르면 같은 친구 목표 상세로 이동하는지 확인.
- [ ] `FRIEND-CLAMP-01` 친구 카드의 긴 최근 응원은 2줄에서 꺾쇠 하나로 펼치고 다시 접히며, 꺾쇠가 상세 링크와 중첩되지 않는지 확인.
- [ ] `INVITE-STATUS-01` 초대 공유 안내가 360·390·430px에서 공유 버튼과 겹치지 않는지 확인.

> **재활성화 관문:** 위 결제수단별 실결제·보상, 실패 화면, 운영 알림, 응원 이름, 결제 복귀, 친구 카드, 초대 안내 항목이 모두 닫히기 전에는 운영 `PAYMENTS_ENABLED`를 `true`로 바꾸지 않는다.

> 🔧 로컬 보정 (2026-11-25): iOS 카카오톡 인앱 브라우저의 외부 브라우저 전환+fallback, callback code 원자 claim, `/onboarding` focus·visibility 세션 재조회와 저장 의도 1회 소비를 구현했다. 로컬 DB 동시성 true 1/false 7, pgTAP 8/8, 헤드리스 Chromium 2/2, 전체 Vitest 609/609, build 0을 확인했다. 운영 반영·실사용자 이다솔 재검증은 범위 밖이므로 QA 완료로 전환하지 않는다.

| 표지 | 값 |
|---|---|
| 현재 보고 버전 | v2.2.0 (2026-11-12, 업데이트 의견·회원 본 버전 동기화) |
| 현재 상태 | **✅ builder 증거 충족, 독립 qa 재승인 대기.** source `617b084` staging에서 `/updates` 의견 제출의 실제 GA4 `rating` collect, 회원 Auth `user_metadata`·비회원 `localStorage` 동기화, 줄바꿈 보존, 카드 닫기 뒤 홈 CTA를 확인했다. 최종 회귀와 9폭 수치는 아래 현재 결과를 따른다 |
| 작성자·모델 | 기존 판정: qa-verifier / Claude Opus 5.5. 2.2.0 문서·증거 정합: code-builder / GPT-5 Codex |
| 라인·단계 | `v2`, `current_stage: qa`, 독립 qa 승인 줄 미작성 |
| 제품 source | `617b084bfeb4ffb9b91ac3b08b136d27f287269d`: 2.2.0 업데이트 의견·회원 본 버전 동기화·줄바꿈·CTA 회귀 시험 |
| staging | `https://haenael-ge-v2-staging-100-b.vercel.app`, immutable URL `https://haenael-2pkm2o2oe-100-b.vercel.app`, health `sourceSha=617b084bfeb4ffb9b91ac3b08b136d27f287269d`, `version=2.2.0`, `database=ok` |
| 승인 시안 핀 | `docs/design/prototypes/social-viral-loop-v3-opus5.html` v3.0.0, SHA-256 `afca1c03…`(`pipeline-state.v2.md:52`). 작업트리 파일과 SHA 다름(이번 2화면 판정과 별도 추적), [O-1](#t-open) |
| 디자인 상세 | [design-conformance-matrix.md](design-conformance-matrix.md) v2.2.0 |

## 2026-11-25 · PROD-DEPLOY-OBS-01 · 🔧 로컬 구현·검증 완료, 운영 반영 전

| 대상 | 환경 | 판정 | 증거·해소 조건 |
|---|---|---|---|
| 배포 환경값의 실제 유효성 | Vercel provider 조회 | 🔧 구현 완료·provider 미검증 | `env pull` 값의 빈 문자열·암호문 블롭을 원문 없이 거절한다. 변조 계약 1/1 PASS. 현재 worktree에 Vercel project link가 없어 provider 실조회는 미검증이다. |
| 운영 공개 화면 스모크 | production read-only E2E | ✅ 관찰됨 | 운영 health 2.4.0, 결제 CTA 활성·시트 반응, Kakao SDK 초기화, iPhone·Android KakaoTalk UA hydration, 환전 무쓰기 3/3 PASS. 실결제·제품 쓰기 0건. |
| 자동 실패 통지 | GitHub Actions | 🔧 구현 완료·전송 미검증 | `failure()` 단계가 `SLACK_WEBHOOK_URL`로 실행 SHA·URL을 보낸다. GitHub secret 목록은 현재 토큰 권한 403으로 존재 여부를 확인하지 못했고 workflow 미배포라 실제 전송은 미검증이다. |
| Supabase 요청 배포 식별 | 브라우저 → Supabase | 🔧 로컬 검증 | `x-app-version`·`x-app-deploy` global header 단위 시험 2/2 PASS. 운영 REST·Auth·Storage CORS preflight 허용 관찰, goal-cover·profile Edge Function CORS Deno 12/12 PASS. 배포 후 edge_logs 표시는 미검증이다. |
| 배포 직후 수동 확인 | 운영 runbook | ✅ 문서화 | 환경값 유효성, 결제 CTA, 카카오 공유, iOS·Android KakaoTalk 실기기 로그인 1회를 아래 필수 목록으로 고정했다. |

### 배포(호스팅 이전 포함) 직후 필수 확인

- [ ] `check-deploy-env` provider 값 검사: 필수값 누락·빈 값·암호문 블롭 0건
- [ ] 운영 공개 목표: `PAYMENTS_ENABLED` 기대값과 결제 버튼 활성/비활성·문구 일치, 실결제 0건
- [ ] 운영 카카오 공유: 실제 Kakao SDK 초기화와 공유창 오류 0건
- [ ] iOS KakaoTalk 실기기: 로그인 → 원래 공개 목표 복귀 1회
- [ ] Android KakaoTalk 실기기: 로그인 → 원래 공개 목표 복귀 1회

## 2026-11-25 22:03 KST · IOS-SAFARI-LEGACY-01 · 🔧 로컬 수정·검증 완료, 운영 미반영

| 대상 | 환경 | 판정 | 증거 |
|---|---|---|---|
| iOS Safari 15+ / KakaoTalk WKWebView에서 로그인 버튼과 응원 목록 hydration | `origin/main` `34cd06e` 로컬 production build | 🔧 수정 전 `static{` 1개를 재현했다. `browserslist`를 Safari 15·iOS Safari 15로 낮춘 뒤 36개 청크에서 `static{`·`(?<=`·`(?<!` 각 0건, build·postbuild exit 0, Vitest 98파일 598건, typecheck 2종, lint exit 0, `/how` headless Chromium HTTP 200·console error 0이다. 실제 iOS Safari 15와 운영 반영은 미검증이다. | `.goal/runs/ios-safari-legacy-20261125/{build-before.log,static-before.txt,build-after.log,forbidden-syntax-after.log,vitest.log,typecheck-unit.log,typecheck-security.log,lint.log,headless-smoke.log}` |

## 목차 <a id="t-toc"></a>

**현재 보고 (source `617b084` 2.2.0 업데이트 의견·회원 본 버전 동기화 · 독립 qa 재승인 대기)**
1. [요약](#t-summary)
2. [목적·범위·참고 기준](#t-scope)
3. [수용 조건과 결과](#t-results)
4. [추적성](#t-trace)
5. [증거와 경로 해석](#t-paths)
6. [한계와 오픈 이슈](#t-open)
7. [개정 이력](#t-revisions)

**과거 이력**
8. [회차별 이력 이관 기록](#t-history) → 원문 [archive/v2-qa-tracker-history-v1.0.0-claude-opus-20261109-2008.md](archive/v2-qa-tracker-history-v1.0.0-claude-opus-20261109-2008.md)

## 1. 요약 <a id="t-summary"></a>

- **2.2.0 공개 업데이트 의견**: `/updates`는 로그인 없이 HTTP 200이며 2.2.0·2.1.4·2.1.3을 최신순으로 렌더한다. staging에서 좋아요 제출 뒤 실제 GA4 collect의 `en=whats_new_feedback`, `ep.rating=like`, `ep.release=2.2.0`을 관찰했다. 분석 동의 거부 시 미전송 사실과 기존 공식 이메일 문의 경로를 표시한다. 새 테이블·마이그레이션은 없다.
- **회원·비회원 본 버전 기억**: 비회원은 `localStorage`, 회원은 Supabase Auth `user_metadata`와 `localStorage`에 본 버전을 저장한다. 로그인 시 두 저장소의 최신 SemVer를 사용하고 오래된 쪽만 올린다. 단위 시험으로 신규 회원·회원 메타데이터 우선·브라우저 저장소 우선 세 경계를 고정했다.
- **F-4·F-5와 staging 관찰**: 카드 요약과 업데이트 본문 computed `word-break`는 `keep-all`이다. 카드 390·1440px에서 하단 탭 겹침은 0이며, 첫 방문 카드 닫기 뒤 홈 핵심 CTA가 `/onboarding`으로 이동하는 Playwright 계약을 추가했다. 근거 `.goal/runs/v2-2.2.0-deploy-617b084/`.
- **정적·단위 시험**: Vitest 95파일 575건 전부 PASS, 디자인 토큰 검사 312파일·신규 위반 0, 웹 사용자 정의 클래스 누락·미등록 접두어 0이다. 근거 `.goal/runs/v2-2.2.0-local-617b084/`.
- **2.1.5 회귀 이력**: r1은 Codex 제한시간으로 15/45에서 중단됐고 그 test fixture가 r2 관리자 큐 2건에 영향을 줬다. 해당 데이터를 정리한 뒤 r3은 호스트 부하 20에서 법적 고지 2건이 timeout이었다. 최종 판정은 test fixture 잔존 0과 45/45를 함께 만족한 r4만 사용한다.
- **✅ F-3·F-4 builder 해소**: source `a74f33b`에서 `.wordmap-growth-kicker`의 강제 왼쪽 정렬을 제거해 승인 시안 `.dopa-top`처럼 가운데 정렬하고, `SMOKE-01`에 computed `text-align:center` 단언을 추가했다. preview 환경은 robots 전체 차단, production 분기는 기존 공개·비공개 규칙을 유지한다. `/privacy` 목차·본문 링크는 `--tap-min-size` 44px를 사용한다. 검색 노출·GA4·개인정보처리방침 9개 TC와 증거를 `docs/qa/testcases.md`에 추가했다.
- **최종 source 및 staging**: `a74f33b`. 격리 staging health가 `version=2.1.3`, `sourceSha=a74f33ba132176f32003104ab3456406e7d99a0d`로 일치하고 `/robots.txt`는 HTTP 200, `User-Agent: *`, `Disallow: /`만 반환한다. 근거 `.goal/runs/v2-f3-f4-deploy-a74f33b/`.
- **전체 회귀·정리**: 첫 실행에서 `45 expected / 0 unexpected / 0 flaky / 0 skipped`, EXIT 0, 477.8초다. 결제 기능은 HTTP 503으로 복구했고 DB·Auth·Storage fixture 잔존은 전부 0이다. 근거 `.goal/runs/v2-f3-f4-regression-a74f33b/`.
- **정적·단위·9폭 검증**: Vitest `93 files / 565 tests` PASS, 디자인 토큰 검사 `306 files / existing 40 / new 0` PASS다. `/privacy` 360·390·412·600·700·780·820·900·1000px에서 14개 누름 대상 모두 `tapBelow44=0`, `fontBelow13=0`, 가로 넘침·콘솔 오류 0이다. 근거 `.goal/runs/v2-f3-f4-local/`, `.goal/runs/v2-f3-f4-privacy-a74f33b/`.
- **✅ F-1·F-2 builder 해소**: source `a980a13`에서 승인 프로토타입 `#dopamine .wordmap.cloud`의 236px를 제품과 `SMOKE-01`에 복원했다. 피드백 박스는 스크롤 뒤 고정 하단 탭 위에 완전히 노출됨을 단언한다. 결제 성공·성장 화면은 390·1024·1440px에서 승인 clean frame과 제품을 같은 픽셀 폭으로 합성한 6쌍을 직접 확인했다. 근거 `.goal/runs/w12-regression-a980a13-r2/{captures,comparisons}/`.
- **최종 source 및 staging**: `a980a13`. 격리 staging 별칭과 immutable URL의 health가 `version=2.1.3`, `sourceSha=a980a13478274f9c9874c38c4aa3ac6efe80b73d`로 일치한다. 근거 `.goal/runs/v2-f1-deploy-a980a13/{deploy.json,alias.log,health-alias.json,health-immutable.json}`.
- **전체 회귀·정리**: 첫 실행은 Playwright Chromium revision 불일치로 실행 전에 중단했고 결제 기능을 HTTP 503으로 복구했다. 작업 전용 revision 1228을 설치한 허용 재실행은 `45 expected / 0 unexpected / 0 flaky / 0 skipped`, Playwright·전체 실행 EXIT 0, 497.0초다. DB·Auth·Storage fixture 잔존은 0이다. 근거 `.goal/runs/w12-regression-a980a13{,-r2}/`.
- **F-9 정적·단위 검증**: `web/src` 전수 검색에서 13px 미만 글자 리터럴 0, 디자인 토큰 검사 303파일·기존 40·신규 0, Vitest `92 files / 553 tests` 전부 PASS다. 마이페이지 응원 탭은 `--tap-min-size` 44px에 spacing 토큰 2px를 더해 최소 46px로 고정했다. 근거 `/tmp/haenael-f9-{design-token,vitest}-final5.log`, commits `6bed685`, `a95cd5a`, `dbc8dca`, `b772642`, `ad7dce4`.
- **전체 회귀와 후속 해소**: source `b772642`에서 허용된 전체 회귀를 2회 실행했다. 1차는 `44 expected / 1 unexpected`이며 유일한 실패는 `PW-02`에 수집된 `ERR_NETWORK_CHANGED`였다. 허용된 재실행은 `44 expected / 1 unexpected`이며 `/me` 전화번호 동의 안내의 14px 고아 줄바꿈을 발견했다. source `ad7dce4`에서 균형 줄바꿈으로 보정하고 최종 staging의 `QA-TC-SP-04`를 표적 재실행해 `1 expected / 0 unexpected`, fixture 잔존 0을 확인했다. 두 전체 회귀 모두 종료 후 결제 API HTTP 503과 fixture 잔존 0이었다. 반복 상한에 따라 최종 SHA 전체 45건은 재실행하지 않았다. 근거 `.goal/runs/w12-regression-b772642{,-r2}/`, `.goal/runs/w12-f9-sp04-ad7dce4/`.
- **최종 source 6경로 9폭**: `/onboarding`, `/me`, `/friends`, `/my`, `/g/<slug>`, `/cashout`을 360·390·412·600·700·780·820·900·1000px에서 측정했다. 54/54 모두 13px 미만 글자 0, 44px 미만 누름 0, 눌림 상태 커버 90% 이상, 가로 넘침 0, 콘솔 오류 0이며 시험 회원·목표·잔액·Auth 사용자의 잔존은 0이다. Auth 정리는 `auth.admin.deleteUser`를 사용했다. 근거 `.goal/runs/w12-f9-ergonomics-ad7dce4/{observations.json,run.log,*.png}`.
- **환전 3경로 4축 관찰**: `/cashout`, `/cashout/status`, `/cashout/history`를 각각 360·390·412·600·700·780·820·900·1000px에서 측정했다. 27/27 모두 13px 미만 글자 0, 본문 토큰 16px, 44px 미만 누름 0, 눌림 상태 100%, 가로 넘침 0, 콘솔 오류 0이다. 근거 `.goal/runs/w12-ergonomics-07a0075/{observations.json,measure.log,*.png}`.
- **fixture 정리**: 실측에 만든 폼 회원과 상태 회원, 환전 신청, ledger의 잔존은 각각 0이다. 정리는 `auth.admin.deleteUser` 경로를 사용했다. 근거 `.goal/runs/w12-ergonomics-07a0075/observations.json`의 `cleanup.remaining`.
- **현재 디자인 분모**: 기존 독립 판정 `26 일치 / 0 불일치 / 0 미확인`을 승계한다. `cashout`은 **일치(구조·순서. 추가 5요소는 2026-08-30 core 판정 승계, 시안 승격은 디자인 갱신 과제로 이관)**이며 픽셀 동일 판정이 아니다. 이번 턴에 시안 `cashout.png`와 최종 `allowed-form-390.png`를 직접 대조해 핵심 순서 유지와 추가 요소를 함께 기록했다. 내역 날짜 KST 표시는 `58316d8`에서 수정되고 경계 시각 단위 시험이 추가됐다.
- **qa 단계**: F-3·F-4 builder 수정·실측 증거를 정합했으며 독립 qa 승인 줄은 작성하지 않았다.
- **SEC-EXT-01 카카오 로그인 callback**: **PASS.** 루트 저장소 `.goal/feature-list.json`의 `G4-AUTH-01`에 2026-11-07 13:47 KST source `a738543` staging에서 실제 카카오 동의 뒤 `/my` 도달과 `auth.users` Kakao 행 `last_sign_in_at` 갱신 관찰이 기록돼 있다. `git diff --stat a738543..07a0075 -- web/src/app/auth web/src/lib/auth web/src/proxy.ts supabase/functions/auth-kakao`는 출력 0줄이다. 오늘 `.goal/runs/w12-f8-07a0075/kakao-probe.log` 재실행은 9342 크롬의 카카오 세션 만료로 `interactive_login_required`, `callbackObserved=false`, `productSessionPresent=false`였으므로 환경 미완으로 기록하고 기존 PASS를 뒤집지 않는다.
- **SEC-PAY-01 결제 callback**: `.goal/runs/w12-f8-8cb7b41/toss-success.log`의 `TOSS_CARD_EXTERNAL_AUTH`에서 토스 테스트 키도 카드사 본인인증을 요구함을 관찰했다. 성공 callback은 `accepted_unverified`, 취소·금액 변조는 PASS다. source `07a0075`에서 staging·운영 `cheer-order`가 각각 HTTP 503 `payments_disabled`임을 직접 확인했다. 근거 `.goal/runs/w12-f8-07a0075/{staging-cheer-order.http,staging-cheer-order.json,production-cheer-order.http,production-cheer-order.json}`.

## 2. 목적·범위·참고 기준 <a id="t-scope"></a>

- **목적**: 최종 source `617b084`의 2.2.0 업데이트 의견, 회원·비회원 본 버전 기억, 줄바꿈 보존, 카드 닫기 뒤 핵심 CTA를 staging 관찰과 누적 회귀에 연결한다.
- **범위 안(현재)**: `/updates`, 새로운 기능 카드, GA4 `whats_new_feedback` rating, Auth `user_metadata`·`localStorage` 동기화, 2경로 9폭, 누적 회귀 45건, 결제 기능 비활성 복구, fixture 정리, QA 문서 정합.
- **범위 안(과거 근거, 16e483d)**: 회귀 45건, 결제 성공·성장 2화면 3폭 직접 대조, 나머지 23화면 증거 재사용 판정. 당시 D-052 로 cashout 제외.
- **범위 밖**: 실제 Toss 승인 호출, 운영, 비 Chromium, 성능·부하·보안(회장 미지정).
- **참고한 보고서 구성(2026-11-09 조회)**: [GitLab 단위 시험 보고서](https://docs.gitlab.com/ci/testing/unit_test_reports/) 의 "요약 건수 먼저, 실패 건은 상세·첨부로 연결, 기준 대비 새 실패·해소 구분" 을 차용해 §1 건수 우선과 §8 이력의 614c949(44/45) 대비 해소 기록을 둔다. [Playwright 보고자](https://playwright.dev/docs/test-reporters) 의 "실행 하나 = JSON 객체 하나, 첨부는 별도 디렉터리" 구조를 차용해 §5 경로 root 표를 둔다. JUnit 첨부 태그·HTML 보고서는 채택하지 않았다(이 대장은 경로 표로 충분).

## 3. 수용 조건과 결과 <a id="t-results"></a>

| ID | 출고 항목 | 수용 조건 | 결과 | 증거(저장소 루트 기준) |
|---|---|---|---|---|
| RELEASE-PUBLIC-01 | 공개 업데이트 | 비로그인 HTTP 200, `public_note` 최신순 3개 | 충족. staging 200, 2.2.0·2.1.4·2.1.3 렌더 | `.goal/runs/v2-2.2.0-deploy-617b084/{verification.json,verify.log}`, `web/src/app/updates/__tests__/page.test.tsx` |
| WHATS-NEW-ONCE-01 | 버전별 카드 | 비회원 `localStorage`, 회원 Auth `user_metadata`, 같은 버전 재노출 없음 | 충족. 2.2.0 양쪽 저장·재노출 방지 단위 시험 PASS | `web/src/components/releases/__tests__/WhatsNewCard.test.tsx`, `.goal/runs/v2-2.2.0-local-617b084/targeted-vitest.log` |
| WHATS-NEW-SYNC-01 | 회원 로그인 동기화 | 두 저장소 중 최신 SemVer를 사용하고 오래된 쪽만 갱신 | 충족. 양방향 단위 시험 PASS | `web/src/components/releases/__tests__/WhatsNewCard.test.tsx` |
| WHATS-NEW-ACTION-01 | 카드 행동 | `써 보기`는 `/updates`, `의견 남기기`는 `/updates#feedback` | 충족. 생성 release note와 카드 링크 계약 일치 | `web/src/generated/public-release-notes.json`, `web/src/components/releases/WhatsNewCard.tsx` |
| WHATS-NEW-FEEDBACK-01 | 업데이트 의견 | 도착 화면에서 rating 제출, 동의 허용 시 GA4 collect에 rating·release 포함 | 충족. staging 실제 `rating=like`, `release=2.2.0` 관찰 | `.goal/runs/v2-2.2.0-deploy-617b084/{verification.json,updates-feedback-390.png,whats-new-e2e.log}` |
| WHATS-NEW-GA-BLOCKED-01 | Analytics 거부 | rating·대기열 미생성, 미전송 안내와 기존 문의 경로 | 충족. 단위 시험 PASS | `web/src/app/updates/__tests__/page.test.tsx` |
| WHATS-NEW-CTA-01 | 홈 핵심 CTA 회귀 | 카드 닫기 뒤 핵심 CTA 클릭 성공 | 충족. `/onboarding` 이동 Playwright PASS | `.goal/runs/v2-2.2.0-deploy-617b084/whats-new-e2e.log` |
| WHATS-NEW-WRAP-01 | 한국어 줄바꿈 | 카드 요약·업데이트 본문 `word-break:keep-all` | 충족. staging computed style 관찰 | `.goal/runs/v2-2.2.0-deploy-617b084/verification.json` |
| SEO-VERIFICATION-02 | 검색 소유 확인 | Google 메타 2개·Naver 메타 1개 | 충족. staging HTML 관찰 | `.goal/runs/v2-2.2.0-deploy-617b084/home.html` |
| SEO-UPDATES-01 | robots·sitemap | preview 전체 차단 유지, sitemap `/updates` 포함 | 충족. 양쪽 HTTP 200과 본문 확인 | `.goal/runs/v2-2.2.0-deploy-617b084/{robots.txt,sitemap.xml}` |
| REGRESSION-WHATS-ISOLATION-01 | 기존 회귀 카드 격리 | source `617b084`에서 기존 45건 전부 통과 | 충족. 45/45, EXIT 0, 결제 503 복구, fixture 잔존 0 | `.goal/runs/v2-2.2.0-regression-617b084-r1/{summary.json,report.json,execution.log,payment-restore.http}` |
| ERGO-UPDATES-01 | `/updates`·카드 모바일 사용성 | 2경로×9폭에서 글자·누름·눌림·넘침·겹침·콘솔 위반 0 | 충족. 18/18 위반 0 | `.goal/runs/v2-2.2.0-ergonomics-617b084/{observations.json,measure.log,*.png}` |
| F-3 | 성장 화면 소제목 정렬 | 승인 시안 `.dopa-top`처럼 소제목 computed `text-align:center`, 전체 회귀 `SMOKE-01` expected | 충족. 강제 `text-align:left` 제거, computed style 단언 expected | `.goal/runs/v2-f3-f4-regression-a74f33b/{summary.json,report.json}` |
| SEO-ROBOTS-PROD-01 | production robots | 공개 5경로 허용, 비공개 경로 차단, sitemap 포함 | 충족, 단위 시험 PASS | `.goal/runs/v2-f3-f4-local/{targeted-vitest.log,vitest.log}` |
| SEO-SITEMAP-01 | sitemap 공개 URL | 공개 URL 6개, `/updates` 포함, `/g/` 부재 | 충족. 단위 시험과 staging XML 확인 | `web/src/app/__tests__/seo-metadata.test.ts`, `.goal/runs/v2-2.2.0-deploy-617b084/sitemap.xml` |
| SEO-NAVER-01 | 네이버 소유 확인 메타 | 지정 verification 값 존재 | 충족, 단위 시험 PASS·독립 검증 증거 승계 | `.goal/runs/v2-f3-f4-local/vitest.log`, `.goal/runs/independent-verify-20261112-1352/` |
| ANALYTICS-CONSENT-GRANTED-01 | GA4 동의 허용 | config 뒤 이벤트 전송 | 충족, 단위 시험 PASS | `.goal/runs/v2-f3-f4-local/vitest.log` |
| ANALYTICS-CONSENT-BLOCKED-01 | GA4 거부·미선택 | 이벤트 미전송, 기존 동의 쿠키 보존 | 충족, 단위 시험 PASS | `.goal/runs/v2-f3-f4-local/vitest.log` |
| ANALYTICS-LOGIN-01 | login 이벤트 | 로그인 성공 뒤 1회 전송, 임시 쿠키 삭제 | 충족, 단위 시험 PASS | `.goal/runs/v2-f3-f4-local/vitest.log` |
| SEO-ROBOTS-PREVIEW-01 | preview robots | 전체 `Disallow: /` | 충족. staging HTTP 200, 전체 차단 본문 확인 | `.goal/runs/v2-f3-f4-deploy-a74f33b/{robots.headers,robots.txt}` |
| PRIVACY-TAP-01 | 개인정보처리방침 누름 영역 | 목차·본문 링크 9폭 모두 44px 이상 | 충족. 9/9, 폭별 14개 대상 `tapBelow44=0` | `.goal/runs/v2-f3-f4-privacy-a74f33b/{observations.json,measure.log,privacy-*.png}` |
| DESIGN-DOPAMINE-ALIGN-01 | 성장 화면 소제목 | 소제목 가운데 정렬 | 충족, `SMOKE-01` expected | `.goal/runs/v2-f3-f4-regression-a74f33b/{summary.json,report.json}` |
| AC-1 | 최종 source 누적 회귀 | source `617b084` 45건 retries 0, unexpected·flaky·skipped 0, EXIT 0 | 충족. 45/45, health source 일치 | `.goal/runs/v2-2.2.0-regression-617b084-r1/{summary.json,report.json,playwright.exit,run.exit,health.json}` |
| AC-2 | 기능 해피·엣지 + 디자인(결제 2화면) | 실제 `DONE` 결제, 390·1024·1440px 승인 시안 대조, 성공 상단 정렬, 성장 소제목 가운데 정렬, 피드백 박스, 최종 워드맵 236px, 스크롤 뒤 하단 탭 비가림, overflow·console error 0 | 충족. 기존 2화면 × 3폭 = 6쌍 직접 대조를 승계하고 최종 `SMOKE-01`의 computed 가운데 정렬 단언 expected | 기존 대조 `.goal/runs/w12-regression-a980a13-r2/comparisons/{paysuccess,dopamine}-pair-{390,1024,1440}.png`, 최종 `.goal/runs/v2-f3-f4-regression-a74f33b/{summary.json,report.json}` |
| AC-3 | 디자인(나머지 23화면) | diff 가 해당 UI 를 바꾸지 않을 때 직전 직접 PNG 재사용 | 충족(재사용) | `.goal/verify-20261109-192x.md:33`, 매트릭스 §9 |
| AC-4 | 분모 | 승인된 기준으로 26화면 판정 | `26 일치 / 0 불일치 / 0 미확인`. cashout은 구조·순서 일치, 추가 5요소는 2026-08-30 core 판정 승계 | D-052·D-053, 매트릭스 §6, `.goal/verify-20261110-0358.md` §3 |
| AC-5 | 정리 | 결제 기능 비활성 복구 HTTP 503, 회귀 test fixture 잔존 0 | 충족. 종료 뒤 결제 기능 비활성 복구 503, DB·Auth·Storage test fixture 잔존 0 | `.goal/runs/v2-2.2.0-regression-617b084-r1/{payment-restore.http,summary.json,execution.log}` |
| W-12 | 환전 신청 격리 검증(D-053, 최종 source `8cb7b41`) | 격리 staging 신청·마스킹·상태·내역 + 디자인 판정 + 전체 회귀 + 3경로 27폭 ergonomics 4축 | **builder 증거 충족, 독립 qa 재승인 대기.** staging source 일치, 회귀 45/45, 신청 폼 9/9와 상태·내역 18/18에서 4축 위반 0, 눌림 상태 100% | `.goal/runs/w12-f7-deploy-8cb7b41/`, `.goal/runs/w12-regression-8cb7b41/`, `.goal/runs/w12-ergonomics-8cb7b41/`, `8cb7b41`, 매트릭스 §6 |
| F-6 | 최종 source 허용 회원 신청·폼 상태 | 시험 키 4종을 넣은 격리 staging에서 허용 회원 신청 성공·중복 차단·허용 밖 거부·신청 폼 9폭 실측 | **builder 해소.** `73d08c7`을 시험 키와 재배포해 실제 폼에서 44px 미만 누름 6개를 발견했고, `e5b65f1`에서 수정 후 최종 staging 재관찰했다. 신청 1건 `REQUESTED`, 마스킹·원문 0·`CASHOUT_HOLD` 1, 중복·허용 밖 거부, 폼 9폭 3축 위반 0, fixture 잔존 0 | `.goal/verify-20261110-1147.md` 후속, `.goal/runs/w12-f6-deploy-{73d08c7,e5b65f1}/`, `.goal/runs/w12-f6-verify-e5b65f1/` |
| F-1 재검증 | 최종 source 전체 회귀·상태 화면 크기 | source `e5b65f1` staging에서 45건 전체 회귀와 `/cashout/status`·`/cashout/history` 9폭을 새로 실행 | **builder 해소, 독립 qa 재승인 대기.** 회귀 `45 expected / 0 unexpected / 0 flaky / 0 skipped`, EXIT 0. `REQUESTED detail`·`REQUESTED history row` 상태 18/18에서 3축 위반 0, 390px 캡처 저장, 결제 플래그 원복과 fixture 정리 확인 | `.goal/runs/w12-regression-e5b65f1/`, `.goal/runs/w12-state-ergonomics-e5b65f1/` |
| F-7 | 신청 폼 눌림 상태 | 측정기와 같은 탭 대상 선택자에서 9폭 `active_ratio >= 90%`, 나머지 3축 위반 0, 폭별 캡처 | **builder 해소.** 폼 9폭과 실제 데이터 상태·내역 18폭 모두 `active_ratio=100%`, 글자·탭 크기·넘침 위반 0, 본문 토큰 16px, 캡처 27장, fixture 잔존 0 | `.goal/verify-20261110-1252.md`, `.goal/runs/w12-ergonomics-8cb7b41/{observations.json,measure.log,*.png}` |
| F-9 | 앱 전역 13px 최소 글자·44px 누름·고아 줄바꿈 | `web/src` 13px 미만 리터럴 0, Vitest·디자인 토큰 검사 PASS, 6경로×9폭 글자·누름·눌림·넘침 위반 0 | **builder 해소, 독립 qa 재승인 대기.** 최종 source `ad7dce4` 54/54 위반 0, `QA-TC-SP-04` 1/1 PASS, fixture 잔존 0. 전체 회귀는 `b772642`에서 2회 44/45였고 최종 고아 줄바꿈 보정 뒤 전체 45건은 반복 상한으로 미실행 | `.goal/verify-20261111-0547.md`, `.goal/runs/w12-f9-ad7dce4/`, `.goal/runs/w12-f9-ergonomics-ad7dce4/`, `.goal/runs/w12-f9-sp04-ad7dce4/`, `.goal/runs/w12-regression-b772642{,-r2}/` |

## 4. 추적성 <a id="t-trace"></a>

추적은 3층이다. **1층 요청**([결정.md](../../wiki/거버넌스/결정.md) D-050~D-053) → **2층 검증 요약**(§1·§3) → **3층 시험별 원본**(staging 관찰, 최종 source 회귀 `report.json`, F-6·상태 화면 `observations.json`). 기존 독립 판정의 당시 FAIL은 [1차 검증 원본](../../.goal/verify-20261110-0358.md)과 [2차 검증 원본](../../.goal/verify-20261110-1147.md)에 보존하고, 후속 해소 근거를 최종 source와 연결한다.

```mermaid
flowchart LR
  R["D-053 요청<br/>격리 staging 환전 신청 검증"] --> S["73d08c7 + 시험 키<br/>실제 폼 노출"]
  S --> F["44px 미만 누름 6개 발견<br/>e5b65f1 수정"]
  F --> P["눌림 상태 23% 발견<br/>8cb7b41 수정"]
  P --> G["최종 staging<br/>3경로 27폭 4축 PASS<br/>눌림 100%"]
  G --> H["최종 source 회귀<br/>45/45 · EXIT 0"]
  H --> D["문서 정합<br/>26 일치 · 미확인 0"]
  D --> A["독립 qa 재승인 대기<br/>승인 줄 미작성"]
```

| 요청 번호 | 요청 요지(원문 축약) | 2층: 수치·AC | 3층: 회귀 시험(summary.json 순번 · ID, 전부 `expected`) | 3층: 직접 관찰 원본 | 판정 |
|---|---|---|---|---|---|
| D-050a | 서로 로그인해 응원한 사이는 친구, 친구 상세에서 과거 응원 이력 확인 | AC-1 | #44 `G4-FRIEND-HISTORY-01` · #42 `QA-TC-FD-03` · #9 `QA-REVERIFY-FLOW-01A` | 614c949 회차 재사용: `.goal/runs/g7-final-qa-20261109/friend-preservation/{friends,friend-detail-history}-390.png`, `observations.json` `detail.sent=1·received=1`, `friendList.legacyGuestSections=0` | 충족 |
| D-050b | 비회원(손님) 응원은 마이페이지에서만 본다 | AC-1 | #44 `G4-FRIEND-HISTORY-01` · #4 `MY-01` | 같은 폴더 `my-received-390.png`, `observations.json` `myGuestNames=3·myGuestWords=2` | 충족 |
| D-050c | 워드맵·받은 응원 수 등 홈 집계는 그대로 보인다 | AC-1 | #44 `G4-FRIEND-HISTORY-01`(시험명 "손님 응원은 마이·홈에만 표시") | 같은 `observations.json` `homeCount12=true·wordmapGuestWords=10`, 직접 SQL [이력 01:58 절](archive/v2-qa-tracker-history-v1.0.0-claude-opus-20261109-2008.md) | 충족 |
| D-051a | 결제 성공 화면을 승인 시안대로 | AC-2 | #7 `SMOKE-01` · #43 `ORDER-ATTR-01` · #21 `QA-TC-SP-03`, 최종 source 모두 expected | `.goal/runs/w12-regression-a980a13-r2/comparisons/paysuccess-pair-{390,1024,1440}.png` | 충족, O-6 닫힘 |
| D-051b | 성장 피드백(워드맵 적립) 화면을 시안대로, 단어 적립 기능 유지 | AC-2 | #7 `SMOKE-01` · #43 `ORDER-ATTR-01`, 최종 source 모두 expected | `.goal/runs/w12-regression-a980a13-r2/comparisons/dopamine-pair-{390,1024,1440}.png` | 충족, O-6 닫힘 |
| D-052a | 16e483d staging 전체 회귀를 스크립트로 1회, 이어서 다른 모델 독립 VERDICT | AC-1·AC-5 | #1~#45 전부, `stats` expected 45 · unexpected 0 · flaky 0 · skipped 0, `exit` 0 | `.goal/runs/g7-regression-20261109-192x/{summary.json,summary.md,run.exit,captures/}`, 독립 판정 2건(위 링크) | 충족 |
| D-052b | W-12 정책은 결정 대기로 두고 범위에서 뺀다(D-053 으로 대체됨) | AC-4 | 해당 시험 없음(16e483d 회차 범위 제외) | [매트릭스 §6](design-conformance-matrix.md#screens) `cashout` 행 | 과거 범위 제외. PASS 아님 |
| D-053 | 격리 staging 환전 신청 검증만 허용(2026-11-09 21:12) | W-12 · AC-1 · AC-4 · F-6 · F-7 | 최종 source `8cb7b41` 회귀 45건 expected, unexpected·flaky·skipped 0, 신청 폼·상태·내역 27폭 4축 위반 0 | `.goal/runs/w12-f7-deploy-8cb7b41/`, `.goal/runs/w12-regression-8cb7b41/`, `.goal/runs/w12-ergonomics-8cb7b41/{observations.json,measure.log,*.png}` | **F-7 builder 해소, 독립 qa 재승인 대기** |

요청 번호 a·b·c 는 이 대장이 각 결정 원문을 문장 단위로 나눠 붙인 하위 번호다. 결정 원장에는 D-050~053 이 있다. 디자인 화면별 판정과 시안 줄 번호는 [매트릭스 §7](design-conformance-matrix.md#trace) 이 정본이다.

증거 재사용 이유: 16e483d diff 7파일이 결제 성공 범위와 `/g/[slug]` `id="cheer"` 1개로 한정됐다. 사용자 승인된 영향 범위 판단이며 이번 대상의 누락이 아니다. 상세는 [매트릭스 §7](design-conformance-matrix.md#trace).

## 5. 증거와 경로 해석 <a id="t-paths"></a>

이 대장의 모든 `.goal/…` 경로는 저장소 루트 기준이다. 2.2.0 최종 source 배포·캡처 root는 `.goal/runs/v2-2.2.0-deploy-617b084/`, 전체 회귀 root는 `.goal/runs/v2-2.2.0-regression-617b084-r1/`, 2경로 9폭 root는 `.goal/runs/v2-2.2.0-ergonomics-617b084/`이다. 기존 2.1.5·F-3·F-4 배포·회귀·privacy 근거와 W-12 신청 폼·상태·내역 근거는 과거 항목에 보존한다. 판정표 접두어 `direct-captures/`·`comparison-captures/`의 root는 [매트릭스 §9](design-conformance-matrix.md#paths)에서 해석한다.

## 6. 한계와 오픈 이슈 <a id="t-open"></a>

| ID | 내용 | 소유 |
|---|---|---|
| O-1 | **닫힘.** 승인본은 `pipeline-state.v2.md approved_artifacts`가 핀한 커밋 `7ecfb55`, SHA-256 `afca1c03…`로 확정한다. 현재 파일 SHA `5956191b…`는 business 정보·coverage 표의 미승인 후속 편집이고 `paysuccess`·`dopamine` markup·CSS는 승인본과 같다. 승인 이력 없는 후속 파일로 핀을 갱신하지 않는다 | 닫힘 |
| O-2 | **닫힘.** 매트릭스 재사용 6행에 승인본·제품 PNG 상대 경로를 직접 기입했다 | 닫힘 |
| O-3 | F-7 builder 증거는 최종 source `8cb7b41`에서 정합됐다. 독립 qa 승인 줄은 이 문서 작업 범위 밖이며 작성하지 않았다 | 컨트롤러: 독립 qa 재검증·게이트 판정 |
| O-4 | **닫힘.** `docs/qa/testcases.md`에 2.2.0 의견 rating, 회원 본 버전 동기화, 줄바꿈, 카드 닫기 뒤 홈 CTA, 9폭 측정 TC를 추가하고 source `617b084` 증거에 연결했다 | 닫힘 |
| O-5 | 이력 19:33 절 등 띄어쓰기 결손은 원문 보존 원칙으로 고치지 않고 [보관본](archive/v2-qa-tracker-history-v1.0.0-claude-opus-20261109-2008.md) 으로 옮겼다. 같은 사실은 §1·§3·§4 에 다시 적었다 | 기록만 |
| O-6 | **닫힘.** 승인 clean frame과 source `a980a13` 실화면을 390·1024·1440px 같은 폭으로 합성한 6쌍을 직접 대조했다. `paysuccess`는 상단 정렬, `dopamine`은 CTA 아래 성장 피드백 박스·승인 236px 워드맵·스크롤 뒤 하단 탭 비가림을 표시한다. 최종 `SMOKE-01` expected | 닫힘 |
| O-7 | **닫힘.** staging health source `617b084bfeb4ffb9b91ac3b08b136d27f287269d`의 `.goal/runs/v2-2.2.0-regression-617b084-r1/`이 `45 expected / 0 unexpected / 0 flaky / 0 skipped`, EXIT 0이다. 결제 기능 비활성 복구 HTTP 503과 test fixture 잔존 0도 확인했다 | 닫힘 |

## 7. 개정 이력 <a id="t-revisions"></a>

| 버전 | 시각(KST) | 변경 |
|---|---|---|
| v2.2.0 | 2026-11-12 20:40 | source `617b084`에서 2.2.0 의견 rating collect, 회원 Auth `user_metadata`·비회원 `localStorage` 최신 버전 동기화, 한국어 줄바꿈 보존, 카드 닫기 뒤 홈 CTA를 고정. Vitest 575/575, 디자인 토큰 신규 0, staging health 일치와 실제 GA4 collect, 2경로 9폭, 전체 회귀를 연결. 독립 qa 승인 줄 미작성 |
| v2.1.33 | 2026-11-12 19:32 | source `3e42b0b`의 2.1.5 공개 업데이트·새로운 기능 카드·검색 소유 확인·Analytics TC를 연결. staging `/updates` 200, Google 메타 2개, 실제 `whats_new_view` collect, 카드 390·1440px, 2경로 9폭 18/18 위반 0, 회귀 r4 45/45, 결제 기능 비활성 복구 HTTP 503, test fixture 잔존 0. 독립 qa 승인 줄 미작성 |
| v2.1.32 | 2026-11-12 14:26 | source `a74f33b`에서 성장 화면 소제목 가운데 정렬, preview robots 전체 차단, `/privacy` 누름 영역 44px를 반영. Vitest 565/565, 디자인 토큰 신규 0, staging robots 전체 차단, `/privacy` 9폭 위반 0, 전체 회귀 45/45, 결제 기능 비활성 복구 HTTP 503, fixture 잔존 0. 검색 노출·GA4·개인정보처리방침 9개 TC와 증거를 추가. 독립 qa 승인 줄 미작성 |
| v2.1.31 | 2026-11-12 | source `a980a13`에서 승인 236px 복원·스크롤 도달성·3폭 캡처를 검증. Playwright browser revision 환경 실패 1회 뒤 허용 재실행 45/45, 결제 기능 비활성 복구 HTTP 503, fixture 잔존 0. 독립 qa 승인 줄 미작성 |
| v2.1.30 | 2026-11-12 | 독립 검증 7차 F-1·F-2를 즉시 NG 등록하고 재작업 전 PASS 판정을 보류 |
| v2.1.29 | 2026-11-12 | 최종 source `edb4c99` staging 별칭·immutable health 일치, 전체 회귀 45/45, 결제 기능 비활성 복구 HTTP 503, fixture 잔존 0을 연결. 승인 시안과 최종 1024px 결제 성공·성장 화면을 직접 대조해 상단 정렬, CTA 아래 성장 피드백 박스, 최종 200px 워드맵을 확인하고 O-6·O-7을 닫음. `docs/qa/testcases.md`를 최종 source로 갱신해 O-4 유지. 독립 qa 승인 줄 미작성 |
| v2.1.28 | 2026-11-12 | source `165b72a` 전체 회귀 43/45를 NG 등록. `SMOKE-01` 188px는 승인 높이 200px의 진입 모션 시작값 `scale(0.94)`가 적용된 중간 프레임임을 확인해 최종 layout을 재시도하는 assertion으로 보정. 다른 실패는 `QA-TC-LG-02` 30초 timeout. 결제 복구 HTTP 503 확인 |
| v2.1.27 | 2026-11-12 | source `012e0d3` 전체 회귀 44/45의 `SMOKE-01` 실패를 즉시 NG 등록. 승인 규격 200px의 대상은 내부 `.wordmap-cloud`인데 시험이 바깥 래퍼를 측정한 원인을 확인했다. `3cd449a`의 fixture·locator 보정은 표적 실행 0건·EXIT 1이라 아직 PASS로 세지 않고 최종 source 전체 회귀를 대기 |
| v2.1.26 | 2026-11-11 | run `42970386343` 실패 2건 수정. 13px 변경의 전후 높이를 같은 DOM에서 실측해 기존 허용 범위 통과·이탈을 증명하고 확인·제출 중 상태 기준을 갱신. 정당한 `payment-*` 접두어를 계약에 등록. 로컬 계약 PASS, 환전 E2E 13/13, Vitest 553/553, 디자인 토큰 신규 0. main CI 재실행 대기 |
| v2.1.25 | 2026-11-11 | 운영 2.1.3 main CI run `42970386343`의 실패 2건을 즉시 NG 등록. `TC-E2E-V37` 확인 상자 높이 오차와 웹 사용자 정의 클래스 검사 `payment-*` 미등록 접두어를 원본 로그 수치로 기록. 수정·재현 전 PASS 금지 |
| v2.1.24 | 2026-11-11 | F-9 최종 source `ad7dce4` staging health 일치, 13px 미만 리터럴 0, Vitest 553/553, 디자인 토큰 신규 0, 6경로×9폭 54/54 위반 0, 고아 줄바꿈 계약 1/1 PASS를 연결. 전체 회귀 2회 44/45와 최종 SHA 전체 회귀 미실행을 숨기지 않고 O-7에 기록. 독립 qa 승인 줄 미작성 |
| v2.1.23 | 2026-11-11 | source `07a0075` staging health 일치, 회귀 r3 45/45, 환전 3경로 27폭 위반 0, staging·운영 결제 503을 표지·§1에 연결. SEC-EXT-01은 2026-11-07 실제 callback·제품 세션과 이후 인증 경로 diff 0으로 PASS, 오늘 재실행은 카카오 세션 만료 환경 미완으로 분리. 독립 qa 승인 줄 미작성 |
| v2.1.22 | 2026-11-11 | F-8 SEC-PAY-01 성공 callback을 외부 카드 본인인증 제약의 `accepted_unverified`로 기록. 취소·금액 변조 PASS와 staging·운영 결제 비활성 503 출시 조건을 고정. 최종 source 증거는 배포 뒤 갱신 예정 |
| v2.1.21 | 2026-11-10 | F-7 눌림 상태를 최종 source `8cb7b41`에서 해소. 시험 키 포함 staging health SHA 일치, 전체 회귀 45/45, 신청 폼·상태·내역 27폭의 글자·본문 토큰·탭 크기·눌림 상태·넘침을 재측정해 위반 0과 눌림 100%, 폭별 캡처 27장, fixture 잔존 0을 연결. 독립 qa 승인 줄 미작성 |
| v2.1.19 | 2026-11-10 | 최종 source `e5b65f1` exact staging 전체 회귀 45/45, 결제 플래그 HTTP 503 원복, `/cashout/status`·`/cashout/history` `REQUESTED` 화면 18/18 3축 위반 0, 390px 캡처와 fixture 정리 증거를 표지·§1~§6·mermaid에 연결. 독립 qa 승인 줄 미작성 |
| v2.1.18 | 2026-11-10 | cashout 승인 시안과 최종 staging 390px 폼을 직접 대조. 기존 구조·순서 특수 판정은 승계하되 픽셀 동일하지 않음과 추가 요소를 명시 |
| v2.1.17 | 2026-11-10 | F-6 독립 FAIL을 보존하고 실제 폼 재검증으로 정정. `73d08c7` 시험 키 재배포에서 touch target 6개를 발견한 뒤 `e5b65f1`로 수정·재배포했다. 허용 신청·중복·허용 밖 거부, 계좌 입력 폼 9폭 위반 0, fixture 잔존 0을 연결. 독립 qa 승인 줄 미작성 |
| v2.1.16 | 2026-11-10 | 최종 source `73d08c7` 기준으로 표지·§1~§6·mermaid를 정합. staging source 일치, 회귀 45/45, cashout ergonomics 27/27 PASS, 디자인 `26/0/0`, F-4 `58316d8` 근거를 연결. 독립 qa 승인 줄 미작성 |
| v2.1.15 | 2026-11-09 21:5x | W-12 판정 반영 문서 보정: 표지 현재 상태·매트릭스 참조 v2.1.16, §1 현재(NOT_MET/FAIL)와 과거 16e483d 근거 분리, 범위·AC-4·O-3 을 D-053 기준으로, §4 D-053 행과 추적 mermaid 추가. 제품 판정·시험 원본 변경 없음 |
| v2.1.14 | 2026-11-09 20:1x | §4 요청 번호 3층 추적표, §8 이력 59절 원문 보관본 이관(SHA 일치), O-1·O-4·O-5·O-6 갱신. 판정 변경 없음 |
| v2.1.13 | 2026-11-09 19:53 | 현재 보고 영역(표지·목차·범위·수용 조건·추적성·경로·오픈 이슈) 신설, 이력과 분리. 판정 변경 없음 |
| v2.1.12 | 2026-11-09 19:5x | 16e483d 독립 판정 반영 절 추가 |
| 이전 | 2026-08-03~11-09 | 회차별 절, 현재는 [보관본](archive/v2-qa-tracker-history-v1.0.0-claude-opus-20261109-2008.md) |

## 8. 회차별 이력 (최신순, 판정 효력 없음) <a id="t-history"></a>

- 2026-11-10 03:5x KST · W-12 격리 staging QA(Claude 세션): 쓰기 경로 PASS, cashout 디자인 불일치(기존 요소 5개). 사고: 첫 배포 때 worktree `.vercel/project.json` 부재로 `vercel deploy --yes` 가 새 Vercel 프로젝트 `haenael-ge-v2-hotfix` 를 만들고 시험 키를 넣음. 키 폐기·재발급, 연결을 `haenael-ge` 로 복구 후 재배포. 그 프로젝트 삭제는 CLI 가 사람 승인을 요구해 대기.

> 2026-11-09 v2.1.14 에서 회차별 원문 59개 절(원본 줄 88~1465, 1,378줄)을 [archive/v2-qa-tracker-history-v1.0.0-claude-opus-20261109-2008.md](archive/v2-qa-tracker-history-v1.0.0-claude-opus-20261109-2008.md) 로 옮겼다. 원문은 한 글자도 고치지 않았다. 이 대장에서는 현재 보고만 평가한다.

| 검증 항목 | 값 | 방법 |
|---|---|---|
| 이관 줄 수 | 1,378줄 (원본 88~1465) | `sed -n '88,1465p'` 추출, `wc -l` |
| 회차 절 수 | 59개 (`## 2026…` 헤딩) | 이관 전후 `grep -c '^## '` 동일 |
| 원문 동일성 | SHA-256 `82859841…3d3c305323` 일치 | 이관 전 추출본과 보관본 본문(`ARCHIVE-BODY-BEGIN` 이후)을 각각 `sha256sum` |
| 가장 최근 이력 절 | `2026-11-09 19:5x KST · 16e483d 독립 판정 반영` | 보관본 첫 회차 절 |

## 문서 품질 채점 (standard-doc-review.md §2, v2.2.0 최신)

- 완결성 5: 표지·목적·범위·수용 조건·추적성·오픈 이슈·개정 이력이 최종 source 상태와 맞고 O-1·O-2·O-4·O-6·O-7을 닫았다.
- 정밀성 4: 최종 SHA, deployment ID, health version, 회귀 45건 통계·종료코드·복구 HTTP, 결제 2화면 3폭 대조 6쌍, 신청·상태·내역 27폭 4축 수치와 증거 root를 명시했다. 과거 이력에는 분 단위가 `x`인 기록이 남는다.
- 벤치마크 반영 3: 공식 GitLab·Playwright 보고서 구성을 재사용했다. 이번 버그 픽스 문서 정합에서는 새 외부 조사를 하지 않았다.
- 추적성 5: D-053에서 2차·3차 독립 FAIL, 73d 폼 노출, e5 누름 크기 수정, 8cb 눌림 상태 수정, 최종 source 회귀·27폭 4축 측정, 디자인 분모가 경로로 이어진다.
- 전문성/톤 4: 현재 builder 증거와 독립 qa 승인을 분리했다. 과거 하위 요청 번호(a·b·c)는 보존한다.

RUBRIC_SCORE: 완결성=5 정밀성=4 벤치마크=3 추적성=5 전문성=4 total=21/25 (합격선 충족)
WEAKEST_LINE: "벤치마크 반영 3". 이번 변경은 정해진 규격의 버그 픽스 문서 정합이라 새 동종 보고서 조사는 면제했다.

## 과거 자가채점 (v2.1.14 기준, 최신 평가 아님. 2026-11-09 21:4x 후속 재채점 14/25 로 대체됨)

- 완결성 4: 표지·목차·목적·범위·수용 조건·결과·추적성·경로·오픈 이슈·개정 이력·이력 이관 기록이 있다. 용어 절은 매트릭스 §3 링크에 기댄다(5점 아님).
- 정밀성 4: 건수·종료코드·SHA·시험 순번·관찰 키 값이 수치로 있다. 23화면은 재사용 판정이고 재사용 6행 PNG 경로가 비어 있다(O-2).
- 벤치마크 반영 4: GitLab 단위 시험 보고서·Playwright 보고자 공식 문서 2건의 실조회 근거와 차용·미채택을 §2 에 그대로 둔다. 이번 판에서 새로 조사하지 않았다.
- 추적성 4 (3→4): 결정 7개 하위 요청이 요약 수치·AC·`summary.json` 시험 순번과 ID·관찰 원본 경로·판정까지 한 줄씩 이어진다. 5점이 아닌 이유: TC 정본 `testcases.md` 부재(O-4), D-050 직접 관찰이 614c949 회차 재사용, 시안 핀 SHA 불일치 미정리(O-1).
- 전문성/톤 4 (3→4): 오타가 있는 과거 59절을 원문 그대로 보관본으로 옮겨 현재 보고와 분리했고 이관 동일성을 SHA 로 남겼다. 5점이 아닌 이유: 하위 요청 번호(a·b·c)가 결정 원장에 없는 대장 자체 번호이고, 시각 일부가 `19:5x`·`20:1x` 로 분 단위가 아니다.

과거 점수(v2.1.14 자가신고, 무효): 완결성=4 정밀성=4 벤치마크=4 추적성=4 전문성=4 total=20/25
과거 약점: "D-050a … 614c949 회차 재사용: `.goal/runs/g7-final-qa-20261109/friend-preservation/…`" (§4. 이번 source 16e483d 의 친구·손님 화면 직접 관찰이 아니라 회귀 #44 expected 와 직전 회차 관찰에 기댄다)

SOURCES/MODEL: GPT-5 Codex | `.goal/verify-20261112-2013.md` | `.goal/runs/v2-2.2.0-deploy-617b084/{verification.json,whats-new-e2e.log,whats-new-390.png,whats-new-1440.png}` | `.goal/runs/v2-2.2.0-regression-617b084-r1/{summary.json,report.json,payment-restore.http}` | `.goal/runs/v2-2.2.0-ergonomics-617b084/{observations.json,measure.log}` | `docs/qa/testcases.md`

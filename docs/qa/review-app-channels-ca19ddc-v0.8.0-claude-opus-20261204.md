# 앱 채널 독립 코드리뷰 8회차 (Claude, ca19ddc)

> STAMP: 2026-12-04 09:2x KST · model=claude-opus-5-5 · agent=code-reviewer · skills=없음(아래 SKILLS 참고) · 기준=`feat/app-channels-on-main-20261127` HEAD `ca19ddc`, diff `origin/main...HEAD`(merge-base `24166f9`) · 고민=결제 상태 전이를 SQL 한 함수만 보지 않고 Edge Function 호출 순서(BEGIN→공급자→CREDIT)와 탈퇴 상태기계를 이어 붙여 재현했다.
> 기반 포맷: `docs/qa/review-app-channels-1258dfa-v0.7.0-gpt-codex-20261118.md`(7회차) 구조 상속.

## 판정

**REVIEW_VERDICT: BLOCK. MAJOR 4건, MINOR 7건.**

한 줄 결론: 7회차 MAJOR 4건 중 1번(구버전 함수 우회)과 4번(CREDITED 역전)은 닫혔습니다. 3번(복구 불가)은 CREDIT 단계에서만 풀렸고, 탈퇴 요청이 걸리면 BEGIN 단계에서 다시 막힙니다(한 계단 밀기). 이관한 웹 토스 결제는 main 에 있던 웹훅 복구 경로를 잃었습니다. 그래서 돈은 빠져나갔는데 응원이 확정되지 않는 경우가 생깁니다.

- 회차: 8회차라 범위를 좁혔습니다. 판정 대상은 직전 MAJOR 해소 여부와 그 수정·이관이 만든 회귀입니다. 새로 찾은 문제는 사용자 돈·계정 삭제 피해가 있을 때만 MAJOR 로 올렸습니다.
- 크로스모델: 구현과 1~7회차 리뷰는 GPT Codex 가 했고, 이번 리뷰는 Claude(claude-opus-5-5)가 했습니다. 맹점 상쇄가 성립합니다.

### 차단(MAJOR) 목록

| # | 축 | 위치 | 요지 |
|---|---|---|---|
| M-1 | 회귀(7회차 #3 수정의 회귀)·DB 안전 | `supabase/migrations/20261127029000_purchase_credit_round7_fixes.sql:252-258`, `:259-267`, `:303-306` | 탈퇴 작업 행이 있으면 BEGIN 이 기존 작업 반환보다 먼저 거절합니다. 미완료 결제가 복구 재시도를 못 해 적립 유실과 탈퇴 영구 차단이 맞물립니다(교착). |
| M-2 | 회귀(main 웹 결제)·금전 | `supabase/functions/toss-confirm/index.ts:331-338`, `20261127029000...sql:343-345`, `supabase/functions/_shared/toss-webhook-handler.ts:338-378` | 웹 토스의 `RECOVERY_REQUIRED` 는 CREDIT 으로 못 넘어갑니다. 승인 응답이 유실되면 DONE 웹훅과 재시도가 모두 실패합니다. main 은 웹훅이 `confirm_cheer_payment` 로 복구했습니다. |
| M-3 | 승인 계약 이탈(7회차 #2와 같은 계열)·계정 삭제 | `toss-confirm/index.ts:331-338`, `:350-356`, `:360-...`, `20261127029000...sql:52-57` | 웹 토스 작업이 종결 상태 없이 `VERIFYING`/`RECOVERY_REQUIRED` 에 남는 분기가 셋입니다. 목표 소유자(수령인) 탈퇴가 영구 차단되고, 회원 인증 없이 남이 유발할 수 있습니다. |
| M-4 | 승인 계약 이탈(PRD AC-APP-01-4 "유실 0")·금전 | `20261127029000...sql:268-271`, `:6-36`, `supabase/functions/_shared/purchase-credit-state.ts:12-16`, `apps/mobile/src/lib/native-iap.ts:178-181` | 첫 서버 검증이 intent 만료(30분) 뒤에 오면 공급자 재조정 없이 거절합니다. Apple 소모성 결제는 돈이 나갔는데 영구 미적립·미종결이 됩니다. |

### MINOR 목록

| # | 축 | 위치 | 요지 |
|---|---|---|---|
| m-1 | 회귀(이관 기준) | `web/qa/contracts/deploy-env.contract.json`(병합 충돌), `supabase/functions/toss-confirm/index.ts`(자동 병합) | 브랜치 기준이 2.4.4(`24166f9`)입니다. 운영 2.4.5(`c4c649a`)와 병합하면 충돌이 4파일 나고, toss-confirm 은 GlitchTip 래핑과 자동 병합됩니다. CI 47234291480 은 병합본을 대표하지 않습니다. |
| m-2 | DB 안전 | `20261127029000...sql:428-455` | 주석에는 "future-known"이라고 적혀 있지만, 실제로는 마이그레이션 시점에 한 번만 도는 이름 패턴(`credit%`) 회수입니다. Supabase 기본 권한 때문에 이후 추가되는 함수는 다시 실행권을 받습니다. 지금은 pgTAP `purchase_credit_round7.test.sql:4-14` 만 그 회귀를 잡습니다. 이름이 아니라 동작(원장 쓰기) 기준 회수가 아니라는 한계도 있습니다. |
| m-3 | 구조·DB 안전 | `20261127029000...sql:42-51`, `20261127027000_account_deletion_state_machine.sql:606` | 조회처럼 보이는 `account_deletion_has_pending_payment` 가 이제 intent 를 `EXPIRED` 로 쓰고, `service_role` 실행권도 그대로입니다. 읽기용 호출이 쓰기 부작용을 냅니다. 만료 처리는 `request_account_deletion` 안으로 옮기거나 이름을 바꾸는 쪽을 권합니다. |
| m-4 | DB 안전 | `20261127029000...sql:72-81` | 웹 `READY` 결제 차단은 `expire_stale_cheer_payments()` 에 기대는데, 이 함수는 `create_cheer_order` 진입 때만 기회적으로 돕니다(`20260710051000_cheer_order_abuse_guard.sql:14`). 탈퇴 검사 안에서도 호출해야 store intent 와 대칭이 됩니다. |
| m-5 | 범위(무기록 동작 변경) | `web/src/app/layout.tsx:82`, `web/src/components/analytics/GoogleAnalytics.tsx:27-32`, `web/src/lib/analytics/index.ts:73-82`, `:93` | 동의하지 않은 방문자에게도 GA 를 거부 모드로 싣는 웹 전역 변경이 앱 채널 브랜치에 섞였습니다. D-054 추천 방향과는 맞지만 D-054 는 "기술설계에서 확정"으로 남아 있고, 국외 이전 법률 판단은 미검증입니다. 릴리스 노트와 결정 원장에 따로 적어야 합니다. |
| m-6 | DB 안전(재번호) | `supabase/migrations/20261127020000`~`029000` | 옛 번호(`20261118*`)를 이미 적용한 staging DB 에 새 번호를 다시 적용하면 `CREATE TABLE` 이 중복돼 실패합니다. 운영은 미적용이라 위험이 없지만, staging 초기화 절차를 적어 두어야 합니다. |
| m-7 | 구조 | `supabase/functions/confirm-alternative-payment/index.ts`(492줄), `supabase/functions/verify-store-purchase/index.ts`(438줄) | 새 파일이 300줄을 넘고 공급자 3종 검증과 적립 오케스트레이션이라는 두 책임을 함께 집니다. 공급자 검증을 `_shared/` 로 떼면, 다음 공급자 추가 때 이 파일 한 곳만 덜 고치게 됩니다. |

---

## 1. 7회차 MAJOR 4건 재판정

| 7회차 항목 | 판정 | 근거(파일:줄) |
|---|---|---|
| #1 구버전 `credit_alternative_store_purchase_v1` 의 service_role 우회 | **닫힘** | `20261127029000...sql:428-455` 가 `public` 스키마의 `credit%`(`credit_purchase` 제외)와 내부 확인 함수 4개에서 `PUBLIC, anon, authenticated, service_role` 실행권을 회수합니다. `_v1` 도 `credit%` 에 걸립니다. 시험은 `supabase/tests/purchase_credit_round7.test.sql:4-34` 입니다. Edge 호출부 정적 검사 결과 `confirm_cheer_payment`·`credit_store_purchase`·`credit_alternative_*` 를 직접 부르는 Edge 코드는 0건이고, `credit_purchase` 호출은 toss-confirm·toss-webhook·verify-store-purchase·confirm-alternative-payment 4곳입니다. 남은 한계는 m-2 입니다. |
| #2 만료된 타인 intent 로 탈퇴 영구 차단 | **store intent 경로는 닫힘, 같은 결함 계열은 미닫힘** | `:6-36` 의 만료 처리를 `:51` 이 탈퇴 판정 전에 호출합니다. 시험은 `purchase_credit_round7.test.sql:84-88` 입니다. 다만 7회차가 지시한 "결제 여부를 공급자와 재조정한 뒤 종결"은 하지 않아 M-4 가 생겼습니다. 같은 서비스 거부 구조는 웹 토스 작업으로 옮겨 갔습니다(M-3). |
| #3 일시 오류 뒤 `RECOVERY_REQUIRED` 복구 불가 | **미닫힘(부분)** | CREDIT 단계는 `:343-349` 에서 store 3채널의 `RECOVERY_REQUIRED→CREDIT` 을 허용하고 `:353-355` 에서 만료를 연장합니다. 하지만 모든 Edge 는 BEGIN 을 먼저 부르고, BEGIN 은 탈퇴 작업이 있으면 거절합니다(M-1). 웹 토스는 아예 제외입니다(M-2). 시험 TC-APP-09-16(`purchase_credit_round7.test.sql:140-170`)은 BEGIN 재호출과 탈퇴 작업 없이 CREDIT 을 직접 불러 이 경로를 비켜 갑니다. 실수 원장 10-21 "반려해소-한계단밀기"와 같은 형태입니다. |
| #4 `CREDITED→RECOVERY_REQUIRED` 역전 | **닫힘** | SQL `:227-250` 은 CREDITED 를 모든 action 보다 먼저 원 결과로 반환합니다. Edge 쪽은 `verify-store-purchase/index.ts:346-357` 에서 BEGIN 이 CREDITED 를 반환하면 공급자 재검증 없이 200 멱등 응답을 내고, 판정 함수는 `_shared/purchase-credit-state.ts:3-5` 입니다. 시험은 TC-APP-09-17 입니다. |

## 2. MAJOR 상세

### M-1. BEGIN 의 탈퇴 차단이 복구 재시도를 막아 결제 유실과 탈퇴 차단이 교착 (신뢰도 9/10)

- 위치: `supabase/migrations/20261127029000_purchase_credit_round7_fixes.sql:252-258`. 이 검사가 `:259-267`(기존 작업이 있으면 상태만 반환)보다 앞에 있고, 상태 필터도 없습니다.
- 대조: 같은 함수의 CREDIT 경로 `:303-306` 은 `deletion_job.status <> 'BLOCKED_PENDING_PAYMENT'` 로 결제 대기 탈퇴를 일부러 통과시킵니다. 설계 의도는 "탈퇴가 결제 대기로 막혀 있으면 진행 중 결제는 끝까지 간다"인데, BEGIN 이 그 의도와 반대로 동작합니다.
- 재현:
  1. Apple 결제가 승인되고 첫 CREDIT 이 일시 오류로 실패합니다. 작업은 `RECOVERY_REQUIRED` 가 됩니다(`verify-store-purchase/index.ts:399-410`, `purchase-credit-state.ts:16`).
  2. 결제자나 **목표 소유자**가 탈퇴를 요청합니다. `request_account_deletion`(`20261127028000_unified_purchase_credit.sql:146-161`)이 작업 행을 `BLOCKED_PENDING_PAYMENT` 로 남깁니다.
  3. 앱이 미완료 거래를 재전송합니다. `verify-store-purchase/index.ts:335-345` 가 BEGIN 을 먼저 부르고, `:253-257` 에서 `account_deletion_in_progress` 로 실패합니다.
  4. 결과: 적립은 영원히 안 되고 Apple 거래도 종결되지 않습니다. 열린 작업 때문에 `:52-57` 이 탈퇴를 영구 차단합니다. 목표 소유자가 탈퇴를 누르기만 해도 결제자의 돈이 묶입니다.
- 웹도 같습니다. 탈퇴가 `BLOCKED_PENDING_PAYMENT` 인 수령인 목표에 대한 DONE 웹훅은 결제 상태가 아직 `READY` 라서 `:253` 예외에 해당하지 않고, BEGIN 에서 실패합니다(`toss-webhook-handler.ts:338-353`, 500 반복).
- 고치는 방향: 탈퇴 검사를 "기존 작업 없음" 분기 안(`:268` 직전)으로 옮깁니다. 신규 작업만 막고, 기존 작업은 `:259` 에서 상태를 반환해 CREDIT 으로 진행하게 합니다. 시험 추가: `RECOVERY_REQUIRED` → 수령인 탈퇴 요청(BLOCKED) → **BEGIN→CREDIT** 성공 → 탈퇴 재요청 `REQUESTED`.

### M-2. 웹 토스 `RECOVERY_REQUIRED` 가 막다른 상태. main 의 웹훅 복구 회귀 (신뢰도 9/10)

- 위치:
  - `supabase/functions/toss-confirm/index.ts:331-338`: `toss.confirmPayment` 가 예외를 던지면 무조건 `RECOVERY_REQUIRED` 로 적습니다. `_shared/toss.ts` 는 HTTP 오류, 응답 검증 실패, 네트워크 시간초과 모두에서 예외를 던집니다.
  - `20261127029000...sql:343-345`: `RECOVERY_REQUIRED` 상태에서 CREDIT 은 APPLE·GOOGLE_PLAY·TOSS_IAP 만 허용하고 `WEB_TOSS` 는 거절합니다.
- 재현: 토스는 실제로 승인했는데 응답이 시간초과로 끊깁니다 → 작업은 `RECOVERY_REQUIRED` 가 됩니다. 그 뒤 두 복구 경로가 모두 실패합니다.
  - 토스 DONE 웹훅: `toss-webhook-handler.ts:338-353` 의 BEGIN 은 기존 작업이라 통과하지만, `:355-378` 의 CREDIT 이 `payment_confirmation_state_invalid` 로 실패합니다. 500 이 반복되고 Slack 경보만 납니다.
  - 사용자 재시도: 결제가 아직 `READY` 라서 `toss-confirm/index.ts:317-327` BEGIN 을 통과하고 `confirmPayment` 를 다시 부릅니다. 토스는 이미 처리된 결제라 오류를 돌려주고, 다시 `RECOVERY_REQUIRED` 와 502 가 됩니다.
  - 결과: 결제는 됐는데 응원·원장·인앱 알림이 생기지 않고, 알림톡 CHEER_RECEIVED 도 나가지 않습니다.
- main 과 대조: `git show origin/main:supabase/functions/_shared/toss-webhook-handler.ts` 333행은 DONE 웹훅이 `confirm_cheer_payment` 를 직접 불러 바로 복구했습니다(20261030 결제 복구 마이그레이션 묶음이 전제하던 안전망). 이관 diff 가 이 경로를 `credit_purchase` 로 바꾸면서 복구 능력을 잃었습니다.
- 고치는 방향:
  - 승인 호출 예외는 "공급자 결과 불명"이므로 `VERIFYING` 을 유지합니다. Edge 판정 함수 `creditFailureAction` 과 같은 원칙입니다.
  - 아니면 WEB_TOSS 의 `RECOVERY_REQUIRED→CREDIT` 을 허용하되, 호출자가 토스 조회로 DONE 을 확인한 경우로 한정합니다. 웹훅은 이미 `getPayment` 로 권위 상태를 재조회합니다.
  - 시험 추가: 승인 예외 → DONE 웹훅 → CREDITED·응원 1건·알림 1건.

### M-3. 웹 토스 작업이 종결되지 않는 분기 셋. 수령인 탈퇴 영구 차단, 제3자 유발 가능 (신뢰도 8/10)

- `has_pending_payment` 는 `recipient_member_id` 의 `VERIFYING`/`RECOVERY_REQUIRED` 작업만 있어도 탈퇴를 막습니다(`20261127029000...sql:52-57`). 그런데 웹 토스 작업이 종결 상태로 가지 않는 분기가 다음과 같이 셋 있습니다.
  1. `toss-confirm/index.ts:331-338`: 승인 거절(카드 거절, 존재하지 않는 paymentKey 등)도 예외 경로라 `RECOVERY_REQUIRED` 로 영구히 남습니다. 웹 토스는 이 상태에서 빠져나갈 길이 없습니다(M-2).
  2. `toss-confirm/index.ts:350-356`: `confirm.status !== "DONE"` 또는 금액 불일치면 400 만 반환하고, 작업은 `VERIFYING` 으로 남습니다.
  3. `toss-confirm/index.ts:360` 이하: 허용되지 않은 결제수단 보상 분기는 `record_payment_compensation` 만 부르고 작업을 정리하지 않아 `VERIFYING` 으로 남습니다. 같은 분기의 웹훅 쪽(`toss-webhook-handler.ts:278-328`)은 BEGIN 전이라 문제가 없습니다.
  - 덧붙여, 결제가 `expire_stale_cheer_payments` 로 `EXPIRED` 가 돼도 작업 상태는 따라가지 않습니다.
- 공격 경로: toss-confirm 은 회원 인증 없이 `orderId`·`amount` 로 호출하는 공개 경로입니다(`toss-confirm/index.ts:200-235`, `getUser` 없음). 누구나 남의 목표에 `cheer-order` 로 주문을 만들고 아무 paymentKey 로 confirm 을 부르면, 그 목표 소유자의 작업이 `RECOVERY_REQUIRED` 로 고정됩니다. 그러면 소유자는 영구히 탈퇴할 수 없습니다. 7회차 #2 와 같은 서비스 거부가 다른 채널로 옮겨 간 것이고, Apple 5.1.1(v) 계정 삭제 요건과도 직접 부딪힙니다.
- 고치는 방향:
  - 공급자가 결제를 확정적으로 실패시킨 경우는 `CANCELED` 로 정리합니다. 대상은 4xx 승인 거절, DONE 아님, 보상 완료입니다.
  - 결제 `EXPIRED`·`FAILED`·`CANCELED` 전이에 작업 종결을 묶습니다. 같은 트랜잭션이나 `expire_stale_cheer_payments` 확장으로 처리합니다.
  - `has_pending_payment` 의 WEB_TOSS 판정은 결제 행 상태와 교차 확인합니다.
  - 시험 추가: 가짜 paymentKey confirm → 수령인 탈퇴 `REQUESTED`.

### M-4. intent 만료 뒤 첫 검증을 공급자 재조정 없이 거절. Apple 결제 유실 (신뢰도 8/10)

- 위치:
  - `20261127029000...sql:268-271`: 기존 작업이 없을 때 `expires_at <= now()` 거나 상태가 `CREATED` 가 아니면 거절합니다. 이 BEGIN 검사는 `ed7a8f7` 에서 새로 생겼습니다(`git log -S`). 다만 CREDIT 단계의 같은 거절은 `20261127020000_app_channel_store_purchase.sql:322-326` 부터 있었습니다.
  - `:6-36`: 탈퇴 판정 때 공급자 조회 없이 `EXPIRED` 로 종결합니다.
- 재현:
  1. 사용자가 Apple 결제를 마쳤는데 앱이 서버 검증 전에 꺼지거나 오프라인입니다. Ask to Buy(보호자 승인 대기)처럼 승인이 30분 넘게 늦게 오는 경우도 같습니다.
  2. 30분(`20261127020000...sql:28`) 뒤 앱 재실행 복구(`native-iap.ts:186-200`)가 재검증합니다.
  3. BEGIN 이 `purchase_intent_invalid` 로 실패합니다. 공급자 검증 전이라 `creditFailureAction` 은 `null` 입니다(`purchase-credit-state.ts:12-16`). 422 응답 → `finishTransaction` 미호출(`native-iap.ts:178-181`) → 다음 실행마다 같은 실패가 반복됩니다.
  4. 서버 재조정(`store-purchase-reconcile/index.ts:120-122`)은 이미 적립된 구매의 환불만 봅니다.
  5. 결과: 돈은 빠져나갔는데 영구 미적립입니다. Google Play 는 3일 미확인 자동 환불로 결국 돌려받지만, Apple 소모성은 사용자가 환불을 따로 청구해야 합니다.
- 계약과 어긋남: PRD v0.2.0 `docs/plan/prd-app-channels-v0.2.0-claude-opus-20261116-2140.md:336-338` 은 "앱 재실행 때 미완료 거래를 다시 검증해 적립한다(유실 0)"이라고 합니다. 7회차 지시도 "결제 여부를 공급자와 재조정한 뒤 종결 상태로 전이"였습니다.
- 고치는 방향:
  - 만료 intent 라도 공급자 검증을 먼저 하고, 서명된 거래의 `appAccountToken`/`obfuscatedAccountId` 가 intent 의 `account_binding` 과 같으면 적립합니다. intent 만료는 "새 결제 시작 금지" 의미로만 씁니다.
  - 탈퇴 판정은 만료 intent 를 차단 사유에서 빼되(현행 유지), `EXPIRED` 를 다시 적립 가능한 상태로 둡니다.
  - 시험 추가: intent 생성 → 31분 경과 → 검증 → CREDITED.

## 3. 핵심 축 점검 결과(문제 없음 포함)

- **결제 멱등**: 적립 작업 키는 `operation_key = 채널:참조`, 소유 지문은 `:157-178`, 회원 쌍 advisory lock 은 정렬 순서로 `:181-198` 에 있습니다. CREDITED 단락은 `:227-250` 입니다. 웹훅과 toss-confirm 이 동시에 CREDIT 해도 잠금과 `FOR UPDATE` 로 직렬화되고, 후행자는 replay 를 받습니다. 문제없음.
- **권한**: `credit_purchase` 는 `service_role` 만 실행합니다(`:459-462`, `:133-135`). `anon`·`authenticated` 거절 시험은 `purchase_credit_round7.test.sql:36-41` 입니다. 문제없음(한계는 m-2).
- **마이그레이션 순서**: 새 10개(`20261127020000`~`029000`)는 origin/main 마지막 `20261127010000_friend_goal_created_inapp.sql` 뒤에 옵니다. 2.4.5(`24166f9..c4c649a`)는 마이그레이션을 더하지 않았습니다(`git diff --name-only` 의 supabase 변경은 functions 만). main 의 `20261126091000_restore_confirm_cheer_payment_service_role.sql` 재부여는 `029000` 이 뒤에서 다시 회수해, 새로 초기화한 DB 와 기존 DB 의 최종 권한이 같습니다.
- **파괴적 변경**:
  - `20261127022000_mobile_server_endpoints.sql:36` `member_id_fkey`(→auth.users ON DELETE CASCADE) 삭제와 `:103-105` auth.users BEFORE DELETE tombstone 트리거는 의도된 금융 기록 보존 설계입니다. 삽입 쪽 무결성은 `:109-125` 트리거가 대신합니다. main 카카오 로그인은 `createUser` 뒤에 `member` upsert 를 하므로(`auth-kakao/index.ts:194`, `:248`) 트리거와 충돌하지 않습니다.
  - `clover_eligibility` DROP/CREATE(`20261127020000...sql:590-661`)는 반환 열을 추가하고 권한을 재부여합니다. 기존 호출자는 모두 `ce.<열>` 로 접근해 영향이 없습니다.
  - 데이터 삭제 DDL 은 없습니다. 운영 적용은 회장 승인 관문(파괴적 스키마 변경)에 해당하는 FK 제거를 포함하므로 배포 때 명시 승인이 필요합니다.
- **main 기능 회귀(카카오 로그인, 알림톡 GOAL_CREATED·CHEER_RECEIVED, 친구 새 목표 앱 안 알림, 환영 응원 1명 집계, 목표 사진 즉시 공개)**:
  - 브랜치 마이그레이션이 main 이 정의한 함수를 덮어쓰는 경우는 `clover_eligibility` 1건뿐입니다. 함수 이름 집합 교차로 확인했습니다.
  - 환영 응원·친구 알림·목표 사진·GOAL_CREATED 관련 함수와 Edge 파일은 diff 에서 수정 0건입니다.
  - CHEER_RECEIVED 는 `toss-confirm/index.ts:522-554` 가 `credit_purchase` 반환의 `member_id·display_name·goal_title` 로 보냅니다. 반환 의미는 `confirm_cheer_payment` 와 같고(`:418-422`), 정상 경로 회귀는 없습니다. 복구 경로는 M-2 입니다.
  - 수정된 main 시험 2개(`alimtalk_fallback.test.sql`, `friend_goal_alignment_and_closed_confirm.test.sql`)는 호출만 `credit_purchase` 로 바꿨고 단언은 유지했습니다.
- **D-064(Android 1차는 Play 결제만)**: 지켜졌습니다.
  - 앱 플래그는 `apps/mobile/src/lib/config.ts:15-16` 에서 `EXPO_PUBLIC_GOOGLE_USER_CHOICE_BILLING_ENABLED === "true"` 일 때만 켜지고, `.env.example:9` 는 `false` 이며 `eas.json` 에 설정이 없습니다.
  - 서버 관문 `app_channel_release_gate` 는 모든 채널이 기본 `false` 입니다(`20261127020000...sql:9-10`, `:15`). `confirm-alternative-payment/index.ts:322-329` 는 꺼져 있으면 503 을 냅니다.
  - 앱 식별자 `app.haenael` 은 코드에만 있습니다(`apps/mobile/app.config.ts:3`). D-064 결정 2와 일치합니다(콘솔 생성은 회장 원문 뒤).

## 4. 시험 실행

| 대상 | 결과 | 등급 |
|---|---|---|
| Deno `deno test` 8파일: `_shared/purchase-credit-state`, `verify-store-purchase`, `confirm-alternative-payment`, `store-purchase-reconcile`, `store-refund-webhook`, `toss-confirm`, `prepare-alternative-checkout`, `account-delete` | **46 통과 / 0 실패**(12초, exit 0) | 테스트됨 |
| `_shared/toss-webhook-handler.security.test.ts` | Deno 로는 돌지 않습니다(vitest 파일, 웹 쪽 실행기 대상). 이번에는 미실행 | 미검증 |
| pgTAP(`purchase_credit_round7.test.sql` 등) | 로컬 DB 기동 상태 확인 명령(`supabase status`) 금지와 무거운 실행 금지 지시에 따라 미실행. M-1~M-4 는 정적 경로 추적으로 판정 | 근거 확인 |
| `git merge-tree origin/main HEAD` | 충돌 4파일(`deploy-env.contract.json`, `docs/build-log.md`, `docs/qa/qa-tracker.md`, `docs/구현현황.md`) | 관찰됨 |

종료 증거로 필요한 시험(구현 세션 몫):
1. RECOVERY_REQUIRED + 수령인 BLOCKED 탈퇴 → BEGIN→CREDIT 성공 (M-1)
2. 웹 승인 예외 → DONE 웹훅 → CREDITED (M-2)
3. 가짜 paymentKey confirm 뒤 수령인 탈퇴 REQUESTED (M-3)
4. intent 31분 경과 뒤 첫 검증 CREDITED (M-4)

## 5. 6축 판정

| 축 | 판정 |
|---|---|
| 1. 승인 계약 이탈 | 지적 2건(M-3, M-4). PRD AC-APP-01-4 "유실 0", FR-APP-09 탈퇴 차단 규칙 |
| 2. 회귀 위험 | 지적 3건(M-1, M-2, m-1) |
| 3. 디자인 토큰 | 미검토. 8회차 범위(결제·이관 회귀) 밖이고 화면 변경은 cashout 4줄뿐 |
| 4. 무기록 삭제 | 지적 1건(m-5, 웹 분석 동작 변경이 앱 채널 커밋에 섞임). 화면 부품 삭제는 0건(diff 의 삭제 줄은 결제 호출 치환과 시험 갱신) |
| 5. DB 안전 | 지적 MAJOR 2건(M-1, M-3) + MINOR 4건(m-2, m-3, m-4, m-6) |
| 6. 구조 | 지적 1건(m-7). 800줄 넘는 파일 키움은 `apps/mobile/pnpm-lock.yaml`(잠금 파일, 제외)뿐 |

- 리뷰 모델: Claude claude-opus-5-5. 코드 작성 모델: GPT Codex. 서로 다릅니다.
- REVIEW_ROUND: 8. 범위 축소 규칙을 적용했습니다. M-3 과 M-4 는 새로 찾은 것이지만 사용자 돈·계정 삭제 피해라 MAJOR 로 올렸습니다.

NEXT_RELEASE:
- 웹 토스 작업을 결제 상태와 같은 트랜잭션에서 전이시키는 상태기계 통합(작업 테이블과 payment 테이블의 이중 진실 제거)
- `account_deletion_has_pending_payment` 의 이름과 쓰기 부작용 분리(m-3)

## 셀프심문

- "PASS 를 준다면 회장이 dev 에서 가장 먼저 볼 문제는?" → 웹 응원 결제 중 토스 응답 지연이 한 번만 나도 "결제는 됐는데 응원이 안 보인다"는 문의가 옵니다(M-2). 2.4.x 운영에서 이미 겪은 종류의 결제 복구 문제라 가장 그럴듯합니다.
- "M-1 이 틀렸다면?" → Edge 가 기존 작업일 때 BEGIN 을 건너뛸 수 있다면 틀립니다. 확인 결과 `verify-store-purchase/index.ts:335`, `toss-webhook-handler.ts:338`, `toss-confirm/index.ts:317` 모두 무조건 BEGIN 을 먼저 부릅니다. 견딥니다.
- "M-4 가 이미 있던 결함이면 8회차 범위 밖 아닌가?" → 7회차 #2 의 종료 조건("공급자와 재조정 뒤 종결")을 충족하지 못한 것이고 사용자 돈 피해라 범위 규칙 안입니다. CREDIT 단계 거절은 1회차부터 있었다는 점을 함께 적었습니다.
- 0번 게이트: 매칭 후보는 `review`·`code-review` 스킬입니다. 둘 다 수정(fix) 단계를 포함하거나 현재 작업 폴더 diff 를 전제합니다. 수정 금지 역할과 다른 작업 폴더라 쓰지 않았고, 아래에 적었습니다.

## 레드팀(회의적인 구현자 관점)

"BEGIN 의 탈퇴 차단은 탈퇴 중 신규 결제를 막으려고 일부러 둔 것이다." → 맞습니다. 그래서 고치는 방향을 "기존 작업이 있으면 통과, 신규 작업만 차단"으로 좁혔습니다. CREDIT 경로 `:303-306` 이 이미 그 의도를 코드로 표현하고 있어, BEGIN 만 어긋난 것입니다.

"웹 토스 RECOVERY_REQUIRED 는 운영자가 수동으로 푸는 상태다." → 수동 해소 RPC 나 관리 화면이 diff 에 없습니다. 운영자가 쓸 수 있는 것은 `credit_purchase` 의 CANCELED 뿐인데, 그러면 돈은 받고 응원은 취소됩니다. main 의 자동 복구보다 후퇴입니다.

---

SKILLS_USED: 없음
SKILLS_SKIPPED: `review`·`code-review` 는 수정 적용 단계와 현재 작업 폴더 diff 전제가 있어 "코드 수정 금지·다른 worktree" 조건과 맞지 않았습니다. 6축 수동 대조와 Deno 표적 시험으로 대신했습니다.
KNOWLEDGE_QUERY: 결정 D-055·D-056(hotfix wiki), D-064(haenael-ge wiki), 요청 원장 11-27, 실수 원장(hotfix), 7회차 리뷰, PRD v0.2.0, 이관 충돌 지도, standard-qa-methodology·standard-dev §4, 웹 검색 1회(StoreKit Ask to Buy 지연 거래)
HITS_USED: PRD AC-APP-01-4(유실 0)·FR-APP-09, D-064(플래그 기본 꺼짐·식별자 보류), 실수 원장 10-21 "반려해소-한계단밀기"(M-1 판정 틀), Apple 포럼의 Ask to Buy 승인 지연 사례(M-4 재현 근거)
HITS_REJECTED: 이관 충돌 지도의 "pgTAP 689·Deno 175 통과"는 구현 세션 자기신고라 판정 근거로 쓰지 않음. D-056 의 앱인토스 심사 위험은 이번 코드 범위 밖
CONFLICTS: 없음
SOURCES/MODEL: claude-opus-5-5 · 로컬 코드(위 파일:줄 전부), `git merge-tree`, `git show origin/main:...` · [Apple Developer Forums 723025](https://developer.apple.com/forums/thread/723025), [SKPaymentTransactionState.deferred](https://developer.apple.com/tutorials/data/documentation/storekit/skpaymenttransactionstate/deferred.md), [Apple Forums 122374](https://developer.apple.com/forums/thread/122374)
PRESENTATION_CHECK: 태그 잔재 없음 확인 / 마크다운 표 구조 확인

REVIEW_VERDICT: BLOCK

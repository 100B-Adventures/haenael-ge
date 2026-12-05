# 앱 채널 독립 코드리뷰 9회차 (Claude, 84efabb)

> STAMP: 2026-12-06 02:4x KST · model=claude-opus-5-5 · agent=code-reviewer · skills=없음(아래 SKILLS 참고) · 기준=`feat/app-channels-on-245-20261205` HEAD `84efabb`(위임문의 `4cfaff1` 을 같은 메시지로 고쳐 쓴 커밋. 차이는 `account_deletion_state_machine.test.sql` 2줄), base=운영 main `c4c649a`(2.4.5) · 고민=8회차 수정이 웹 토스의 "결과 불명"과 "확정 거절"을 HTTP 상태코드 하나로 갈랐는데, 토스 승인 API 의 실제 4xx 코드 표와 대조하면 그 경계가 맞는지.
> 기반 포맷: `docs/qa/review-app-channels-ca19ddc-v0.8.0-claude-opus-20261204.md`(8회차) 구조 상속.

## 판정

**REVIEW_VERDICT: BLOCK. MAJOR 1건, MINOR 6건.**

한 줄 결론: 8회차 MAJOR 4건 중 M-1·M-4 는 닫혔습니다. M-2(웹 토스 복구)는 네트워크 유실 경로에서는 닫혔습니다. 그런데 M-3 를 고치면서 "토스 4xx = 확정 거절 → CANCELED" 규칙을 넣었고, 토스는 `ALREADY_PROCESSED_PAYMENT`(이미 승인된 결제)와 `PROVIDER_ERROR`(일시 오류)도 400 으로 돌려줍니다. 그래서 승인 응답이 유실된 뒤 사용자가 새로고침하면 작업이 CANCELED 로 닫히고, DONE 웹훅이 다시 적립하지 못합니다. 돈은 빠져나갔는데 응원이 안 생기는 M-2 결과가 다른 입구로 돌아왔습니다.

- 회차: 9회차라 범위 축소 규칙을 적용했습니다. 판정 대상은 직전 MAJOR 해소 여부와 그 수정이 만든 회귀입니다. 아래 MAJOR 1건은 M-3 수정이 만든 회귀이고 사용자 돈 피해라 MAJOR 입니다.
- 크로스모델: 구현과 수정은 GPT Codex 가 했고, 이번 리뷰는 Claude(claude-opus-5-5)가 했습니다. 맹점 상쇄가 성립합니다.
- CI: 실행 47531744995 는 `headSha=84efabb` 에서 단위 테스트+빌드, pgTAP+서버 런타임 계약, 배포 환경·환전 층간 계약, 환전 브라우저 E2E 4개가 success 였습니다(`gh run view` 로 관찰, `e2e-v2-social` 은 skipped). 판정 근거로는 쓰지 않았습니다. 아래 MAJOR 는 현재 시험이 다루지 않는 경로입니다.

### 차단(MAJOR) 목록

| # | 축 | 위치 | 요지 |
|---|---|---|---|
| N-1 | 회귀(M-3 수정의 회귀)·금전 | `supabase/functions/_shared/toss.ts:162-164`, `supabase/functions/toss-confirm/index.ts:335-347`, `supabase/migrations/20261127029000_purchase_credit_round7_fixes.sql:278-286`·`:346-372`·`:386-388`, `supabase/functions/_shared/toss-webhook-handler.ts:338-376` | 토스 4xx 를 모두 "확정 거절"로 보고 작업을 CANCELED 로 닫습니다. `ALREADY_PROCESSED_PAYMENT`(400)와 `PROVIDER_ERROR`(400)도 여기에 걸립니다. 승인됐는데 응답만 잃은 결제가 새로고침 한 번으로 CANCELED 가 되고, 그 뒤 DONE 웹훅의 CREDIT 은 상태 오류로 영구 실패합니다. 자동 환불도 일어나지 않습니다. |

### MINOR 목록

| # | 축 | 위치 | 요지 |
|---|---|---|---|
| m-9-1 | 회귀(2.4.5 범위 미확장) | 새 Edge 11개 `supabase/functions/{account-delete,auth-toss,confirm-alternative-payment,google-external-transaction-report,mobile-cashout,prepare-alternative-checkout,register-apple-revocation-token,register-push-token,store-purchase-reconcile,store-refund-webhook,verify-store-purchase}/index.ts` | 2.4.5 는 기존 Edge 전부를 `serveWithGlitchTip` 으로 감쌌습니다(D-063·D-064 "오류 수집"). 이 브랜치가 더한 결제·탈퇴 Edge 11개는 0개가 감싸져 있습니다. 앱 결제 오류가 GlitchTip 에 안 잡힙니다. |
| m-9-2 | 회귀(배포 관문) | `web/qa/contracts/deploy-env.contract.json` `variables` 의 `APPLE_*`·`GOOGLE_*`·`TOSS_IAP_*`·`TOSS_ALTERNATIVE_MID` 등 약 30개, `:112` `supabase-production.features` | 새 앱 채널 비밀값이 모두 `optional` 없이 `supabase-production` 필수로 들어갔습니다. `qa:predeploy-production`(`web/package.json:11`)은 이 값이 다 있어야 통과합니다. 앱 식별자 콘솔 생성이 보류(D-064 결정 2)이고 Android 대체결제는 꺼짐(D-064 결정 1)인데 `TOSS_ALTERNATIVE_MID` 까지 필수라, 병합 뒤 웹 핫픽스 운영 배포가 이 관문에서 막힙니다. 채널 출시 플래그를 `requiredWhen` 으로 거는 쪽을 권합니다. |
| m-9-3 | DB 안전(지속 공격) | `20261127029000...sql:99-108`(`READY` 결제 차단), `:55` | M-3 수정으로 가짜 paymentKey 한 건의 차단은 30분으로 줄었습니다(관찰 가능한 상한). 다만 인증 없는 `cheer-order` 로 29분마다 새 주문을 넣으면 목표 소유자의 `READY` 결제가 끊기지 않아 탈퇴가 계속 막힙니다. 수령인 판정에서 공급자 승인 흔적이 없는 `READY` 는 빼는 쪽을 권합니다. |
| m-9-4 | 승인 계약(유실 0) 잔여 | `20261127029000...sql:287-296`, `verify-store-purchase/index.ts:423-434` | M-4 수정 뒤에도, intent 가 만료된 상태에서 수령인 탈퇴가 진행되면(만료 intent 는 탈퇴를 막지 않음) 늦게 온 Apple 첫 검증은 BEGIN 에서 `account_deletion_in_progress` 로 거절되고 502 로 매핑돼 앱이 영원히 재시도합니다. 거래를 종결하고 환불 안내로 보내는 분기가 없습니다. 드문 조합이라 MINOR 입니다. |
| m-2(8회차) | DB 안전 | `20261127029000...sql:470-494` | 미처리. 이름 패턴(`credit%`) 1회 회수 그대로입니다. |
| m-7(8회차) | 구조 | `confirm-alternative-payment/index.ts`(492줄), `verify-store-purchase/index.ts`(438줄), `toss-confirm/index.ts`(c4c649a 529줄 → 651줄) | 미처리. toss-confirm 은 이번에 금액 불일치·보상 분기가 더해져 122줄 늘었습니다. 800줄 미만이라 MAJOR 는 아닙니다. 보상 3분기(금액 불일치, 결제수단 불허, DB 반영 실패)가 같은 "취소→기록→작업 종결" 모양이라 한 함수로 묶으면 다음 수정이 한 곳만 고치게 됩니다. |

---

## 1. 8회차 MAJOR 4건 재판정

| 8회차 항목 | 판정 | 근거(파일:줄) |
|---|---|---|
| M-1 BEGIN 의 탈퇴 차단이 복구 재시도를 막음 | **닫힘** | `0892795` 가 탈퇴 검사를 기존 작업 반환(`20261127029000...sql:278-286`) 뒤로 옮겼습니다(`:287-296`). 기존 `VERIFYING`/`RECOVERY_REQUIRED` 작업은 상태를 돌려받고 CREDIT 으로 가며, CREDIT 의 탈퇴 검사(`:338-344`)는 `BLOCKED_PENDING_PAYMENT` 를 통과시킵니다. 신규 결제는 여전히 막힙니다. 시험은 `supabase/tests/purchase_credit_round8.test.sql:56-72`(BLOCKED 뒤 BEGIN→CREDIT CREDITED, 재요청)입니다. 새 결함 없음. |
| M-2 웹 토스 `RECOVERY_REQUIRED` 막다른 상태 | **네트워크 유실 경로는 닫힘. 4xx 경로로 재발(N-1)** | `641ad1c` 가 승인 예외 때 `RECOVERY_REQUIRED` 쓰기를 없애 `VERIFYING` 을 유지합니다(`toss-confirm/index.ts:337-347`). `43e562a` 는 웹훅·toss-confirm CREDIT 에 `provider_verified: true` 를 실어(`toss-webhook-handler.ts:359`, `toss-confirm/index.ts:505`) WEB_TOSS 의 `RECOVERY_REQUIRED→CREDIT` 을 허용합니다(`sql:378-385`). `provider_verified` 는 `service_role` 만 넘길 수 있고, `confirm_cheer_payment` 가 결제 `READY` 를 요구하므로 이중 적립 경로는 없습니다. 시험 TC-APP-R8-M2(`toss-confirm/index.test.ts:733-781`)와 pgTAP `round8:81-94`. 그러나 N-1 참고. |
| M-3 웹 토스 작업 미종결로 수령인 탈퇴 영구 차단 | **닫힘(상한 30분). 수정이 N-1 을 만듦** | 세 분기 모두 종결합니다. 4xx 는 CANCELED(`toss-confirm/index.ts:340-347`), DONE 아님은 CANCELED(`:360-372`), 금액 불일치와 결제수단 불허는 취소·기록 성공 시 CANCELED, 실패 시 `RECOVERY_REQUIRED`(`:374-418`, `:461-466`, `:464`). 탈퇴 경로는 `account_deletion_reconcile_pending_payment`(`sql:41-66`)가 `expire_stale_cheer_payments()` 를 돌리고 종결 결제의 작업을 CANCELED 로 닫습니다. `request_account_deletion` 등 3곳이 판정 전에 부릅니다(`20261127028000...sql:156`, `:199`, `:241`). 시험 pgTAP `round8:103-109`. 남은 지속 공격은 m-9-3. |
| M-4 intent 만료 뒤 첫 검증 거절 | **닫힘** | `d4af2e4` 가 BEGIN 에서 store 3채널의 `EXPIRED` intent 를 허용하고(`sql:299-303`), 공급자 검증 뒤 CREDIT 에서만 `EXPIRED→CREATED` 로 되살립니다(`:390-397`). 같은 트랜잭션에서 `credit_store_purchase`(`20261127020000...sql:322-326`, `:366`)의 만료 검사를 통과합니다. 공급자 검증이 `appAccountToken = intent.account_binding`·상품·금액을 대조하므로(`verify-store-purchase/index.ts:187-188`) 남의 거래로 되살리는 경로는 없습니다. `GOOGLE_ALTERNATIVE` 는 만료 거절을 유지합니다(`sql:304-307`, 서버가 즉시 확인하는 채널이라 타당). 남은 드문 조합은 m-9-4. |

## 2. MAJOR 상세

### N-1. 토스 4xx 를 전부 "확정 거절"로 닫아, 승인된 결제가 영구 미적립 (신뢰도 8/10)

- 위치:
  - `supabase/functions/_shared/toss.ts:162-164`: `definitive = res.status >= 400 && res.status < 500`. 코드(`body.code`)는 저장만 하고 판정에 쓰지 않습니다.
  - `supabase/functions/toss-confirm/index.ts:340-347`: `definitive` 이면 `credit_purchase('CANCELED')`.
  - `20261127029000...sql:278-286`: BEGIN 은 기존 작업이 있으면 상태가 CANCELED 여도 오류 없이 상태만 돌려줍니다. toss-confirm(`:323-333`)은 그 상태를 보지 않고 다시 승인을 부릅니다.
  - `sql:386-388`: CREDIT 은 `VERIFYING`/`RECOVERY_REQUIRED` 가 아니면 `payment_confirmation_state_invalid`. CREDITED 만 불변이고 CANCELED 는 웹훅으로 되돌릴 길이 없습니다.
- 토스 공식 오류 코드 표(결제 승인 API): `ALREADY_PROCESSED_PAYMENT` 400 "이미 처리된 결제 입니다.", `PROVIDER_ERROR` 400 "일시적인 오류가 발생했습니다. 잠시 후 다시 시도해주세요." 둘 다 결제가 승인됐거나 재시도하면 될 상태인데 4xx 입니다.
- 재현(돈 유실):
  1. 사용자가 결제하고 성공 URL 로 돌아옵니다. `payment/success/page.tsx:57` 이 서버에서 toss-confirm 을 부릅니다.
  2. 토스는 승인했는데 응답이 끊깁니다. `641ad1c` 덕분에 작업은 `VERIFYING` 으로 남습니다(여기까지는 정상).
  3. 화면이 오류를 보이니 사용자가 새로고침합니다. 결제 행은 아직 `READY` 라 `index.ts:323` BEGIN 이 `VERIFYING` 을 돌려주고, `:335` 가 승인을 다시 부릅니다. 토스는 `ALREADY_PROCESSED_PAYMENT`(400)를 돌려줍니다 → `definitive=true` → 작업 CANCELED.
  4. 토스 DONE 웹훅이 옵니다. `toss-webhook-handler.ts:338-353` BEGIN 은 CANCELED 를 오류 없이 돌려받고, `:355-376` CREDIT 이 `payment_confirmation_state_invalid` 로 실패합니다. 500 이 반복되고 Slack 경보만 납니다.
  5. 결제 행은 `READY` 로 남았다가 30분 뒤 `expire_stale_cheer_payments` 가 `EXPIRED` 로 바꿉니다. 결과: 카드 결제는 승인됐는데 응원·원장·알림톡 CHEER_RECEIVED 가 없고, 자동 환불도 없습니다. 운영자가 수동으로 환불해야 합니다.
  - 3단계가 웹훅보다 먼저 와야 성립합니다. 새로고침은 몇 초 안에 일어나므로 웹훅 지연이나 웹훅 엔드포인트 일시 장애가 겹치면 충분히 일어납니다. 8회차 셀프심문이 "회장이 dev 에서 가장 먼저 볼 문제"로 꼽은 바로 그 경로입니다.
- 재현(환불로 끝나는 결제 실패):
  - 동시 요청: 첫 요청이 승인 대기 중일 때 새로고침이 두 번째 승인을 보내 `ALREADY_PROCESSED_PAYMENT` 를 받으면 작업이 CANCELED 됩니다. 첫 요청은 DONE 을 받지만 CREDIT 이 실패하고 `index.ts:514-560` 이 자동 취소합니다. 결제는 환불되지만 응원은 실패합니다.
  - `PROVIDER_ERROR` 뒤 재시도: 작업이 CANCELED 라 같은 주문의 재시도는 승인돼도 CREDIT 이 실패하고 자동 취소됩니다. 토스가 "다시 시도하라"고 한 오류가 그 주문을 영구히 못 쓰게 만듭니다.
- main(`c4c649a`)과 대조: `git show c4c649a:supabase/functions/toss-confirm/index.ts:297-310` 은 승인 예외 때 상태를 바꾸지 않고 502 만 냈고, DONE 웹훅이 `confirm_cheer_payment` 로 복구했습니다. 위 세 경로 모두 main 에서는 응원이 확정됩니다.
- 시험이 비켜 간 이유: TC-APP-R8-M3(`toss-confirm/index.test.ts:783-`)는 `NOT_FOUND_PAYMENT_SESSION` 을 400 으로 흉내 내 "4xx → CANCELED" 만 확인합니다(실제 토스는 이 코드를 404 로 돌려줌). `ALREADY_PROCESSED_PAYMENT`·`PROVIDER_ERROR`·재시도·웹훅 순서 시험은 없습니다.
- 고치는 방향(하나 이상):
  - 승인 예외면 판정 전에 `toss.getPayment(paymentKey)`(웹훅이 이미 쓰는 권위 조회)를 불러, DONE 이면 그대로 CREDIT, 결제 없음·ABORTED·EXPIRED 이면 CANCELED, 조회 실패면 `VERIFYING` 유지.
  - 최소 수정이라면 `definitive` 를 상태코드가 아니라 허용 목록 코드(카드 거절·잘못된 요청 계열, 그리고 404 결제 없음)로 판정하고, `ALREADY_PROCESSED_PAYMENT`·`PROVIDER_ERROR`·429 는 결과 불명으로 둡니다.
  - SQL 쪽 안전망: WEB_TOSS 에서 `provider_verified=true` 인 CREDIT 은 작업이 CANCELED 여도 결제 행이 `READY` 면 받아 주거나, 적어도 웹훅이 CANCELED 를 만나면 `record_payment_compensation` 으로 자동 취소해 돈을 돌려주게 합니다.
  - 시험 추가: ①승인 응답 유실 → 재요청이 `ALREADY_PROCESSED_PAYMENT` 400 → DONE 웹훅 → CREDITED·응원 1건. ②`PROVIDER_ERROR` 400 → 재시도 DONE → CREDITED.

## 3. c4c649a(2.4.5) 대비 회귀 점검

- 2.4.5 커밋 3개(`124227b`, `713ae4a`, `c4c649a`)가 바꾼 비문서 파일 38개를 `git diff --numstat c4c649a HEAD` 로 대조했습니다.
  - 36개는 변경 0줄입니다. 응원 문구 위치(`web/src/app/g/[slug]/page.tsx`, `GoalPublicPage.module.css`, `web/e2e/v245-cheerword-glitchtip.spec.ts`), GlitchTip 웹(`sentry.*.config.ts`, `instrumentation*.ts`, `global-error.tsx`, `lib/monitoring/*`, `next.config.ts`, `package.json`)과 Edge(`_shared/glitchtip.ts`, 기존 Edge 15개, `toss-webhook/index.ts`), 환경 이름 고정본(`qa/fixtures/*-env.names`)이 모두 그대로입니다.
  - `toss-confirm/index.ts` 는 +145/-23 이지만 GlitchTip 래핑(`:20` import, `:650` `serveWithGlitchTip`)이 남아 있습니다.
  - `deploy-env.contract.json` 은 +46/-7 이고, `GLITCHTIP_*`·`NEXT_PUBLIC_GLITCHTIP_*` 항목과 `error-tracking` 기능이 그대로 남아 있습니다. 빠진 것은 없습니다. 더해진 앱 채널 필수값이 m-9-2 입니다.
- 8회차 m-1(이관 기준 2.4.4)은 **해소**: merge-base 가 `c4c649a` 입니다.
- 2.4.5 가 범위를 넓히지 못한 곳: 새 Edge 11개 GlitchTip 미적용(m-9-1).

## 4. 결제 돈 경로 공격 결과

| 경로 | 결과 | 근거 |
|---|---|---|
| 이중 적립(웹) | 막힘 | 회원 쌍 advisory lock + `FOR UPDATE`(`sql:216-249`), CREDITED 불변 단락(`:252-275`), `confirm_cheer_payment` 의 `READY` 요구. `provider_verified` 추가가 새 이중 경로를 만들지 않음 |
| 이중 적립(스토어) | 막힘 | `store_purchase(provider, provider_transaction_id)` 재생 반환(`20261127020000...sql:346-358`), M-4 되살리기는 CREDIT 트랜잭션 안에서만 |
| 미적립(웹) | **N-1** | 4xx 오분류 |
| 미적립(스토어) | 대부분 막힘, 드문 잔여 m-9-4 | M-1·M-4 수정 |
| 환불 | 이번 diff 변경 없음 | `store-refund-webhook`·`reconcile_canceled_payment` 는 8회차 이후 수정 0건. 금액 불일치 분기(`toss-confirm/index.ts:374-418`)는 새로 즉시 취소합니다. main 은 400 만 내고 승인된 돈을 두었으므로 개선입니다 |
| 탈퇴 | 막힘(상한 30분), 지속 공격 m-9-3 | `account_deletion_reconcile_pending_payment` |
| D-064 Android 대체결제 | 지켜짐 | `apps/mobile/src/lib/config.ts:15-16` `=== "true"` 일 때만, 서버 출시 관문 기본 false, 이번 수정 커밋은 해당 파일 미변경 |

## 5. 8회차 MINOR 처리

| 항목 | 처리 |
|---|---|
| m-1 이관 기준 | 해소(재이관) |
| m-2 이름 패턴 회수 | 미처리(MINOR 유지) |
| m-3 조회 함수의 쓰기 부작용 | 해소. 쓰기는 `account_deletion_reconcile_pending_payment`(`sql:41-66`)로, `account_deletion_has_pending_payment` 는 `LANGUAGE sql STABLE`(`:68-114`)로 갈렸습니다 |
| m-4 탈퇴 검사에서 결제 만료 미호출 | 해소(`sql:55`) |
| m-5 GA 거부 모드 전역 변경 | 코드 그대로. 근거는 D-060 ②(회장 11-26 원문, "GA4 는 Consent Mode 거부 기본값만")로 확인돼 결정 공백은 없습니다. 앱 채널 릴리스 노트에 이 웹 변경을 적는 일만 남았습니다(NEXT_RELEASE) |
| m-6 staging 재번호 절차 | 문서 반영 흔적 없음(NEXT_RELEASE) |
| m-7 파일 크기 | 미처리, toss-confirm 이 더 커짐(위 MINOR) |

## 6. 6축 판정

| 축 | 판정 |
|---|---|
| 1. 승인 계약 이탈 | 지적 1건(m-9-4, PRD AC-APP-01-4 "유실 0" 잔여). 화면 계약 변경 없음 |
| 2. 회귀 위험 | 지적 3건(N-1 MAJOR, m-9-1, m-9-2) |
| 3. 디자인 토큰 | 미검토. 9회차 범위(결제 수정·이관 회귀) 밖이고 이번 수정 커밋에 화면 변경 0건 |
| 4. 무기록 삭제 | 문제없음. 수정 커밋 7개의 삭제 줄은 SQL 분기 이동과 시험 픽스처 정합뿐. 2.4.5 파일 삭제 0건 |
| 5. DB 안전 | 지적 2건(m-9-3, 8회차 m-2 잔존). 이번 수정에 파괴적 DDL 없음(`CREATE OR REPLACE FUNCTION` 과 권한만). 운영 적용 승인 관문(8회차 기록의 FK 제거)은 그대로 |
| 6. 구조 | 지적 1건(m-7 잔존·toss-confirm 122줄 증가). 800줄 넘는 파일 키움 없음, 계층 역방향 없음 |

- 리뷰 모델: Claude claude-opus-5-5. 코드 작성 모델: GPT Codex. 서로 다릅니다.
- REVIEW_ROUND: 9. 범위 축소 규칙을 적용했습니다. N-1 은 직전 MAJOR(M-3) 수정이 만든 회귀이고 사용자 돈 피해라 MAJOR 입니다. m-9-1~m-9-4 는 새로 찾았지만 돈 직접 피해가 없거나 드문 조합이라 MINOR 입니다.

NEXT_RELEASE:
- 웹 토스 작업과 payment 행의 이중 진실 정리(8회차부터 이월)
- m-5 웹 GA 변경을 앱 채널 릴리스 노트에 기록, m-6 staging 재번호 절차 문서화
- 스토어 CREDIT 에서 `goal_not_found`(목표가 그 사이 종료) 시 `RECOVERY_REQUIRED` 로 남는 기존 경로의 종결 규칙

## 셀프심문

- "PASS 를 준다면 회장이 dev 에서 가장 먼저 볼 문제는?" → 웹 응원 결제 중 성공 화면이 느려 새로고침하면 "결제는 됐는데 응원이 없다"입니다(N-1). 2.4.x 운영에서 겪은 결제 복구 종류와 같습니다.
- "N-1 이 틀렸다면?" → 토스가 이미 승인된 결제의 재승인에 4xx 가 아닌 200 을 돌려준다면 틀립니다. 토스 공식 오류 코드 표에서 `ALREADY_PROCESSED_PAYMENT` 가 400 인 것을 확인했습니다. 또 SQL 이 CANCELED 작업의 CREDIT 을 받아 준다면 틀립니다. `sql:386-388` 이 거절합니다. 웹훅이 BEGIN 단계에서 CANCELED 를 걸러 다른 복구를 탄다면 틀립니다. `toss-webhook-handler.ts:338-376` 은 BEGIN 결과 상태를 보지 않고 바로 CREDIT 합니다. 견딥니다.
- "M-4 되살리기가 남의 거래를 적립하게 하나?" → 되살리기는 공급자 검증 뒤 CREDIT 트랜잭션 안에서만 일어나고, Apple 은 `appAccountToken` 이 그 intent 의 `account_binding` 과 같아야 합니다. 아닙니다.
- 0번 게이트: 매칭 후보는 `review`·`code-review` 스킬입니다. 둘 다 수정 적용 단계를 포함하거나 현재 작업 폴더 diff 를 전제해서, 수정 금지 역할과 다른 작업 폴더라는 조건과 맞지 않아 쓰지 않았습니다.

## 레드팀(회의적인 구현자 관점)

"4xx 는 토스가 요청을 받고 거절했다는 뜻이니 확정이다." → HTTP 의미로는 맞지만 토스는 "이미 처리됨"과 "일시 오류"도 400 으로 줍니다. 판정은 상태코드가 아니라 코드나 권위 조회로 해야 합니다. 웹훅 핸들러가 이미 `getPayment` 를 쓰고 있어 같은 도구로 고칠 수 있습니다.

"새로고침이 웹훅보다 빠를 확률은 낮다." → 낮아도 결과가 돈 유실이고 자동 환불도 없습니다. main 은 같은 상황에서 응원을 확정했으므로 회귀입니다.

---

SKILLS_USED: 없음
SKILLS_SKIPPED: `review`·`code-review` 는 수정 적용 단계와 현재 작업 폴더 diff 전제가 있어 "코드 수정 금지·다른 worktree" 조건과 맞지 않았습니다. 6축 수동 대조와 토스 공식 오류 코드 대조로 대신했습니다.
KNOWLEDGE_QUERY: 8회차 리뷰 전문, D-056(hotfix wiki), D-060·D-064(haenael-ge wiki), PRD v0.2.0 FR-APP-01·03·09, 토스 결제 승인 오류 코드(웹 검색 1회 + 공식 문서 조회 1회), CI 실행 47531744995
HITS_USED: 토스 오류 코드 표(N-1 판정 근거), D-060 ②(m-5 결정 공백 해소), D-064(대체결제 꺼짐 확인), PRD AC-APP-01-4(m-9-4)
HITS_REJECTED: 웹 검색 결과의 타 PG(PayPal·Uber) 중복 거래 문서는 토스 동작 근거가 아니라 쓰지 않음. CI success 는 위임문 지시대로 판정 근거로 쓰지 않음
CONFLICTS: 없음
SOURCES/MODEL: claude-opus-5-5 · 로컬 코드(위 파일:줄 전부), `git diff c4c649a HEAD`, `git show c4c649a:...`, `gh run view 47531744995` · [토스페이먼츠 오류 코드](https://docs.tosspayments.com/reference/error-codes)
PRESENTATION_CHECK: 태그 잔재 없음 확인 / 마크다운 표 구조 확인

REVIEW_VERDICT: BLOCK

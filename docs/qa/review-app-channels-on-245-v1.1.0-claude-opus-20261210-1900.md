# 앱 채널 독립 코드리뷰 11회차 (Claude, 9d60bc1)

**판정: BLOCK. 차단 3건, major 2건, minor 2건.**

> STAMP: 2026-12-10 19:0x KST · model=claude-opus-5-5 · agent=code-reviewer · skills=없음 · 대상=`git diff 4a2502a..9d60bc1`(31파일, 커밋 5개) · 고민=공급자 일시 오류를 확정 거절로 닫는 자리가 남았는가, 늦은 결제가 적립도 환불도 없이 남는 조건이 탈퇴뿐인가.
> 기반 포맷: `docs/qa/review-app-channels-on-245-v1.0.0-claude-opus-20261210-1754.md`
> 작성 모델 GPT Codex, 리뷰 모델 Claude. 서로 다르다.

## 결론

- 10회차 9건 중 6건 닫힘, 2건 일부만 닫힘(S-1, m-10-2), 1건 안 닫힘(m-9-4). S-2 는 목표 주인 쪽이 닫혔고 결제자 쪽은 M-1 로 남는다.
- 차단 3건은 모두 앱 채널을 켜야 생긴다. 웹만 배포하는 판정은 4번 절에 있다.
- 이중 적립은 재현되지 않았다. 적립 뒤 다섯 동작을 다시 불러도 원장은 1건이다(실행해 봄).

## 10회차 지적 대조

| # | 판정 | 근거 |
|---|---|---|
| S-1 | 일부만 닫힘 | Google 403·5xx·PENDING 은 열린다. Apple·토스와 "닫힌 뒤 재개방"이 남았다(차단 1) |
| S-2 | 닫힘(목표 주인) | 만료 400일 뒤로 돌린 목표 주인은 `REQUESTED` 로 진행(실행해 봄). 결제자 쪽은 M-1 |
| M-1 | 닫힘 | app-apple 13개·app-google 8개·app-toss 9개가 없으면 실패, vercel-production 은 16/16 통과(실행해 봄). 운영 두 대상의 필수값은 10회차와 같다 |
| M-2 | 닫힘 | `20261127029000…sql:554` 권한 보존 + RELEASE.md 런북. CI 실패는 아래 5번 절 |
| m-9-4 | 안 닫힘 | BEGIN 기록이 없는 만료 의도 + 주인 탈퇴 요청 뒤 첫 검증은 `account_deletion_in_progress`(`…029000…sql:313-317`, 실행해 봄). 차단 2에 합침 |
| m-10-1 | 닫힘 | `toss-confirm/index.ts` 가 CANCELED 면 승인 전에 거절, 웹훅은 취소 후 보상 기록(코드로 추적함) |
| m-10-2 | 일부만 닫힘 | 중복은 없어졌다. 대신 m-11-1 이 생겼다 |
| m-10-4 | 닫힘 | 404 + `NOT_FOUND_PAYMENT` 일 때만 종결(코드로 추적함) |
| m-10-5 | 닫힘 | 릴리스 이름을 환경값으로 받는다 |

## 차단

### 차단 1. Apple·토스의 일시 오류가 아직 결제를 영구 종결한다 (S-1 잔여)

**위치**
- `supabase/functions/verify-store-purchase/index.ts:252-254`: 서명 검증의 모든 예외를 확정 거절로 본다. Apple 라이브러리는 인증서 확인(OCSP) 통신 실패를 `RETRYABLE_VERIFICATION_FAILURE` 로 던진다. 온라인 확인은 켜져 있다(`:240`).
- `_shared/purchase-provider-error.ts:24`: 404 를 전부 확정으로 본다. Apple 은 404 중 4040002·4040004·4040006 을 "다시 시도" 오류로 정의한다.
- `verify-store-purchase/index.ts:376-384`: 회원 조회 DB 오류(`error`)도 확정 거절이다. 토스 결제가 걸린다.
- `20261127029000…sql:404-407` 과 `:447-450`: 확정 거절이 의도를 CANCELED 로 바꾸는데, CREDIT 은 CREATED·EXPIRED 만 되살린다. 작업만 다시 열리고 의도는 안 열린다.

**재현(실행해 봄)**: BEGIN → CANCELED → PROVIDER_VERIFIED(`RECOVERY_REQUIRED`) → CREDIT = `purchase_intent_invalid`. 이어서 목표 주인 탈퇴 요청 = `BLOCKED_PENDING_PAYMENT`.

**피해**: Apple 통신이 한 번 끊기면 돈은 나갔고 응원은 영구히 없다. 재시도가 성공해도 적립되지 않고 두 회원의 탈퇴까지 막힌다. 새 pgTAP 은 의도가 CANCELED 가 아닌 만료 경로만 본다.

**고침**: 검증 예외는 `status` 가 재시도인 것을 RETRYABLE 로, Apple 404 는 `apiError` 로 구분, DB 오류는 RETRYABLE. CREDIT 은 `provider_verified_at` 이 있으면 CANCELED 의도도 되살린다. BEGIN→CANCELED→검증→CREDIT 시험을 추가한다.

### 차단 2. 늦은 정상 결제가 적립도 환불도 없이 남는다 (작성자가 적은 차단보다 넓다)

| 조건 | 결과(실행해 봄) |
|---|---|
| 목표 주인 데이터 삭제 뒤 도착 | PROVIDER_VERIFIED·RECOVERY_REQUIRED 모두 거절. 작업은 CANCELED, 공급자 확인 시각은 빈 값. 흔적이 없다 |
| BEGIN 전 만료 + 주인이 탈퇴 요청 | BEGIN 거절. 작업 행 자체가 없다(m-9-4) |
| **주인이 목표를 마감(CLOSED)** | CREDIT = `goal_not_found`(`20261127020000…sql:370-373`). 주인 탈퇴도 영구 차단 |

세 번째가 가장 흔하다. 목표 마감은 일상 버튼이고 `close_my_goal` 은 진행 중 결제를 보지 않는다. 결제창이 떠 있는 동안 주인이 마감하면 바로 생긴다.

**고침**: 검증된 거래는 탈퇴·마감과 무관하게 먼저 지속 기록한다. 마감된 목표는 결제 시작 때 ACTIVE 였으면 적립하거나, 환불 대상으로 종결하고 작업을 RECOVERY_REQUIRED 에서 빼낸다. 앱은 공급자별 환불 안내를 띄운다.

### 차단 3. 웰컴 클로버를 받은 회원은 앱에서 탈퇴할 수 없다 (diff 밖, 이번에 발견)

**위치**: `account_deletion_assert_nonpayment_clear`(잔액이 0 아니면 거절) + `delete_account_data`(목표 DELETED) + `reverse_welcome_clover_on_goal_delete`(웰컴 회수).

**재현(실행해 봄)**: 목표를 막 만든 회원의 탈퇴 = `account_balance_remaining`. 웰컴 몫은 환전 가능액에서 빠지므로 스스로 0 으로 만들 수 없다. 잔액을 0 으로 두고 진행하면 데이터 삭제 때 웰컴 회수가 잔액을 음수로 만들어 `clover_balance_clover_count_check` 로 실패한다.

**피해**: 목표를 만든 회원의 탈퇴가 어느 쪽으로도 끝나지 않는다. 화면에서 목표 삭제 버튼은 찾지 못했다(마감만 있음). "잔액이 있으면 탈퇴를 막는다"는 승인된 정책이지만 환전 불가 몫은 다루지 않는다. App Store 는 앱 안 계정 삭제를 요구한다(모델 지식, 이번에 원문 미조회).

**고침**: 환전 불가 웰컴 몫을 먼저 회수한 뒤 잔액을 검사한다.

## major

- **M-1. 결제자 본인의 탈퇴가 영구히 막힌다.** `20261127029000…sql:105`·`:116`, `_shared/toss-partner.ts` 상태 목록. 결제자의 VERIFYING 에는 만료가 없다(만료 400일 뒤에도 `BLOCKED_PENDING_PAYMENT`, 실행해 봄). 토스 공식 상태 `FAILED`·`NOT_FOUND`·`MINIAPP_MISMATCH` 를 모두 "재시도"로 처리해 실패한 주문도 열린 채 남는다(코드로 추적함). 고침: 세 상태를 확정 거절로, 결제자 작업에도 공급자 재조회 후 종결하는 길을 둔다.
- **M-2. CI 빨강.** 5번 절. 계약 시험과 구현이 서로 반대다.

## minor

- m-11-1 `toss-confirm/index.ts:641`: 웹훅이 먼저 적립하면 `is_replay=true` 라 알림톡이 한 번도 안 나간다. 웹훅 쪽에는 발송 코드가 없다(코드로 추적함). main 은 항상 보냈으므로 회귀다. 앱 안 알림은 남는다. Edge 를 배포하면 앱 채널과 무관하게 웹에 나타난다.
- m-11-2 `verify-store-purchase/index.ts:216-218`: Apple 운영 설정이면 심사자의 sandbox 거래가 404 로 확정 거절된다. 심사 반려 위험(코드로 추적함).

NEXT_RELEASE: 대체결제 VERIFYING 이 24시간 뒤 목표 주인 탈퇴를 안 막음(D-064 로 꺼져 있어 지금은 무해, 켜기 전 필수), m-10-3, m-2, m-7.

## 3. 데이터 삭제 뒤 늦은 거래: 공급자별 판정

| 공급자 | 출시 차단인가 | 이유 |
|---|---|---|
| Google | 아니오 | 적립 실패면 consume 을 안 하고 앱도 확인 처리를 안 한다. 3일 안에 Google 이 자동 환불한다. 안내 문구만 필요 |
| Apple | **예** | 끝내지 않은 거래는 자동 취소되지 않는다. 사용자가 직접 환불을 신청해야 하는데 앱이 알려 주지 않고 서버에 기록도 없다 |
| 토스 | **예** | 공식 문서에 자동 환불이 없다. 30초 안에 지급되지 않으면 환불 신청 안내가 뜰 수 있고, 콘솔 승인은 Google 결제 건만 설명한다 |

최소 해제 조건: 검증된 거래의 지속 기록 + 환불 신청 안내 + 운영 알림. 차단 2의 목표 마감 조건도 같은 처리로 덮는다.

## 4. 앱 채널을 끄고 main 과 합쳐 웹만 배포

**조건부 가능.** 새 웹 코드는 앱 채널용 DB 가 없어도 깨지지 않고(체크아웃은 410, 환전은 0 처리) 배포 필수값도 16/16 이다. 조건은 넷이다.

1. 충돌 5파일(`RELEASE.md`, `docs/구현현황.md`, `web/qa/contracts/deploy-env.contract.json`, `GoogleAnalytics.tsx`, `lib/analytics/index.ts`)을 푼다. 분석 두 파일은 main 쪽을 택한다. 브랜치 쪽을 택하면 측정을 끈 사람에게도 GA 태그가 실려 D-065 와 어긋난다.
2. 자동 병합되는 `GoogleConsentDefaults` 는 뺀다. Consent Mode 는 회장 대기 항목이다.
3. 마이그레이션·Edge Functions 는 함께 배포하지 않는다.
4. CI 를 green 으로 만든다(5번 절). 환전 화면의 "기프티콘으로 받기 · 준비 중" 카드는 채널과 무관하게 회원에게 보이니 공개 여부를 확인한다.

## 5. `confirm_cheer_payment` 권한: 무엇이 돈에 더 안전한가

**이번 릴리스는 호환 권한을 두고, 전환을 관찰한 뒤 별도 마이그레이션으로 회수하는 쪽이 안전하다.**

- 먼저 회수하면 운영 main 의 toss-confirm(`:234`·`:389`)과 웹훅(`:333`)이 승인 뒤 적립에 실패한다. Edge 롤백도 막힌다. 그때 남는 것은 자동 취소뿐이고 2026-11-25 에 실패한 적이 있다.
- 권한을 두는 위험은 좁다. 호출자는 service_role 뿐이고, 이 브랜치의 직접 호출은 0곳이며, 지금 운영과 같은 상태다. DONE 이면 멱등이다. 단점은 탈퇴 검사를 우회하는 길이 한 릴리스 남는 것이다.
- 시험 2건(`alimtalk_fallback` 1번, `unified_purchase_credit` 7번)은 삭제하지 말고 "anon·authenticated 는 불가, service_role 은 한시 허용"으로 고친다. 회수 마이그레이션과 원래 시험은 다음 릴리스에 함께 넣는다.
- `20261127028000…sql:591` 의 REVOKE 도 뺀다. 028000 만 적용되고 029000 이 실패하면 회수 상태로 멈춘다.

## 6축 판정

| 축 | 판정 |
|---|---|
| 1. 승인 계약 이탈 | 지적 3건(차단 1·2·3) |
| 2. 회귀 위험 | 지적 2건(m-11-1, 4번 절 분석 병합) |
| 3. 디자인 토큰 | 해당 없음. 이번 diff 에 화면 파일 0 |
| 4. 무기록 삭제 | 문제없음 |
| 5. DB 안전 | 지적 2건(차단 3, M-1). 파괴적 DDL 0 |
| 6. 구조 | 새 MAJOR 없음. m-7 이월 |

## 미검증

- 실제 Apple·Google·토스 응답과 실결제. 외부 콘솔은 열지 않았다.
- CI 48519430124 는 위임문의 전달이며 직접 열지 않았다.
- 웹훅 보안 시험은 vitest 용이라 Deno 로 실행되지 않았다. verify-store-purchase 10건·provider-error 7건은 통과했다.
- 두 세션 동시 실행. 재현은 한 트랜잭션 안의 순차 호출이며 전부 ROLLBACK 했다. 차단 2의 삭제 완료 재현은 차단 3을 피하려고 웰컴 회수 트리거를 트랜잭션 안에서만 껐다.

## 셀프심문과 반대 관점

- "PASS 라면 먼저 볼 문제는?" 아이폰에서 응원을 샀는데 주인이 그 사이 목표를 마감해 돈만 나간다(차단 2).
- 반박 "차단 3은 diff 밖이다." 맞다. 탈퇴가 안 되는 앱은 개인정보 피해이고 두 갈래 모두 실행으로 확인해 올렸다.
- 매칭 스킬 확인: 아래 SKILLS 줄.

---

SKILLS_USED: 없음
SKILLS_SKIPPED: `review`·`code-review` (현재 폴더 diff 와 수정 단계를 전제해 "다른 작업 폴더·수정 금지" 조건과 맞지 않음)
KNOWLEDGE_QUERY: 10회차 리뷰, PRD·와이어의 잔액·탈퇴 정책, Apple 서버 라이브러리 원문, Apple 개발자 포럼, 앱인토스 인앱결제 문서
HITS_USED: PRD v0.4.0 Q7·coverage.md(차단 3 정책 근거), Apple 라이브러리 오류 정의(차단 1), 앱인토스 주문 상태·환불(M-1, 3번)
HITS_REJECTED: 앱인토스 구독 문서(소모품 결제가 아님)
CONFLICTS: 앱인토스 공식 상태 목록과 `toss-partner.ts` 상태 목록이 다르다
SOURCES/MODEL: claude-opus-5-5 · 위 파일:줄 · 로컬 DB 재현(ROLLBACK) · https://github.com/apple/app-store-server-library-node · https://developer.apple.com/forums/thread/767568 (검색 요약) · https://developers-apps-in-toss.toss.im/documentation/common/monetization/iap/in-app-purchase · https://developer.android.com/google/play/billing/integrate (10회차 확인)
PRESENTATION_CHECK: 태그 잔재 없음 / 표 구조 확인

REVIEW_VERDICT: BLOCK

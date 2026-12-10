# 앱 채널 독립 코드리뷰 10회차 (Claude, 80a0e75)

**판정: BLOCK. 차단 2건, major 2건, minor 8건.**

> STAMP: 2026-12-10 17:5x KST · model=claude-opus-5-5 · agent=code-reviewer · skills=없음(끝의 SKILLS 참고) · 대상=`git diff a7de8d0..80a0e75`(18파일, 커밋 4개) · 고민=9회차 차단 N-1("일시 오류를 확정 거절로 닫음")과 같은 결함이 스토어 결제 쪽에도 있는가.
> 기반 포맷: `docs/qa/review-app-channels-on-245-v0.9.0-claude-opus-20261205.md`

## 결론

- **이번 커밋 4개의 웹 토스 수정은 맞다.** 9회차 차단 N-1 은 닫혔고, 웹 결제에서 새 차단 결함은 찾지 못했다.
- **막는 것은 스토어 결제다.** 이번 diff 밖의 기존 코드에 같은 종류의 결함 2건이 남아 있다. 하나는 Google Play 결제가 일시 오류 한 번으로 영구 미적립되는 것, 하나는 스토어 검증 미종결로 목표 주인의 탈퇴가 영구히 막히는 것이다. Android 1차는 Play 결제만 쓰므로(D-064) 출시 주 경로다.
- **도달 조건**: 차단 2건은 `app_channel_release_gate` 가 켜져야 일어난다. 기본값은 꺼짐이다(`20261127020000…sql:10`). 채널을 끈 채 웹과 합치는 것만이라면 차단 2건에는 닿지 않는다. 그 경우에도 M-2(배포 순서)는 그대로 걸린다.
- 회차: 10회차라 범위 축소 규칙을 적용했다. 차단 2건은 새로 찾았지만 결제 유실과 탈퇴(개인정보) 피해라 올렸다. 위임문이 "같은 결함의 다른 자리(스토어 결제 경로)"와 "탈퇴가 영구히 막히는 경로"를 지정했다.
- 작성 모델 GPT Codex, 리뷰 모델 Claude. 서로 다르다.

## 지적 목록

| # | 심각도 | 위치 | 요지 | 확인 방법 |
|---|---|---|---|---|
| S-1 | 차단 | `supabase/functions/verify-store-purchase/index.ts:223`, `:114-115` · `_shared/purchase-credit-state.ts:13-15` | Google 일시 오류·결제 대기를 확정 거절로 닫아 결제가 영구 미적립 | SQL 실행해 봄 + 코드로 추적함 |
| S-2 | 차단 | `_shared/purchase-credit-state.ts:16` · `20261127029000…sql:56-65`·`:78-83` | 스토어 검증 작업이 종결되지 않아 목표 주인 탈퇴가 영구히 막힘 | SQL 실행해 봄 + 코드로 추적함 |
| M-1 | major | `web/qa/contracts/deploy-env.contract.json`(`APPLE_REVO*`, `TOSS_PARTNER_MTLS_*` 등) · `web/scripts/qa/check-deploy-env.mjs:78`·`:88-96` | 앱 필수값이 어떤 경우에도 배포를 막지 않음. Apple·토스 로그인 키를 결제 관문에 묶은 조건도 틀림 | 실행해 봄 + 코드로 추적함 |
| M-2 | major | `20261127028000…sql:591-593` · `RELEASE.md`(항목 없음) | 배포 순서가 안 적혀 있다. 마이그레이션이 먼저 들어가면 운영 중인 웹 결제가 승인 뒤 적립 실패 | 코드로 추적함 |

minor 8건은 아래 "minor" 절에 있다.

---

## 차단 상세

### S-1. Google Play 결제가 일시 오류 한 번으로 영구 미적립

N-1 과 같은 결함이다. 공급자가 "모르겠다"고 한 것을 "거절"로 닫는다.

**원인**

- `verify-store-purchase/index.ts:223` 은 Google 응답이 200 이 아니면 401·429·503 까지 전부 `invalid_receipt` 로 던진다.
- `:114-115` 는 결제 대기(PENDING) 상태도 `transaction_binding_mismatch` 로 던진다. 앱(`apps/mobile/src/lib/native-iap.ts:55-58`)은 구매 상태를 안 보고 서버로 보낸다.
- `purchase-credit-state.ts:13-15` 는 메시지에 `receipt` 나 `mismatch` 가 있으면 `CANCELED` 로 정한다. 작업과 구매 의도(`20261127029000…sql:341-344`)가 함께 취소된다.

**재현(입력과 상태 → 결과)**

| 단계 | 일어나는 일 | 실제 실행 결과 |
|---|---|---|
| 1 | Play 결제 성공. 서버가 Google 조회에서 503 을 받음 | 작업 `CANCELED`, intent `CANCELED` |
| 2 | 앱 재실행으로 재검증. Google 은 이번에 PURCHASED. CREDIT 호출 | `payment_confirmation_state_invalid`, 작업이 `RECOVERY_REQUIRED` 로 바뀜 |
| 3 | 다시 재검증 | `purchase_intent_invalid`. 이후 몇 번을 해도 같음 |
| 4 | 목표 주인이 탈퇴 요청 | `BLOCKED_PENDING_PAYMENT`. 풀 길 없음 |

- 실행: 로컬 DB 에서 트랜잭션 하나로 돌리고 ROLLBACK 했다(잔존 행 0 확인). 1단계의 Google 503 자체는 흉내 내지 않고, 같은 문자열을 `creditFailureAction` 에 넣어 `CANCELED` 가 나오는 것을 실행해 봤다.
- 되살리기(`20261127029000…sql:384-387`)는 `CREATED`·`EXPIRED` 만 받아 `CANCELED` 는 빠진다.
- 기존 시험 `purchase-credit-state.test.ts` 는 `invalid_receipt → CANCELED` 를 정답으로 고정하고 있다.

**피해**: 응원이 생기지 않는다. 서버가 consume 을 못 하므로 Google 이 3일 뒤 자동 환불한다(Google 결제 문서). 환불이 있어 돈이 영구히 사라지지는 않지만, PRD AC-APP-01-4 "유실 0"을 어긴다.

**고치는 방향**

- Google 응답은 상태로 나눈다. 404·410 과 확인된 400 만 확정 거절, 401·403·429·5xx 는 `provider_unavailable`.
- PENDING 은 작업을 `VERIFYING` 으로 두는 별도 오류로 던진다.
- 판정은 오류 문자열 부분 일치가 아니라 오류 종류로 한다.
- 시험: ①503 → 재시도 PURCHASED → 적립 1건. ②PENDING → PURCHASED → 적립 1건.

### S-2. 스토어 검증이 종결되지 않으면 목표 주인이 영구히 탈퇴하지 못함

8회차 M-3(웹 토스)에서 차단으로 잡은 결함의 스토어판이다. 웹만 고쳐졌다.

**원인**

- 공급자 검증이 실패했는데 메시지에 `receipt`·`mismatch` 가 없으면 `creditFailureAction` 이 `null` 을 돌려주고(`purchase-credit-state.ts:16`) 작업은 `VERIFYING` 으로 남는다. `toss_partner_rejected`, `provider_not_configured` 가 여기에 해당함을 실행해 확인했다.
- 탈퇴 정리 함수는 `channel = 'WEB_TOSS'` 만 닫는다(`20261127029000…sql:61`). 스토어 작업은 만료 규칙이 없고, 작업이 열려 있으면 intent 만료도 건너뛴다(`:25-29`).
- 탈퇴 판정은 결제자와 **목표 주인** 양쪽을 막는다(`:81-83`).

**재현**: 회원 B 가 회원 A 의 목표에 구매 intent 를 만든다. 결제하지 않고, 없는 거래번호로 `verify-store-purchase` 를 한 번 부른다. 또는 실제 결제 중 공급자 오류가 나고 앱을 지운다. 그 뒤 A 의 탈퇴는 계속 거절된다.

- 실행: APPLE 작업을 `VERIFYING` 으로 열고 작업·intent 시각을 90일 전으로 바꾼 뒤 A 의 탈퇴를 요청했다. 결과 `BLOCKED_PENDING_PAYMENT`.
- A 가 스스로 풀 방법이 없다. B 는 돈을 한 푼도 안 쓴다. m-9-3 보다 나쁘다. 그쪽은 30분이 상한이었다.
- 미검증: Apple 라이브러리가 없는 거래번호에 내는 실제 오류 문구. TOSS_IAP 는 저장소 코드(`_shared/toss-partner.ts:41-42`)만으로 성립한다.

**고치는 방향**: 공급자가 결제를 확인한 흔적이 없는 스토어 `VERIFYING` 작업은 기한(예: intent 만료 + 24시간) 뒤 목표 주인의 탈퇴를 막지 않게 한다. 뒤늦게 온 거래는 환불 안내로 종결하는 분기(m-9-4)와 함께 고쳐야 한다. `RECOVERY_REQUIRED` 는 운영자가 닫는 절차가 필요하다.

## major 상세

### M-1. 앱 환경값이 빠져도 배포 관문이 통과한다

m-9-2 수정이 만든 문제다.

- 앱 채널 비밀값과 보관함 값이 모두 `optional` 이 됐다. `requiredWhen` 은 목록으로 출력만 한다. 관문을 실제로 켠 상태여도 `qa:predeploy-production` 은 막지 않는다. 실행해 보니 `supabase-production` 필수 27개에 앱 채널 값이 하나도 없었다.
- 조건이 틀린 값이 있다.
  - `APPLE_REVOCATION_TOKEN_ENCRYPTION_KEY` 는 결제가 아니라 **Apple 로그인**에 쓰인다. 값이 없으면 등록 함수가 503 을 내고(`register-apple-revocation-token/index.ts:60-61`), 앱이 로그아웃시킨다(`apps/mobile/src/lib/auth.ts:46-53`). 즉 Apple 로그인이 안 된다.
  - `APPLE_REVOKE_CLIENT_ID`·`SECRET` 이 없으면 Apple 회원의 탈퇴가 계속 503 이다(`account-delete/index.ts:125-132`).
  - `TOSS_PARTNER_MTLS_*` 는 토스 로그인(`auth-toss`)에도 쓰인다.
  - 이 값들은 `APPLE`·`TOSS_IAP` 결제 관문이 꺼져 있어도, 심사용으로 sandbox 만 켜도 필요하다.
- 고치는 방향: 로그인·탈퇴 값은 "앱 배포" 조건으로 옮긴다. 관문을 켜는 절차에 `--target app-apple` 처럼 채널별 대상을 두어 그때는 빠지면 실패하게 한다.

### M-2. 배포 순서를 틀리면 운영 웹 결제가 깨진다

- 운영 main(46a131d)의 `toss-confirm` 은 `confirm_cheer_payment` 를 직접 부른다(`:234`, `:389`). 이 브랜치의 마이그레이션은 그 실행 권한을 회수한다.
- 마이그레이션이 먼저 들어가고 함수 배포가 늦으면, 그 사이 결제는 토스 승인 뒤 적립이 거절되고 자동 취소로 간다. 자동 취소는 2026-11-25 에 IP 제한으로 실패해 돈만 빠진 적이 있다(`실수.md` 11-25). 취소가 또 실패하면 핵심 가치를 정면으로 어긴다.
- `RELEASE.md` 와 `wiki/ops/인프라.md` 에 이 브랜치의 배포 순서가 없다.
- 고치는 방향: `PAYMENTS_ENABLED=false` → 마이그레이션 → 함수 배포 → `true` 순서를 릴리스 기록에 적고 그대로 한다. 코드 변경은 필요 없다. 현재 자동 취소가 되는지는 미검증이다.

---

## 9회차 지적 대조표

| 9회차 | 판정 | 근거 |
|---|---|---|
| N-1 토스 4xx 를 확정 거절로 닫음 | **닫힘** | `toss-confirm/index.ts:348-383` 이 4xx 면 결제를 다시 조회한다. DONE 이면 적립, ABORTED·CANCELED·EXPIRED·조회 404 만 종결, 나머지는 `VERIFYING` 유지. `ALREADY_PROCESSED_PAYMENT`·`PROVIDER_ERROR`·401·429·조회 실패 경로를 추적했다. 5xx 와 통신 유실은 조회 없이 `VERIFYING` 으로 남아 웹훅과 새로고침이 이어받는다. `toss-confirm` 시험 19건 통과(실행해 봄). 웹훅이 취소된 작업을 만날 때의 안전망은 없다(m-10-1) |
| m-9-1 Edge 11개 오류 수집 | **닫힘** | 11개 전부 `serveWithGlitchTip` 으로 감쌌다. 함수 두 번째 인자가 새는 곳 없음. `Deno.serve` 직접 호출 잔존 0 |
| m-9-2 앱 비밀값이 웹 배포를 막음 | **닫힘, 새 문제 M-1** | 웹 배포는 안 막힌다. 대신 아무 때도 안 막는다 |
| m-9-3 READY 주문으로 탈퇴 지속 차단(웹) | **닫힘** | READY 조건 삭제(`20261127029000…sql:78-103`). 승인 호출 전에 BEGIN 이 같은 회원 잠금 안에서 작업을 만들므로, 승인 중인 결제는 여전히 탈퇴를 막는다. 탈퇴가 먼저면 BEGIN 이 승인 전에 거절해 돈이 안 나간다. 스토어판은 S-2 |
| m-9-4 만료 intent + 탈퇴 + 늦은 Apple 검증 | **안 닫힘** | 해당 코드 변경 없음. S-2 와 함께 고칠 것 |
| m-2 이름 패턴 권한 회수 | 안 닫힘 | `20261127029000…sql:471` 그대로 |
| m-7 파일 크기 | 안 닫힘 | `toss-confirm/index.ts` 651 → 689줄 |

## 돈과 탈퇴 경로 점검

| 경로 | 결과 | 확인 |
|---|---|---|
| 이중 적립(웹, 동시 요청) | 막힘. 작업 행 잠금과 CREDITED 불변 | 코드로 추적함 |
| 다른 주문의 결제키로 적립 | 막힘. 조회 결과의 `orderId` 대조(`:356`)와 금액 대조(`:412`) | 코드로 추적함 |
| 결제 조회 자체 실패 | `VERIFYING` 유지, 적립·취소 안 함. 안전 | 코드로 추적함 + 시험 |
| 조회로 얻은 DONE 의 금액·결제수단 불일치 | 정상 승인과 같은 취소 분기를 탄다 | 코드로 추적함 |
| 웹훅 DONE | `VERIFYING` 이면 적립 | 코드로 추적함 |
| 승인 결과 불명 + 웹훅 30분 넘게 유실 | 결제 행이 EXPIRED 가 되어 적립도 환불도 자동으로 안 됨. main 도 같다(회귀 아님) | 코드로 추적함 |
| Android 대체결제의 승인 불명 | `RECONCILIATION_REQUIRED` 로 남고 종결하는 주체가 없음. D-064 로 꺼져 있음 | 코드로 추적함 |
| main 의 토스 동작 회귀 | 코드 회귀 없음. 배포 순서만 M-2 | 코드로 추적함 |

## 마이그레이션 20261127029000 수정

- **운영: 미적용으로 보인다(근거 확인).** `origin/main`(46a131d)의 마지막 마이그레이션은 `20261127010000` 이다. `RELEASE.md` 2.4.4~2.4.6 과 `wiki/ops/인프라.md` 에도 `20261127020000` 이후 적용 기록이 없다. 운영 DB 를 직접 보지는 않았다.
- **staging: 미검증.** 적용했다는 기록도, 안 했다는 기록도 없다. 적용됐다면 이번 수정은 자동으로 반영되지 않는다.
- **로컬 DB: 이미 옛 판이 적용돼 있다(실행해 봄).** 이력에 `20261127029000` 이 있고 함수 본문에 지운 READY 조건이 남아 있다. 로컬 시험은 초기화 후에 돌려야 한다.

## minor

| # | 위치 | 요지 |
|---|---|---|
| m-10-1 | `toss-confirm/index.ts:335-342`, `toss-webhook-handler.ts:338-376` | BEGIN 이 `CANCELED` 를 돌려줘도 승인을 부른다. 같은 주문을 다른 결제키로 다시 결제하면 승인 뒤 자동 취소된다. 현재 화면에서는 새 주문이 만들어져 닿는 길을 찾지 못했다. `CANCELED` 면 승인 전에 409 로 끝내고, 웹훅은 취소까지 하게 하는 편이 안전하다 |
| m-10-2 | `toss-confirm/index.ts:636-666` | 동시 새로고침이면 두 요청이 모두 200 으로 끝나 응원 도착 알림톡과 인앱 알림이 두 번 간다. main 은 한 쪽이 502 라 한 번이었다. `is_replay` 면 발송을 건너뛰면 된다 |
| m-10-3 | `20261127028000…sql:255`, `20261127029000…sql:280-282` | 결제창에 있던 결제자가 다른 탭에서 탈퇴하면 귀속 행이 지워져 BEGIN 이 탈퇴를 못 알아본다. 탈퇴한 사람의 결제가 승인되고 적립된다. 돈 유실은 없다 |
| m-10-4 | `toss-confirm/index.ts:366-367` | 조회 404 면 오류 코드(`NOT_FOUND_PAYMENT`)를 안 보고 종결한다. 담아 둔 `code` 로 좁히는 편이 낫다 |
| m-10-5 | `_shared/glitchtip.ts:3` | 릴리스 이름이 2.4.5 로 박혀 있다. 재이관 때 갱신 |
| m-9-4 | 위 표 | 이월 |
| m-2 | 위 표 | 이월 |
| m-7 | 위 표 | 이월 |

NEXT_RELEASE: 승인 불명 주문을 주기적으로 조회해 적립하거나 환불하는 작업(웹·Android 대체결제 공통), 탈퇴를 요청했다 막힌 회원의 `BLOCKED_PENDING_PAYMENT` 를 되돌리는 길.

## 6축 판정

| 축 | 판정 |
|---|---|
| 1. 승인 계약 이탈 | 지적 1건(S-1, AC-APP-01-4). 화면 변경 없음 |
| 2. 회귀 위험 | 지적 3건(M-1, M-2, m-10-2) |
| 3. 디자인 토큰 | 해당 없음. 화면 파일 변경 0 |
| 4. 무기록 삭제 | 문제없음. READY 차단 삭제는 커밋 80a0e75 제목에 적혀 있음 |
| 5. DB 안전 | 지적 2건(S-2, M-2). 이번 변경에 파괴적 DDL 없음 |
| 6. 구조 | 지적 1건(m-7). 800줄 넘는 파일 키움 0, 계층 역방향 0 |

## 미검증

- 실제 토스·Google·Apple 응답. 외부 콘솔과 실결제는 하지 않았다.
- CI 48507538373 은 위임문의 전달이며 직접 열어 보지 않았다.
- `_shared` 폴더 전체 Deno 시험은 vitest 용 파일이 섞여 타입 검사에서 멈췄다. 이번 변경의 실패가 아니다.

## 셀프심문과 반대 관점

- "PASS 라면 회장이 먼저 볼 문제는?" 안드로이드에서 1,000원대 응원을 샀는데 "영수증을 확인하지 못했어요"가 뜨고, 다시 열어도 응원이 안 생긴다(S-1).
- 반박 "S-1·S-2 는 이번 diff 밖이다." 맞다. 그러나 N-1 과 같은 결함이고 이 브랜치가 출시하려는 기능이다. 채널을 끈 채 웹만 합치는 선택지를 결론에 적어 두었다.
- 반박 "S-1 은 Google 이 환불해 준다." 맞다. 그래서 "돈 영구 유실"로 적지 않았다. 탈퇴 차단은 환불돼도 안 풀린다.
- 매칭 스킬 확인: 아래 SKILLS 줄.

---

SKILLS_USED: 없음
SKILLS_SKIPPED: `review`·`code-review` (현재 폴더 diff 와 수정 단계, 하위 에이전트를 전제해 "다른 작업 폴더·수정 금지·에이전트 금지" 조건과 맞지 않음)
KNOWLEDGE_QUERY: D-018·D-047·D-063·D-064, 실수.md 2026-11-25, 9회차 리뷰 전문, 8회차 M-3, PRD v0.2.0 AC-APP-01·09, 토스 오류 코드 표, Google Play 결제 문서
HITS_USED: 실수.md 11-25(M-2 자동 취소 실패 이력), D-064(S-1 이 주 경로인 근거), 8회차 M-3(S-2 심각도 기준), 토스 오류 코드(N-1 판정), Google 3일 자동 환불(S-1 피해 범위)
HITS_REJECTED: D-047 환전 허용(이번 diff 가 환전 판정을 바꾸지 않음. `MOBILE_CASHOUT_ENABLED` 는 미설정이면 거부임을 확인), D-018 웹 먼저(범위 판정에 영향 없음)
CONFLICTS: 없음
SOURCES/MODEL: claude-opus-5-5 · 위 파일:줄 · 로컬 DB 재현(ROLLBACK) · https://docs.tosspayments.com/reference/error-codes · https://developer.android.com/google/play/billing/integrate
PRESENTATION_CHECK: 태그 잔재 없음 / 표 구조 확인

REVIEW_VERDICT: BLOCK

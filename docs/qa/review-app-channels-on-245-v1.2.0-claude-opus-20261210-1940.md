# 앱 채널 독립 코드리뷰 12회차 (Claude, de4d343)

**판정: BLOCK. 차단 3건, major 2건, minor 5건.**

> STAMP: 2026-12-10 19:4x KST · model=claude-opus-5-5 · agent=code-reviewer · skills=없음 · 대상=`git diff 1422d3d..de4d343`(23파일, 커밋 3개) · 고민=새 환불 종결이 "돈이 나갔는데 응원도 환불도 없다"를 없앴는가, 아니면 다른 사람에게 옮겼는가.
> 기반 포맷: `docs/qa/review-app-channels-on-245-v1.1.0-claude-opus-20261210-1900.md`
> 작성 모델 GPT Codex, 리뷰 모델 Claude. 서로 다르다.

## 결론

- 11회차 차단 3건과 major 2건은 지적한 조건에서 닫혔다.
- 그 수정이 새 차단 3건을 만들었다. 환불된 결제가 목표 주인의 클로버를 깎고, 앱은 환불 건을 "응원이 도착했어요"로 보여 주며, 정상 회원의 결제까지 환불로 보낸다.
- 셋 다 앱 채널을 켜야 생긴다. 웹 배포 판정은 4번 절에 있다.

## 11회차 지적 대조

| # | 판정 | 근거 |
|---|---|---|
| 차단 1 일시 오류 종결 | 닫힘 | HTTP 오류는 전부 재시도. BEGIN → CANCELED → 검증 = `CREDITED`, 원장 1건(실행해 봄) |
| 차단 2 늦은 결제 | 조건은 닫힘 | 목표 마감·데이터 삭제 뒤 모두 환불 대기 1건을 남긴다(실행해 봄). 그 뒤 처리는 새 차단 1·2 |
| 차단 3 웰컴 탈퇴 | 닫힘 | 웰컴 3개 회수 → `DATA_DELETED` 까지 진행(실행해 봄) |
| M-1 결제자 탈퇴 | 닫힘 | 만료+24시간이면 결제자도 종결, 토스 실패 상태 확정 거절(코드로 추적함) |
| M-2 CI 빨강 | 닫힘(코드) | 시험 2건 수정, `20261127028000…sql:591` 허용으로 변경. CI 결과는 미검증 |
| m-11-1 알림 누락 | 닫힘 | 웹훅이 첫 적립이면 알림을 보낸다(코드로 추적함) |
| m-11-2 Apple 심사 | 일부만 닫힘 | sandbox 재조회는 된다. 운영만 켠 상태면 `CHANNEL_DISABLED` 환불 대기가 된다 |

## 차단

### 차단 1. 적립된 적 없는 결제의 환불이 목표 주인 클로버를 깎는다

**위치**: `reverse_store_purchase`(상태 검사 없음) + `20261127030000…sql` 의 `REFUND_PENDING` 신설. 호출자는 `_shared/store-refund.ts:280`.

**재현(실행해 봄)**: 목표 마감 → 결제 검증 = `REFUND_PENDING`, 주인 잔액 3 → 환불 알림 처리 → `REFUNDED`, **주인 잔액 2**. 환불 건은 `PENDING` 그대로다. 삭제된 회원이면 부족분 1 의 회수 건이 열린다.

**피해**: Google 은 환불 API 를 서버가 스스로 부르므로 환불 알림까지 이어진다. 주인이 다른 사람에게 받은 클로버(환전 가능한 돈)를 잃는다. 잔액이 없으면 회수 건이 열려 탈퇴가 막힌다.

**고침**: 구매에 환불 건이 있고 `cheer_id` 가 비어 있으면 원장을 건드리지 않고 구매·작업·환불 건만 완료로 바꾼다.

### 차단 2. 앱이 환불 대기를 성공으로 보여 준다

**위치**: `apps/mobile/src/lib/purchases.ts:106-109`, `apps/mobile/src/lib/native-iap.ts`(검증 뒤 무조건 finishTransaction·대기열 삭제), `apps/mobile/app/goals/[id]/support.tsx:29`. 이번 diff 의 앱 변경은 0 이다.

**재현(코드로 추적함)**: 서버는 202 와 `status: "REFUND_PENDING"` 을 준다. 앱은 `purchase_id` 만 확인하고 "응원이 도착했어요. 🍀 undefined개는 Invalid Date부터"를 띄운다. Apple 거래는 끝낸 것으로 처리한다.

**피해**: Apple 은 사용자가 직접 환불을 신청해야 하는데 성공으로 안다. 돈은 나갔고 응원도 환불도 없다. 11회차의 해제 조건 "환불 신청 안내"가 빠졌다.

**고침**: 앱이 `REFUND_PENDING`·`REFUNDED` 를 구분해 공급자별 환불 안내를 띄운다.

### 차단 3. 정상 회원의 결제가 환불로 간다

**위치**: `20261127030000_verified_store_purchase_resolution.sql` 의 `v_eligible`.

1. `v_goal.due_date >= current_date`: 구매 시작(`create_store_purchase_intent`)은 ACTIVE 만 보고 기한을 보지 않는다. 기한이 지나도 자동 마감하는 곳을 찾지 못했다. **기한 지난 ACTIVE 목표의 앱 결제는 전부 환불로 간다**(실행해 봄: `REFUND_PENDING/GOOGLE_API`). 기존 적립 함수 `credit_store_purchase` 에는 없던 조건이다.
2. 탈퇴 작업 행이 있기만 하면 탈락한다. 탈퇴를 눌렀다가 결제 대기로 막힌 주인의 행은 취소할 길이 없어 남는다. 그를 막은 바로 그 결제도 환불로 간다(실행해 봄). 이후 그 회원이 받는 앱 결제는 계속 환불된다.

**피해**: 돈을 먼저 받고 돌려준다. Apple·토스는 사용자가 직접 신청해야 한다.

**고침**: 기한 조건을 빼거나 구매 시작에도 같은 조건을 둔다. 탈퇴 조건은 되돌릴 수 없는 단계(EXTERNAL_REVOKED 이후)로 좁히고, 구매 시작에서 먼저 막는다.

## major

- **M-1. 환불 대기가 복구 대기로 덮이면 두 회원의 탈퇴가 다시 영구히 막힌다.** `20261127029000…sql` 의 RECOVERY_REQUIRED 처리는 CREDITED 만 보호한다. `verify-store-purchase/index.ts:666-684` 는 환불 기록 뒤 통신이 끊겨도 이 동작을 부른다. 다시 검증해도 작업 상태는 안 고쳐진다(실행해 봄: `BLOCKED_PENDING_PAYMENT`). 고침: REFUND_PENDING·REFUNDED 도 불변으로 보호하고, 재검증 때 작업 상태를 맞춘다.
- **M-2. 환불 대기를 처리하는 주체가 없다.** `RETRY_REQUIRED` 를 집는 작업이 없고 앱은 202 를 받으면 대기열에서 지운다. 대사 작업(`store-purchase-reconcile/index.ts` 상태 목록)은 REFUND_PENDING 을 보지 않는다. Apple·토스 수동 건은 운영 알림도 없다. Google 은 consume 을 안 해 자동 환불로 덮이지만 Apple·토스는 그대로 묻힌다(코드로 추적함).

## minor

- m-12-1 잠금 순서: `resolve_verified_store_purchase` 는 행 → 회원 잠금, `credit_purchase` 는 회원(정렬) → 행 순서다. 교착 시 한쪽이 실패하고 재시도로 풀린다.
- m-12-2 탈퇴가 잔액으로 거절돼도 웰컴 클로버는 이미 회수된다(`account-delete/index.ts`, 의도된 별도 트랜잭션). 되돌리지 못하므로 확인 문구가 필요하다.
- m-12-3 토스 주문 조회에서 구매자 일치 확인을 뺐다. 공식 문서에 그 헤더와 필드가 없어 수정 자체는 맞다. 다만 주문번호를 아는 다른 회원을 걸러 낼 수 없다.
- m-12-4 토스 `statusDeterminedAt` 은 시간대 없는 KST 라 서버가 UTC 로 읽으면 9시간 밀린다.
- m-12-5 m-11-2 잔여.

NEXT_RELEASE: 최소 환전액 미달 잔액의 탈퇴(기존 법률 보류 항목), 같은 의도의 두 번째 거래, 11회차 이월 항목.

## 2. 새 함수 판정

| 질문 | 판정 |
|---|---|
| 적립 1건 또는 환불 기록 1건으로 끝나나 | 순차 실행에서는 예. 적립·재호출·마감·삭제 후 모두 확인(실행해 봄). 실패하면 트랜잭션이 통째로 되돌아가 재시도한다 |
| 적립된 거래를 환불하나 | 아니오. 작업이 CREDITED 면 검증 전에 끝나고, 구매 행도 CREDITED 면 적립으로 돌려준다 |
| 동시 요청 | 의도 행 잠금과 고유 제약 3개로 중복은 막힌다(코드로 추적함). 교착 가능성은 m-12-1. 두 세션 시험은 미검증 |
| anon·authenticated 호출 | 불가. 함수 2개와 표 1개 모두 permission denied(실행해 봄) |

## 3. Google `orders.refund` 자동 호출

- **언제 불리나**: Google 이 구매를 증명했고, 적립 조건을 못 채웠고, 구매가 `REFUND_PENDING/GOOGLE_API` 일 때(`verify-store-purchase/index.ts:612-620`). 조건은 목표 마감·기한 경과·탈퇴 작업·채널 꺼짐이다. 같은 검증을 다시 보낼 때마다 또 부른다.
- **정상 회원 결제가 환불되나**: **그렇다(차단 3).** 이미 적립된 결제와 남의 결제는 환불되지 않는다.
- **채널이 꺼진 상태에서 불리나**: 한 번도 켜지 않았으면 구매 의도를 만들 수 없어 불리지 않는다. **켰다가 끄면 불린다.** 진행 중이던 결제가 `CHANNEL_DISABLED` 로 환불된다. 응원이 없으므로 환불 자체는 맞지만 롤백 때 돈이 자동으로 움직인다.
- **승인과 어긋남**: 같은 운영 문서가 "즉시 호출한다"와 "실환불은 운영 승인 뒤에만"을 함께 적었다. 자동 환불은 돈 결정이라 회장 승인 여부를 확인해야 한다.

## 4. 앱 채널을 끄고 main 과 합쳐 웹만 배포

**조건부 가능(11회차와 같음).** 이번 diff 의 웹 변경은 0 이고 main 도 46a131d 그대로다. 충돌 5파일에서 분석 두 파일은 main 쪽을 택하고, `GoogleConsentDefaults` 를 빼고, 마이그레이션·Edge 는 배포하지 않고, CI 를 통과시킨다. 환전 화면의 "기프티콘 준비 중" 카드 공개 여부도 확인한다.

## 6축 판정

| 축 | 판정 |
|---|---|
| 1. 승인 계약 이탈 | 지적 2건(차단 2·3) |
| 2. 회귀 위험 | 지적 2건(차단 1, M-1) |
| 3. 디자인 토큰 | 해당 없음. 화면 파일 변경 0 |
| 4. 무기록 삭제 | 문제없음 |
| 5. DB 안전 | 지적 2건(차단 1, m-12-1). 새 제약은 로컬 DB 에 적용됨. 파괴적 DDL 0 |
| 6. 구조 | 새 MAJOR 없음. `verify-store-purchase/index.ts` 721줄, 800줄 미만 |

## 미검증

- 실제 Google·Apple·토스 응답과 환불 알림. 외부 콘솔은 열지 않았다.
- CI 결과와 두 세션 동시 실행.
- Deno 시험은 verify-store-purchase·provider-error 22건만 돌렸고 통과했다. 재현은 029000·030000 을 한 트랜잭션에 얹어 실행하고 ROLLBACK 했다.

## 셀프심문과 반대 관점

- "PASS 라면 먼저 볼 문제는?" 기한 지난 목표에 아이폰으로 응원했더니 "undefined개가 도착했어요"가 뜬다(차단 2·3).
- 반박 "차단 1은 기존 함수다." 맞다. 그러나 적립되지 않은 구매 행을 만든 것은 이번 diff 다.
- 매칭 스킬 확인: 아래 SKILLS 줄.

---

SKILLS_USED: 없음
SKILLS_SKIPPED: `review`·`code-review` (현재 폴더 diff 와 수정 단계를 전제해 "다른 작업 폴더·수정 금지" 조건과 맞지 않음)
KNOWLEDGE_QUERY: 11회차 리뷰, 환불 운영 절차 문서, 앱인토스 주문 조회 API, Google orders.refund 문서
HITS_USED: 앱인토스 문서(m-12-3·m-12-4), Google orders.refund(3번 절)
HITS_REJECTED: 없음
CONFLICTS: 운영 절차 문서 안에서 자동 환불과 승인 후 환불이 어긋난다
SOURCES/MODEL: claude-opus-5-5 · 위 파일:줄 · 로컬 DB 재현(ROLLBACK) · https://developers-apps-in-toss.toss.im/documentation/common/monetization/iap/in-app-purchase · https://developers.google.com/android-publisher/api-ref/rest/v3/orders/refund
PRESENTATION_CHECK: 태그 잔재 없음 / 표 구조 확인

REVIEW_VERDICT: BLOCK

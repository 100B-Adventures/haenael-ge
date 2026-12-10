**판정: BLOCK. 차단 0건, major 1건(M-1 이 안 닫힘), minor 2건.**

> STAMP: 2026-12-10 22:5x KST · model=claude-opus-5-5 · agent=code-reviewer · skills=없음 · 대상=`git diff da17b57..7462717`(12파일, 커밋 2개) · 고민=환불 안내가 상태에 들어갔는지가 아니라 사람이 읽을 수 있는지.
> 기반 포맷: `docs/qa/review-app-channels-on-245-v1.4.0-claude-opus-20261210-2228.md`
> 작성 모델 GPT Codex, 리뷰 모델 Claude. 서로 다르다.

## 결론

- iOS 구매가 전부 실패하던 차단은 닫혔다.
- 복구 경로의 환불 안내는 화면에 뜨자마자 사라진다. 사용자는 여전히 모른다.
- 이 수정이 새로 만든 차단·major 는 찾지 못했다.

## 14회차 지적 대조

| # | 판정 | 근거 |
|---|---|---|
| 차단 1 iOS 거래 비교 | 닫힘 | `store-purchase-result.ts:27` 이 양쪽을 소문자로 비교한다. 고정 버전 원본도 확인했다(아래) |
| M-1 복구 중 환불 안내 | **안 닫힘** | 안내를 상태에 넣고 같은 순간 지운다(아래 M-1) |
| 토스 환불 문구 | 닫힘 | "토스 앱에서 환불을 요청해 주세요"로 바뀌어 Android 공식 절차와 맞는다. iOS 는 m-15-1 |
| "구매 내역" 문구 | 닫힘 | 두 곳 모두 "앱을 다시 열면 자동으로 확인해요". 로그인 상태로 앱을 다시 켜면 실제로 복구가 돈다(`_layout.tsx:14`) |
| m-14-3 미니앱 복구 멈춤 | 닫힘 | 환불 완료 주문은 지우고 다음 주문으로 간다(`gateway.ts:355-360`) |

**차단 1의 원본 확인**: 이 서버에는 iOS Pods 가 없다. 대신 `expo-iap` 이 고정한 CocoaPods 명세(openiap 2.1.0)가 가리키는 git 태그 `2.1.0` 의 원본을 열었다. `StoreKitTypesBridge.swift:134` 가 `transaction.appAccountToken?.uuidString` 을 그대로 준다. Swift 의 값은 대문자이므로 이번 고침이 맞다. 실기기 구매는 미검증.

## major

### M-1. 환불 안내가 뜨자마자 사라진다 (14회차 M-1 이 안 닫힘)

**위치**: `apps/mobile/src/components/ui.tsx:15-17`, `apps/mobile/src/providers/AppProvider.tsx:50-55`.

**원인**: `Screen` 은 안내가 생기면 화면에 그린 직후 `acknowledgePurchaseNotice()` 를 스스로 부른다. 이 함수가 안내를 `null` 로 지운다. 사용자가 누르거나 읽는 단계가 없다.

**재현(실행해 봄)**: 같은 상태·효과 코드를 React DOM 에서 3회 돌렸다. 매번 안내가 5.0ms 에 나타나 9.4ms 에 사라졌다. 그사이 6.3ms 에 약속이 풀려 거래 종료와 대기열 삭제로 넘어갔다. 2초 뒤 화면에 안내가 없다. React Native 실기기는 미검증이지만 같은 코드 구조다.

**피해**
1. 결제 뒤 응원을 못 넣어 환불 대기가 된 사람이 앱을 다시 켠다.
2. 안내는 한순간 깜빡이고 없어진다. 거래와 대기열도 지워져 다시 뜨지 않는다.
3. Apple 은 본인이 신청해야 환불되는데 그 사실을 모른다. 돈은 나갔고 응원도 환불도 없다.

**시험이 못 잡은 이유**: `purchase-recovery.test.ts` 는 알림 함수가 불린 순서만 본다. 화면에 남는지는 보지 않는다.

**고침**
- 안내를 기기 저장소에 먼저 저장하고, 저장이 끝나면 거래와 대기열을 끝낸다.
- 안내는 사용자가 "확인했어요"를 누를 때까지 띄운다. 자동 확인 효과는 지운다.
- 사용자의 확인을 `recoverPendingPurchases` 안에서 기다리면 안 된다. 그 함수는 처음 읽은 대기열을 끝에 통째로 다시 쓰므로(`purchase-recovery.ts:199,242`), 기다리는 동안 새로 시작한 구매의 대기열이 지워진다.

## minor

- m-15-1 iOS 토스 사용자의 환불 절차는 공식 문서에 적혀 있지 않다. 문서의 "환불받기" 버튼은 Google 결제 건 설명이다. 토스를 켤 때 실기기로 확인한다.
- m-15-2 복구 중 안내가 둘 겹치면 앞 안내의 약속이 영영 풀리지 않는다(`AppProvider.tsx:46`). M-1 을 위처럼 고치면 함께 없어진다.

## 3. 앱 채널을 켜기 전에 닫을 것

코드로 반드시 닫아야 하는 것은 **셋 중 없다.** 다만 m-14-1 은 시험 절차를 먼저 정해야 한다.

| 항목 | 켜기 전 필수인가 | 이유와 조건 |
|---|---|---|
| m-14-1 시험 구매가 진짜 응원처럼 보임 | 코드는 아니오, **절차는 예** | 잔액·원장이 안 생겨 돈 사고는 아니다. 그러나 앱 심사와 TestFlight 구매는 시험 구매다. 심사 계정과 시험자가 시험 목표만 쓰게 정하고, 공개 TestFlight 를 열려면 그 전에 코드로 막는다 |
| m-14-2 시험 구매 부분 환불 | 아니오 | 시험 구매라 실제 돈이 없다. 실제 구매에는 영향이 없다 |
| m-12-3 토스 구매자 확인 없음 | iOS·Android 는 무관, 토스도 필수 아님 | 남의 주문번호를 알아야 하고, 이미 쓴 번호는 다시 못 쓴다. 토스를 켤 때 "토스 회원만" 검사 한 줄을 되살리길 권한다. 이 검사도 주문과 구매자를 묶지는 못한다 |

**M-1 은 앱을 켜기 전에 반드시 닫아야 한다.**

## 6축 판정

- 시안: 이탈 없음(새 화면 없음, 기존 안내 부품 재사용)
- 회귀: M-1 외 없음
- 토큰: 문제없음
- 삭제: 없음
- DB: 해당 없음
- 구조: 문제없음(800줄 넘는 파일을 키우지 않음)

실행한 시험: 모바일 vitest 30건과 `tsc`, 미니앱 `gateway.test.ts` 6건 통과.

## 미검증

실기기 구매·재실행, 실제 공급자 거래, 전체 회귀와 CI.

## 셀프심문

PASS 를 준다면 회장이 먼저 겪을 일: 앱을 다시 켰는데 환불 안내를 못 본다. 그래서 BLOCK 이다. 반대로 "서버와 운영자가 환불 건을 안다"는 반론도 봤다. Apple 은 본인 신청이 필요하므로 버티지 못한다.

```
SKILLS_USED: 없음
SKILLS_SKIPPED: review, code-review (역할 정의의 6축 리뷰를 직접 수행)
KNOWLEDGE_QUERY: 14회차 리뷰, openiap 태그·CocoaPods 명세, 앱인토스 인앱결제 공식 문서
HITS_USED: openiap 2.1.0 StoreKitTypesBridge.swift:134, 14회차 리뷰, D-064·D-066
HITS_REJECTED: 회장 지식 BRAIN 조회 0건(좁은 코드 재리뷰라 해당 없음)
CONFLICTS: 없음
```
SOURCES/MODEL: claude-opus-5-5 · https://raw.githubusercontent.com/hyodotdev/openiap/2.1.0/packages/apple/Sources/Helpers/StoreKitTypesBridge.swift · https://developers-apps-in-toss.toss.im/documentation/common/monetization/iap/in-app-purchase · 위 파일:줄
PRESENTATION_CHECK: 태그잔재 없음 확인 / 렌더는 열지 않음(마크다운)

REVIEW_VERDICT: BLOCK

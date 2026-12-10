# 스토어 결제 환불 처리 대기 운영 절차

> STAMP: 2026-12-10 KST | model GPT-5 Codex | agent code-builder | skill haenael-supabase-build | sources Apple App Store Server Library, Google Play Developer API orders.refund, Apps in Toss IAP 공식 문서, 개인정보처리방침 결제 기록 5년 | round 12: 모든 공급자 환불은 사람 승인 뒤 실행

## 대상과 불변식

공급자가 정상 결제를 증명했지만 목표가 마감됐거나 회원의 탈퇴가 되돌릴 수 없는 단계에 들어간 거래는 적립하지 않는다. 같은 DB 트랜잭션에서 `store_purchase.status=REFUND_PENDING`과 `store_refund_case` 한 건을 남긴다. 거래별 고유 제약으로 적립과 환불 처리 대기가 중복 생성되지 않는다. 기한만 지난 `ACTIVE` 목표와 `REQUESTED` 또는 `BLOCKED_PENDING_PAYMENT` 탈퇴 작업은 적립 가능 상태다.

## 공급자별 처리

- Google Play: `GOOGLE_MANUAL`로 기록한다. `verify-store-purchase`는 `orders.refund`를 호출하지 않는다. 운영자가 주문 ID, 금액, 공급자 상태를 대조하고 사람 승인을 받은 뒤에만 환불을 실행한다.
- Apple: 개발자 주도 환불 API가 없으므로 `APPLE_MANUAL`로 기록한다. 운영자는 App Store Connect에서 거래 ID와 금액을 대조하고 구매자에게 [Apple 공식 환불 절차](https://support.apple.com/118223)에 따라 [reportaproblem.apple.com](https://reportaproblem.apple.com/) 로그인, `환불 요청` 선택, 사유 선택, 앱과 거래 선택, 제출 순서로 직접 신청하도록 안내한다. Apple 환불 이력에서 완료를 확인한 뒤 `COMPLETED`로 바꾼다.
- Apps in Toss: 파트너 서버 환불 API가 공식 문서에 없으므로 `TOSS_MANUAL`로 기록한다. 운영자는 앱인토스 콘솔의 주문 ID로 환불 요청을 처리하고 상태 조회가 `REFUNDED`가 된 뒤 `COMPLETED`로 바꾼다.

실환불 호출, 콘솔 처리, 상태 변경은 주문 ID, 금액, 공급자 상태를 대조한 사람 승인 뒤에만 한다. 앱 채널을 켰다가 끈 경우도 자동 환불하지 않는다. `verify-store-purchase`의 `store_refund_pending` Slack 알림과 함수 로그를 받아 `PENDING`을 매일 확인한다. 승인 뒤 실행이 실패한 `RETRY_REQUIRED`와 공급자 처리 중인 `SUBMITTED`는 완료 상태가 올 때까지 추적한다.

사람 승인과 공급자 처리 증거를 확보한 뒤에만 `service_role` 연결에서 `select public.mark_store_refund_attempt(<purchase_id>, 'SUBMITTED', null);`을 실행한다. 공급자 완료를 다시 확인한 뒤 같은 함수에 `COMPLETED`를 전달한다. 승인 전에는 이 함수를 실행하지 않는다.

## 최소 보존 정보와 기간

환불 큐에는 회원 프로필, 전화번호, 이메일, 메시지를 복제하지 않는다. `purchase_id`, 공급자, 처리 방식, 사유, 상태, 시도 횟수, 오류 코드, 처리 시각, `retention_until`만 남긴다. 공급자 거래 ID, 상품, 금액, 통화, 결제 시각은 기존 결제 기록인 `store_purchase`에서 참조한다.

결제 및 청약철회 기록 정책에 맞춰 생성 시점부터 5년간 보존한다. 5년이 지난 완료 건의 파기는 결제 기록 전체의 법정 보존 종료 작업과 함께 수행하며, 이 문서만 근거로 개별 행을 삭제하지 않는다.

## 점검 쿼리의 판정

운영 점검은 개인 필드를 조회하지 않고 `store_refund_case`의 `status`, `resolution_method`, `next_attempt_at`, `retention_until`과 연결된 구매의 공급자 거래 ID 및 금액만 본다. 정상 상태는 다음과 같다.

- `GOOGLE_MANUAL`, `APPLE_MANUAL`, `TOSS_MANUAL`: `PENDING`이면 사람 승인 대기, `SUBMITTED` 또는 `RETRY_REQUIRED`이면 승인된 실행의 추적 대상, `COMPLETED`면 공급자 완료 증거가 있어야 한다.
- 결제 증명 거래 중 `CREDITED`, `REFUND_PENDING`, `REFUNDED` 어디에도 속하지 않는 행은 결제 정확성 차단 사고로 취급한다.

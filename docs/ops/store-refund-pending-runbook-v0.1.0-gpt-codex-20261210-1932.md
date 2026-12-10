# 스토어 결제 환불 처리 대기 운영 절차

> STAMP: 2026-12-10 KST | model GPT-5 Codex | agent code-builder | skill haenael-supabase-build | sources Apple App Store Server Library, Google Play Developer API orders.refund, Apps in Toss IAP 공식 문서, 개인정보처리방침 결제 기록 5년

## 대상과 불변식

공급자가 정상 결제를 증명했지만 목표가 마감됐거나 회원의 탈퇴가 시작 또는 완료된 거래는 적립하지 않는다. 같은 DB 트랜잭션에서 `store_purchase.status=REFUND_PENDING`과 `store_refund_case` 한 건을 남긴다. 거래별 고유 제약으로 적립과 환불 처리 대기가 중복 생성되지 않는다.

## 공급자별 처리

- Google Play: `verify-store-purchase`가 `orders.refund`를 즉시 호출한다. 성공하면 `SUBMITTED`, 통신 또는 공급자 오류면 `RETRY_REQUIRED`와 다음 시도 시각을 기록한다. 동일 구매 검증을 재실행하면 같은 환불 건으로 다시 시도한다.
- Apple: 개발자 주도 환불 API가 없으므로 `APPLE_MANUAL`로 기록한다. 운영자는 App Store Connect에서 거래 ID와 금액을 대조하고 사용자의 Apple 환불 신청 절차를 안내한다. Apple 환불 이력에서 완료를 확인한 뒤 `COMPLETED`로 바꾼다.
- Apps in Toss: 파트너 서버 환불 API가 공식 문서에 없으므로 `TOSS_MANUAL`로 기록한다. 운영자는 앱인토스 콘솔의 주문 ID로 환불 요청을 처리하고 상태 조회가 `REFUNDED`가 된 뒤 `COMPLETED`로 바꾼다.

실환불 호출, 콘솔 처리, 상태 변경은 주문 ID, 금액, 공급자 상태를 대조한 운영 승인 뒤에만 한다. `PENDING`과 `RETRY_REQUIRED`는 매일 확인하고, `SUBMITTED`는 공급자 완료 상태가 올 때까지 추적한다.

## 최소 보존 정보와 기간

환불 큐에는 회원 프로필, 전화번호, 이메일, 메시지를 복제하지 않는다. `purchase_id`, 공급자, 처리 방식, 사유, 상태, 시도 횟수, 오류 코드, 처리 시각, `retention_until`만 남긴다. 공급자 거래 ID, 상품, 금액, 통화, 결제 시각은 기존 결제 기록인 `store_purchase`에서 참조한다.

결제 및 청약철회 기록 정책에 맞춰 생성 시점부터 5년간 보존한다. 5년이 지난 완료 건의 파기는 결제 기록 전체의 법정 보존 종료 작업과 함께 수행하며, 이 문서만 근거로 개별 행을 삭제하지 않는다.

## 점검 쿼리의 판정

운영 점검은 개인 필드를 조회하지 않고 `store_refund_case`의 `status`, `resolution_method`, `next_attempt_at`, `retention_until`과 연결된 구매의 공급자 거래 ID 및 금액만 본다. 정상 상태는 다음과 같다.

- `GOOGLE_API`: `SUBMITTED` 또는 `COMPLETED`. `RETRY_REQUIRED`는 `next_attempt_at`이 지난 즉시 재시도 대상이다.
- `APPLE_MANUAL`, `TOSS_MANUAL`: `PENDING`이면 운영자 처리 대상, `COMPLETED`면 공급자 완료 증거가 있어야 한다.
- 결제 증명 거래 중 `CREDITED`, `REFUND_PENDING`, `REFUNDED` 어디에도 속하지 않는 행은 결제 정확성 차단 사고로 취급한다.

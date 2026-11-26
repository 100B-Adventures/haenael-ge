import {
  creditFailureAction,
  shouldVerifyProvider,
} from "./purchase-credit-state.ts";

function assertEqual(actual: unknown, expected: unknown): void {
  if (actual !== expected) {
    throw new Error(`expected ${String(expected)}, received ${String(actual)}`);
  }
}

Deno.test("TC-APP-09-16 공급자 일시 오류는 VERIFYING을 유지하고 재시도한다", () => {
  assertEqual(creditFailureAction(false, false, "provider_unavailable"), null);
  assertEqual(shouldVerifyProvider("VERIFYING"), true);
  assertEqual(shouldVerifyProvider("RECOVERY_REQUIRED"), true);
});

Deno.test("TC-APP-09-16 공급자 승인 뒤 적립 실패만 RECOVERY_REQUIRED로 전이한다", () => {
  assertEqual(
    creditFailureAction(true, false, "credit_failed"),
    "RECOVERY_REQUIRED",
  );
  assertEqual(creditFailureAction(false, false, "invalid_receipt"), "CANCELED");
  assertEqual(creditFailureAction(true, true, "google_consume_failed"), null);
});

Deno.test("TC-APP-09-17 CREDITED 재전송은 공급자 재검증을 생략한다", () => {
  assertEqual(shouldVerifyProvider("CREDITED"), false);
});

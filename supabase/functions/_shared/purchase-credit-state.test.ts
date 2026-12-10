import {
  creditFailureAction,
  shouldVerifyProvider,
} from "./purchase-credit-state.ts";
import {
  providerHttpFailure,
  PurchaseProviderError,
} from "./purchase-provider-error.ts";

function assertEqual(actual: unknown, expected: unknown): void {
  if (actual !== expected) {
    throw new Error(`expected ${String(expected)}, received ${String(actual)}`);
  }
}

Deno.test("TC-APP-09-16 공급자 일시 오류는 VERIFYING을 유지하고 재시도한다", () => {
  assertEqual(
    creditFailureAction(
      false,
      false,
      providerHttpFailure("google_rejected", 503),
    ),
    null,
  );
  assertEqual(shouldVerifyProvider("VERIFYING"), true);
  assertEqual(shouldVerifyProvider("RECOVERY_REQUIRED"), true);
});

Deno.test("TC-APP-09-16 공급자 승인 뒤 적립 실패만 RECOVERY_REQUIRED로 전이한다", () => {
  assertEqual(
    creditFailureAction(true, false, new Error("credit_failed")),
    "RECOVERY_REQUIRED",
  );
  assertEqual(
    creditFailureAction(
      false,
      false,
      new PurchaseProviderError("invalid_receipt", "DEFINITIVE_REJECTION"),
    ),
    "CANCELED",
  );
  assertEqual(
    creditFailureAction(true, true, new Error("google_consume_failed")),
    null,
  );
});

Deno.test("TC-APP-01-4 503·404·PENDING은 종결하지 않고 본문 확정 거절만 CANCELED로 닫는다", () => {
  assertEqual(
    creditFailureAction(
      false,
      false,
      providerHttpFailure("google_rejected", 503),
    ),
    null,
  );
  assertEqual(
    creditFailureAction(
      false,
      false,
      new PurchaseProviderError("purchase_pending", "PENDING"),
    ),
    null,
  );
  assertEqual(
    creditFailureAction(
      false,
      false,
      providerHttpFailure("invalid_receipt", 404),
    ),
    null,
  );
  assertEqual(
    creditFailureAction(
      false,
      false,
      new PurchaseProviderError("invalid_receipt", "DEFINITIVE_REJECTION"),
    ),
    "CANCELED",
  );
});

Deno.test("TC-APP-09-17 CREDITED 재전송은 공급자 재검증을 생략한다", () => {
  assertEqual(shouldVerifyProvider("CREDITED"), false);
});

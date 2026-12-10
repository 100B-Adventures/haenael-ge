import {
  appleApiFailure,
  providerHttpFailure,
  providerPurchaseState,
  signedVerificationFailure,
  unknownHttpStatus,
} from "./purchase-provider-error.ts";

function assertEquals(actual: unknown, expected: unknown): void {
  if (actual !== expected) {
    throw new Error(`expected ${String(expected)}, got ${String(actual)}`);
  }
}

for (const provider of ["GOOGLE_PLAY", "APPLE", "TOSS_IAP"] as const) {
  Deno.test(`TC-APP-01-4 ${provider} 503은 재검증 가능 상태로 남긴다`, () => {
    const error = providerHttpFailure("invalid_receipt", 503);
    assertEquals(error.kind, "RETRYABLE");
    assertEquals(error.code, "provider_unavailable");
  });

  Deno.test(`TC-APP-01-4 ${provider} HTTP 404만으로 거래를 종결하지 않는다`, () => {
    const error = providerHttpFailure("invalid_receipt", 404);
    assertEquals(error.kind, "RETRYABLE");
    assertEquals(error.code, "provider_unavailable");
  });
}

Deno.test("TC-APP-01-4 Apple 재시도 API 오류와 OCSP 오류는 열린다", () => {
  assertEquals(
    appleApiFailure({ httpStatusCode: 404, apiError: 4040002 }).kind,
    "RETRYABLE",
  );
  assertEquals(signedVerificationFailure(true).kind, "RETRYABLE");
});

Deno.test("TC-APP-01-4 Apple 404 응답은 종류와 무관하게 전파 지연 재검증 대상으로 남긴다", () => {
  assertEquals(
    appleApiFailure({ httpStatusCode: 404, apiError: 4040005 }).kind,
    "RETRYABLE",
  );
  assertEquals(signedVerificationFailure(false).kind, "DEFINITIVE_REJECTION");
});

Deno.test("TC-APP-01-4 공급자 본문의 명시적 거절만 종결한다", () => {
  for (const state of ["FAILED", "NOT_FOUND", "MINIAPP_MISMATCH"]) {
    let error: unknown;
    try {
      providerPurchaseState(
        state,
        ["PURCHASED"],
        ["ORDER_IN_PROGRESS"],
        ["FAILED", "NOT_FOUND", "MINIAPP_MISMATCH"],
      );
    } catch (caught) {
      error = caught;
    }
    assertEquals((error as { kind: string }).kind, "DEFINITIVE_REJECTION");
  }
});

Deno.test("TC-APP-01-4 Apple SDK의 구조화 HTTP 상태를 추출한다", () => {
  assertEquals(unknownHttpStatus({ httpStatusCode: 503 }), 503);
  assertEquals(unknownHttpStatus({ statusCode: 429 }), 429);
  assertEquals(unknownHttpStatus({ response: { status: 404 } }), 404);
});

import {
  providerHttpFailure,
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

  Deno.test(`TC-APP-01-4 ${provider} 확정 not-found만 거절로 종결한다`, () => {
    const error = providerHttpFailure("invalid_receipt", 404);
    assertEquals(error.kind, "DEFINITIVE_REJECTION");
    assertEquals(error.code, "invalid_receipt");
  });
}

Deno.test("TC-APP-01-4 Apple SDK의 구조화 HTTP 상태를 추출한다", () => {
  assertEquals(unknownHttpStatus({ httpStatusCode: 503 }), 503);
  assertEquals(unknownHttpStatus({ statusCode: 429 }), 429);
  assertEquals(unknownHttpStatus({ response: { status: 404 } }), 404);
});

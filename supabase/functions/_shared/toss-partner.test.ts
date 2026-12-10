import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { exchangeTossLogin, getTossOrderStatus } from "./toss-partner.ts";
import { PurchaseProviderError } from "./purchase-provider-error.ts";

function queuedFetch(payloads: unknown[]): typeof fetch {
  return (async () =>
    new Response(JSON.stringify(payloads.shift()), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    })) as typeof fetch;
}

function response(status: number, success?: Record<string, unknown>): Response {
  return new Response(
    JSON.stringify(
      success
        ? { resultType: "SUCCESS", success }
        : { resultType: "FAIL", error: { code: "temporary" } },
    ),
    {
      status,
      headers: { "Content-Type": "application/json" },
    },
  );
}

Deno.test("TC-TOSS-01-1 토스 authorization code는 서버에서 userKey로 교환한다", async () => {
  const identity = await exchangeTossLogin(
    "code-12345678",
    "SANDBOX",
    queuedFetch([
      {
        resultType: "SUCCESS",
        success: { accessToken: "access-token-123456789" },
      },
      { resultType: "SUCCESS", success: { userKey: 12345678 } },
    ]),
  );
  assertEquals(identity.userKey, "12345678");
});

Deno.test("TC-TOSS-04-1 지급 전 orderId·sku·상태를 서버에서 검증한다", async () => {
  const order = await getTossOrderStatus(
    "order-123",
    "12345678",
    queuedFetch([
      {
        resultType: "SUCCESS",
        success: {
          orderId: "order-123",
          sku: "haenael.cheer.clover.1",
          status: "PAYMENT_COMPLETED",
          purchaserMatched: true,
          statusDeterminedAt: "2026-11-18T00:00:00Z",
        },
      },
    ]),
  );
  assertEquals(order.status, "PAYMENT_COMPLETED");
  assertEquals(order.purchaserMatched, true);
});

Deno.test("TC-TOSS-04-2 다른 orderId 응답은 지급하지 않고 재검증 상태로 남긴다", async () => {
  await assertRejects(
    () =>
      getTossOrderStatus(
        "order-123",
        "12345678",
        queuedFetch([
          {
            resultType: "SUCCESS",
            success: {
              orderId: "other",
              sku: "haenael.cheer.clover.1",
              status: "PAYMENT_COMPLETED",
              purchaserMatched: true,
              statusDeterminedAt: "2026-11-18T00:00:00Z",
            },
          },
        ]),
      ),
    PurchaseProviderError,
    "provider_unavailable",
  );
});

Deno.test("TC-TOSS-04-2 구매자 미확인 응답은 지급하지 않고 재검증 상태로 남긴다", async () => {
  await assertRejects(
    () =>
      getTossOrderStatus(
        "order-123",
        "87654321",
        queuedFetch([
          {
            resultType: "SUCCESS",
            success: {
              orderId: "order-123",
              sku: "haenael.cheer.clover.1",
              status: "PAYMENT_COMPLETED",
              purchaserMatched: false,
              statusDeterminedAt: "2026-11-18T00:00:00Z",
            },
          },
        ]),
      ),
    PurchaseProviderError,
    "provider_unavailable",
  );
});

Deno.test("TC-APP-01-4 TOSS_IAP 503은 확정 거절이 아니라 재시도 오류다", async () => {
  let captured: unknown;
  try {
    await getTossOrderStatus(
      "order-503",
      "user-key",
      (() => Promise.resolve(response(503))) as typeof fetch,
    );
  } catch (error) {
    captured = error;
  }
  assertEquals(captured instanceof PurchaseProviderError, true);
  assertEquals((captured as PurchaseProviderError).kind, "RETRYABLE");
});

Deno.test("TC-APP-01-4 TOSS_IAP PENDING 상태를 보존해 다음 검증을 허용한다", async () => {
  const order = await getTossOrderStatus(
    "order-pending",
    "user-key",
    (() =>
      Promise.resolve(response(200, {
        orderId: "order-pending",
        sku: "haenael.cheer.clover.1",
        status: "PENDING",
        purchaserMatched: true,
        statusDeterminedAt: "2026-12-10T00:00:00Z",
      }))) as typeof fetch,
  );
  assertEquals(order.status, "PENDING");
});

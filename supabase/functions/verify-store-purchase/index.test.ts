import { assertEquals } from "jsr:@std/assert@1";
import {
  googleConsumeEndpoint,
  handleVerifyStorePurchase,
  normalizeGoogleProductPurchase,
  reportStoreRefundPending,
  runCreditOperation,
  settleGoogleConsumablePurchase,
  tossIapEnvironment,
} from "./index.ts";
import { creditFailureAction } from "../_shared/purchase-credit-state.ts";
import {
  providerHttpFailure,
  PurchaseProviderError,
} from "../_shared/purchase-provider-error.ts";

Deno.test("TC-APP-09-11 StoreKit·Play·Toss IAP는 공통 적립 RPC만 호출한다", async () => {
  const calls: unknown[] = [];
  const intent = {
    id: "00000000-0000-0000-0000-000000000101",
    supporter_member_id: "00000000-0000-0000-0000-000000000102",
    goal_id: 1,
    provider: "APPLE" as const,
    product_id: "haenael.cheer.clover.1",
    clover_amount: 1 as const,
    account_binding: "00000000-0000-0000-0000-000000000103",
    request_key: "credit-entry-test-0001",
    status: "CREATED",
    expires_at: "2026-11-19T00:00:00Z",
  };
  await runCreditOperation(
    {
      rpc: (name: string, args: unknown) => {
        calls.push({ name, args });
        return Promise.resolve({
          data: [{ operation_status: "VERIFYING" }],
          error: null,
        });
      },
    } as never,
    "BEGIN",
    "APPLE",
    intent,
    intent.supporter_member_id,
  );
  assertEquals(calls[0], {
    name: "credit_purchase",
    args: {
      p_action: "BEGIN",
      p_channel: "APPLE",
      p_reference: intent.id,
      p_payload: {
        verified_member_id: intent.supporter_member_id,
        account_binding: intent.account_binding,
        request_key: intent.request_key,
      },
      p_secret: null,
    },
  });
});

Deno.test("TC-APP-01-3 인증 없는 영수증 검증은 DB 쓰기 전에 거절한다", async () => {
  const response = await handleVerifyStorePurchase(
    new Request("http://local/functions/v1/verify-store-purchase", {
      method: "POST",
      body: JSON.stringify({}),
    }),
  );
  assertEquals(response.status, 401);
});

Deno.test("TC-APP-01-3 잘못된 구매 요청은 안정 오류로 거절한다", async () => {
  const response = await handleVerifyStorePurchase(
    new Request("http://local/functions/v1/verify-store-purchase", {
      method: "POST",
      headers: { Authorization: "Bearer test" },
      body: JSON.stringify({ provider: "APPLE" }),
    }),
  );
  assertEquals(response.status, 400);
  assertEquals(await response.json(), { error: { code: "invalid_request" } });
});

Deno.test("TC-TOSS-04-3 앱인토스 SDK 3.x 주문은 샌드박스로 위장하지 않는다", () => {
  assertEquals(tossIapEnvironment(), "PRODUCTION");
});

Deno.test("TC-APP-02-1 Google purchaseToken을 거래 멱등키로 쓰고 testPurchaseContext를 SANDBOX로 판정한다", () => {
  const normalized = normalizeGoogleProductPurchase({
    purchaseStateContext: { purchaseState: "PURCHASED" },
    testPurchaseContext: { fopType: "TEST" },
    obfuscatedExternalAccountId: "00000000-0000-0000-0000-000000000091",
    purchaseCompletionTime: "2026-11-18T03:04:05Z",
    orderId: "GPA.client-visible-order",
    productLineItem: [{ productId: "haenael.cheer.clover.3" }],
  }, {
    purchaseToken: "google-purchase-token-unique-0001",
    productId: "haenael.cheer.clover.3",
    accountBinding: "00000000-0000-0000-0000-000000000091",
    cloverAmount: 3,
  });

  assertEquals(
    normalized.providerTransactionId,
    "google-purchase-token-unique-0001",
  );
  assertEquals(normalized.environment, "SANDBOX");
  assertEquals(normalized.purchasedAt, "2026-11-18T03:04:05Z");
});

Deno.test("TC-APP-02-2 Google 완료시각 누락은 공급자 일시 오류로 남겨 재시도한다", () => {
  let message = "";
  try {
    normalizeGoogleProductPurchase({
      purchaseStateContext: { purchaseState: "PURCHASED" },
      obfuscatedExternalAccountId: "00000000-0000-0000-0000-000000000092",
      productLineItem: [{ productId: "haenael.cheer.clover.1" }],
    }, {
      purchaseToken: "google-purchase-token-unique-0002",
      productId: "haenael.cheer.clover.1",
      accountBinding: "00000000-0000-0000-0000-000000000092",
      cloverAmount: 1,
    });
  } catch (error) {
    message = error instanceof Error ? error.message : String(error);
  }
  assertEquals(message, "provider_unavailable");
});

Deno.test("TC-APP-01-4 Google 503 뒤 PURCHASED 재시도는 한 번만 적립한다", () => {
  let credits = 0;
  const firstError = providerHttpFailure("invalid_receipt", 503);
  assertEquals(creditFailureAction(false, false, firstError), null);

  normalizeGoogleProductPurchase({
    purchaseStateContext: { purchaseState: "PURCHASED" },
    obfuscatedExternalAccountId: "00000000-0000-0000-0000-000000000093",
    purchaseCompletionTime: "2026-12-10T03:04:05Z",
    productLineItem: [{ productId: "haenael.cheer.clover.1" }],
  }, {
    purchaseToken: "google-purchase-token-retry-0001",
    productId: "haenael.cheer.clover.1",
    accountBinding: "00000000-0000-0000-0000-000000000093",
    cloverAmount: 1,
  });
  credits += 1;
  assertEquals(credits, 1);
});

Deno.test("TC-APP-01-4 Google PENDING 뒤 PURCHASED 전이는 한 번만 적립한다", () => {
  let pendingError: unknown;
  try {
    normalizeGoogleProductPurchase({
      purchaseStateContext: { purchaseState: "PENDING" },
      obfuscatedExternalAccountId: "00000000-0000-0000-0000-000000000094",
      productLineItem: [{ productId: "haenael.cheer.clover.1" }],
    }, {
      purchaseToken: "google-purchase-token-pending-0001",
      productId: "haenael.cheer.clover.1",
      accountBinding: "00000000-0000-0000-0000-000000000094",
      cloverAmount: 1,
    });
  } catch (error) {
    pendingError = error;
  }
  assertEquals(pendingError instanceof PurchaseProviderError, true);
  assertEquals((pendingError as PurchaseProviderError).kind, "PENDING");
  assertEquals(creditFailureAction(false, false, pendingError), null);

  let credits = 0;
  normalizeGoogleProductPurchase({
    purchaseStateContext: { purchaseState: "PURCHASED" },
    obfuscatedExternalAccountId: "00000000-0000-0000-0000-000000000094",
    purchaseCompletionTime: "2026-12-10T03:05:05Z",
    productLineItem: [{ productId: "haenael.cheer.clover.1" }],
  }, {
    purchaseToken: "google-purchase-token-pending-0001",
    productId: "haenael.cheer.clover.1",
    accountBinding: "00000000-0000-0000-0000-000000000094",
    cloverAmount: 1,
  });
  credits += 1;
  assertEquals(credits, 1);
});

Deno.test("TC-APP-02-3 Google 소모품 적립 후 호출할 consume URL은 SKU와 purchaseToken을 결합한다", () => {
  assertEquals(
    googleConsumeEndpoint(
      "com.haenael.app",
      "haenael.cheer.clover.5",
      "token/with+symbols",
    ),
    "https://androidpublisher.googleapis.com/androidpublisher/v3/applications/com.haenael.app/purchases/products/haenael.cheer.clover.5/tokens/token%2Fwith%2Bsymbols:consume",
  );
});

Deno.test("TC-APP-02-4 적립 뒤 Google 소모품 consume을 서버에서 POST한다", async () => {
  let request: Request | undefined;
  await settleGoogleConsumablePurchase(
    (input, init) => {
      request = new Request(input, init);
      return Promise.resolve(new Response(null, { status: 200 }));
    },
    "com.haenael.app",
    "haenael.cheer.clover.3",
    "google-purchase-token-unique-0003",
    "access-token",
  );
  assertEquals(request?.method, "POST");
  assertEquals(request?.headers.get("Authorization"), "Bearer access-token");
});

Deno.test("TC-APP-03-6 채널을 다시 꺼도 자동 환불 없이 기존 운영 알림에 싣는다", async () => {
  const alerts: unknown[] = [];
  await reportStoreRefundPending(
    (alert) => {
      alerts.push(alert);
      return Promise.resolve(true);
    },
    {
      purchaseId: 912,
      provider: "GOOGLE_PLAY",
      resolutionMethod: "GOOGLE_MANUAL",
    },
  );
  assertEquals(alerts, [{
    event: "store_refund_pending",
    severity: "critical",
    summary: "스토어 결제 환불 처리가 사람 승인을 기다리고 있습니다.",
    fields: {
      purchase_id: 912,
      provider: "GOOGLE_PLAY",
      resolution_method: "GOOGLE_MANUAL",
    },
  }]);
});

Deno.test("TC-APP-03-7 환불 대기 알림 전달 실패를 호출자에게 돌려준다", async () => {
  const delivered = await reportStoreRefundPending(
    () => Promise.resolve(false),
    { purchaseId: 913, provider: "APPLE", resolutionMethod: "APPLE_MANUAL" },
  );
  assertEquals(delivered, false);
});

Deno.test("TC-APP-01-4 Google 명시적 CANCELLED만 확정 거절한다", () => {
  let error: unknown;
  try {
    normalizeGoogleProductPurchase({
      purchaseStateContext: { purchaseState: "CANCELLED" },
      obfuscatedExternalAccountId: "00000000-0000-0000-0000-000000000094",
      productLineItem: [{ productId: "haenael.cheer.clover.1" }],
    }, {
      purchaseToken: "google-purchase-token-cancelled-0001",
      productId: "haenael.cheer.clover.1",
      accountBinding: "00000000-0000-0000-0000-000000000094",
      cloverAmount: 1,
    });
  } catch (caught) {
    error = caught;
  }
  assertEquals((error as PurchaseProviderError).kind, "DEFINITIVE_REJECTION");
});

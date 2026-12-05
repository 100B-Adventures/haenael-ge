// toss-confirm 라우트 수준 시험: 멱등 재호출(이미 DONE)에서도 관제 결제 이벤트를 같은 키로 보낸다.
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { handleTossConfirm } from "./index.ts";

Deno.test(
  "결제 비활성 + 이미 DONE인 정확한 영수증은 외부 처리 없이 200으로 읽는다",
  async () => {
    Deno.env.set("PAYMENTS_ENABLED", "false");
    Deno.env.set("SUPABASE_URL", "https://sb.test");
    Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "svc");
    Deno.env.delete("TOSS_SECRET_KEY");
    Deno.env.delete("OPS_EVENT_URL");
    Deno.env.delete("OPS_EVENT_TOKEN");

    const calledUrls: string[] = [];
    const realFetch = globalThis.fetch;
    const realEdgeRuntime = (globalThis as unknown as { EdgeRuntime?: unknown })
      .EdgeRuntime;
    globalThis.fetch = ((input: Request | URL | string) => {
      const url = typeof input === "string"
        ? input
        : input instanceof URL
        ? input.href
        : input.url;
      calledUrls.push(url);
      if (url.includes("/rest/v1/payment?")) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              id: 1,
              amount_krw: 1000,
              status: "DONE",
              payment_key: "payment-key-done",
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          ),
        );
      }
      if (url.includes("/rest/v1/rpc/credit_purchase")) {
        return Promise.resolve(
          new Response(
            JSON.stringify([{
              purchase_id: 1,
              cheer_id: 2,
              member_id: "member-1",
              goal_title: "목표 해낼게",
              display_name: "응원자",
            }]),
            { status: 200, headers: { "content-type": "application/json" } },
          ),
        );
      }
      return Promise.resolve(new Response("{}", { status: 404 }));
    }) as typeof fetch;

    try {
      const rejected = await handleTossConfirm(paymentRequest(
        "order-done-disabled",
        "payment-key-wrong",
        1000,
      ));
      assertEquals(rejected.status, 503);
      assertEquals(await rejected.json(), {
        error: { code: "payments_disabled" },
      });
      assertEquals(
        calledUrls.some((url) => url.includes("credit_purchase")),
        false,
      );

      const response = await handleTossConfirm(paymentRequest(
        "order-done-disabled",
        "payment-key-done",
        1000,
      ));
      assertEquals(response.status, 200);
      assertEquals(await response.json(), {
        paymentId: 1,
        cheerId: 2,
        memberId: "member-1",
        goalTitle: "목표 해낼게",
        displayName: "응원자",
        idempotent: true,
        conversionLease: null,
        conversionDelivery: { state: "unavailable" },
      });
      assertEquals(
        calledUrls.some((url) => url.includes("/v1/payments/confirm")),
        false,
      );
      assertEquals(
        calledUrls.some((url) => url.includes("lease_payment_conversion")),
        false,
      );

      // 외부 송신 환경이 실제로 갖춰져 있어도 비활성 DONE 재조회는 pay 이벤트를
      // 예약하지 않는다. TOSS_SECRET_KEY가 없어 firePay가 조용히 끝나는 경우와 구분한다.
      Deno.env.set("TOSS_SECRET_KEY", "live_sk_contract");
      Deno.env.set(
        "OPS_EVENT_URL",
        "https://ops-external-watchdog.rosemallow95.workers.dev/v1/event",
      );
      Deno.env.set("OPS_EVENT_TOKEN", "ops-contract-token");
      const waits: Promise<unknown>[] = [];
      (globalThis as unknown as { EdgeRuntime: unknown }).EdgeRuntime = {
        waitUntil: (promise: Promise<unknown>) => waits.push(promise),
      };
      const replay = await handleTossConfirm(paymentRequest(
        "order-done-disabled",
        "payment-key-done",
        1000,
      ));
      assertEquals(replay.status, 200);
      await Promise.all(waits);
      assertEquals(waits.length, 0);
      assertEquals(
        calledUrls.some((url) => url.includes("ops-external-watchdog")),
        false,
      );
    } finally {
      globalThis.fetch = realFetch;
      (globalThis as unknown as { EdgeRuntime?: unknown }).EdgeRuntime =
        realEdgeRuntime;
      Deno.env.delete("TOSS_SECRET_KEY");
      Deno.env.delete("OPS_EVENT_URL");
      Deno.env.delete("OPS_EVENT_TOKEN");
    }
  },
);

Deno.test(
  "결제 비활성 + READY 주문은 존재 여부를 숨기고 503을 유지한다",
  async () => {
    Deno.env.set("PAYMENTS_ENABLED", "false");
    Deno.env.set("SUPABASE_URL", "https://sb.test");
    Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "svc");
    Deno.env.delete("TOSS_SECRET_KEY");

    const calledUrls: string[] = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = ((input: Request | URL | string) => {
      const url = typeof input === "string"
        ? input
        : input instanceof URL
        ? input.href
        : input.url;
      calledUrls.push(url);
      if (url.includes("/rest/v1/payment?")) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              id: 3,
              amount_krw: 1000,
              status: "READY",
              payment_key: null,
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          ),
        );
      }
      return Promise.resolve(new Response("{}", { status: 404 }));
    }) as typeof fetch;

    try {
      const response = await handleTossConfirm(paymentRequest(
        "order-ready-disabled",
        "payment-key-ready",
        1000,
      ));
      assertEquals(response.status, 503);
      assertEquals(await response.json(), {
        error: { code: "payments_disabled" },
      });
      assertEquals(
        calledUrls.some((url) => url.includes("/v1/payments/confirm")),
        false,
      );
      assertEquals(
        calledUrls.some((url) => url.includes("credit_purchase")),
        false,
      );

      const leaseResponse = await handleTossConfirm(
        new Request("https://f.test/toss-confirm", {
          method: "POST",
          headers: {
            Authorization: "Bearer test",
            "content-type": "application/json",
          },
          body: JSON.stringify({
            action: "lease_conversion",
            orderId: "order-ready-disabled",
            paymentKey: "payment-key-ready",
          }),
        }),
      );
      assertEquals(leaseResponse.status, 503);
      assertEquals(await leaseResponse.json(), {
        error: { code: "payments_disabled" },
      });
      assertEquals(
        calledUrls.some((url) => url.includes("lease_payment_conversion")),
        false,
      );
    } finally {
      globalThis.fetch = realFetch;
    }
  },
);

Deno.test(
  "이미 DONE 인 주문 재호출 → 200 idempotent + pay 이벤트(같은 키) 송신",
  async () => {
    Deno.env.set("PAYMENTS_ENABLED", "true");
    Deno.env.set("SUPABASE_URL", "https://sb.test");
    Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "svc");
    Deno.env.set("TOSS_SECRET_KEY", "tsk");
    Deno.env.set(
      "OPS_EVENT_URL",
      "https://ops-external-watchdog.rosemallow95.workers.dev/v1/event",
    );
    Deno.env.set("OPS_EVENT_TOKEN", "t0k");

    const opsBodies: Record<string, unknown>[] = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = ((input: Request | URL | string, init?: RequestInit) => {
      const url = typeof input === "string"
        ? input
        : input instanceof URL
        ? input.href
        : input.url;
      if (
        url.startsWith(
          "https://ops-external-watchdog.rosemallow95.workers.dev/",
        )
      ) {
        opsBodies.push(JSON.parse(init!.body as string));
        return Promise.resolve(new Response('{"ok":true}', { status: 202 }));
      }
      if (url.includes("/rest/v1/payment")) {
        return Promise.resolve(
          new Response(
            JSON.stringify({ id: 1, amount_krw: 5000, status: "DONE" }),
            {
              status: 200,
              headers: { "content-type": "application/json" },
            },
          ),
        );
      }
      if (url.includes("/rest/v1/rpc/credit_purchase")) {
        return Promise.resolve(
          new Response(
            JSON.stringify([
              {
                purchase_id: 1,
                cheer_id: 2,
                member_id: "m",
                goal_title: "g",
                display_name: "d",
              },
            ]),
            { status: 200, headers: { "content-type": "application/json" } },
          ),
        );
      }
      if (url.includes("/rest/v1/rpc/lease_payment_conversion")) {
        return Promise.resolve(
          new Response(
            JSON.stringify([{
              eligible: true,
              lease_token: "lease-order-77",
              event_id: "haenael-purchase:order-77",
              expires_at: "2099-01-01T00:00:00.000Z",
              delivery_state: "pending",
            }]),
            {
              status: 200,
              headers: { "content-type": "application/json" },
            },
          ),
        );
      }
      return Promise.resolve(new Response("{}", { status: 404 }));
    }) as typeof fetch;

    const waits: Promise<unknown>[] = [];
    (globalThis as unknown as { EdgeRuntime: unknown }).EdgeRuntime = {
      waitUntil: (p: Promise<unknown>) => waits.push(p),
    };
    try {
      const res = await handleTossConfirm(
        new Request("https://f.test/toss-confirm", {
          method: "POST",
          headers: {
            Authorization: "Bearer x",
            "content-type": "application/json",
          },
          body: JSON.stringify({
            paymentKey: "pk",
            orderId: "order-77",
            amount: 5000,
          }),
        }),
      );
      assertEquals(res.status, 200);
      const body = await res.json();
      assertEquals(body.idempotent, true);
      assertEquals(body.conversionLease, {
        leaseToken: "lease-order-77",
        eventId: "haenael-purchase:order-77",
        expiresAt: "2099-01-01T00:00:00.000Z",
      });
      await Promise.all(waits);
      assertEquals(waits.length, 1);
      assertEquals(opsBodies.length, 1);
      assertEquals(opsBodies[0].idempotency_key, "pay:haenael-ge:order-77");
      assertEquals(opsBodies[0].amount, 5000);
      assertEquals(opsBodies[0].kind, "pay");
    } finally {
      globalThis.fetch = realFetch;
    }
  },
);

Deno.test(
  "브라우저 ack action은 거부하고 service-role RPC를 호출하지 않는다",
  async () => {
    setPaymentTestEnv();
    const realFetch = globalThis.fetch;
    const rpcBodies: Record<string, unknown>[] = [];
    globalThis.fetch = ((input: Request | URL | string, init?: RequestInit) => {
      const url = typeof input === "string"
        ? input
        : input instanceof URL
        ? input.href
        : input.url;
      if (url.includes("/rest/v1/rpc/ack_payment_conversion")) {
        rpcBodies.push(JSON.parse(String(init?.body)));
      }
      return Promise.resolve(new Response("{}", { status: 404 }));
    }) as typeof fetch;

    try {
      const response = await handleTossConfirm(
        new Request("https://f.test/toss-confirm", {
          method: "POST",
          headers: {
            Authorization: "Bearer test",
            "content-type": "application/json",
          },
          body: JSON.stringify({
            action: "ack_conversion",
            orderId: "order-ack",
            paymentKey: "payment-key-ack",
            leaseToken: "lease-ack",
            eventId: "haenael-purchase:order-ack",
          }),
        }),
      );
      assertEquals(response.status, 400);
      assertEquals(await response.json(), {
        error: { code: "validation_error" },
      });
      assertEquals(rpcBodies.length, 0);
    } finally {
      globalThis.fetch = realFetch;
    }
  },
);

Deno.test("ack 응답 유실 뒤 lease 조회는 sent terminal 상태를 반환", async () => {
  setPaymentTestEnv();
  const realFetch = globalThis.fetch;
  globalThis.fetch = ((input: Request | URL | string) => {
    const url = typeof input === "string"
      ? input
      : input instanceof URL
      ? input.href
      : input.url;
    if (url.includes("/rest/v1/rpc/lease_payment_conversion")) {
      return Promise.resolve(
        new Response(
          JSON.stringify([{
            eligible: false,
            lease_token: null,
            event_id: "haenael-purchase:order-sent",
            expires_at: null,
            delivery_state: "sent",
          }]),
          {
            status: 200,
            headers: { "content-type": "application/json" },
          },
        ),
      );
    }
    return Promise.resolve(new Response("{}", { status: 404 }));
  }) as typeof fetch;

  try {
    const response = await handleTossConfirm(
      new Request("https://f.test/toss-confirm", {
        method: "POST",
        headers: {
          Authorization: "Bearer test",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          action: "lease_conversion",
          orderId: "order-sent",
          paymentKey: "payment-key-sent",
        }),
      }),
    );
    assertEquals(response.status, 200);
    assertEquals(await response.json(), {
      conversionLease: null,
      conversionDelivery: { state: "sent" },
    });
  } finally {
    globalThis.fetch = realFetch;
  }
});

function setPaymentTestEnv() {
  Deno.env.set("PAYMENTS_ENABLED", "true");
  Deno.env.set("SUPABASE_URL", "https://sb.test");
  Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "svc");
  Deno.env.set("TOSS_SECRET_KEY", "test_sk_contract");
  Deno.env.delete("SLACK_FEEDBACK_WEBHOOK_URL");
  Deno.env.delete("SLACK_WEBHOOK_URL");
  Deno.env.delete("OPS_EVENT_URL");
  Deno.env.delete("OPS_EVENT_TOKEN");
}

function paymentRequest(orderId: string, paymentKey: string, amount: number) {
  return new Request("https://f.test/toss-confirm", {
    method: "POST",
    headers: {
      Authorization: "Bearer test",
      "content-type": "application/json",
    },
    body: JSON.stringify({ orderId, paymentKey, amount }),
  });
}

async function assertAcceptedPayment(
  method: string,
  easyPay?: { provider: string; amount: number; discountAmount: number },
) {
  setPaymentTestEnv();
  const realFetch = globalThis.fetch;
  const rpcBodies: Record<string, unknown>[] = [];
  const requestedUrls: string[] = [];
  const orderId = `hnl_${method === "카드" ? "card" : "easy_pay"}`;
  const paymentKey = `payment_key_${method === "카드" ? "card" : "easy_pay"}`;

  globalThis.fetch = ((input: Request | URL | string, init?: RequestInit) => {
    const url = typeof input === "string"
      ? input
      : input instanceof URL
      ? input.href
      : input.url;
    requestedUrls.push(url);
    if (url.includes("/rest/v1/payment?")) {
      return Promise.resolve(
        new Response(
          JSON.stringify({ id: 10, amount_krw: 3000, status: "READY" }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      );
    }
    if (url.endsWith("/v1/payments/confirm")) {
      return Promise.resolve(
        new Response(
          JSON.stringify({
            paymentKey,
            orderId,
            status: "DONE",
            totalAmount: 3000,
            method,
            ...(easyPay ? { easyPay } : {}),
            approvedAt: "2026-11-25T18:00:00+09:00",
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      );
    }
    if (url.includes("/rest/v1/rpc/credit_purchase")) {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      rpcBodies.push(body);
      return Promise.resolve(
        new Response(
          JSON.stringify([{
            purchase_id: 10,
            cheer_id: 43,
            member_id: "member-owner",
            goal_title: "운동 해낼게",
            display_name: "이다솔",
          }]),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      );
    }
    if (url.includes("/rest/v1/rpc/lease_payment_conversion")) {
      return Promise.resolve(
        new Response(
          JSON.stringify([{
            eligible: false,
            delivery_state: "sent",
            lease_token: null,
            event_id: null,
            expires_at: null,
          }]),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      );
    }
    return Promise.resolve(new Response("{}", { status: 404 }));
  }) as typeof fetch;

  try {
    const response = await handleTossConfirm(
      paymentRequest(orderId, paymentKey, 3000),
    );
    assertEquals(response.status, 200);
    assertEquals(rpcBodies.length, 2);
    const creditBody = rpcBodies.find((body) => body.p_action === "CREDIT");
    assertEquals(
      (creditBody?.p_payload as Record<string, unknown> | undefined)?.method,
      method,
    );
    assertEquals(
      requestedUrls.some((url) =>
        url.endsWith(`/v1/payments/${paymentKey}/cancel`)
      ),
      false,
    );
    assertEquals(
      requestedUrls.some((url) => /\/rest\/v1\/goal(?:\?|$)/.test(url)),
      false,
    );
  } finally {
    globalThis.fetch = realFetch;
  }
}

Deno.test("PAY-METHOD-01 카드 승인은 응원과 원장에 확정한다", async () => {
  await assertAcceptedPayment("카드");
});

Deno.test("PAY-METHOD-02 카카오페이 간편결제 승인은 응원과 원장에 확정한다", async () => {
  await assertAcceptedPayment("간편결제", {
    provider: "카카오페이",
    amount: 3000,
    discountAmount: 0,
  });
});

Deno.test("PAY-METHOD-03 네이버페이 간편결제 승인은 응원과 원장에 확정한다", async () => {
  await assertAcceptedPayment("간편결제", {
    provider: "네이버페이",
    amount: 3000,
    discountAmount: 0,
  });
});

Deno.test("PAY-METHOD-04 토스페이 간편결제 승인은 응원과 원장에 확정한다", async () => {
  await assertAcceptedPayment("EASY_PAY", {
    provider: "TOSS_PAY",
    amount: 3000,
    discountAmount: 0,
  });
});

Deno.test(
  "PAY-CONFIRM-CLOSED-GOAL-01 목표 마감 여부를 재조회하지 않고 승인된 READY 주문을 확정한다",
  async () => {
    await assertAcceptedPayment("카드");
  },
);

Deno.test("PAY-STATE-01 FAILED·CANCELED 새로고침은 Toss 승인을 다시 호출하지 않는다", async () => {
  for (
    const [status, code] of [
      ["FAILED", "payment_failed"],
      ["CANCELED", "payment_canceled"],
    ] as const
  ) {
    setPaymentTestEnv();
    const realFetch = globalThis.fetch;
    const calledUrls: string[] = [];
    globalThis.fetch = ((input: Request | URL | string) => {
      const url = typeof input === "string"
        ? input
        : input instanceof URL
        ? input.href
        : input.url;
      calledUrls.push(url);
      if (url.includes("/rest/v1/payment?")) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              id: 7,
              amount_krw: 3000,
              status,
              payment_key: `payment-key-${status.toLowerCase()}`,
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          ),
        );
      }
      return Promise.resolve(new Response("{}", { status: 404 }));
    }) as typeof fetch;

    try {
      const response = await handleTossConfirm(paymentRequest(
        `order-${status.toLowerCase()}`,
        `payment-key-${status.toLowerCase()}`,
        3000,
      ));
      assertEquals(response.status, 409);
      assertEquals(await response.json(), { error: { code } });
      assertEquals(
        calledUrls.some((url) => url.endsWith("/v1/payments/confirm")),
        false,
      );
    } finally {
      globalThis.fetch = realFetch;
    }
  }
});

Deno.test(
  "PAY-METHOD-05 허용 목록 밖 간편결제는 취소하고 CANCELED로 기록한다",
  async () => {
    setPaymentTestEnv();
    const realFetch = globalThis.fetch;
    const rpcBodies: Record<string, unknown>[] = [];
    const creditActions: string[] = [];
    const orderId = "hnl_non_card_2000";
    const paymentKey = "payment_key_non_card_2000";

    globalThis.fetch = ((input: Request | URL | string, init?: RequestInit) => {
      const url = typeof input === "string"
        ? input
        : input instanceof URL
        ? input.href
        : input.url;
      if (url.includes("/rest/v1/payment?")) {
        return Promise.resolve(
          new Response(
            JSON.stringify({ id: 1, amount_krw: 2000, status: "READY" }),
            {
              status: 200,
              headers: { "content-type": "application/json" },
            },
          ),
        );
      }
      if (url.endsWith("/v1/payments/confirm")) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              paymentKey,
              orderId,
              status: "DONE",
              totalAmount: 2000,
              method: "간편결제",
              easyPay: {
                provider: "PAYCO",
                amount: 2000,
                discountAmount: 0,
              },
              approvedAt: "2026-10-30T00:00:00Z",
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          ),
        );
      }
      if (url.endsWith(`/v1/payments/${paymentKey}/cancel`)) {
        return Promise.resolve(
          new Response(JSON.stringify({ paymentKey, status: "CANCELED" }), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
        );
      }
      if (url.includes("/rest/v1/rpc/credit_purchase")) {
        creditActions.push(String(JSON.parse(String(init?.body)).p_action));
        return Promise.resolve(
          new Response(JSON.stringify([{ operation_status: "VERIFYING" }]), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
        );
      }
      if (url.includes("/rest/v1/rpc/record_payment_compensation")) {
        rpcBodies.push(JSON.parse(String(init?.body)));
        return Promise.resolve(
          new Response(
            JSON.stringify([{ payment_id: 1, status: "CANCELED" }]),
            {
              status: 200,
              headers: { "content-type": "application/json" },
            },
          ),
        );
      }
      return Promise.resolve(new Response("{}", { status: 404 }));
    }) as typeof fetch;

    try {
      const response = await handleTossConfirm(
        paymentRequest(orderId, paymentKey, 2000),
      );
      assertEquals(response.status, 400);
      assertEquals(await response.json(), {
        error: { code: "unsupported_payment_method" },
      });
      assertEquals(rpcBodies.length, 1);
      assertEquals(rpcBodies[0].p_target_status, "CANCELED");
      assertEquals(rpcBodies[0].p_payment_key, paymentKey);
      assertEquals(rpcBodies[0].p_amount_krw, 2000);
      assertEquals(creditActions, ["BEGIN", "CANCELED"]);
    } finally {
      globalThis.fetch = realFetch;
    }
  },
);

Deno.test(
  "TC-APP-R8-M2 네트워크 응답 유실은 VERIFYING을 보존해 웹훅 복구를 허용한다",
  async () => {
    setPaymentTestEnv();
    const realFetch = globalThis.fetch;
    const actions: string[] = [];
    globalThis.fetch = ((input: Request | URL | string, init?: RequestInit) => {
      const url = typeof input === "string"
        ? input
        : input instanceof URL
        ? input.href
        : input.url;
      if (url.includes("/rest/v1/payment?")) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              id: 31,
              amount_krw: 1000,
              status: "READY",
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          ),
        );
      }
      if (url.includes("/rest/v1/rpc/credit_purchase")) {
        actions.push(String(JSON.parse(String(init?.body)).p_action));
        return Promise.resolve(
          new Response(
            JSON.stringify([{ operation_status: "VERIFYING" }]),
            { status: 200, headers: { "content-type": "application/json" } },
          ),
        );
      }
      if (url.endsWith("/v1/payments/confirm")) {
        return Promise.reject(new TypeError("connection reset after request"));
      }
      return Promise.resolve(new Response("{}", { status: 404 }));
    }) as typeof fetch;
    try {
      const response = await handleTossConfirm(
        paymentRequest("round8-network-loss", "round8-network-key", 1000),
      );
      assertEquals(response.status, 502);
      assertEquals(actions, ["BEGIN"]);
    } finally {
      globalThis.fetch = realFetch;
    }
  },
);

Deno.test(
  "TC-APP-R8-M3 공급자가 명시적으로 거절한 주문은 CANCELED로 종결한다",
  async () => {
    setPaymentTestEnv();
    const realFetch = globalThis.fetch;
    const actions: string[] = [];
    globalThis.fetch = ((input: Request | URL | string, init?: RequestInit) => {
      const url = typeof input === "string"
        ? input
        : input instanceof URL
        ? input.href
        : input.url;
      if (url.includes("/rest/v1/payment?")) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              id: 32,
              amount_krw: 1000,
              status: "READY",
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          ),
        );
      }
      if (url.includes("/rest/v1/rpc/credit_purchase")) {
        actions.push(String(JSON.parse(String(init?.body)).p_action));
        return Promise.resolve(
          new Response(
            JSON.stringify([{ operation_status: "VERIFYING" }]),
            { status: 200, headers: { "content-type": "application/json" } },
          ),
        );
      }
      if (url.endsWith("/v1/payments/confirm")) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              code: "NOT_FOUND_PAYMENT_SESSION",
              message: "존재하지 않는 결제 정보입니다.",
            }),
            { status: 400, headers: { "content-type": "application/json" } },
          ),
        );
      }
      return Promise.resolve(new Response("{}", { status: 404 }));
    }) as typeof fetch;
    try {
      const response = await handleTossConfirm(
        paymentRequest("round8-rejected", "round8-rejected-key", 1000),
      );
      assertEquals(response.status, 502);
      assertEquals(actions, ["BEGIN", "CANCELED"]);
    } finally {
      globalThis.fetch = realFetch;
    }
  },
);

Deno.test(
  "TC-APP-R8-M3 DONE이 아닌 승인 응답은 CANCELED로 종결한다",
  async () => {
    setPaymentTestEnv();
    const realFetch = globalThis.fetch;
    const actions: string[] = [];
    const orderId = "round8-not-done";
    const paymentKey = "round8-not-done-key";
    globalThis.fetch = ((input: Request | URL | string, init?: RequestInit) => {
      const url = typeof input === "string"
        ? input
        : input instanceof URL
        ? input.href
        : input.url;
      if (url.includes("/rest/v1/payment?")) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              id: 33,
              amount_krw: 1000,
              status: "READY",
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          ),
        );
      }
      if (url.includes("/rest/v1/rpc/credit_purchase")) {
        actions.push(String(JSON.parse(String(init?.body)).p_action));
        return Promise.resolve(
          new Response(
            JSON.stringify([{ operation_status: "VERIFYING" }]),
            { status: 200, headers: { "content-type": "application/json" } },
          ),
        );
      }
      if (url.endsWith("/v1/payments/confirm")) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              paymentKey,
              orderId,
              status: "WAITING_FOR_DEPOSIT",
              totalAmount: 1000,
              method: "카드",
              approvedAt: "2026-12-05T00:00:00Z",
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          ),
        );
      }
      return Promise.resolve(new Response("{}", { status: 404 }));
    }) as typeof fetch;
    try {
      const response = await handleTossConfirm(
        paymentRequest(orderId, paymentKey, 1000),
      );
      assertEquals(response.status, 400);
      assertEquals(actions, ["BEGIN", "CANCELED"]);
    } finally {
      globalThis.fetch = realFetch;
    }
  },
);

Deno.test(
  "PAY-COMP-01 미지원 수단 취소 실패 → 감사 기록과 즉시 운영 알림",
  async () => {
    setPaymentTestEnv();
    Deno.env.set(
      "SLACK_FEEDBACK_WEBHOOK_URL",
      "https://hooks.slack.test/feedback",
    );
    Deno.env.set("SLACK_WEBHOOK_URL", "https://hooks.slack.test/payment");
    const realFetch = globalThis.fetch;
    const rpcBodies: Record<string, unknown>[] = [];
    const slackBodies: Record<string, unknown>[] = [];
    const orderId = "hnl_non_card_failed";
    const paymentKey = "payment_key_non_card_failed";

    globalThis.fetch = ((input: Request | URL | string, init?: RequestInit) => {
      const url = typeof input === "string"
        ? input
        : input instanceof URL
        ? input.href
        : input.url;
      if (url.includes("/rest/v1/payment?")) {
        return Promise.resolve(
          new Response(
            JSON.stringify({ id: 2, amount_krw: 3000, status: "READY" }),
            {
              status: 200,
              headers: { "content-type": "application/json" },
            },
          ),
        );
      }
      if (url.endsWith("/v1/payments/confirm")) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              paymentKey,
              orderId,
              status: "DONE",
              totalAmount: 3000,
              method: "가상계좌",
              approvedAt: "2026-10-30T00:00:00Z",
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          ),
        );
      }
      if (url.endsWith(`/v1/payments/${paymentKey}/cancel`)) {
        return Promise.resolve(
          new Response(JSON.stringify({ message: "vendor failure" }), {
            status: 500,
            headers: { "content-type": "application/json" },
          }),
        );
      }
      if (url.includes("/rest/v1/rpc/credit_purchase")) {
        return Promise.resolve(
          new Response(JSON.stringify([{ operation_status: "VERIFYING" }]), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
        );
      }
      if (url.includes("/rest/v1/rpc/record_payment_compensation")) {
        rpcBodies.push(JSON.parse(String(init?.body)));
        return Promise.resolve(
          new Response(JSON.stringify([{ payment_id: 2, status: "FAILED" }]), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
        );
      }
      if (url === "https://hooks.slack.test/payment") {
        slackBodies.push(JSON.parse(String(init?.body)));
        return Promise.resolve(new Response("ok", { status: 200 }));
      }
      return Promise.resolve(new Response("{}", { status: 404 }));
    }) as typeof fetch;

    try {
      const response = await handleTossConfirm(
        paymentRequest(orderId, paymentKey, 3000),
      );
      assertEquals(response.status, 502);
      assertEquals(await response.json(), {
        error: { code: "manual_reconcile_required" },
      });
      assertEquals(rpcBodies.length, 1);
      assertEquals(rpcBodies[0].p_target_status, "FAILED");
      assertEquals(rpcBodies[0].p_payment_key, paymentKey);
      assertEquals(slackBodies.length, 1);
      const alertText = String(slackBodies[0].text);
      assertEquals(alertText.includes(orderId), true);
      assertEquals(alertText.includes("3000"), true);
      assertEquals(alertText.includes("payment_reconcile_failed"), true);
    } finally {
      globalThis.fetch = realFetch;
      Deno.env.delete("SLACK_FEEDBACK_WEBHOOK_URL");
      Deno.env.delete("SLACK_WEBHOOK_URL");
    }
  },
);

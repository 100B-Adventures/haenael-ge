// Round 9 Toss approval recovery contracts stay separate from the legacy route suite.
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { isSupportedCheerPaymentMethod } from "../_shared/toss.ts";
import { handleTossWebhook } from "../_shared/toss-webhook-handler.ts";
import { handleTossConfirm } from "./index.ts";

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

Deno.test(
  "TC-APP-R9-N1 응답 유실 → ALREADY_PROCESSED_PAYMENT → DONE 웹훅은 적립을 완료한다",
  async () => {
    setPaymentTestEnv();
    const realFetch = globalThis.fetch;
    const actions: string[] = [];
    const orderId = "round9-response-loss";
    const paymentKey = "round9-response-loss-key";
    let confirmAttempts = 0;
    let operationStatus = "NONE";
    let cheerCount = 0;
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
              id: 91,
              amount_krw: 1000,
              status: "READY",
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          ),
        );
      }
      if (url.includes("/rest/v1/rpc/credit_purchase")) {
        const action = String(JSON.parse(String(init?.body)).p_action);
        actions.push(action);
        if (action === "BEGIN" && operationStatus === "NONE") {
          operationStatus = "VERIFYING";
        }
        return Promise.resolve(
          new Response(
            JSON.stringify([{ operation_status: operationStatus }]),
            { status: 200, headers: { "content-type": "application/json" } },
          ),
        );
      }
      if (url.endsWith("/v1/payments/confirm")) {
        confirmAttempts += 1;
        if (confirmAttempts === 1) {
          return Promise.reject(new TypeError("response lost after approval"));
        }
        return Promise.resolve(
          new Response(
            JSON.stringify({
              code: "ALREADY_PROCESSED_PAYMENT",
              message: "already processed",
            }),
            { status: 400, headers: { "content-type": "application/json" } },
          ),
        );
      }
      if (url.endsWith(`/v1/payments/${paymentKey}`)) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              code: "FAILED_INTERNAL_SYSTEM_PROCESSING",
            }),
            { status: 500, headers: { "content-type": "application/json" } },
          ),
        );
      }
      return Promise.resolve(new Response("{}", { status: 404 }));
    }) as typeof fetch;

    try {
      const first = await handleTossConfirm(
        paymentRequest(orderId, paymentKey, 1000),
      );
      const retry = await handleTossConfirm(
        paymentRequest(orderId, paymentKey, 1000),
      );
      assertEquals(first.status, 502);
      assertEquals(retry.status, 502);
      assertEquals(actions, ["BEGIN", "BEGIN"]);

      const webhook = await handleTossWebhook(
        new Request("https://f.test/toss-webhook/round9-token", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            eventType: "PAYMENT_STATUS_CHANGED",
            data: { paymentKey, orderId, totalAmount: 1000, status: "DONE" },
          }),
        }),
        {
          expectedToken: "round9-token",
          requireMerchantId: false,
          requireTransmissionId: false,
          supabase: {
            rpc(name, args) {
              if (name === "credit_purchase") {
                const action = String(args.p_action);
                actions.push(action);
                if (action === "CREDIT" && operationStatus !== "CREDITED") {
                  operationStatus = "CREDITED";
                  cheerCount += 1;
                }
              }
              return Promise.resolve({ data: null, error: null });
            },
          },
          toss: {
            getPayment: () =>
              Promise.resolve({
                paymentKey,
                orderId,
                mId: "round9-mid",
                status: "DONE",
                totalAmount: 1000,
                method: "CARD",
                approvedAt: "2026-12-10T00:00:00+09:00",
              }),
            cancelPayment: () => Promise.resolve({ status: "CANCELED" }),
          },
          isSupportedCheerPaymentMethod,
          sendSlackAlert: () => Promise.resolve(true),
        },
      );
      assertEquals(webhook.status, 200);
      assertEquals(actions, ["BEGIN", "BEGIN", "BEGIN", "CREDIT"]);
      assertEquals(operationStatus, "CREDITED");
      assertEquals(cheerCount, 1);
    } finally {
      globalThis.fetch = realFetch;
    }
  },
);

Deno.test(
  "TC-APP-R9-N1 PROVIDER_ERROR 뒤 재시도는 VERIFYING에서 DONE 적립으로 진행한다",
  async () => {
    setPaymentTestEnv();
    const realFetch = globalThis.fetch;
    const actions: string[] = [];
    const orderId = "round9-provider-retry";
    const paymentKey = "round9-provider-retry-key";
    let confirmAttempts = 0;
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
              id: 92,
              amount_krw: 1000,
              status: "READY",
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          ),
        );
      }
      if (url.includes("/rest/v1/rpc/credit_purchase")) {
        const action = String(JSON.parse(String(init?.body)).p_action);
        actions.push(action);
        return Promise.resolve(
          new Response(
            JSON.stringify(
              action === "CREDIT"
                ? [{
                  purchase_id: 92,
                  cheer_id: 192,
                  member_id: "member-round9",
                  goal_title: "재시도 목표",
                  display_name: "응원자",
                }]
                : [{ operation_status: "VERIFYING" }],
            ),
            {
              status: 200,
              headers: { "content-type": "application/json" },
            },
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
      if (url.endsWith("/v1/payments/confirm")) {
        confirmAttempts += 1;
        if (confirmAttempts === 1) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                code: "PROVIDER_ERROR",
                message: "temporary provider error",
              }),
              { status: 400, headers: { "content-type": "application/json" } },
            ),
          );
        }
        return Promise.resolve(
          new Response(
            JSON.stringify({
              paymentKey,
              orderId,
              status: "DONE",
              totalAmount: 1000,
              method: "CARD",
              approvedAt: "2026-12-10T00:01:00+09:00",
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          ),
        );
      }
      if (url.endsWith(`/v1/payments/${paymentKey}`)) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              code: "FAILED_INTERNAL_SYSTEM_PROCESSING",
            }),
            { status: 500, headers: { "content-type": "application/json" } },
          ),
        );
      }
      return Promise.resolve(new Response("{}", { status: 404 }));
    }) as typeof fetch;

    try {
      const first = await handleTossConfirm(
        paymentRequest(orderId, paymentKey, 1000),
      );
      const retry = await handleTossConfirm(
        paymentRequest(orderId, paymentKey, 1000),
      );
      assertEquals(first.status, 502);
      assertEquals(retry.status, 200);
      assertEquals(actions, ["BEGIN", "BEGIN", "CREDIT"]);
    } finally {
      globalThis.fetch = realFetch;
    }
  },
);

Deno.test(
  "TC-APP-R9-N1 동시 새로고침은 DONE 조회와 승인 응답을 모두 멱등 적립한다",
  async () => {
    setPaymentTestEnv();
    const realFetch = globalThis.fetch;
    const actions: string[] = [];
    const orderId = "round9-concurrent-refresh";
    const paymentKey = "round9-concurrent-refresh-key";
    let confirmAttempts = 0;
    let creditAttempts = 0;
    let phoneLookups = 0;
    const donePayment = {
      paymentKey,
      orderId,
      mId: "round9-mid",
      status: "DONE",
      totalAmount: 1000,
      method: "CARD",
      approvedAt: "2026-12-10T00:02:00+09:00",
    };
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
              id: 93,
              amount_krw: 1000,
              status: "READY",
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          ),
        );
      }
      if (url.includes("/rest/v1/rpc/credit_purchase")) {
        const action = String(JSON.parse(String(init?.body)).p_action);
        actions.push(action);
        if (action === "CREDIT") creditAttempts += 1;
        return Promise.resolve(
          new Response(
            JSON.stringify(
              action === "CREDIT"
                ? [{
                  purchase_id: 93,
                  cheer_id: 193,
                  member_id: "member-round9",
                  goal_title: "동시 목표",
                  display_name: "응원자",
                  is_replay: creditAttempts > 1,
                }]
                : [{ operation_status: "VERIFYING" }],
            ),
            {
              status: 200,
              headers: { "content-type": "application/json" },
            },
          ),
        );
      }
      if (url.includes("/rest/v1/member?")) {
        phoneLookups += 1;
        return Promise.resolve(
          new Response(JSON.stringify({ phone: null }), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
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
      if (url.endsWith("/v1/payments/confirm")) {
        confirmAttempts += 1;
        return confirmAttempts === 1
          ? Promise.resolve(
            new Response(JSON.stringify(donePayment), {
              status: 200,
              headers: { "content-type": "application/json" },
            }),
          )
          : Promise.resolve(
            new Response(
              JSON.stringify({
                code: "ALREADY_PROCESSED_PAYMENT",
                message: "already processed",
              }),
              { status: 400, headers: { "content-type": "application/json" } },
            ),
          );
      }
      if (url.endsWith(`/v1/payments/${paymentKey}`)) {
        return Promise.resolve(
          new Response(JSON.stringify(donePayment), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
        );
      }
      return Promise.resolve(new Response("{}", { status: 404 }));
    }) as typeof fetch;

    try {
      const responses = await Promise.all([
        handleTossConfirm(paymentRequest(orderId, paymentKey, 1000)),
        handleTossConfirm(paymentRequest(orderId, paymentKey, 1000)),
      ]);
      assertEquals(responses.map((response) => response.status), [200, 200]);
      assertEquals(actions.filter((action) => action === "CANCELED").length, 0);
      assertEquals(actions.filter((action) => action === "BEGIN").length, 2);
      assertEquals(actions.filter((action) => action === "CREDIT").length, 2);
      assertEquals(phoneLookups, 1);
    } finally {
      globalThis.fetch = realFetch;
    }
  },
);

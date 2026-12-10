import { afterEach, describe, expect, it, vi } from "vitest";
import { isSupportedCheerPaymentMethod, TossClient } from "./toss";
import {
  handleTossWebhook,
  type TossPaymentResponse,
  type TossWebhookDeps,
} from "./toss-webhook-handler";

const TOKEN = "security-webhook-token";
const MID = "merchant-security";
const PAYMENT_KEY = "payment-security";

function payment(
  overrides: Partial<TossPaymentResponse> = {},
): TossPaymentResponse {
  return {
    paymentKey: PAYMENT_KEY,
    orderId: "order-security",
    mId: MID,
    status: "DONE",
    totalAmount: 3000,
    method: "카드",
    approvedAt: "2026-10-06T00:00:00+09:00",
    ...overrides,
  };
}

function request(
  data: Record<string, unknown>,
  transmissionId: string | null = "transmission-security",
): Request {
  const headers = new Headers({ "Content-Type": "application/json" });
  if (transmissionId) {
    headers.set("tosspayments-webhook-transmission-id", transmissionId);
  }
  return new Request(
    `https://example.supabase.co/functions/v1/toss-webhook/${TOKEN}`,
    {
      method: "POST",
      headers,
      body: JSON.stringify({ eventType: "PAYMENT_STATUS_CHANGED", data }),
    },
  );
}

function deps(overrides: Partial<TossWebhookDeps> = {}) {
  const rpc = vi.fn((name: string) => {
    if (name === "claim_toss_webhook") {
      return Promise.resolve({ data: "claimed", error: null });
    }
    return Promise.resolve({ data: null, error: null });
  });
  const getPayment = vi.fn().mockResolvedValue(payment());
  const cancelPayment = vi.fn().mockResolvedValue({ status: "CANCELED" });
  const base: TossWebhookDeps = {
    expectedToken: TOKEN,
    requireMerchantId: true,
    requireTransmissionId: true,
    supabase: { rpc },
    toss: { getPayment, cancelPayment },
    isSupportedCheerPaymentMethod,
    sendSlackAlert: vi.fn().mockResolvedValue(true),
    ...overrides,
  };
  return { base, rpc, getPayment };
}

describe("Toss 웹훅 보안 경계", () => {
  it("PAY-NEG-04 mId가 등록 상점과 다르면 결제 상태 전이를 거부한다", async () => {
    const test = deps({
      toss: {
        getPayment: vi.fn().mockResolvedValue(payment({ mId: "other-mid" })),
        cancelPayment: vi.fn().mockResolvedValue({ status: "CANCELED" }),
      },
    });

    const response = await handleTossWebhook(
      request({ paymentKey: PAYMENT_KEY, mId: MID }),
      test.base,
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "payload_mismatch" });
    expect(test.rpc).not.toHaveBeenCalledWith(
      "credit_purchase",
      expect.anything(),
    );
    expect(test.rpc).toHaveBeenCalledWith("release_toss_webhook", {
      p_transmission_id: "transmission-security",
    });
  });

  it("PAY-NEG-05 transmission-id가 없으면 Toss 조회 전에 거부한다", async () => {
    const test = deps();
    const response = await handleTossWebhook(
      request({ paymentKey: PAYMENT_KEY }, null),
      test.base,
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: "transmission_id_required",
    });
    expect(test.getPayment).not.toHaveBeenCalled();
  });

  it("PAY-NEG-06 처리 완료 transmission-id 재전송은 상태 전이를 반복하지 않는다", async () => {
    const test = deps();
    test.rpc.mockResolvedValueOnce({ data: "processed", error: null });

    const response = await handleTossWebhook(
      request({ paymentKey: PAYMENT_KEY }),
      test.base,
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ processed: true, duplicate: true });
    expect(test.getPayment).not.toHaveBeenCalled();
    expect(test.rpc).not.toHaveBeenCalledWith(
      "credit_purchase",
      expect.anything(),
    );
  });

  it("PAY-OK-01 일치하는 mId와 유일 transmission-id만 상태 전이하고 완료 처리한다", async () => {
    const test = deps();
    const response = await handleTossWebhook(
      request({ paymentKey: PAYMENT_KEY, mId: MID }),
      test.base,
    );

    expect(response.status).toBe(200);
    expect(test.rpc).toHaveBeenCalledWith(
      "credit_purchase",
      expect.objectContaining({
        p_action: "CREDIT",
        p_channel: "WEB_TOSS",
        p_reference: "order-security",
      }),
    );
    expect(test.rpc).toHaveBeenCalledWith("complete_toss_webhook", {
      p_transmission_id: "transmission-security",
    });
  });

  it("PAY-OK-04 웹훅이 먼저 적립해도 응원 도착 알림을 한 번 요청한다", async () => {
    const notifyCheerReceived = vi.fn().mockResolvedValue(undefined);
    const rpc = vi.fn((name: string, args: Record<string, unknown>) => {
      if (name === "claim_toss_webhook") {
        return Promise.resolve({ data: "claimed", error: null });
      }
      if (name === "credit_purchase" && args.p_action === "BEGIN") {
        return Promise.resolve({
          data: [{ operation_status: "VERIFYING" }],
          error: null,
        });
      }
      if (name === "credit_purchase" && args.p_action === "CREDIT") {
        return Promise.resolve({
          data: [{
            operation_status: "CREDITED",
            member_id: "00000000-0000-0000-0000-000000000099",
            display_name: "응원자",
            goal_title: "알림 목표",
            is_replay: false,
          }],
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: null });
    });
    const test = deps({ supabase: { rpc }, notifyCheerReceived });

    const response = await handleTossWebhook(
      request({ paymentKey: PAYMENT_KEY, mId: MID }),
      test.base,
    );

    expect(response.status).toBe(200);
    expect(notifyCheerReceived).toHaveBeenCalledOnce();
    expect(notifyCheerReceived).toHaveBeenCalledWith({
      memberId: "00000000-0000-0000-0000-000000000099",
      displayName: "응원자",
      goalTitle: "알림 목표",
    });
  });

  it("PAY-OK-05 확인 화면이 먼저 알린 재생 적립은 웹훅에서 다시 알리지 않는다", async () => {
    const notifyCheerReceived = vi.fn().mockResolvedValue(undefined);
    const rpc = vi.fn((name: string, args: Record<string, unknown>) => {
      if (name === "claim_toss_webhook") {
        return Promise.resolve({ data: "claimed", error: null });
      }
      if (name === "credit_purchase" && args.p_action === "BEGIN") {
        return Promise.resolve({
          data: [{ operation_status: "VERIFYING" }],
          error: null,
        });
      }
      if (name === "credit_purchase" && args.p_action === "CREDIT") {
        return Promise.resolve({
          data: [{
            operation_status: "CREDITED",
            member_id: "00000000-0000-0000-0000-000000000099",
            display_name: "응원자",
            goal_title: "알림 목표",
            is_replay: true,
          }],
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: null });
    });
    const test = deps({ supabase: { rpc }, notifyCheerReceived });

    const response = await handleTossWebhook(
      request({ paymentKey: PAYMENT_KEY, mId: MID }),
      test.base,
    );

    expect(response.status).toBe(200);
    expect(notifyCheerReceived).not.toHaveBeenCalled();
  });

  it("PAY-OK-03 이미 CANCELED인 적립 작업의 늦은 DONE은 공급자 결제를 취소한다", async () => {
    const rpc = vi.fn((name: string, args: Record<string, unknown>) => {
      if (name === "claim_toss_webhook") {
        return Promise.resolve({ data: "claimed", error: null });
      }
      if (name === "credit_purchase" && args.p_action === "BEGIN") {
        return Promise.resolve({
          data: [{ operation_status: "CANCELED" }],
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: null });
    });
    const cancelPayment = vi.fn().mockResolvedValue({ status: "CANCELED" });
    const test = deps({
      supabase: { rpc },
      toss: {
        getPayment: vi.fn().mockResolvedValue(payment()),
        cancelPayment,
      },
    });

    const response = await handleTossWebhook(
      request({ paymentKey: PAYMENT_KEY, mId: MID }),
      test.base,
    );

    expect(response.status).toBe(200);
    expect(cancelPayment).toHaveBeenCalledWith(
      PAYMENT_KEY,
      "해낼게에서 이미 종결된 주문의 늦은 승인 자동 취소",
    );
    expect(rpc).toHaveBeenCalledWith(
      "record_payment_compensation",
      expect.objectContaining({ p_target_status: "CANCELED" }),
    );
    expect(rpc).not.toHaveBeenCalledWith(
      "credit_purchase",
      expect.objectContaining({ p_action: "CREDIT" }),
    );
  });

  it("G4-PAY-02 늦은 DONE webhook은 authoritative CANCELED 상태를 멱등 보존한다", async () => {
    const sendSlackAlert = vi.fn().mockResolvedValue(true);
    const test = deps({
      toss: {
        getPayment: vi.fn().mockResolvedValue(
          payment({
            status: "CANCELED",
            canceledAt: "2026-10-30T00:00:00+09:00",
          }),
        ),
        cancelPayment: vi.fn().mockResolvedValue({ status: "CANCELED" }),
      },
      sendSlackAlert,
    });

    const response = await handleTossWebhook(
      request({
        paymentKey: PAYMENT_KEY,
        orderId: "order-security",
        totalAmount: 3000,
        status: "DONE",
        mId: MID,
      }),
      test.base,
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      processed: true,
      duplicate: true,
      status: "CANCELED",
    });
    expect(test.rpc).toHaveBeenCalledWith(
      "record_payment_compensation",
      expect.objectContaining({
        p_order_id: "order-security",
        p_payment_key: PAYMENT_KEY,
        p_target_status: "CANCELED",
      }),
    );
    expect(sendSlackAlert).not.toHaveBeenCalled();
  });

  it("G4-PAY-02 실제 CANCELED webhook은 FAILED 결제 복구 RPC를 호출한다", async () => {
    const test = deps({
      toss: {
        getPayment: vi.fn().mockResolvedValue(
          payment({
            status: "CANCELED",
            canceledAt: "2026-10-30T00:00:00+09:00",
          }),
        ),
        cancelPayment: vi.fn().mockResolvedValue({ status: "CANCELED" }),
      },
    });

    const response = await handleTossWebhook(
      request({
        paymentKey: PAYMENT_KEY,
        orderId: "order-security",
        totalAmount: 3000,
        status: "CANCELED",
        mId: MID,
      }),
      test.base,
    );

    expect(response.status).toBe(200);
    expect(test.rpc).toHaveBeenCalledWith("reconcile_canceled_payment", {
      p_order_id: "order-security",
      p_payment_key: PAYMENT_KEY,
      p_amount_krw: 3000,
      p_detail: {
        status: "CANCELED",
        canceledAt: "2026-10-30T00:00:00+09:00",
      },
    });
    expect(test.rpc).toHaveBeenCalledWith("complete_toss_webhook", {
      p_transmission_id: "transmission-security",
    });
  });
});

describe("TossClient Payment 객체", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("PAY-OK-02 authoritative 조회 응답의 mId를 보존한다", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            paymentKey: PAYMENT_KEY,
            orderId: "order-security",
            mId: MID,
            status: "DONE",
            totalAmount: 3000,
            method: "카드",
            approvedAt: "2026-10-06T00:00:00+09:00",
          }),
          { status: 200 },
        ),
      ),
    );

    const result = await new TossClient("test-secret").getPayment(PAYMENT_KEY);
    expect(result.mId).toBe(MID);
  });

  it("G4-PAY-01 승인 응답은 카드와 provider가 확인된 간편결제만 허용한다", () => {
    expect(isSupportedCheerPaymentMethod({ method: "카드" })).toBe(true);
    expect(isSupportedCheerPaymentMethod({ method: "계좌이체" })).toBe(false);
    expect(isSupportedCheerPaymentMethod({ method: "간편결제" })).toBe(false);
    expect(isSupportedCheerPaymentMethod({
      method: "간편결제",
      easyPay: { provider: "카카오페이", amount: 3000, discountAmount: 0 },
    })).toBe(true);
  });
});

import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PurchaseConversion } from "../PurchaseConversion";

const { consentState, trackEventMock, trackPurchaseMock } = vi.hoisted(() => ({
  consentState: { value: "granted" as "granted" | "denied" | null },
  trackEventMock: vi.fn(),
  trackPurchaseMock: vi.fn(),
}));

vi.mock("@/lib/analytics", () => ({ trackEvent: trackEventMock }));
vi.mock("@/lib/analytics/conversions", () => ({
  trackPurchaseConversion: trackPurchaseMock,
}));
vi.mock("@/lib/analytics/useAnalyticsConsent", () => ({
  useAnalyticsConsent: () => consentState.value,
}));

const lease = {
  leaseToken: "lease-1",
  eventId: "haenael-purchase:order-1",
  expiresAt: "2099-01-01T00:00:00.000Z",
};

beforeEach(() => {
  consentState.value = "granted";
  trackEventMock.mockReset().mockReturnValue(true);
  trackPurchaseMock.mockReset().mockResolvedValue(true);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key");
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("로컬 provider 큐 적재만으로 ack하지 않고 lease 만료 뒤 같은 eventId로 재예약한다", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-07T00:00:00.000Z"));
  const fetchMock = vi.fn().mockResolvedValue({
    ok: true,
    json: () => Promise.resolve({
      conversionDelivery: {
        state: "leased",
        lease: {
          leaseToken: "lease-2",
          eventId: lease.eventId,
          expiresAt: "2026-11-07T00:10:00.000Z",
        },
      },
    }),
  });
  vi.stubGlobal("fetch", fetchMock);

  render(
    <PurchaseConversion
      orderId="order-1"
      paymentKey="payment-key-1"
      value={3000}
      initialLease={{ ...lease, expiresAt: "2026-11-07T00:00:01.000Z" }}
    />,
  );

  await act(async () => Promise.resolve());
  expect(fetchMock).not.toHaveBeenCalled();
  expect(trackPurchaseMock).toHaveBeenCalledWith("order-1", 3000, lease.eventId);
  expect(trackEventMock).toHaveBeenCalledWith("payment_success", {
    event_id: lease.eventId,
    value: 3000,
    currency: "KRW",
  });

  await act(async () => {
    await vi.advanceTimersByTimeAsync(1_250);
  });
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
    action: "lease_conversion",
    orderId: "order-1",
    paymentKey: "payment-key-1",
  });
  expect(trackPurchaseMock).toHaveBeenCalledTimes(2);
  // M1: lease 가 만료돼 purchase 를 다시 보내도 payment_success 는 같은 eventId 로 한 번뿐이다.
  expect(trackEventMock.mock.calls.filter(([name]) => name === "payment_success")).toHaveLength(1);
});

it("lease 만료가 여러 번 반복돼도 payment_success 는 eventId 당 1회, purchase 는 같은 id 로 재시도한다", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-07T00:00:00.000Z"));
  let seq = 0;
  const fetchMock = vi.fn().mockImplementation(() => {
    seq += 1;
    return Promise.resolve({
      ok: true,
      json: () => Promise.resolve({
        conversionDelivery: {
          state: "leased",
          lease: {
            leaseToken: `lease-renewed-${seq}`,
            eventId: lease.eventId,
            expiresAt: new Date(Date.now() + 300_000).toISOString(),
          },
        },
      }),
    });
  });
  vi.stubGlobal("fetch", fetchMock);

  render(
    <PurchaseConversion
      orderId="order-1"
      paymentKey="payment-key-1"
      value={3000}
      initialLease={{ ...lease, expiresAt: "2026-11-07T00:05:00.000Z" }}
    />,
  );
  await act(async () => { await vi.advanceTimersByTimeAsync(0); });
  // 5분 lease 가 세 번 더 만료되는 15분 동안
  // act 한 번에 상태 갱신이 한 번만 반영되므로 만료 주기(5분)마다 나눠서 흘린다.
  for (let i = 0; i < 4; i += 1) {
    await act(async () => { await vi.advanceTimersByTimeAsync(300_500); });
  }

  expect(trackPurchaseMock.mock.calls.length).toBeGreaterThanOrEqual(4);
  expect(trackPurchaseMock.mock.calls.every((call) => call[2] === lease.eventId)).toBe(true);
  expect(trackEventMock.mock.calls.filter(([name]) => name === "payment_success")).toHaveLength(1);
});

it("payment_success 가 거부 등으로 큐에 안 들어갔으면 다음 시도에서 다시 보낸다", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-07T00:00:00.000Z"));
  trackEventMock.mockReturnValueOnce(false).mockReturnValue(true);
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
    ok: true,
    json: () => Promise.resolve({
      conversionDelivery: {
        state: "leased",
        lease: { leaseToken: "lease-b", eventId: lease.eventId, expiresAt: "2026-11-07T00:10:00.000Z" },
      },
    }),
  }));
  render(
    <PurchaseConversion
      orderId="order-1"
      paymentKey="payment-key-1"
      value={3000}
      initialLease={{ ...lease, expiresAt: "2026-11-07T00:00:01.000Z" }}
    />,
  );
  await act(async () => { await vi.advanceTimersByTimeAsync(1_250); });
  expect(trackEventMock.mock.calls.filter(([name]) => name === "payment_success")).toHaveLength(2);
});

it("provider 예외를 catch하고 lease 만료 뒤 stable eventId로 재시도한다", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-07T00:00:00.000Z"));
  const fetchMock = vi.fn().mockResolvedValue({
    ok: true,
    json: () => Promise.resolve({
      conversionDelivery: {
        state: "leased",
        lease: {
          leaseToken: "lease-after-provider-error",
          eventId: lease.eventId,
          expiresAt: "2026-11-07T00:10:00.000Z",
        },
      },
    }),
  });
  vi.stubGlobal("fetch", fetchMock);
  trackPurchaseMock.mockRejectedValueOnce(new Error("provider unavailable")).mockResolvedValue(true);

  render(
    <PurchaseConversion
      orderId="order-1"
      paymentKey="payment-key-1"
      value={3000}
      initialLease={{ ...lease, expiresAt: "2026-11-07T00:00:01.000Z" }}
    />,
  );

  await act(async () => {
    await vi.advanceTimersByTimeAsync(1_250);
  });
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(trackPurchaseMock).toHaveBeenNthCalledWith(1, "order-1", 3000, lease.eventId);
  expect(trackPurchaseMock).toHaveBeenNthCalledWith(2, "order-1", 3000, lease.eventId);
});

it("lease 갱신 fetch reject를 catch하고 pending 재예약을 계속한다", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-07T00:00:00.000Z"));
  const fetchMock = vi.fn()
    .mockRejectedValueOnce(new Error("network down"))
    .mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({
        conversionDelivery: {
          state: "leased",
          lease: {
            leaseToken: "lease-after-fetch-error",
            eventId: lease.eventId,
            expiresAt: "2026-11-07T00:10:00.000Z",
          },
        },
      }),
    });
  vi.stubGlobal("fetch", fetchMock);

  render(
    <PurchaseConversion
      orderId="order-1"
      paymentKey="payment-key-1"
      value={3000}
      initialLease={{ ...lease, expiresAt: "2026-11-06T23:59:59.000Z" }}
    />,
  );

  await act(async () => {
    await vi.advanceTimersByTimeAsync(5_001);
  });
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(trackPurchaseMock).toHaveBeenCalledTimes(1);
  expect(JSON.parse(fetchMock.mock.calls[1][1].body).action).toBe("lease_conversion");
});

it("신뢰 가능한 서버 전송자가 DB에 반영한 sent 상태는 terminal로 인식한다", async () => {
  vi.useFakeTimers();
  const fetchMock = vi.fn().mockResolvedValue({
    ok: true,
    json: () => Promise.resolve({
      conversionLease: null,
      conversionDelivery: { state: "sent" },
    }),
  });
  vi.stubGlobal("fetch", fetchMock);

  render(
    <PurchaseConversion
      orderId="order-1"
      paymentKey="payment-key-1"
      value={3000}
      initialLease={{ ...lease, expiresAt: "2020-01-01T00:00:00.000Z" }}
    />,
  );

  await act(async () => {
    await vi.advanceTimersByTimeAsync(10_000);
  });
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(trackPurchaseMock).not.toHaveBeenCalled();
});

it("분석을 거부했으면 provider 전송과 lease 갱신을 시작하지 않는다(D-065)", () => {
  consentState.value = "denied";
  const fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);

  render(
    <PurchaseConversion
      orderId="order-1"
      paymentKey="payment-key-1"
      value={3000}
      initialLease={lease}
    />,
  );

  expect(trackPurchaseMock).not.toHaveBeenCalled();
  expect(fetchMock).not.toHaveBeenCalled();
});

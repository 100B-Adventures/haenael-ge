// 결제 완료 이벤트가 "실제로 나가는가"를 본다(2026-12-20). 호출 인자 단언이 아니라 결과 단언이다.
// 11-25 승인 결제 2건이 GA4 에 0건이었던 원인: replaceState 를 Next 의 state 그대로 부르면 라우터가
// 모르고(usePathname 이 /payment/success 로 남음), 첫 hydration 에서는 라우터의 history 패치보다 먼저 돌아
// 역시 모른다. 여기서는 Next 의 패치 규칙(__NA state 는 통과, 그 외는 라우터에 알림)을 그대로 흉내 낸다.
// 실제 Next·브라우저에서의 같은 확인은 scripts/qa/verify-payment-conversion-runtime.mjs 가 한다.
import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { initGA } from "@/lib/analytics";
import { cleanSensitiveUrl, PurchaseConversion } from "../PurchaseConversion";

const { consentState } = vi.hoisted(() => ({
  consentState: { value: "granted" as "granted" | "denied" | null },
}));

vi.mock("@/lib/analytics/useAnalyticsConsent", () => ({
  useAnalyticsConsent: () => consentState.value,
}));

const SECRET_URL = "/payment/success?paymentKey=pk-secret-1&orderId=order-secret-1&amount=3000&goalSlug=friend-goal";
const lease = {
  leaseToken: "lease-1",
  eventId: "haenael-purchase:order-secret-1",
  expiresAt: "2099-01-01T00:00:00.000Z",
};

type RecordedPush = { args: unknown[]; href: string };
let routerNotified: string[] = [];
let pushes: RecordedPush[] = [];
const nativeReplaceState = History.prototype.replaceState;

/** Next app-router 의 replaceState 패치와 같은 규칙. */
function installNextPatch() {
  window.history.replaceState = function replaceState(data: unknown, unused: string, url?: string | URL | null) {
    const state = data as { __NA?: boolean; _N?: boolean } | null;
    if (state?.__NA || state?._N) return nativeReplaceState.call(window.history, data, unused, url);
    if (url) routerNotified.push(String(url));
    return nativeReplaceState.call(window.history, { ...state, __NA: true }, unused, url);
  };
}

function resetWindow() {
  delete (window.history as unknown as { replaceState?: unknown }).replaceState;
  window.localStorage.clear();
  window.haenaelGtagPending = undefined;
  window.gtag = undefined;
  window.haenaelGtagMeasurementId = undefined;
  routerNotified = [];
  pushes = [];
  const layer: unknown[] = [];
  const push = layer.push.bind(layer);
  layer.push = (...items: unknown[]) => {
    for (const item of items) pushes.push({ args: Array.from(item as ArrayLike<unknown>), href: window.location.href });
    return push(...items);
  };
  window.dataLayer = layer;
  nativeReplaceState.call(window.history, { __NA: true, __PRIVATE_NEXTJS_INTERNALS_TREE: {} }, "", SECRET_URL);
}

beforeEach(() => {
  vi.useFakeTimers();
  consentState.value = "granted";
  resetWindow();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key");
  vi.stubGlobal("fetch", vi.fn());
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  delete (window.history as unknown as { replaceState?: unknown }).replaceState;
});

function mountSuccess() {
  return render(
    <PurchaseConversion
      orderId="order-secret-1"
      paymentKey="pk-secret-1"
      value={3000}
      cleanPath="/g/friend-goal"
      initialLease={lease}
    />,
  );
}

describe("결제 완료 주소 정리와 GA4 이벤트", () => {
  it("라우터 패치가 설치되기 전에는 기다리고, 설치된 뒤 Next state 없이 불러 라우터가 새 주소를 안다", async () => {
    mountSuccess();
    await act(async () => { await vi.advanceTimersByTimeAsync(200); });
    // 패치 전 원본 replaceState 를 부르면 라우터는 모른다 → 부르지 않고 기다려야 한다.
    expect(routerNotified).toEqual([]);
    expect(window.location.search).toContain("paymentKey=pk-secret-1");

    installNextPatch();
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    expect(routerNotified).toEqual(["/g/friend-goal"]);
    expect(window.location.pathname).toBe("/g/friend-goal");
    expect(window.location.search).toBe("");
  });

  it("라우터가 끝내 패치되지 않아도 주소는 정리한다(키가 주소에 남지 않는다)", async () => {
    mountSuccess();
    await act(async () => { await vi.advanceTimersByTimeAsync(3_000); });
    expect(window.location.href).not.toContain("pk-secret-1");
    expect(window.location.pathname).toBe("/g/friend-goal");
  });

  it("정리 뒤 GA4 가 켜지면 js → consent → config → payment_success → purchase 순서이고, config 시점의 주소에 키가 없다", async () => {
    installNextPatch();
    mountSuccess();
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    // GoogleAnalytics 는 usePathname 이 민감하지 않은 주소가 된 뒤에야 initGA 를 부른다 = 라우터가 새 주소를 알아야 한다.
    expect(routerNotified).toEqual(["/g/friend-goal"]);
    expect(initGA("G-TEST")).toBe(true);

    const commands = pushes.map(({ args }) => [args[0], args[1]]);
    expect(commands).toEqual([
      ["js", expect.any(Date)],
      ["consent", "update"],
      ["config", "G-TEST"],
      ["event", "payment_success"],
      ["event", "purchase"],
    ]);
    for (const push of pushes) {
      expect(push.href).not.toMatch(/pk-secret-1|order-secret-1|paymentKey|orderId/);
    }
    const purchase = pushes.find(({ args }) => args[1] === "purchase")!;
    expect(purchase.args[2]).toEqual({
      transaction_id: "order-secret-1",
      event_id: lease.eventId,
      value: 3000,
      currency: "KRW",
    });
    const success = pushes.find(({ args }) => args[1] === "payment_success")!;
    expect(success.args[2]).toMatchObject({ event_id: lease.eventId, value: 3000, currency: "KRW" });
    expect(JSON.stringify(pushes.map(({ args }) => args))).not.toContain("pk-secret-1");
  });

  it("새로고침·재방문해도 같은 event_id·transaction_id 로 나간다", async () => {
    installNextPatch();
    const first = mountSuccess();
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    expect(routerNotified).toEqual(["/g/friend-goal"]);
    initGA("G-TEST");
    const firstIds = pushes.filter(({ args }) => args[1] === "purchase").map(({ args }) => args[2]);
    first.unmount();

    resetWindow();
    installNextPatch();
    mountSuccess();
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    expect(routerNotified).toEqual(["/g/friend-goal"]);
    initGA("G-TEST");
    const secondIds = pushes.filter(({ args }) => args[1] === "purchase").map(({ args }) => args[2]);
    expect(secondIds).toEqual(firstIds);
    expect(secondIds).toHaveLength(1);
  });

  it("분석을 거부한 사용자는 이벤트가 큐에도 dataLayer 에도 0이다", async () => {
    consentState.value = "denied";
    window.localStorage.setItem("haenael_analytics_consent_v1", "denied");
    installNextPatch();
    mountSuccess();
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    expect(initGA("G-TEST")).toBe(false);
    expect(window.haenaelGtagPending ?? []).toEqual([]);
    expect(pushes).toEqual([]);
    // 거부해도 주소는 정리한다.
    expect(window.location.href).not.toContain("pk-secret-1");
  });

  it("cleanSensitiveUrl 은 정리 전에 해제하면 주소를 건드리지 않는다", async () => {
    installNextPatch();
    const cancel = cleanSensitiveUrl("/g/friend-goal");
    cancel();
    await act(async () => { await vi.advanceTimersByTimeAsync(200); });
    expect(routerNotified).toEqual([]);
  });
});

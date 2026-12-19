// 결제 완료 이벤트가 "실제로 나가는가"를 본다(2026-12-20). 호출 인자 단언이 아니라 결과 단언이다.
// 11-25 승인 결제 2건이 GA4 에 0건이었던 원인: replaceState 를 Next 의 state 그대로 부르면 라우터가
// 모르고(usePathname 이 /payment/success 로 남음), 첫 hydration 에서는 라우터의 history 패치보다 먼저 돌아
// 역시 모른다. 여기서는 Next 의 패치 규칙(__NA state 는 통과, 그 외는 라우터에 알림)을 그대로 흉내 낸다.
// 실제 Next·브라우저에서의 같은 확인은 scripts/qa/verify-payment-conversion-runtime.mjs 가 한다.
import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSyncExternalStore } from "react";
import { initGA } from "@/lib/analytics";
import { getPaymentCompleteScreen } from "@/lib/payment-complete-screen";
import { cleanSensitiveUrl, PaymentUrlCleaner } from "../PaymentUrlCleaner";
import { PurchaseConversion } from "../PurchaseConversion";

const { consentState } = vi.hoisted(() => ({
  consentState: { value: "granted" as "granted" | "denied" | null },
}));

// Next 라우터의 usePathname 흉내: 라우터가 알게 된 주소가 바뀌면 구독한 컴포넌트가 다시 그려진다.
const { routerStore } = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  const store = {
    pathname: "/payment/success",
    set(next: string) {
      store.pathname = next;
      listeners.forEach((l) => l());
    },
    subscribe(l: () => void) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
  return { routerStore: store };
});
vi.mock("next/navigation", () => ({
  usePathname: () => useSyncExternalStore(routerStore.subscribe, () => routerStore.pathname, () => routerStore.pathname),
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
let sentryCalls = 0;
const nativeReplaceState = History.prototype.replaceState;

/** Next app-router 의 replaceState 패치와 같은 규칙. 설치 시점의 window.history.replaceState(원본 또는 Sentry 래퍼)를 감싼다. */
function installNextPatch() {
  const underlying = window.history.replaceState.bind(window.history);
  window.history.replaceState = function replaceState(data: unknown, unused: string, url?: string | URL | null) {
    const state = data as { __NA?: boolean; _N?: boolean } | null;
    if (state?.__NA || state?._N) return underlying(data, unused, url);
    if (url) {
      routerNotified.push(String(url));
      routerStore.set(String(url));
    }
    return underlying({ ...state, __NA: true }, unused, url);
  };
}

/** @sentry/nextjs 와 같은 모양: 라우터보다 먼저 history.replaceState 를 감싸 prototype 과 달라 보이게 만든다. */
function installSentryWrapper() {
  const underlying = window.history.replaceState.bind(window.history);
  sentryCalls = 0;
  window.history.replaceState = function sentryWrapped(...args: Parameters<History["replaceState"]>) {
    sentryCalls += 1;
    return underlying(...args);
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
  routerStore.pathname = "/payment/success";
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
  // 실제 page.tsx 와 같은 구성: 주소 정리(lease 와 무관)와 전환 전송이 따로 있다.
  return render(
    <>
      <PaymentUrlCleaner cleanPath="/g/friend-goal" />
      <PurchaseConversion
        orderId="order-secret-1"
        paymentKey="pk-secret-1"
        value={3000}
        initialLease={lease}
      />
    </>,
  );
}

describe("결제 완료 주소 정리와 GA4 이벤트", () => {
  it("첫 hydration 처럼 라우터 패치가 첫 시도보다 늦게 설치돼도 라우터가 결국 새 주소를 안다", async () => {
    mountSuccess();
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    // 패치 전 원본 replaceState 로 주소만 바뀌었다. 라우터는 아직 모른다.
    expect(routerNotified).toEqual([]);
    expect(routerStore.pathname).toBe("/payment/success");

    installNextPatch();
    await act(async () => { await vi.advanceTimersByTimeAsync(150); });
    expect(routerNotified).toEqual(["/g/friend-goal"]);
    expect(routerStore.pathname).toBe("/g/friend-goal");
    expect(window.location.pathname).toBe("/g/friend-goal");
    expect(window.location.search).toBe("");
    // 알게 된 뒤에는 더 부르지 않는다.
    await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
    expect(routerNotified).toEqual(["/g/friend-goal"]);
  });

  it("Sentry 가 라우터보다 먼저 replaceState 를 감싼 경우에도 라우터가 새 주소를 안다", async () => {
    installSentryWrapper();
    mountSuccess();
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    // 함수 모양(prototype 과 다름)으로는 '패치됨'을 알 수 없다. 결과(라우터가 아는가)로 본다.
    expect(window.history.replaceState).not.toBe(History.prototype.replaceState);
    expect(routerStore.pathname).toBe("/payment/success");

    installNextPatch();
    await act(async () => { await vi.advanceTimersByTimeAsync(150); });
    expect(routerStore.pathname).toBe("/g/friend-goal");
    expect(routerNotified).toEqual(["/g/friend-goal"]);
    expect(sentryCalls).toBeGreaterThanOrEqual(2);
    expect(window.location.search).toBe("");
  });

  it("라우터가 끝내 알지 못해도 주소는 정리하고, 시도는 유한하다", async () => {
    const spy = vi.spyOn(History.prototype, "replaceState");
    mountSuccess();
    await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
    expect(window.location.href).not.toContain("pk-secret-1");
    expect(window.location.pathname).toBe("/g/friend-goal");
    expect(spy.mock.calls.length).toBeLessThanOrEqual(40);
    expect(spy.mock.calls.length).toBeGreaterThan(0);
    spy.mockRestore();
  });

  it("R2-3 사용자가 링크를 눌러 이동을 시작하면 라우터 재통지를 멈추고, 주소창의 결제 키는 이미 지워져 있다", async () => {
    mountSuccess();
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    // 첫 시도에서 주소창 키는 지워졌다(라우터는 아직 모름).
    expect(window.location.search).toBe("");
    expect(routerNotified).toEqual([]);

    // 사용자가 링크를 누르고, 라우터 패치가 그 뒤에 설치되며, 이동이 일어난다.
    document.body.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    installNextPatch();
    window.history.pushState({ __NA: true }, "", "/me");
    await act(async () => { await vi.advanceTimersByTimeAsync(500); });

    expect(routerNotified).toEqual([]); // 재통지 replaceState 가 이동을 덮어쓰지 않았다
    expect(window.location.pathname).toBe("/me");
  });

  it("R2-3 이동을 시작했어도 결제 키가 주소창에 남아 있던 첫 시도는 키를 지운다", async () => {
    document.body.dispatchEvent(new MouseEvent("click", { bubbles: true })); // 마운트 전 클릭은 기록하지 않는다
    mountSuccess();
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(window.location.href).not.toContain("pk-secret-1");
  });

  it("lease 가 없어도(이미 전송됨·분석 거부) 주소 정리는 따로 일어나고 결제 완료 화면 표시가 켜진다", async () => {
    installNextPatch();
    const view = render(<PaymentUrlCleaner cleanPath="/g/friend-goal" />);
    await act(async () => { await vi.advanceTimersByTimeAsync(150); });
    expect(routerNotified).toEqual(["/g/friend-goal"]);
    expect(window.location.search).toBe("");
    expect(getPaymentCompleteScreen()).toBe(true);
    view.unmount();
    expect(getPaymentCompleteScreen()).toBe(false);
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
    const cancel = cleanSensitiveUrl("/g/friend-goal", () => false);
    cancel();
    await act(async () => { await vi.advanceTimersByTimeAsync(200); });
    expect(routerNotified).toEqual([]);
  });
});

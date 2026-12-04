import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { initGA } from "@/lib/analytics";
import { ANALYTICS_CONSENT_KEY } from "@/lib/analytics/consent";
import { INTERNAL_MARKER_KEY, syncInternalMarker } from "@/lib/analytics/internal-marker";

function clearMarker() {
  window.localStorage.removeItem(INTERNAL_MARKER_KEY);
  document.cookie = `${INTERNAL_MARKER_KEY}=; Max-Age=0; Path=/`;
}

function calls(): unknown[][] {
  return window.dataLayer!.map((entry) => Array.from(entry as IArguments));
}
function configParams(): Record<string, unknown> {
  return calls().find((call) => call[0] === "config")![2] as Record<string, unknown>;
}

beforeEach(() => {
  clearMarker();
  window.localStorage.setItem(ANALYTICS_CONSENT_KEY, "granted");
  delete window.gtag;
  delete window.dataLayer;
  delete window.haenaelGtagPending;
  delete window.haenaelGtagMeasurementId;
});

afterEach(() => {
  window.history.replaceState(null, "", "/");
  clearMarker();
});

describe("내부 표식 링크 (growth-measurement §4)", () => {
  it("IM-01 ?internal=1 이면 localStorage 와 쿠키에 sj_internal=1 을 저장한다", () => {
    window.history.replaceState(null, "", "/?internal=1");
    expect(syncInternalMarker()).toBe(true);
    expect(window.localStorage.getItem(INTERNAL_MARKER_KEY)).toBe("1");
    expect(document.cookie).toContain("sj_internal=1");
  });

  it("IM-02 표식이 있으면 config 앞 set 으로 traffic_type=internal 이 실린다(주소에 internal 이 없어도)", () => {
    window.history.replaceState(null, "", "/?internal=1");
    syncInternalMarker();
    window.history.replaceState(null, "", "/goals");
    initGA("G-TEST123");
    const order = calls().map((call) => call[0]);
    expect(order.indexOf("set")).toBeGreaterThan(-1);
    expect(order.indexOf("set")).toBeLessThan(order.indexOf("config"));
    expect(calls()[order.indexOf("set")]).toEqual(["set", { traffic_type: "internal" }]);
    expect(configParams()).not.toHaveProperty("traffic_type");
  });

  it("IM-03 ?internal=0 이면 표식을 지우고 config 에 traffic_type 이 없다", () => {
    window.history.replaceState(null, "", "/?internal=1");
    syncInternalMarker();
    window.history.replaceState(null, "", "/?internal=0");
    expect(syncInternalMarker()).toBe(false);
    expect(window.localStorage.getItem(INTERNAL_MARKER_KEY)).toBeNull();
    expect(document.cookie).not.toContain("sj_internal=1");
    initGA("G-TEST123");
    expect(calls().some((call) => call[0] === "set")).toBe(false);
  });

  it("IM-04 표식이 없고 internal 값이 엉뚱하면(internal=2) 외부 방문으로 둔다", () => {
    window.history.replaceState(null, "", "/?internal=2");
    expect(syncInternalMarker()).toBe(false);
    expect(window.localStorage.getItem(INTERNAL_MARKER_KEY)).toBeNull();
  });

  it("IM-05 localStorage 가 막혀도 쿠키 표식만으로 내부 방문을 알아본다", () => {
    document.cookie = `${INTERNAL_MARKER_KEY}=1; Path=/`;
    expect(syncInternalMarker()).toBe(true);
  });
});

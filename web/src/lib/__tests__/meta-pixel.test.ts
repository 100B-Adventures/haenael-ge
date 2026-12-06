import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ANALYTICS_CONSENT_KEY } from "@/lib/analytics/consent";
import { trackSignUpConversion } from "@/lib/analytics/conversions";
import { INTERNAL_MARKER_KEY } from "@/lib/analytics/internal-marker";
import { initMetaPixel, isMetaPixelActive, trackMetaPixelEvent } from "@/lib/analytics/meta-pixel";

const PIXEL = "1678305073814051";

function fbqCalls(): unknown[][] {
  return (window.fbq?.queue ?? []).map((args) => Array.from(args as unknown[]));
}

beforeEach(() => {
  window.localStorage.clear();
  document.cookie = `${INTERNAL_MARKER_KEY}=; Max-Age=0; Path=/`;
  // 동의 값 없음 = 기본 켜짐(D-065)
  // 운영 호스트 판정: E2E 가로채기 키(site-host)와 같은 길로 GA4 와 동일 조건을 만든다.
  window.localStorage.setItem("haenael_analytics_e2e_intercepted_v1", "1");
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("NEXT_PUBLIC_META_PIXEL_ID", PIXEL);
  delete window.fbq;
  delete window.haenaelMetaPixelId;
});

afterEach(() => {
  vi.unstubAllEnvs();
  window.history.replaceState(null, "", "/");
});

describe("Meta 픽셀 켜짐 조건 (GA4 와 같은 조건 + ID + 내부 표식)", () => {
  it("MP-01 env 에 픽셀 ID 가 없으면 아무것도 로드하지 않는다", () => {
    vi.stubEnv("NEXT_PUBLIC_META_PIXEL_ID", "");
    expect(isMetaPixelActive("/")).toBe(false);
    expect(initMetaPixel()).toBe(false);
    expect(trackMetaPixelEvent("PageView", "/")).toBe(false);
    expect(window.fbq).toBeUndefined();
  });

  it("MP-02 내부 표식(?internal=1)이면 켜지지 않고 fbq 도 만들지 않는다", () => {
    window.history.replaceState(null, "", "/?internal=1");
    expect(isMetaPixelActive("/")).toBe(false);
    expect(trackMetaPixelEvent("PageView", "/")).toBe(false);
    expect(window.fbq).toBeUndefined();
  });

  it("MP-03 이미 sj_internal 표식이 저장된 브라우저는 주소에 internal 이 없어도 끈다", () => {
    window.localStorage.setItem(INTERNAL_MARKER_KEY, "1");
    expect(isMetaPixelActive("/")).toBe(false);
  });

  it("MP-04 결제·초대 경로이거나 사용자가 거부했으면 끈다", () => {
    expect(isMetaPixelActive("/payment/success")).toBe(false);
    expect(isMetaPixelActive("/invite/abc")).toBe(false);
    window.localStorage.setItem(ANALYTICS_CONSENT_KEY, "denied");
    expect(isMetaPixelActive("/")).toBe(false);
  });

  it("MP-04b 동의 값이 없어도(비로그인 기본) 켜진다", () => {
    expect(isMetaPixelActive("/")).toBe(true);
  });

  it("MP-05 개발 빌드(NODE_ENV!=production)에서는 켜지지 않는다", () => {
    vi.stubEnv("NODE_ENV", "development");
    expect(isMetaPixelActive("/")).toBe(false);
  });

  it("MP-06 정상 조건이면 init 1회 + PageView 1회", () => {
    expect(isMetaPixelActive("/")).toBe(true);
    initMetaPixel();
    initMetaPixel();
    expect(trackMetaPixelEvent("PageView", "/")).toBe(true);
    // autoConfig=false 가 init 보다 먼저(폼 값 자동 전송 차단), 자동 PageView 도 끈다.
    expect(fbqCalls()).toEqual([["set", "autoConfig", false, PIXEL], ["init", PIXEL], ["track", "PageView"]]);
    expect(window.fbq?.disablePushState).toBe(true);
  });

  it("MP-06b 민감 경로(/invite/<토큰>)로는 PageView 를 보내지 않는다 — 토큰 주소가 Meta 로 가지 않는다", () => {
    initMetaPixel();
    expect(trackMetaPixelEvent("PageView", "/invite/secret-token")).toBe(false);
    expect(fbqCalls().some((c) => c[1] === "PageView")).toBe(false);
  });

  it("MP-07 가입 완료 때 CompleteRegistration 이 eventID 와 함께 1회, 같은 회원 재호출은 0회", async () => {
    await trackSignUpConversion("user-1");
    await trackSignUpConversion("user-1");
    const registrations = fbqCalls().filter((c) => c[1] === "CompleteRegistration");
    expect(registrations).toEqual([
      ["track", "CompleteRegistration", {}, { eventID: "haenael-signup:user-1" }],
    ]);
  });

  it("MP-08 내부 표식이면 가입 완료도 픽셀로 보내지 않는다", async () => {
    window.localStorage.setItem(INTERNAL_MARKER_KEY, "1");
    await trackSignUpConversion("user-2");
    expect(window.fbq).toBeUndefined();
  });
});

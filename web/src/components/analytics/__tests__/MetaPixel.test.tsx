import { render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ANALYTICS_CONSENT_KEY } from "@/lib/analytics/consent";
import { INTERNAL_MARKER_KEY } from "@/lib/analytics/internal-marker";

let mockPath = "/";
let mockConsent: "granted" | "denied" | null = null;
vi.mock("next/navigation", () => ({ usePathname: () => mockPath }));
vi.mock("@/lib/analytics/useAnalyticsConsent", () => ({ useAnalyticsConsent: () => mockConsent }));
vi.mock("next/script", () => ({
  default: (props: { src: string }) => <i data-testid="pixel-script" data-src={props.src} />,
}));

import { MetaPixel } from "@/components/analytics/MetaPixel";

const PIXEL = "1678305073814051";
const calls = () => (window.fbq?.queue ?? []).map((a) => Array.from(a as unknown[]));

beforeEach(() => {
  window.localStorage.clear();
  document.cookie = `${INTERNAL_MARKER_KEY}=; Max-Age=0; Path=/`;
  window.localStorage.setItem("haenael_analytics_e2e_intercepted_v1", "1");
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("NEXT_PUBLIC_META_PIXEL_ID", PIXEL);
  delete window.fbq;
  delete window.haenaelMetaPixelId;
  mockPath = "/";
  mockConsent = null;
});

afterEach(() => {
  vi.unstubAllEnvs();
  window.history.replaceState(null, "", "/");
});

describe("MetaPixel 컴포넌트", () => {
  it("MPC-01 정상이면 fbevents.js 를 싣고 PageView 를 라우트마다 1회 보낸다", () => {
    const { container, rerender, queryByTestId } = render(<MetaPixel />);
    expect(queryByTestId("pixel-script")?.getAttribute("data-src")).toContain("connect.facebook.net");
    expect(calls().filter((c) => c[1] === "PageView")).toHaveLength(1);
    mockPath = "/goals";
    rerender(<MetaPixel />);
    expect(calls().filter((c) => c[1] === "PageView")).toHaveLength(2);
    expect(container).toBeTruthy();
  });

  it("MPC-01b 거부(denied)하면 스크립트도 fbq 도 없다", () => {
    mockConsent = "denied";
    window.localStorage.setItem(ANALYTICS_CONSENT_KEY, "denied");
    const { queryByTestId } = render(<MetaPixel />);
    expect(queryByTestId("pixel-script")).toBeNull();
    expect(window.fbq).toBeUndefined();
  });

  it("MPC-02 내부 표식이면 스크립트도 fbq 도 없다", () => {
    window.history.replaceState(null, "", "/?internal=1");
    const { queryByTestId } = render(<MetaPixel />);
    expect(queryByTestId("pixel-script")).toBeNull();
    expect(window.fbq).toBeUndefined();
  });

  it("MPC-03 env 가 없으면 스크립트도 fbq 도 없다", () => {
    vi.stubEnv("NEXT_PUBLIC_META_PIXEL_ID", "");
    const { queryByTestId } = render(<MetaPixel />);
    expect(queryByTestId("pixel-script")).toBeNull();
    expect(window.fbq).toBeUndefined();
  });
});

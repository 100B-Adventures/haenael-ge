import { render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { INTERNAL_MARKER_KEY } from "@/lib/analytics/internal-marker";

let mockPath = "/";
let mockConsent: "granted" | "denied" | null = null;
vi.mock("next/navigation", () => ({ usePathname: () => mockPath }));
vi.mock("@/lib/analytics/useAnalyticsConsent", () => ({ useAnalyticsConsent: () => mockConsent }));
vi.mock("next/script", () => ({
  default: (props: { id: string; dangerouslySetInnerHTML?: { __html: string } }) => (
    <i data-testid="clarity" data-html={props.dangerouslySetInnerHTML?.__html} />
  ),
}));

import { MicrosoftClarity } from "@/components/analytics/MicrosoftClarity";

beforeEach(() => {
  window.localStorage.clear();
  document.cookie = `${INTERNAL_MARKER_KEY}=; Max-Age=0; Path=/`;
  window.localStorage.setItem("haenael_analytics_e2e_intercepted_v1", "1");
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("NEXT_PUBLIC_CLARITY_ID", "z7rlqfvdmm");
  mockPath = "/";
  mockConsent = null;
});
afterEach(() => {
  vi.unstubAllEnvs();
  window.history.replaceState(null, "", "/");
});

describe("MicrosoftClarity (D-065 기본 켜짐)", () => {
  it("MC-01 동의 값이 없어도(비로그인 기본) clarity 태그를 싣는다", () => {
    const { getByTestId } = render(<MicrosoftClarity />);
    expect(getByTestId("clarity").getAttribute("data-html")).toContain("z7rlqfvdmm");
  });
  it("MC-01b env 에 ID 가 없으면 싣지 않는다", () => {
    vi.stubEnv("NEXT_PUBLIC_CLARITY_ID", "");
    expect(render(<MicrosoftClarity />).queryByTestId("clarity")).toBeNull();
  });
  it("MC-02 거부·내부 표식·결제 경로면 싣지 않는다", () => {
    mockConsent = "denied";
    expect(render(<MicrosoftClarity />).queryByTestId("clarity")).toBeNull();
    mockConsent = null;
    mockPath = "/payment/success";
    expect(render(<MicrosoftClarity />).queryByTestId("clarity")).toBeNull();
    mockPath = "/";
    window.history.replaceState(null, "", "/?internal=1");
    expect(render(<MicrosoftClarity />).queryByTestId("clarity")).toBeNull();
  });
});

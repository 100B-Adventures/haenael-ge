import { render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { FIRST_TOUCH_COOKIE } from "@/lib/analytics/first-touch";
import { FirstTouchCapture } from "../FirstTouchCapture";

const { consentState } = vi.hoisted(() => ({
  consentState: { value: null as "granted" | "denied" | null | undefined },
}));

vi.mock("@/lib/analytics/useAnalyticsConsent", () => ({
  useAnalyticsConsent: () => consentState.value,
}));

const has = () => document.cookie.includes(`${FIRST_TOUCH_COOKIE}=`);

beforeEach(() => {
  consentState.value = null;
  window.localStorage.clear();
  document.cookie = `${FIRST_TOUCH_COOKIE}=; Path=/; Max-Age=0`;
  window.history.replaceState(null, "", "/?utm_source=threads");
});

afterEach(() => {
  document.cookie = `${FIRST_TOUCH_COOKIE}=; Path=/; Max-Age=0`;
});

it("거부하지 않은 방문자(기본)는 첫 유입이 저장된다", () => {
  render(<FirstTouchCapture />);
  expect(has()).toBe(true);
});

it("계정 확인 전(undefined)에는 저장하지 않는다", () => {
  consentState.value = undefined;
  render(<FirstTouchCapture />);
  expect(has()).toBe(false);
});

it("분석을 거부한 사용자는 저장하지 않고 이미 있던 값도 지운다", () => {
  document.cookie = `${FIRST_TOUCH_COOKIE}=v=1&utm_source=old; Path=/`;
  consentState.value = "denied";
  render(<FirstTouchCapture />);
  expect(has()).toBe(false);
});

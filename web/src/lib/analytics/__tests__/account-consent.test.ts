import { beforeEach, describe, expect, it, vi } from "vitest";
import { ANALYTICS_CONSENT_KEY, setAnalyticsConsent } from "@/lib/analytics/consent";

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  readMaybeSingle: vi.fn(),
  updateMaybeSingle: vi.fn(),
}));

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    auth: { getUser: mocks.getUser },
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: mocks.readMaybeSingle }) }),
      update: () => ({
        eq: () => ({ select: () => ({ maybeSingle: mocks.updateMaybeSingle }) }),
      }),
    }),
  }),
}));

import {
  persistAnalyticsConsent,
  resolveAnalyticsConsentFromAccount,
} from "@/lib/analytics/account-consent";

describe("계정 분석 동의", () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.clearAllMocks();
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "test-anon-key");
    mocks.getUser.mockResolvedValue({ data: { user: { id: "member-1" } }, error: null });
  });

  it("AN-CONSENT-UNIT-01 계정 선택을 새 브라우저 저장소에 복원한다", async () => {
    mocks.readMaybeSingle.mockResolvedValue({ data: { analytics_consent: "denied" }, error: null });

    await expect(resolveAnalyticsConsentFromAccount()).resolves.toBe("denied");
    expect(window.localStorage.getItem(ANALYTICS_CONSENT_KEY)).toBe("denied");
  });

  it("AN-CONSENT-UNIT-02 계정 저장이 실패하면 브라우저에 동의를 기록하지 않는다", async () => {
    mocks.updateMaybeSingle.mockResolvedValue({ data: null, error: { message: "denied" } });

    await expect(persistAnalyticsConsent("granted")).rejects.toThrow("ACCOUNT_CONSENT_SAVE_FAILED");
    expect(window.localStorage.getItem(ANALYTICS_CONSENT_KEY)).toBeNull();
  });

  it("AN-CONSENT-UNIT-03 계정 저장 확인 뒤 브라우저에도 같은 선택을 기록한다", async () => {
    mocks.updateMaybeSingle.mockResolvedValue({ data: { analytics_consent: "granted" }, error: null });

    await persistAnalyticsConsent("granted");
    expect(window.localStorage.getItem(ANALYTICS_CONSENT_KEY)).toBe("granted");
  });

  it("AN-CONSENT-UNIT-04 비로그인 세션 부재는 브라우저 선택을 막지 않는다", async () => {
    mocks.getUser.mockResolvedValue({
      data: { user: null },
      error: { name: "AuthSessionMissingError" },
    });

    await persistAnalyticsConsent("denied");
    expect(window.localStorage.getItem(ANALYTICS_CONSENT_KEY)).toBe("denied");
    expect(mocks.updateMaybeSingle).not.toHaveBeenCalled();
  });

  it("AN-CONSENT-UNIT-05 계정 선택 전에는 로컬 granted 를 계정에 이관하지 않고 로컬 값을 따른다(D-065)", async () => {
    setAnalyticsConsent("granted");
    mocks.readMaybeSingle.mockResolvedValue({ data: { analytics_consent: null }, error: null });

    await expect(resolveAnalyticsConsentFromAccount()).resolves.toBe("granted");
    expect(mocks.updateMaybeSingle).not.toHaveBeenCalled();
  });

  it("AN-CONSENT-UNIT-07 비로그인은 저장된 값이 없으면 null(기본 켜짐), 거부값은 지우지 않고 그대로 돌려준다(D-065)", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: { name: "AuthSessionMissingError" } });
    await expect(resolveAnalyticsConsentFromAccount()).resolves.toBeNull();
    setAnalyticsConsent("denied");
    await expect(resolveAnalyticsConsentFromAccount()).resolves.toBe("denied");
    expect(window.localStorage.getItem(ANALYTICS_CONSENT_KEY)).toBe("denied");
  });

  it("AN-CONSENT-UNIT-08 clearAnalyticsConsent(로그아웃)는 거부값을 지우지 않는다", async () => {
    const { clearAnalyticsConsent } = await import("@/lib/analytics/consent");
    setAnalyticsConsent("denied");
    clearAnalyticsConsent();
    expect(window.localStorage.getItem(ANALYTICS_CONSENT_KEY)).toBe("denied");
  });

  it("AN-CONSENT-UNIT-10 로그인 전에 방금 끈 거부가 계정의 켜짐보다 이긴다(거부 우선)", async () => {
    setAnalyticsConsent("denied"); // source=anon
    mocks.readMaybeSingle.mockResolvedValue({ data: { analytics_consent: "granted" }, error: null });
    mocks.updateMaybeSingle.mockResolvedValue({ data: { analytics_consent: "denied" }, error: null });
    await expect(resolveAnalyticsConsentFromAccount()).resolves.toBe("denied");
    expect(mocks.updateMaybeSingle).toHaveBeenCalledTimes(1);
  });

  it("AN-CONSENT-UNIT-11 다른 회원이 저장한 거부는 이 기기에서만 따르고 새 계정에는 쓰지 않는다", async () => {
    setAnalyticsConsent("denied", "other-member");
    mocks.readMaybeSingle.mockResolvedValue({ data: { analytics_consent: null }, error: null });
    await expect(resolveAnalyticsConsentFromAccount()).resolves.toBe("denied");
    expect(mocks.updateMaybeSingle).not.toHaveBeenCalled();
  });

  it("AN-CONSENT-UNIT-12 계정 조회가 실패하면 거부 아닌 사람은 확정 전(undefined)이라 아무것도 싣지 않는다", async () => {
    mocks.readMaybeSingle.mockResolvedValue({ data: null, error: { message: "boom" } });
    await expect(resolveAnalyticsConsentFromAccount()).resolves.toBeUndefined();
    setAnalyticsConsent("denied", "member-1");
    await expect(resolveAnalyticsConsentFromAccount()).resolves.toBe("denied");
  });

  it("AN-CONSENT-UNIT-13 켜진 사람의 로그아웃은 저장된 granted 만 지우고 GA 를 denied 로 굳히지 않는다", async () => {
    const { clearAnalyticsConsent } = await import("@/lib/analytics/consent");
    const gtag = vi.fn();
    Object.assign(window, { gtag });
    setAnalyticsConsent("granted", "member-1");
    clearAnalyticsConsent();
    expect(window.localStorage.getItem(ANALYTICS_CONSENT_KEY)).toBeNull();
    expect(gtag).not.toHaveBeenCalled();
    delete (window as Partial<Window>).gtag;
  });

  it("AN-CONSENT-UNIT-09 끄기(denied) 즉시 GA4 consent update denied · Clarity·Meta 철회를 보낸다", () => {
    const gtag = vi.fn();
    const clarity = vi.fn();
    const fbq = vi.fn();
    Object.assign(window, { gtag, clarity, fbq });
    setAnalyticsConsent("denied");
    expect(gtag).toHaveBeenCalledWith("consent", "update", expect.objectContaining({ analytics_storage: "denied", ad_storage: "denied" }));
    expect(clarity).toHaveBeenCalledWith("consentv2", expect.objectContaining({ analytics_Storage: "denied" }));
    expect(fbq).toHaveBeenCalledWith("consent", "revoke");
    delete (window as Partial<Window>).gtag; delete (window as Partial<Window>).clarity; delete (window as Partial<Window>).fbq;
  });

  it("AN-CONSENT-UNIT-06 로컬 거부만 선택 전 계정에 안전하게 이관한다", async () => {
    setAnalyticsConsent("denied");
    mocks.readMaybeSingle.mockResolvedValue({ data: { analytics_consent: null }, error: null });
    mocks.updateMaybeSingle.mockResolvedValue({ data: { analytics_consent: "denied" }, error: null });

    await expect(resolveAnalyticsConsentFromAccount()).resolves.toBe("denied");
    expect(mocks.updateMaybeSingle).toHaveBeenCalledTimes(1);
  });
});

export const ANALYTICS_CONSENT_KEY = "haenael_analytics_consent_v1";
/** 거부(denied)를 누가 저장했나: "anon" 또는 회원 id. 다른 회원에게 거부가 넘어가지 않게 구분한다. */
export const ANALYTICS_CONSENT_SOURCE_KEY = "haenael_analytics_consent_source_v1";
export const ANALYTICS_CONSENT_EVENT = "haenael:analytics-consent";

export type AnalyticsConsent = "granted" | "denied";

declare global {
  interface Window {
    clarity?: (...args: unknown[]) => void;
  }
}

export function getAnalyticsConsent(): AnalyticsConsent | null {
  if (typeof window === "undefined") return null;
  try {
    const value = window.localStorage.getItem(ANALYTICS_CONSENT_KEY);
    return value === "granted" || value === "denied" ? value : null;
  } catch {
    return null;
  }
}

/**
 * D-065(2026-12-06): 분석·광고 측정은 동의 없이 기본으로 켜고, 사용자가 거부(denied)하면 끈다.
 * 함수 이름은 호출처 호환을 위해 유지한다. true = "측정해도 된다"(거부하지 않았다).
 */
export function getAnalyticsConsentSource(): string {
  if (typeof window === "undefined") return "anon";
  try {
    return window.localStorage.getItem(ANALYTICS_CONSENT_SOURCE_KEY) ?? "anon";
  } catch {
    return "anon";
  }
}

export function hasAnalyticsConsent(): boolean {
  return getAnalyticsConsent() !== "denied";
}

/** 컴포넌트용: 계정 확인이 끝났고(undefined 아님) 거부하지 않았으면 측정한다. */
export function isAnalyticsAllowed(consent: AnalyticsConsent | null | undefined): boolean {
  return consent !== undefined && consent !== "denied";
}

function expireCookie(name: string) {
  const expires = "Thu, 01 Jan 1970 00:00:00 GMT";
  document.cookie = `${name}=; path=/; expires=${expires}; samesite=lax`;
  if (window.location.hostname.includes(".")) {
    document.cookie = `${name}=; path=/; domain=.${window.location.hostname}; expires=${expires}; samesite=lax`;
  }
}

export function clearAnalyticsCookies(): void {
  if (typeof document === "undefined") return;
  for (const cookie of document.cookie.split("; ")) {
    const name = cookie.split("=", 1)[0];
    if (/^(_ga|_gid|_gat|_clck|_clsk|_fbp|_fbc|hg_first_touch)/.test(name)) expireCookie(name);
  }
}

export function clearAnalyticsConsent(): void {
  if (typeof window === "undefined") return;
  // 거부값은 로그아웃·비로그인 확인에서도 지우지 않는다. 지우면 거부한 사람이 다시 측정된다(D-065).
  const stored = getAnalyticsConsent();
  if (stored === null || stored === "denied") return;
  // 켜짐을 지울 때는 저장된 granted 키만 지운다. gtag consent denied·쿠키 삭제를 하면
  // 측정을 끄지 않은 사람의 GA 가 그 탭에서 denied 로 굳고 클라이언트 ID 가 새로 생긴다.
  try {
    window.localStorage.removeItem(ANALYTICS_CONSENT_KEY);
    window.localStorage.removeItem(ANALYTICS_CONSENT_SOURCE_KEY);
  } catch {
    return;
  }
  window.dispatchEvent(new CustomEvent(ANALYTICS_CONSENT_EVENT, { detail: null }));
}

export function setAnalyticsConsent(consent: AnalyticsConsent, source = "anon"): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(ANALYTICS_CONSENT_KEY, consent);
    window.localStorage.setItem(ANALYTICS_CONSENT_SOURCE_KEY, source);
  } catch {
    return;
  }
  if (consent === "denied") {
    window.haenaelGtagPending = [];
    window.gtag?.("consent", "update", {
      analytics_storage: "denied",
      ad_storage: "denied",
      ad_user_data: "denied",
      ad_personalization: "denied",
    });
    window.clarity?.("consentv2", {
      ad_Storage: "denied",
      analytics_Storage: "denied",
    });
    window.fbq?.("consent", "revoke");
    clearAnalyticsCookies();
  }
  window.dispatchEvent(new CustomEvent(ANALYTICS_CONSENT_EVENT, { detail: consent }));
}

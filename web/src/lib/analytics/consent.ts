export const ANALYTICS_CONSENT_KEY = "haenael_analytics_consent_v1";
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
    if (/^(_ga|_gid|_gat|_clck|_clsk|_fbp|_fbc)/.test(name)) expireCookie(name);
  }
}

export function clearAnalyticsConsent(): void {
  if (typeof window === "undefined") return;
  // 거부값은 로그아웃·비로그인 확인에서도 지우지 않는다. 지우면 거부한 사람이 다시 측정된다(D-065).
  if (getAnalyticsConsent() === "denied") return;
  const hadStoredConsent = getAnalyticsConsent() !== null;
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
  clearAnalyticsCookies();
  try {
    window.localStorage.removeItem(ANALYTICS_CONSENT_KEY);
  } catch {
    return;
  }
  if (hadStoredConsent) {
    window.dispatchEvent(new CustomEvent(ANALYTICS_CONSENT_EVENT, { detail: null }));
  }
}

export function setAnalyticsConsent(consent: AnalyticsConsent): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(ANALYTICS_CONSENT_KEY, consent);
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

// lib/analytics/first-touch.ts — 첫 유입 출처를 1st-party 쿠키에 90일 저장한다(2026-12-20, 그로스 측정).
//
// 저장하는 것: utm_source·utm_medium·utm_campaign 과 referrer **호스트**. 값은 영숫자와 . _ - 60자 이내만.
// 저장하지 않는 것: 전체 URL·경로·쿼리·토큰·결제 키·이메일. referrer 는 호스트만 남기고 자기 도메인은 버린다.
// 규칙: 처음 한 번만 쓴다(이미 있으면 덮지 않는다). 분석을 거부한 사람에게는 쓰지 않고, 거부하면 지운다.
//       ?internal=1 표식이 있는 브라우저(회장·팀)에는 쓰지 않는다.
// 이 값은 카카오 가입 콜백이 읽어 auth-kakao 로 넘기고, 서버가 다시 검증한 뒤 새 회원일 때만 저장한다.

import { getAnalyticsConsent } from "@/lib/analytics/consent";
import { syncInternalMarker } from "@/lib/analytics/internal-marker";
import { CANONICAL_HOST } from "@/lib/site-host";

export const FIRST_TOUCH_COOKIE = "hg_first_touch";
export const FIRST_TOUCH_MAX_AGE_SECONDS = 60 * 60 * 24 * 90;
const FIRST_TOUCH_VALUE = /^[A-Za-z0-9._-]{1,60}$/;
const FIRST_TOUCH_VERSION = "1";

export type FirstTouch = {
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  referrer_host?: string;
};

const UTM_KEYS = ["utm_source", "utm_medium", "utm_campaign"] as const;

function cleanValue(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const value = raw.trim();
  return FIRST_TOUCH_VALUE.test(value) ? value.toLowerCase() : undefined;
}

function cleanHost(raw: unknown, ownHosts: string[]): string | undefined {
  const value = cleanValue(raw);
  if (!value) return undefined;
  const host = value.replace(/^www\./, "");
  if (!host.includes(".")) return undefined;
  return ownHosts.includes(host) ? undefined : host;
}

/** 주소의 검색 문자열과 referrer 에서 저장할 값만 뽑는다. referrer 는 URL 전체가 아니라 호스트만. */
export function extractFirstTouch(search: string, referrer: string, ownHosts: string[]): FirstTouch {
  const touch: FirstTouch = {};
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(search);
  } catch {
    params = new URLSearchParams();
  }
  for (const key of UTM_KEYS) {
    const value = cleanValue(params.get(key));
    if (value) touch[key] = value;
  }
  if (referrer) {
    try {
      const host = cleanHost(new URL(referrer).hostname, ownHosts);
      if (host) touch.referrer_host = host;
    } catch {
      // referrer 가 URL 이 아니면 버린다.
    }
  }
  return touch;
}

export function serializeFirstTouch(touch: FirstTouch): string {
  const params = new URLSearchParams({ v: FIRST_TOUCH_VERSION });
  for (const key of [...UTM_KEYS, "referrer_host"] as const) {
    const value = cleanValue(touch[key]);
    if (value) params.set(key, value);
  }
  return params.toString();
}

/** 쿠키 값(클라이언트·서버 공용)을 검증해 되돌린다. 깨졌거나 버전이 다르면 null. 절대 throw 하지 않는다. */
export function parseFirstTouchCookie(raw: string | null | undefined, ownHosts: string[] = [CANONICAL_HOST]): FirstTouch | null {
  if (!raw) return null;
  try {
    const params = new URLSearchParams(raw);
    if (params.get("v") !== FIRST_TOUCH_VERSION) return null;
    const touch: FirstTouch = {};
    for (const key of UTM_KEYS) {
      const value = cleanValue(params.get(key));
      if (value) touch[key] = value;
    }
    const host = cleanHost(params.get("referrer_host"), ownHosts);
    if (host) touch.referrer_host = host;
    return touch;
  } catch {
    return null;
  }
}

function readCookie(): string | null {
  try {
    const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${FIRST_TOUCH_COOKIE}=([^;]*)`));
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

export type FirstTouchResult = "stored" | "exists" | "denied" | "internal" | "unavailable";

/** 첫 방문이면 저장한다. 이미 유효한 값이 있으면 덮지 않는다. */
export function captureFirstTouch(): FirstTouchResult {
  if (typeof window === "undefined" || typeof document === "undefined") return "unavailable";
  if (getAnalyticsConsent() === "denied") {
    clearFirstTouch();
    return "denied";
  }
  if (syncInternalMarker()) return "internal";
  if (parseFirstTouchCookie(readCookie()) !== null) return "exists";
  try {
    const hostname = window.location.hostname.toLowerCase().replace(/^www\./, "");
    const touch = extractFirstTouch(window.location.search, document.referrer, [CANONICAL_HOST, hostname]);
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    document.cookie =
      `${FIRST_TOUCH_COOKIE}=${serializeFirstTouch(touch)}; Max-Age=${FIRST_TOUCH_MAX_AGE_SECONDS}; Path=/; SameSite=Lax${secure}`;
    return readCookie() === null ? "unavailable" : "stored";
  } catch {
    return "unavailable";
  }
}

export function clearFirstTouch(): void {
  if (typeof document === "undefined") return;
  try {
    document.cookie = `${FIRST_TOUCH_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`;
  } catch {
    // 쿠키가 막힌 브라우저는 지울 것도 없다.
  }
}

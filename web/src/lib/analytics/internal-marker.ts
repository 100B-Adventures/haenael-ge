// 내부 표식 링크 (growth-measurement §4, 2026-12-04).
// 회장·팀 휴대폰은 LTE 라 IP 규칙으로 못 거른다. ?internal=1 로 한 번 열면 그 브라우저에
// 1년짜리 1st-party 표식(localStorage·쿠키 sj_internal=1)을 남기고, 이후 GA4 이벤트에
// traffic_type=internal 을 싣는다(GA4 Internal Traffic 필터가 IP 규칙과 같이 거른다).
// ?internal=0 은 표식을 지운다. 표식은 개인정보가 아니라 "내부 방문" 한 비트라 동의 전에도 저장한다.

export const INTERNAL_MARKER_KEY = "sj_internal";
export const INTERNAL_MARKER_MAX_AGE_SECONDS = 60 * 60 * 24 * 365;

function readQuery(): string | null {
  try {
    return new URLSearchParams(window.location.search).get("internal");
  } catch {
    return null;
  }
}

function hasCookieMarker(): boolean {
  try {
    return /(?:^|;\s*)sj_internal=1(?:;|$)/.test(document.cookie);
  } catch {
    return false;
  }
}

/** 주소의 internal 값을 표식에 반영하고, 지금 이 브라우저가 내부 방문인지 돌려준다. 저장소가 막혀도 던지지 않는다. */
export function syncInternalMarker(): boolean {
  if (typeof window === "undefined") return false;
  const flag = readQuery();
  if (flag === "1") {
    try {
      window.localStorage.setItem(INTERNAL_MARKER_KEY, "1");
    } catch {}
    try {
      document.cookie = `${INTERNAL_MARKER_KEY}=1; Max-Age=${INTERNAL_MARKER_MAX_AGE_SECONDS}; Path=/; SameSite=Lax`;
    } catch {}
    return true;
  }
  if (flag === "0") {
    try {
      window.localStorage.removeItem(INTERNAL_MARKER_KEY);
    } catch {}
    try {
      document.cookie = `${INTERNAL_MARKER_KEY}=; Max-Age=0; Path=/; SameSite=Lax`;
    } catch {}
    return false;
  }
  try {
    if (window.localStorage.getItem(INTERNAL_MARKER_KEY) === "1") return true;
  } catch {}
  return hasCookieMarker();
}

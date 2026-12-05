// lib/analytics/meta-pixel.ts — Meta 픽셀(2026-12-05). 광고 전환 집계용.
// 켜지는 조건은 GA4(GoogleAnalytics.tsx)와 같다: 운영 빌드 + 운영 호스트 + 분석 동의 granted +
// 결제·초대 경로 아님. 여기에 더해 픽셀 ID(env)가 있어야 하고 내부 표식(?internal=1·sj_internal)이면 끈다.
// 동의 배너·동의 로직은 만들지 않는다(GA4 Consent Mode 는 회장 미결정). ID 는 공개값이나 env 로만 받는다.

import { isSensitiveAnalyticsPath } from "@/lib/analytics";
import { hasAnalyticsConsent } from "@/lib/analytics/consent";
import { syncInternalMarker } from "@/lib/analytics/internal-marker";
import { isAnalyticsProductionHost } from "@/lib/site-host";

type MetaPixelFunction = ((...args: unknown[]) => void) & {
  callMethod?: (...args: unknown[]) => void;
  queue?: unknown[][];
  loaded?: boolean;
  version?: string;
  push?: unknown;
};

declare global {
  interface Window {
    fbq?: MetaPixelFunction;
    haenaelMetaPixelId?: string;
  }
}

export const META_PIXEL_SCRIPT_SRC = "https://connect.facebook.net/en_US/fbevents.js";
export type MetaPixelEvent = "PageView" | "CompleteRegistration";

/** env 에 픽셀 ID 가 있으면 돌려준다. 없거나 숫자가 아니면 null(아무것도 로드하지 않는다). */
export function getMetaPixelId(): string | null {
  const id = process.env.NEXT_PUBLIC_META_PIXEL_ID?.trim();
  return id && /^\d{6,20}$/.test(id) ? id : null;
}

/** 지금 이 화면에서 픽셀을 켜도 되는가. GA4 조건 + 픽셀 ID + 내부 표식 아님. */
export function isMetaPixelActive(pathname: string): boolean {
  if (typeof window === "undefined") return false;
  return (
    process.env.NODE_ENV === "production" &&
    getMetaPixelId() !== null &&
    isAnalyticsProductionHost() &&
    hasAnalyticsConsent() &&
    !isSensitiveAnalyticsPath(pathname) &&
    !syncInternalMarker()
  );
}

/** fbq 대기열 스텁을 만들고 init 을 한 번만 건다. 스크립트가 늦게 떠도 대기열이 받아 준다. */
export function initMetaPixel(): boolean {
  const pixelId = getMetaPixelId();
  if (typeof window === "undefined" || !pixelId) return false;
  if (!window.fbq) {
    const fbq: MetaPixelFunction = (...args: unknown[]) => {
      if (fbq.callMethod) fbq.callMethod(...args);
      else fbq.queue?.push(args);
    };
    fbq.push = fbq;
    fbq.loaded = true;
    fbq.version = "2.0";
    fbq.queue = [];
    window.fbq = fbq;
  }
  if (window.haenaelMetaPixelId !== pixelId) {
    window.fbq("init", pixelId);
    window.haenaelMetaPixelId = pixelId;
  }
  return true;
}

export function trackMetaPixelEvent(
  event: MetaPixelEvent,
  pathname: string,
  options?: { eventId?: string },
): boolean {
  if (!isMetaPixelActive(pathname) || !initMetaPixel()) return false;
  if (options?.eventId) window.fbq!("track", event, {}, { eventID: options.eventId });
  else window.fbq!("track", event);
  return true;
}

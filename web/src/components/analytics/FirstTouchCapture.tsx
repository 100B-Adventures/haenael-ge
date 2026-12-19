"use client";

import { useEffect } from "react";
import { isAnalyticsAllowed } from "@/lib/analytics/consent";
import { captureFirstTouch, clearFirstTouch } from "@/lib/analytics/first-touch";
import { useAnalyticsConsent } from "@/lib/analytics/useAnalyticsConsent";

/**
 * 첫 방문의 utm·referrer 호스트를 1st-party 쿠키에 한 번 저장한다(lib/analytics/first-touch.ts).
 * 계정 확인이 끝나기 전(consent undefined)에는 쓰지 않고, 거부하면 지운다. 화면에는 아무것도 그리지 않는다.
 */
export function FirstTouchCapture() {
  const consent = useAnalyticsConsent();
  useEffect(() => {
    if (consent === undefined) return;
    if (!isAnalyticsAllowed(consent)) {
      clearFirstTouch();
      return;
    }
    captureFirstTouch();
  }, [consent]);
  return null;
}

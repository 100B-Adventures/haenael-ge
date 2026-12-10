"use client";

import Script from "next/script";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { initMetaPixel, isMetaPixelActive, META_PIXEL_SCRIPT_SRC, trackMetaPixelEvent } from "@/lib/analytics/meta-pixel";
import { isAnalyticsAllowed } from "@/lib/analytics/consent";
import { useAnalyticsConsent } from "@/lib/analytics/useAnalyticsConsent";

/** GA4 와 같은 조건(+픽셀 ID·내부 표식 아님)에서만 픽셀을 싣고, 라우트마다 PageView 한 번. */
export function MetaPixel() {
  const pathname = usePathname();
  const consent = useAnalyticsConsent();
  const active = isAnalyticsAllowed(consent) && isMetaPixelActive(pathname);

  useEffect(() => {
    if (!active) return;
    initMetaPixel();
    trackMetaPixelEvent("PageView", pathname);
  }, [active, pathname]);

  if (!active) return null;
  initMetaPixel(); // 멱등. fbevents.js 태그가 붙기 전에 스텁·autoConfig·disablePushState 를 둔다.
  return <Script id="meta-pixel-sdk" src={META_PIXEL_SCRIPT_SRC} strategy="afterInteractive" />;
}

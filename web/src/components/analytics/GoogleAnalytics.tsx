"use client";

import Script from "next/script";
import { usePathname } from "next/navigation";
import { Suspense, useEffect } from "react";
import { initGA, isSensitiveAnalyticsPath, trackPageView } from "@/lib/analytics";
import { syncInternalMarker } from "@/lib/analytics/internal-marker";
import { isAnalyticsAllowed } from "@/lib/analytics/consent";
import { useAnalyticsConsent } from "@/lib/analytics/useAnalyticsConsent";
import { isAnalyticsProductionHost } from "@/lib/site-host";

function RouteTracker() {
  const pathname = usePathname();
  useEffect(() => {
    trackPageView(pathname);
  }, [pathname]);
  return null;
}

function GtagInitializer({ measurementId }: { measurementId: string }) {
  useEffect(() => {
    initGA(measurementId);
  }, [measurementId]);
  return null;
}

export function GoogleAnalytics() {
  const pathname = usePathname();
  const consent = useAnalyticsConsent();
  // 동의 전에도 ?internal=1 링크를 열면 표식을 남긴다(initGA 는 동의 뒤에야 돈다).
  useEffect(() => {
    syncInternalMarker();
  }, [pathname]);
  const measurementId = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;
  if (
    process.env.NODE_ENV !== "production" ||
    !isAnalyticsAllowed(consent) ||
    !isAnalyticsProductionHost() ||
    !measurementId ||
    measurementId === "G-XXXXXXXXXX" ||
    isSensitiveAnalyticsPath(pathname)
  ) return null;
  return (
    <>
      <Script src={`https://www.googletagmanager.com/gtag/js?id=${measurementId}`} strategy="afterInteractive" />
      <GtagInitializer measurementId={measurementId} />
      <Suspense fallback={null}><RouteTracker /></Suspense>
    </>
  );
}

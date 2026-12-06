"use client";

import Script from "next/script";
import { usePathname } from "next/navigation";
import { isSensitiveAnalyticsPath } from "@/lib/analytics";
import { isAnalyticsAllowed } from "@/lib/analytics/consent";
import { syncInternalMarker } from "@/lib/analytics/internal-marker";
import { useAnalyticsConsent } from "@/lib/analytics/useAnalyticsConsent";
import { isAnalyticsProductionHost } from "@/lib/site-host";

// 공개 프로젝트 ID 는 NEXT_PUBLIC_CLARITY_ID 로 받는다(운영 필수, deploy-env 계약). 없으면 싣지 않는다.
// 켜짐 조건은 GA4·픽셀과 같다: 운영 빌드·운영 호스트·거부하지 않음·결제/초대 경로 아님 + 내부 표식이 아닐 것.

export function MicrosoftClarity() {
  const pathname = usePathname();
  const consent = useAnalyticsConsent();
  const projectId = process.env.NEXT_PUBLIC_CLARITY_ID?.trim();
  if (
    !projectId || !/^[a-z0-9]{6,20}$/i.test(projectId) ||
    process.env.NODE_ENV !== "production" || !isAnalyticsAllowed(consent) ||
    !isAnalyticsProductionHost() ||
    isSensitiveAnalyticsPath(pathname) ||
    syncInternalMarker()
  ) return null;

  return (
    <Script
      id="clarity-init"
      strategy="afterInteractive"
      dangerouslySetInnerHTML={{
        __html: `(function(c,l,a,r,i,t,y){c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);})(window,document,"clarity","script","${projectId}");window.clarity("consentv2",{ad_Storage:"granted",analytics_Storage:"granted"});`,
      }}
    />
  );
}

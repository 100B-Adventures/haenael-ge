"use client";

import { useState } from "react";
import { persistAnalyticsConsent } from "@/lib/analytics/account-consent";
import { useAnalyticsConsent } from "@/lib/analytics/useAnalyticsConsent";

export function AnalyticsConsentControls() {
  const consent = useAnalyticsConsent();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const label = consent === undefined ? "확인 중" : consent === "denied" ? "꺼짐(거부함)" : "켜짐";

  const choose = async (nextConsent: "granted" | "denied") => {
    const shouldReload = consent !== "denied";
    setSaving(true);
    setError(false);
    try {
      await persistAnalyticsConsent(nextConsent);
      if (shouldReload && nextConsent === "denied") window.location.reload();
      else setSaving(false);
    } catch {
      setError(true);
      setSaving(false);
    }
  };

  return (
    <section className="my-5 rounded-[16px] border border-border bg-card p-4" data-testid="analytics-consent-controls">
      <p className="font-semibold">분석·광고 측정 상태: {label}</p>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
        끄면 이 브라우저(로그인한 경우 계정)에서 분석·광고 측정 쿠키를 삭제하고, 페이지를 다시 불러와 추가 수집과 전송을 중단합니다. 다시 켜기 전까지 유지됩니다.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          className="min-h-11 rounded-[12px] bg-primary px-4 text-sm font-bold text-primary-foreground"
          disabled={saving || consent === undefined || consent !== "denied"}
          onClick={() => void choose("granted")}
        >
          다시 켜기
        </button>
        <button
          type="button"
          className="min-h-11 rounded-[12px] border border-border bg-background px-4 text-sm font-bold text-foreground"
          disabled={saving || consent === undefined || consent === "denied"}
          onClick={() => void choose("denied")}
        >
          분석·광고 측정 끄기
        </button>
      </div>
      {error ? <p className="mt-2 text-sm text-destructive" role="alert">선택을 저장하지 못했어요. 다시 시도해 주세요.</p> : null}
    </section>
  );
}

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { trackEvent } from "@/lib/analytics";
import { trackPurchaseConversion } from "@/lib/analytics/conversions";
import { isAnalyticsAllowed } from "@/lib/analytics/consent";
import { useAnalyticsConsent } from "@/lib/analytics/useAnalyticsConsent";

export type ConversionLease = {
  leaseToken: string;
  eventId: string;
  expiresAt: string;
};

async function conversionAction(body: Record<string, unknown>) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !anonKey) return null;
  try {
    const response = await fetch(`${supabaseUrl}/functions/v1/toss-confirm`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${anonKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
    if (!response.ok) return null;
    return await response.json().catch(() => null);
  } catch {
    return null;
  }
}

const ROUTER_PATCH_POLL_MS = 50;
const ROUTER_PATCH_MAX_POLLS = 40;

/**
 * 결제 키·주문번호가 든 주소를 정리하고, 정리된 주소를 Next 라우터(usePathname)에도 알린다.
 * 라우터가 알아야 GoogleAnalytics·Clarity·Meta 가 "민감 경로가 아님"으로 판단해 켜진다.
 *
 * 두 가지를 지킨다(2026-12-20, 11-25 승인 결제 2건이 GA4 에 0건이었던 원인).
 * 1. state 를 그대로 넘기지 않는다. Next 가 심어 둔 state(__NA)를 그대로 넘기면 패치된 replaceState 가
 *    "Next 내부 호출"로 보고 라우터에 알리지 않아 usePathname 이 /payment/success 로 남는다.
 * 2. 첫 hydration 에서는 자식 effect 가 부모(Router)의 history 패치 설치 effect 보다 먼저 돈다.
 *    그때 부르면 패치 전 원본 replaceState 라 역시 라우터에 안 알려진다. 패치(own property)가 설치될 때까지 기다린다.
 * 라우터가 끝내 패치되지 않아도 주소는 정리한다(분석은 켜지지 않고 키는 새지 않는다).
 */
export function cleanSensitiveUrl(cleanPath: string): () => void {
  let polls = 0;
  let timer: number | null = null;
  const routerPatched = () => window.history.replaceState !== History.prototype.replaceState;
  const attempt = () => {
    timer = null;
    if (!routerPatched() && polls < ROUTER_PATCH_MAX_POLLS) {
      polls += 1;
      timer = window.setTimeout(attempt, ROUTER_PATCH_POLL_MS);
      return;
    }
    window.history.replaceState(null, "", cleanPath);
  };
  timer = window.setTimeout(attempt, 0);
  return () => {
    if (timer !== null) window.clearTimeout(timer);
  };
}

type ConversionDelivery =
  | { state: "leased"; lease: ConversionLease }
  | { state: "pending"; retryAt: string | null }
  | { state: "sent" }
  | { state: "unavailable" };

async function renewLease(orderId: string, paymentKey: string): Promise<ConversionDelivery> {
  const body = await conversionAction({ action: "lease_conversion", orderId, paymentKey });
  const delivery = body?.conversionDelivery as ConversionDelivery | undefined;
  return delivery ?? { state: "unavailable" };
}

/**
 * 브라우저 provider 호출은 전송 receipt를 제공하지 않는다. 따라서 로컬 큐 적재 뒤 DB를 ack하지 않고,
 * lease 만료 뒤 같은 eventId로 재시도한다(at-least-once transport + provider dedupe).
 */
export function PurchaseConversion({
  orderId,
  paymentKey,
  value,
  cleanPath,
  initialLease,
}: {
  orderId: string;
  paymentKey: string;
  value: number;
  cleanPath: string;
  initialLease: ConversionLease;
}) {
  const consent = useAnalyticsConsent();
  const attemptedTokens = useRef(new Set<string>());
  const retryTimer = useRef<number | null>(null);
  const [retryVersion, setRetryVersion] = useState(0);

  const scheduleRetry = useCallback((delayMs: number) => {
    if (retryTimer.current !== null) window.clearTimeout(retryTimer.current);
    retryTimer.current = window.setTimeout(() => {
      retryTimer.current = null;
      setRetryVersion((version) => version + 1);
    }, delayMs);
  }, []);

  const scheduleAfterLease = useCallback((lease: ConversionLease) => {
    const retryAfterLease = Math.max(1_000, Date.parse(lease.expiresAt) - Date.now() + 250);
    scheduleRetry(Math.min(retryAfterLease, 300_000));
  }, [scheduleRetry]);

  useEffect(() => cleanSensitiveUrl(cleanPath), [cleanPath]);

  useEffect(
    () => () => {
      if (retryTimer.current !== null) window.clearTimeout(retryTimer.current);
    },
    [],
  );

  useEffect(() => {
    if (!isAnalyticsAllowed(consent)) return;

    const deliver = async () => {
      let lease = initialLease;
      try {
        if (Date.parse(lease.expiresAt) <= Date.now()) {
          const renewed = await renewLease(orderId, paymentKey);
          if (renewed.state === "sent") return;
          if (renewed.state !== "leased") {
            const retryAt = renewed.state === "pending" ? Date.parse(renewed.retryAt ?? "") : NaN;
            const delay = Number.isFinite(retryAt)
              ? Math.max(1_000, retryAt - Date.now() + 250)
              : 5_000;
            scheduleRetry(Math.min(delay, 300_000));
            return;
          }
          lease = renewed.lease;
        }
        if (attemptedTokens.current.has(lease.leaseToken)) {
          scheduleAfterLease(lease);
          return;
        }
        attemptedTokens.current.add(lease.leaseToken);

        trackEvent("payment_success", {
          event_id: lease.eventId,
          value,
          currency: "KRW",
        });
        const acceptedByLocalQueues = await trackPurchaseConversion(orderId, value, lease.eventId);
        if (!acceptedByLocalQueues) attemptedTokens.current.delete(lease.leaseToken);

        // gtag 호출 성공은 전송 영수증이 아니다. 브라우저에서는 전송 완료 상태로 바꾸지 않는다.
        scheduleAfterLease(lease);
      } catch {
        attemptedTokens.current.delete(lease.leaseToken);
        scheduleAfterLease(lease);
      }
    };

    void deliver();
  }, [consent, initialLease, orderId, paymentKey, retryVersion, scheduleAfterLease, scheduleRetry, value]);

  return null;
}

"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { setPaymentCompleteScreen } from "@/lib/payment-complete-screen";

const POLL_MS = 50;
const MAX_TRIES = 40;

/**
 * 결제 키·주문번호가 든 주소를 정리하고, 정리된 주소를 Next 라우터(usePathname)에도 알린다.
 * 라우터가 알아야 GoogleAnalytics·Clarity·Meta 가 "민감 경로가 아님"으로 판단해 켜진다.
 *
 * 11-25 승인 결제 2건이 GA4 에 0건이었던 원인(2026-12-20):
 * 1. 옛 코드는 Next 가 심은 state(__NA)를 그대로 넘겨 패치된 replaceState 가 라우터에 알리지 않았다 → state 없이 부른다.
 * 2. 첫 hydration 에서는 자식 effect 가 부모(Router)의 history 패치 설치 effect 보다 먼저 돈다 → effect 안에서 바로 부르지 않고
 *    한 틱 뒤(passive effect 가 다 끝난 뒤)에 부른다.
 * 3. @sentry/nextjs 도 history.replaceState 를 감싸므로 "패치됨"을 함수 모양으로 판정할 수 없다 → 부른 뒤 usePathname 이
 *    실제로 정리된 주소가 됐는지 보고, 아니면 유한 횟수 다시 부른다. 라우터가 끝내 모르면 주소만 정리하고 멈춘다
 *    (분석은 켜지지 않고 키는 새지 않는다).
 */
export function cleanSensitiveUrl(cleanPath: string, routerSeesCleanPath: () => boolean): () => void {
  let tries = 0;
  let timer: number | null = null;
  const done = () =>
    routerSeesCleanPath() && window.location.pathname === cleanPath && window.location.search === "";
  const attempt = () => {
    timer = null;
    if (done()) return;
    window.history.replaceState(null, "", cleanPath);
    tries += 1;
    if (tries < MAX_TRIES) timer = window.setTimeout(attempt, POLL_MS);
  };
  timer = window.setTimeout(attempt, 0);
  return () => {
    if (timer !== null) window.clearTimeout(timer);
  };
}

/** 결제 확인이 성공한 화면에서만 둔다. lease 유무와 상관없이 주소의 결제 키를 지운다. */
export function PaymentUrlCleaner({ cleanPath }: { cleanPath: string }) {
  const pathname = usePathname();
  const latestPathname = useRef(pathname);
  useEffect(() => {
    latestPathname.current = pathname;
  });
  useEffect(() => {
    setPaymentCompleteScreen(true);
    const cancel = cleanSensitiveUrl(cleanPath, () => latestPathname.current === cleanPath);
    return () => {
      cancel();
      setPaymentCompleteScreen(false);
    };
  }, [cleanPath]);
  return null;
}

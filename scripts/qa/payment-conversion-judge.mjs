// verify-payment-conversion-runtime.mjs 의 판정 함수(순수). 빌드 없이 합성 데이터로 정상/결함이 갈리는지 시험한다.
// 보는 것: 방문 기록(dataLayer 이벤트 이름 목록·큐·화면 상태)으로 내리는 판정.
// 보지 않는 것: 브라우저·네트워크(그건 러너가 모은다).

export const CONVERSION_EVENTS = ["event:payment_success", "event:purchase"];

/** lease 유효 중 재방문: 전환 이벤트 0 이고 성공 화면이 남아 있으며 주소가 정리돼 있어야 한다. js·consent·config·page_view 는 정상 동작이라 센다. */
export function judgeLiveRevisit({ events, successPage, href, pathname, paymentKey, cleanPathname }) {
  const conversions = events.filter((entry) => CONVERSION_EVENTS.includes(entry));
  return conversions.length === 0 && successPage === true && !href.includes(paymentKey) && pathname === cleanPathname;
}

/** 분석 거부: 이 경우만 dataLayer 전체가 0 이어야 한다. */
export function judgeDenied({ events, analyticsRequests, fbq, clarity }) {
  return events.length === 0 && analyticsRequests === 0 && fbq === 0 && clarity === 0;
}

/** 같은 빌드의 '/' 에서 gtag config 가 나오는가. 없으면 측정 ID 가 빠진 빌드다(결과를 믿을 수 없다 = 종료코드 3). */
export function buildHasGaConfig(homeEvents) {
  return homeEvents.includes("config");
}

/** --expect fail 의 "수정 전 증상 재현": 보내려던 전환이 큐에 쌓였는데 나간 전환이 0. */
export function judgeReproduced({ pendingPaymentSuccess, pendingPurchase, sentPaymentSuccess, sentPurchase }) {
  return pendingPaymentSuccess >= 1 && pendingPurchase >= 1 && sentPaymentSuccess === 0 && sentPurchase === 0;
}

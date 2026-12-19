import assert from "node:assert/strict";
import test from "node:test";
import { buildHasGaConfig, judgeDenied, judgeLiveRevisit, judgeReproduced } from "./payment-conversion-judge.mjs";

const base = { successPage: true, href: "http://x/g/friend-goal", pathname: "/g/friend-goal", paymentKey: "pk_live_S", cleanPathname: "/g/friend-goal" };

test("R2-1 정상: js·consent·config·page_view 만 있고 전환 0 이면 통과", () => {
  assert.equal(judgeLiveRevisit({ ...base, events: ["js", "consent", "config", "event:page_view"] }), true);
});
test("R2-1 결함: 재방문에서 purchase 가 또 나가면 실패", () => {
  assert.equal(judgeLiveRevisit({ ...base, events: ["js", "consent", "config", "event:purchase"] }), false);
});
test("R2-1 결함: 주소에 결제 키가 남아 있으면 실패", () => {
  assert.equal(judgeLiveRevisit({ ...base, href: "http://x/payment/success?paymentKey=pk_live_S", events: [] }), false);
});
test("R2-1 분석 거부는 전체 0 이어야 한다(page_view 하나라도 있으면 실패)", () => {
  assert.equal(judgeDenied({ events: [], analyticsRequests: 0, fbq: 0, clarity: 0 }), true);
  assert.equal(judgeDenied({ events: ["event:page_view"], analyticsRequests: 0, fbq: 0, clarity: 0 }), false);
});
test("R2-2 '/' 에서 config 가 안 나오면 측정 ID 없는 빌드로 본다", () => {
  assert.equal(buildHasGaConfig(["js", "consent", "config", "event:page_view"]), true);
  assert.equal(buildHasGaConfig([]), false);
});
test("R2-2 수정 전 증상 재현은 큐에 쌓이고 나간 전환 0 일 때만", () => {
  assert.equal(judgeReproduced({ pendingPaymentSuccess: 1, pendingPurchase: 1, sentPaymentSuccess: 0, sentPurchase: 0 }), true);
  assert.equal(judgeReproduced({ pendingPaymentSuccess: 0, pendingPurchase: 0, sentPaymentSuccess: 0, sentPurchase: 0 }), false);
  assert.equal(judgeReproduced({ pendingPaymentSuccess: 1, pendingPurchase: 1, sentPaymentSuccess: 1, sentPurchase: 1 }), false);
});

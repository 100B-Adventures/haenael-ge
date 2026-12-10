import { describe, expect, it } from "vitest";
import { parseDeepLink } from "../lib/deep-links";
import { availableProviders, clientFinishesStoreTransaction, productForAmount } from "../lib/purchase-catalog";
import { decideUpdate } from "../lib/update-policy";
import { shouldRequestReview } from "../lib/review-policy";
import { canDeleteAccount, isPushCopySafe } from "../lib/policy";
import { validateGoalDraft } from "../lib/goal-validation";
import {
  parseStorePurchaseResolution,
  purchaseMatchesIntent,
  requireCreditedStorePurchase,
} from "../lib/store-purchase-result";

describe("모바일 앱 기능 계약", () => {
  it("TC-APP-06-2 /g 공개 목표는 앱으로 라우팅하지 않고 웹 결제를 보존한다", () => {
    expect(parseDeepLink("https://haenael.app/g/run-fast")).toEqual({ kind: "external", url: "https://haenael.app/g/run-fast" });
  });

  it("TC-APP-01-2 로그인 거절 경로: 알 수 없는 링크는 홈으로 안전하게 보낸다", () => {
    expect(parseDeepLink("https://haenael.app/unknown")).toEqual({ kind: "home" });
  });

  it("TC-APP-04-1 목표 정상 경로: 2자 이상 목표와 날짜를 허용한다", () => {
    expect(validateGoalDraft({ title: "첫 책", dueDate: "2027-03-01" })).toBeNull();
  });

  it("TC-APP-04-2 목표 거절 경로: 한 글자 목표를 거절한다", () => {
    expect(validateGoalDraft({ title: "책", dueDate: "2027-03-01" })).toContain("2자");
  });

  it("TC-APP-05-1 푸시 정상 경로: 금액 없는 응원 알림을 허용한다", () => {
    expect(isPushCopySafe("친구가 응원을 보냈어요")).toBe(true);
  });

  it("TC-APP-05-2 푸시 거절 경로: 클로버 수가 든 본문을 거절한다", () => {
    expect(isPushCopySafe("🍀 3개를 받았어요")).toBe(false);
  });

  it("TC-APP-02-1 iOS 결제 정상 경로: StoreKit만 노출한다", () => {
    expect(availableProviders("ios")).toEqual(["APPLE"]);
  });

  it("TC-APP-02-2 결제 거절 경로: 카탈로그 밖 수량을 거절한다", () => {
    expect(() => productForAmount(2)).toThrow("클로버 수량");
  });

  it("TC-APP-03-1 Google 프로그램 가입 전에는 Play만, 기능 플래그 후에만 User Choice Billing을 켠다", () => {
    expect(availableProviders("android", false)).toEqual(["GOOGLE_PLAY"]);
    expect(availableProviders("android", true)).toEqual(["GOOGLE_PLAY", "GOOGLE_ALTERNATIVE"]);
  });

  it("TC-APP-03-2 가격 경계: 3클로버의 스토어/토스 가격을 분리한다", () => {
    expect(productForAmount(3)).toMatchObject({ storePrice: 3600, tossPrice: 3300 });
  });

  it("TC-APP-02-5 Google consume은 서버만 수행하고 클라이언트는 Apple 거래만 finish한다", () => {
    expect(clientFinishesStoreTransaction("GOOGLE_PLAY")).toBe(false);
    expect(clientFinishesStoreTransaction("APPLE")).toBe(true);
  });

  it("TC-APP-02-18 Apple 환불 대기는 공식 신청 경로를 안내한다", () => {
    const result = parseStorePurchaseResolution({
      purchase_id: 91,
      status: "REFUND_PENDING",
      resolution_method: "APPLE_MANUAL",
    });
    expect(() => requireCreditedStorePurchase(result, "APPLE"))
      .toThrow("reportaproblem.apple.com에서 Apple 환불을 신청해 주세요.");
  });

  it("TC-APP-02-19 Google 환불 대기는 사람 확인 뒤 환불을 안내한다", () => {
    const result = parseStorePurchaseResolution({
      purchase_id: 92,
      status: "REFUND_PENDING",
      resolution_method: "GOOGLE_MANUAL",
    });
    expect(() => requireCreditedStorePurchase(result, "GOOGLE_PLAY"))
      .toThrow("해낼게가 확인한 뒤 환불해 드릴게요.");
  });

  it("TC-APP-02-20 Apple은 이번 구매 의도의 appAccountToken 거래만 받는다", () => {
    expect(purchaseMatchesIntent(
      { productId: "haenael.cheer.clover.1", appAccountToken: "550E8400-E29B-41D4-A716-446655440001" },
      "haenael.cheer.clover.1",
      "APPLE",
      "550e8400-e29b-41d4-a716-446655440000",
    )).toBe(false);
    expect(purchaseMatchesIntent(
      { productId: "haenael.cheer.clover.1", appAccountToken: "550E8400-E29B-41D4-A716-446655440000" },
      "haenael.cheer.clover.1",
      "APPLE",
      "550e8400-e29b-41d4-a716-446655440000",
    )).toBe(true);
  });

  it("TC-APP-02-21 설치된 openiap 2.1.0의 대문자 UUID 거래를 현재 구매 의도와 연결한다", () => {
    expect(purchaseMatchesIntent(
      { productId: "haenael.cheer.clover.3", appAccountToken: "E621E1F8-4B32-4C6A-9D7B-0A21C176B012" },
      "haenael.cheer.clover.3",
      "APPLE",
      "e621e1f8-4b32-4c6a-9d7b-0a21c176b012",
    )).toBe(true);
  });

  it("TC-APP-07-1 리뷰 정상 경로: 응원 3건 이상 첫 워드맵에서 요청한다", () => {
    expect(shouldRequestReview({ cheerCount: 3, lastRequestedAt: null, justHadFailure: false })).toBe(true);
  });

  it("TC-APP-07-2 리뷰 거절 경로: 오류 직후에는 요청하지 않는다", () => {
    expect(shouldRequestReview({ cheerCount: 9, lastRequestedAt: null, justHadFailure: true })).toBe(false);
  });

  it("TC-APP-08-1 강제 업데이트 정상 경로: 최소 버전 미만을 잠근다", () => {
    expect(decideUpdate("1.2.9", { minimumVersion: "1.3.0", storeUrl: "store" }).required).toBe(true);
  });

  it("TC-APP-08-2 강제 업데이트 경계: 같은 버전은 통과한다", () => {
    expect(decideUpdate("1.3.0", { minimumVersion: "1.3.0", storeUrl: "store" }).required).toBe(false);
  });

  it("TC-APP-09-1 탈퇴 정상 경로: 잔액과 진행 환전이 없을 때만 허용한다", () => {
    expect(canDeleteAccount({ eligible: true, clover_balance: 0, pending_cashout_count: 0, blocked_reasons: {} })).toBe(true);
  });

  it("TC-APP-09-2 탈퇴 거절 경로: 보류 환전이 있으면 차단한다", () => {
    expect(canDeleteAccount({ eligible: false, clover_balance: 0, pending_cashout_count: 1, blocked_reasons: { cashout: "cashout_in_progress" } })).toBe(false);
  });
});

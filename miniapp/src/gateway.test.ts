import { describe, expect, it } from "vitest";
import {
  demoGateway,
  parseCreditedSupportPurchase,
  supportPurchaseRecoveryDisposition,
  supportPurchaseResolutionError,
} from "./gateway";
import { GatewayError } from "./domain";

describe("공개 데이터 최소화 계약", () => {
  it("TC-AIT-008 친구 조회 정상 응답에는 금액과 순위 필드가 없다", async () => {
    const response = await demoGateway.listFriendGoals();
    const serialized = JSON.stringify(response);
    expect(response).toHaveLength(3);
    expect(serialized).not.toMatch(/amount|balance|rank|price/i);
  });

  it("TC-AIT-009 모르는 목표 slug는 goal_not_found로 거절한다", async () => {
    await expect(demoGateway.getFriendGoal("unknown")).rejects.toMatchObject({ code: "goal_not_found" });
  });

  it("TC-TOSS-04-1 demo 유료 응원은 수취인 클로버 적립 결과를 반환한다", async () => {
    const result = await demoGateway.purchaseSupport(101, 3);
    expect(result).toMatchObject({ cloverAmount: 3, isReplay: false });
  });

  it("TC-TOSS-04-2 demo 미결 주문 복구는 실결제 없이 빈 결과를 반환한다", async () => {
    await expect(demoGateway.recoverPendingSupportPurchases()).resolves.toEqual([]);
  });

  it("TC-TOSS-04-4 환불 대기는 상품 지급 성공으로 처리하지 않는다", () => {
    expect(parseCreditedSupportPurchase({
      data: {
        purchase_id: 92,
        status: "REFUND_PENDING",
        resolution_method: "TOSS_MANUAL",
      },
    })).toBeNull();
    expect(supportPurchaseResolutionError({ data: { status: "REFUND_PENDING" } })).toMatchObject({
      code: "purchase_refund_pending",
      message: "결제는 확인했지만 응원을 넣지 못했어요. 토스 앱에서 환불을 요청해 주세요. 해낼게가 확인한 뒤 승인할게요.",
    });
  });

  it("TC-TOSS-04-5 환불 완료 주문은 로컬 대기열에서 지우고 다음 주문 복구를 계속한다", () => {
    expect(supportPurchaseRecoveryDisposition(
      new GatewayError("purchase_refunded", "환불을 마쳤어요."),
    )).toBe("remove");
    expect(supportPurchaseRecoveryDisposition(
      new GatewayError("purchase_refund_pending", "환불 요청을 기다려요."),
    )).toBe("keep");
    expect(supportPurchaseRecoveryDisposition(new Error("network"))).toBe("throw");
  });
});

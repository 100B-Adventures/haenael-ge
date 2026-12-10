import { describe, expect, it, vi } from "vitest";
import {
  enqueueAlternativePurchase,
  enqueuePendingPurchase,
  recoverAlternativePurchases,
  recoverPendingPurchases,
  type PurchaseQueueStorage,
} from "../lib/purchase-recovery";

function memoryStorage(): PurchaseQueueStorage {
  let value: string | null = null;
  return {
    getItem: async () => value,
    setItem: async (_key, next) => { value = next; },
    removeItem: async () => { value = null; },
  };
}

describe("미완료 스토어 구매 복구", () => {
  it("TC-APP-02-9 Android 재실행은 원 intent로 멱등 재전송하고 클라이언트 consume을 하지 않는다", async () => {
    const storage = memoryStorage();
    await enqueuePendingPurchase(storage, {
      provider: "GOOGLE_PLAY", intentId: "intent-1", accountBinding: "account-1",
      productId: "haenael.cheer.clover.3", requestKey: "request-1", goalId: 9,
      cloverAmount: 3, message: "응원", anonymous: false,
    });
    const verify = vi.fn().mockResolvedValue({
      purchase_id: 1, status: "CREDITED", cheer_id: 2, clover_amount: 3,
      available_at: "2027-01-09T00:00:00Z", is_replay: false,
    });
    const finish = vi.fn();
    const result = await recoverPendingPurchases({
      storage,
      availablePurchases: [{ productId: "haenael.cheer.clover.3", purchaseToken: "token-1", id: "order-1" }],
      verify,
      persistResolutionNotice: vi.fn(),
      finishIosTransaction: finish,
    });
    expect(result).toEqual({ recovered: 1, pending: 0 });
    expect(verify).toHaveBeenCalledWith(expect.objectContaining({ intentId: "intent-1", receipt: "token-1" }));
    expect(finish).not.toHaveBeenCalled();
  });

  it("TC-APP-02-10 대체결제 응답 유실 뒤 같은 intent와 request key를 재전송한다", async () => {
    const storage = memoryStorage();
    await enqueueAlternativePurchase(storage, {
      intentId: "00000000-0000-0000-0000-000000000111",
      accountBinding: "00000000-0000-0000-0000-000000000112",
      requestKey: "toss-request-0001",
      paymentKey: "payment-key-0001",
      orderId: "order-0001",
      externalTransactionToken: "external-token-0001",
      message: "응원",
      anonymous: false,
    });
    const confirm = vi.fn().mockResolvedValue({ purchase_id: 91 });
    expect(await recoverAlternativePurchases({ storage, confirm })).toEqual({ recovered: 1, pending: 0 });
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({
      intentId: "00000000-0000-0000-0000-000000000111",
      requestKey: "toss-request-0001",
      paymentKey: "payment-key-0001",
    }));
  });

  it("TC-APP-02-17 복구 중 새 결제를 추가해도 새 큐 항목을 보존한다", async () => {
    const storage = memoryStorage();
    const purchase = (suffix: string) => ({
      intentId: `00000000-0000-0000-0000-0000000001${suffix}`,
      accountBinding: `00000000-0000-0000-0000-0000000002${suffix}`,
      requestKey: `toss-request-${suffix}`,
      paymentKey: `payment-key-${suffix}`,
      orderId: `order-${suffix}`,
      externalTransactionToken: `external-token-${suffix}`,
      message: "응원",
      anonymous: false,
    });
    await enqueueAlternativePurchase(storage, purchase("11"));
    let release!: () => void;
    const delayed = new Promise<void>((resolve) => { release = resolve; });
    const confirm = vi.fn(async () => delayed);
    const recovering = recoverAlternativePurchases({ storage, confirm });
    await vi.waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    await enqueueAlternativePurchase(storage, purchase("22"));
    release();
    await recovering;

    const retry = vi.fn().mockRejectedValue(new Error("network"));
    expect(await recoverAlternativePurchases({ storage, confirm: retry }))
      .toEqual({ recovered: 0, pending: 1 });
    expect(retry).toHaveBeenCalledWith(expect.objectContaining({
      requestKey: "toss-request-22",
    }));
  });

  it("TC-APP-02-18 Apple 환불 대기 기록 뒤 거래를 finish하고 복구 큐에서 지운다", async () => {
    const storage = memoryStorage();
    await enqueuePendingPurchase(storage, {
      provider: "APPLE", intentId: "intent-refund-1", accountBinding: "e621e1f8-4b32-4c6a-9d7b-0a21c176b012",
      productId: "haenael.cheer.clover.1", requestKey: "request-refund-1", goalId: 19,
      cloverAmount: 1, message: "응원", anonymous: false,
      receipt: "receipt-refund-1", providerTransactionId: "transaction-refund-1",
    });
    const events: string[] = [];
    const verify = vi.fn().mockImplementation(async () => {
      events.push("server-recorded");
      return { purchase_id: 91, status: "REFUND_PENDING", resolution_method: "APPLE_MANUAL", is_replay: false };
    });
    const finish = vi.fn().mockImplementation(async () => { events.push("store-finished"); });
    const result = await recoverPendingPurchases({
      storage,
      availablePurchases: [{
        productId: "haenael.cheer.clover.1",
        appAccountToken: "E621E1F8-4B32-4C6A-9D7B-0A21C176B012",
        purchaseToken: "receipt-refund-1",
        id: "transaction-refund-1",
        transactionId: "transaction-refund-1",
      }],
      verify,
      persistResolutionNotice: vi.fn().mockImplementation(async () => { events.push("notice-persisted"); }),
      finishIosTransaction: finish,
    });
    expect(result).toEqual({ recovered: 1, pending: 0 });
    expect(events).toEqual(["server-recorded", "notice-persisted", "store-finished"]);
  });

  it("TC-APP-02-22 스토어 복구 중 시작한 새 구매를 대기열에서 지우지 않는다", async () => {
    const storage = memoryStorage();
    await enqueuePendingPurchase(storage, {
      provider: "GOOGLE_PLAY", intentId: "intent-old", accountBinding: "account-old",
      productId: "haenael.cheer.clover.1", requestKey: "request-old", goalId: 19,
      cloverAmount: 1, message: "기존 응원", anonymous: false,
    });
    let release!: () => void;
    const delayed = new Promise<void>((resolve) => { release = resolve; });
    const verify = vi.fn(async () => {
      await delayed;
      return {
        purchase_id: 91, status: "CREDITED" as const, cheer_id: 92,
        clover_amount: 1, available_at: "2027-01-09T00:00:00Z", is_replay: false,
      };
    });
    const recovering = recoverPendingPurchases({
      storage,
      availablePurchases: [{
        productId: "haenael.cheer.clover.1", purchaseToken: "token-old", id: "order-old",
      }],
      verify,
      persistResolutionNotice: vi.fn(),
      finishIosTransaction: vi.fn(),
    });
    await vi.waitFor(() => expect(verify).toHaveBeenCalledTimes(1));
    await enqueuePendingPurchase(storage, {
      provider: "GOOGLE_PLAY", intentId: "intent-new", accountBinding: "account-new",
      productId: "haenael.cheer.clover.3", requestKey: "request-new", goalId: 20,
      cloverAmount: 3, message: "새 응원", anonymous: false,
    });
    release();
    expect(await recovering).toEqual({ recovered: 1, pending: 1 });

    const retry = vi.fn().mockRejectedValue(new Error("network"));
    expect(await recoverPendingPurchases({
      storage,
      availablePurchases: [{
        productId: "haenael.cheer.clover.3", purchaseToken: "token-new", id: "order-new",
      }],
      verify: retry,
      persistResolutionNotice: vi.fn(),
      finishIosTransaction: vi.fn(),
    })).toEqual({ recovered: 0, pending: 1 });
    expect(retry).toHaveBeenCalledWith(expect.objectContaining({
      intentId: "intent-new",
      requestKey: "request-new",
    }));
  });
});

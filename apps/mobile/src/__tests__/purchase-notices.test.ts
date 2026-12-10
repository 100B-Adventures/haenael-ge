import { describe, expect, it } from "vitest";
import {
  acknowledgePurchaseNotice,
  firstPurchaseNoticeForAccount,
  listPurchaseNotices,
  persistPurchaseNotice,
  type PurchaseNoticeStorage,
} from "../lib/purchase-notices";

function memoryStorage(): PurchaseNoticeStorage {
  const values = new Map<string, string>();
  return {
    getItem: async (key) => values.get(key) ?? null,
    setItem: async (key, value) => { values.set(key, value); },
    removeItem: async (key) => { values.delete(key); },
  };
}

describe("구매 결과 안내 저장", () => {
  it("TC-APP-02-23 앱을 다시 시작해도 확인 전 안내를 계정별로 다시 읽는다", async () => {
    const storage = memoryStorage();
    await persistPurchaseNotice(storage, {
      id: "APPLE:91:REFUND_PENDING",
      accountId: "member-a",
      message: "Apple 환불을 신청해 주세요.",
      createdAt: "2026-12-10T22:55:00+09:00",
    });
    await persistPurchaseNotice(storage, {
      id: "GOOGLE_PLAY:92:REFUND_PENDING",
      accountId: "member-b",
      message: "환불을 확인하고 있어요.",
      createdAt: "2026-12-10T22:56:00+09:00",
    });

    expect(await listPurchaseNotices(storage, "member-a")).toEqual([
      expect.objectContaining({ id: "APPLE:91:REFUND_PENDING", accountId: "member-a" }),
    ]);
    expect(await listPurchaseNotices(storage, "member-b")).toEqual([
      expect.objectContaining({ id: "GOOGLE_PLAY:92:REFUND_PENDING", accountId: "member-b" }),
    ]);
    expect(await listPurchaseNotices(storage, "member-c")).toEqual([]);
    const stored = [
      ...(await listPurchaseNotices(storage, "member-a")),
      ...(await listPurchaseNotices(storage, "member-b")),
    ];
    expect(firstPurchaseNoticeForAccount(stored, "member-a")?.accountId).toBe("member-a");
    expect(firstPurchaseNoticeForAccount(stored, "member-b")?.accountId).toBe("member-b");
    expect(firstPurchaseNoticeForAccount(stored, null)).toBeNull();
  });

  it("TC-APP-02-24 여러 안내는 중복 없이 저장되고 확인한 한 건만 지운다", async () => {
    const storage = memoryStorage();
    const first = {
      id: "APPLE:91:REFUND_PENDING",
      accountId: "member-a",
      message: "첫 안내",
      createdAt: "2026-12-10T22:55:00+09:00",
    };
    const second = {
      id: "APPLE:92:REFUNDED",
      accountId: "member-a",
      message: "둘째 안내",
      createdAt: "2026-12-10T22:56:00+09:00",
    };
    await persistPurchaseNotice(storage, first);
    await persistPurchaseNotice(storage, first);
    await persistPurchaseNotice(storage, second);

    expect((await listPurchaseNotices(storage, "member-a")).map((notice) => notice.id))
      .toEqual([first.id, second.id]);
    await acknowledgePurchaseNotice(storage, "member-a", first.id);
    expect((await listPurchaseNotices(storage, "member-a")).map((notice) => notice.id))
      .toEqual([second.id]);
  });
});

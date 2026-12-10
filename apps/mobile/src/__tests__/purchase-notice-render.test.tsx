import React, { type PropsWithChildren } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const appState = vi.hoisted(() => ({
  online: true,
  demoMode: false,
  purchaseNotice: null as null | {
    id: string;
    accountId: string;
    message: string;
    createdAt: string;
  },
  acknowledgePurchaseNotice: vi.fn(async () => undefined),
}));

vi.mock("expo-router", () => ({
  Link: ({ children }: PropsWithChildren) => <>{children}</>,
  usePathname: () => "/home",
}));

vi.mock("react-native-safe-area-context", () => ({
  SafeAreaView: ({ children }: PropsWithChildren) => <>{children}</>,
}));

vi.mock("../providers/AppProvider", () => ({
  useApp: () => appState,
}));

import { Screen } from "../components/ui";

beforeAll(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
    .IS_REACT_ACT_ENVIRONMENT = true;
});

beforeEach(() => {
  appState.purchaseNotice = {
    id: "APPLE:91:REFUND_PENDING",
    accountId: "member-a",
    message: "Apple 환불을 신청해 주세요.",
    createdAt: "2026-12-10T22:55:00+09:00",
  };
  appState.acknowledgePurchaseNotice.mockClear();
});

describe("구매 결과 안내 화면", () => {
  it("TC-APP-02-25 렌더된 안내는 사용자가 확인을 누르기 전까지 사라지지 않는다", async () => {
    let renderer!: ReactTestRenderer;
    await act(async () => { renderer = create(<Screen>화면 본문</Screen>); });
    const noticeText = () => renderer.root.findAll((node) => String(node.type) === "Text")
      .map((node) => node.children.join(""));

    expect(noticeText()).toContain("Apple 환불을 신청해 주세요.");
    await act(async () => { await Promise.resolve(); });
    expect(noticeText()).toContain("Apple 환불을 신청해 주세요.");
    expect(appState.acknowledgePurchaseNotice).not.toHaveBeenCalled();

    await act(async () => {
      renderer.root.findByProps({ testID: "purchase-notice-acknowledge" }).props.onPress();
    });
    expect(appState.acknowledgePurchaseNotice)
      .toHaveBeenCalledWith("APPLE:91:REFUND_PENDING");
    appState.purchaseNotice = null;
    await act(async () => { renderer.update(<Screen>화면 본문</Screen>); });
    expect(noticeText()).not.toContain("Apple 환불을 신청해 주세요.");
  });
});

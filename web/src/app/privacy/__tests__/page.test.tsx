import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import PrivacyPage from "../page";
import { AnalyticsConsentProvider } from "@/components/analytics/AnalyticsConsentProvider";

function renderPrivacyPage() {
  return render(<AnalyticsConsentProvider><PrivacyPage /></AnalyticsConsentProvider>);
}

describe("개인정보처리방침", () => {
  it("P1-16 카카오·솔라피 알림 처리를 비활성으로 잘못 고지하지 않는다", async () => {
    renderPrivacyPage();
    await waitFor(() => expect(screen.getByTestId("analytics-consent-controls")).toHaveTextContent("켜짐"));

    const page = screen.getByTestId("privacy-page");
    expect(page).toHaveTextContent("카카오톡 알림톡 발송");
    expect(page).toHaveTextContent("알림톡 발송 요청 중계에 이용");
    expect(page).toHaveTextContent("발송할 수 없으면 인앱 알림으로 대체");
    expect(
      screen.getByText("(주)카카오").closest("li"),
    ).not.toHaveTextContent("비활성");
    expect(
      screen.getByText("(주)넥스모어시스템즈(솔라피)").closest("li"),
    ).not.toHaveTextContent("비활성");
  });

  it("GA4·Clarity·Meta 의 수집 항목, 국외 이전, 보유기간과 거부 경로를 고지한다(D-065)", async () => {
    renderPrivacyPage();
    await waitFor(() => expect(screen.getByTestId("analytics-consent-controls")).toHaveTextContent("켜짐"));
    const page = screen.getByTestId("privacy-page");

    expect(page).toHaveTextContent("transaction_id: 주문번호");
    expect(page).toHaveTextContent("clarityMS@microsoft.com");
    expect(page).toHaveTextContent("최대 14개월");
    expect(page).toHaveTextContent("재생 데이터 30일");
    expect(page).toHaveTextContent("Meta Platforms, Inc.(미국");
    expect(page).toHaveTextContent("광고 성과 측정");
    expect(page).toHaveTextContent("별도 동의 절차 없이 기본으로");
    expect(page).not.toHaveTextContent("Meta 픽셀을 제거");
    expect(page).toHaveTextContent("분석·광고 측정 끄기");
    expect(screen.getByTestId("analytics-consent-controls")).toBeInTheDocument();
  });

  it("목차와 본문 외부 링크에 44px 누름 영역 계약을 적용한다", async () => {
    renderPrivacyPage();
    await waitFor(() => expect(screen.getByTestId("analytics-consent-controls")).toHaveTextContent("켜짐"));

    const toc = screen.getByRole("navigation", { name: "개인정보처리방침 목차" });
    expect(toc.querySelectorAll("a")).toHaveLength(4);
    expect(toc.querySelectorAll("a[href^='#']")).toHaveLength(4);

    const bodyLinks = screen.getByTestId("privacy-page")
      .querySelectorAll("a.legal-document-link");
    expect(bodyLinks).toHaveLength(3);
  });
});

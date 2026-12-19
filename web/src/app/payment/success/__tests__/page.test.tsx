import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PRODUCT_COPY } from "@/lib/copy/generated/app-payment-success-page";
import PaymentSuccessPage from "../page";

const { createServerSupabaseClientMock, purchaseConversionMock } = vi.hoisted(() => ({
  createServerSupabaseClientMock: vi.fn(),
  purchaseConversionMock: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: createServerSupabaseClientMock,
}));

const conversionLease = {
  leaseToken: "lease-token",
  eventId: "haenael-purchase:order-new",
  expiresAt: "2099-01-01T00:00:00.000Z",
};

const urlCleanerMock = vi.hoisted(() => vi.fn());
vi.mock("../PaymentUrlCleaner", () => ({
  PaymentUrlCleaner: (props: unknown) => {
    urlCleanerMock(props);
    return null;
  },
}));

vi.mock("../PurchaseConversion", () => ({
  PurchaseConversion: (props: unknown) => {
    purchaseConversionMock(props);
    return null;
  },
}));

beforeEach(() => {
  createServerSupabaseClientMock.mockReset();
  purchaseConversionMock.mockClear();
  urlCleanerMock.mockClear();
});

async function renderCodeOnlyFailure(code: string) {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key");
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
    ok: false,
    json: () => Promise.resolve({ error: { code } }),
  }));
  render(await PaymentSuccessPage({
    searchParams: Promise.resolve({ paymentKey: "pk", orderId: "order", amount: "3000" }),
  }));
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("VO-04 비카드 오류는 server message 없이 client copy로 표시한다", async () => {
  await renderCodeOnlyFailure("unsupported_payment_method");
  expect(screen.getByText("지원하지 않는 결제수단이라 자동 취소했어요. 금액이 보이면 취소 반영까지 잠시 걸릴 수 있어요.")).toBeInTheDocument();
});

it("VO-04 비카드 보상 실패는 server message 없이 client copy로 표시한다", async () => {
  await renderCodeOnlyFailure("manual_reconcile_required");
  expect(screen.getByText(/결제 금액이 빠져나갔을 수 있지만/)).toHaveTextContent("주문번호 order");
});

it.each([
  ["payment_failed", "결제 승인 또는 응원 반영에 실패했어요"],
  ["payment_canceled", "결제가 취소됐어요"],
])("PAY-STATE-02 %s 최종 상태를 사용자 안내로 표시한다", async (code, copy) => {
  await renderCodeOnlyFailure(code);
  expect(screen.getByText(new RegExp(copy))).toBeInTheDocument();
});

it("최초 서버 승인은 pending lease를 브라우저 전달 컴포넌트에 넘긴다", async () => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key");
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
    ok: true,
    json: () => Promise.resolve({ goalTitle: "편입 합격 해낼게", conversionLease }),
  }));

  render(await PaymentSuccessPage({
    searchParams: Promise.resolve({
      paymentKey: "pk",
      orderId: "order-new",
      amount: "3000",
      goalSlug: "friend-goal",
    }),
  }));

  expect(screen.getByText('"편입 합격 해낼게" 목표에 응원을 보냈어요.')).toBeInTheDocument();
  expect(screen.getByText("친구의 워드맵에 응원 단어가 쌓였어요.")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "친구 목표로 돌아가기" })).toHaveAttribute("href", "/g/friend-goal");
  expect(screen.getByRole("link", { name: "해낼게 홈으로" })).toHaveAttribute("href", "/");
  expect(purchaseConversionMock).toHaveBeenCalledWith({
    orderId: "order-new",
    paymentKey: "pk",
    value: 3000,
    initialLease: conversionLease,
  });
});

it("G7-DOPAMINE 결제 직후 확정된 응원과 최신 워드맵의 성장 결과를 보여준다", async () => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key");
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
    ok: true,
    json: () => Promise.resolve({
      cheerId: 91,
      goalTitle: "편입 합격 해낼게",
      conversionLease,
    }),
  }));

  const cheerQuery = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({
      data: { goal_id: 11, message: "끝까지 응원할게" },
      error: null,
    }),
  };
  const goalQuery = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({
      data: {
        id: 11,
        slug: "friend-goal",
        title: "편입 합격 해낼게",
        cover_preset_key: "c3",
        cover_public_path: null,
      },
      error: null,
    }),
  };
  const rpc = vi.fn().mockResolvedValue({
    data: [
      { word: "끝까지", word_count: 3 },
      { word: "응원", word_count: 2 },
    ],
    error: null,
  });
  createServerSupabaseClientMock.mockResolvedValue({
    from: vi.fn((table: string) => table === "cheer_public" ? cheerQuery : goalQuery),
    rpc,
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user: null }, error: null }),
    },
  });

  render(await PaymentSuccessPage({
    searchParams: Promise.resolve({
      paymentKey: "pk",
      orderId: "order-growth",
      amount: "3000",
      goalSlug: "friend-goal",
    }),
  }));

  expect(screen.getByTestId("payment-success-state")).toBeInTheDocument();
  expect(screen.getByTestId("payment-success-state")).toHaveAttribute(
    "data-hydrated",
    "true",
  );
  expect(screen.queryByTestId("payment-dopamine-overlay")).not.toBeInTheDocument();
  const backLink = screen.getByRole("link", { name: "친구 목표로 돌아가기" });
  expect(backLink).toHaveAttribute("href", "/g/friend-goal");
  fireEvent.click(backLink);

  expect(screen.queryByTestId("payment-success-state")).not.toBeInTheDocument();
  expect(screen.getByTestId("payment-dopamine-overlay")).toBeInTheDocument();
  expect(screen.getByTestId("payment-growth-count")).toHaveTextContent("5개의 응원 단어");
  expect(screen.getByRole("heading", { name: "응원을 보내면 내가 쓴 단어가 바로 쌓여요" })).toBeInTheDocument();
  expect(screen.getByText(/로그인한 이름으로 보낸 응원/)).toBeInTheDocument();
  expect(screen.getByTestId("payment-growth-feedback")).toHaveTextContent(
    PRODUCT_COPY.GROWTH_FEEDBACK,
  );
  expect(screen.getByTestId("payment-growth-message")).toHaveTextContent("끝까지 응원할게");
  expect(screen.getByTestId("payment-growth-wordmap")).toHaveTextContent("끝까지");
  expect(screen.getByTestId("payment-growth-cheer-link")).toHaveAttribute(
    "href",
    "/g/friend-goal#cheer",
  );
  expect(screen.getByTestId("receiver-bottom-nav")).toBeInTheDocument();
  expect(rpc).toHaveBeenCalledWith("get_wordmap", { p_goal_id: 11 });
});

it("sent 또는 활성 lease 재수신은 성공 UI만 복구하고 전환은 보내지 않는다", async () => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key");
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
    ok: true,
    json: () => Promise.resolve({
      goalTitle: "편입 합격 해낼게",
      idempotent: true,
      conversionLease: null,
    }),
  }));

  render(await PaymentSuccessPage({
    searchParams: Promise.resolve({ paymentKey: "pk", orderId: "order-replay", amount: "3000" }),
  }));

  expect(screen.getByText("응원이 전달됐어요")).toBeInTheDocument();
  expect(purchaseConversionMock).not.toHaveBeenCalled();
});

it("웹훅 선확정이어도 첫 브라우저 delivery lease면 전환을 보낸다", async () => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key");
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
    ok: true,
    json: () => Promise.resolve({
      goalTitle: "편입 합격 해낼게",
      idempotent: true,
      conversionLease: { ...conversionLease, eventId: "haenael-purchase:order-webhook-first" },
    }),
  }));

  render(await PaymentSuccessPage({
    searchParams: Promise.resolve({
      paymentKey: "pk",
      orderId: "order-webhook-first",
      amount: "3000",
    }),
  }));

  expect(purchaseConversionMock).toHaveBeenCalledWith({
    orderId: "order-webhook-first",
    paymentKey: "pk",
    value: 3000,
    initialLease: { ...conversionLease, eventId: "haenael-purchase:order-webhook-first" },
  });
});

it("공개 confirmed 쿼리만으로 성공 화면을 만들 수 없다", async () => {
  const fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);

  const forgedParams = {
    confirmed: "1",
    orderId: "forged",
    amount: "3000",
  } as { paymentKey?: string; orderId?: string; amount?: string; goalSlug?: string };

  render(await PaymentSuccessPage({
    searchParams: Promise.resolve(forgedParams),
  }));

  expect(screen.getByText("결제 정보가 부족해요")).toBeInTheDocument();
  expect(fetchMock).not.toHaveBeenCalled();
  expect(purchaseConversionMock).not.toHaveBeenCalled();
});

it("lease 가 없는 성공 화면(이미 전송됨·분석 거부)에서도 주소 정리가 붙는다", async () => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key");
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
    ok: true,
    json: () => Promise.resolve({ goalTitle: "편입 합격 해낼게", conversionLease: null }),
  }));

  render(await PaymentSuccessPage({
    searchParams: Promise.resolve({ paymentKey: "pk", orderId: "order-sent", amount: "3000", goalSlug: "friend-goal" }),
  }));

  expect(purchaseConversionMock).not.toHaveBeenCalled();
  expect(urlCleanerMock).toHaveBeenCalledWith({ cleanPath: "/g/friend-goal" });
});

it("결제 확인이 실패한 화면에는 주소 정리를 붙이지 않는다(새로고침으로 다시 확인할 수 있게)", async () => {
  await renderCodeOnlyFailure("payment_failed");
  expect(urlCleanerMock).not.toHaveBeenCalled();
});

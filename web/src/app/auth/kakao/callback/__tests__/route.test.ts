import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { buildOAuthState } from "@/lib/auth/kakao-state";

const mockClaim = vi.fn();
const mockVerifyOtp = vi.fn();
const mockMarkAuthConversion = vi.fn();

vi.mock("@/lib/supabase/service", () => ({
  createServiceRoleClient: () => ({ rpc: mockClaim }),
}));
vi.mock("@/lib/supabase/route-handler", () => ({
  createRouteHandlerClient: () => ({
    auth: { verifyOtp: mockVerifyOtp },
  }),
}));
vi.mock("@/lib/auth/signup-mark", () => ({
  markAuthConversion: (...args: unknown[]) => mockMarkAuthConversion(...args),
}));

function callbackRequest(code = "one-time-kakao-code", extraCookie = "") {
  const nonce = "callback-test-nonce";
  const state = buildOAuthState(nonce, "/onboarding");
  return new NextRequest(
    `http://localhost:3000/auth/kakao/callback?code=${code}&state=${encodeURIComponent(state)}`,
    { headers: { cookie: `kakao_oauth_nonce=${nonce}${extraCookie ? `; ${extraCookie}` : ""}` } },
  );
}

function efBody(): Record<string, unknown> {
  const call = vi.mocked(fetch).mock.calls[0];
  return JSON.parse(String((call[1] as RequestInit).body));
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "test-anon-key");
  vi.stubEnv("NEXT_PUBLIC_APP_URL", "http://localhost:3000");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-service-role-key");
  vi.stubGlobal("crypto", {
    subtle: {
      digest: vi.fn(async () => new Uint8Array(32).fill(7).buffer),
    },
  });
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(
    JSON.stringify({ hashed_token: "token-hash", type: "email" }),
    { status: 200, headers: { "content-type": "application/json" } },
  )));
  mockVerifyOtp.mockResolvedValue({
    data: { user: { id: "user-1" } },
    error: null,
  });
});

describe("GET /auth/kakao/callback", () => {
  it("KAKAO-CALLBACK-01: 첫 callback만 EF와 verifyOtp를 호출한다", async () => {
    mockClaim.mockResolvedValue({ data: true, error: null });
    const { GET } = await import("../route");

    const response = await GET(callbackRequest());

    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/auth/kakao/pending?redirect=%2Fonboarding",
    );
    expect(mockClaim).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledOnce();
    expect(mockVerifyOtp).toHaveBeenCalledOnce();
  });

  it("KAKAO-CALLBACK-NEG-01: 같은 code의 동시 두 번째 요청은 세션 발급 없이 복귀한다", async () => {
    mockClaim
      .mockResolvedValueOnce({ data: true, error: null })
      .mockResolvedValueOnce({ data: false, error: null });
    const { GET } = await import("../route");

    const responses = await Promise.all([
      GET(callbackRequest()),
      GET(callbackRequest()),
    ]);

    expect(responses.map((response) => response.headers.get("location"))).toEqual([
      "http://localhost:3000/auth/kakao/pending?redirect=%2Fonboarding",
      "http://localhost:3000/auth/kakao/pending?redirect=%2Fonboarding",
    ]);
    expect(mockClaim).toHaveBeenCalledTimes(2);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(mockVerifyOtp).toHaveBeenCalledTimes(1);
  });

  it("KAKAO-CALLBACK-02: claim 저장소 장애 시 경고 뒤 기존 세션 발급을 계속한다", async () => {
    mockClaim.mockResolvedValue({
      data: null,
      error: { message: "database unavailable" },
    });
    const { GET } = await import("../route");

    const response = await GET(callbackRequest());

    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/auth/kakao/pending?redirect=%2Fonboarding",
    );
    expect(fetch).toHaveBeenCalledOnce();
    expect(mockVerifyOtp).toHaveBeenCalledOnce();
  });

  it("KAKAO-CALLBACK-NEG-03: 세션 검증 실패도 원래 redirect 경로를 재시도 링크에 남긴다", async () => {
    mockClaim.mockResolvedValue({ data: true, error: null });
    mockVerifyOtp.mockResolvedValue({
      data: { user: null },
      error: { name: "AuthApiError" },
    });
    const { GET } = await import("../route");

    const response = await GET(callbackRequest());

    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/?auth_error=session_failed&redirect=%2Fonboarding",
    );
  });

  it("KAKAO-CALLBACK-DIAG-01: 진단 로그는 요청 특성과 응답 종류만 남기고 code·token 원문을 남기지 않는다", async () => {
    mockClaim.mockResolvedValue({ data: true, error: null });
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const { GET } = await import("../route");
    const request = callbackRequest("sensitive-kakao-code");
    request.headers.set("user-agent", "KAKAOTALK 11.4.2 iOS");
    request.headers.set("sec-fetch-dest", "document");
    request.headers.set("sec-fetch-mode", "navigate");
    request.headers.set("sec-purpose", "prefetch");
    request.headers.set("x-requested-with", "com.kakao.talk");

    await GET(request);

    const logs = info.mock.calls.flat().join(" ");
    expect(logs).toContain('"claimResult":"claimed"');
    expect(logs).toContain('"finalResponseKind":"pending_session_check"');
    expect(logs).toContain('"secFetchDest":"document"');
    expect(logs).not.toContain("sensitive-kakao-code");
    expect(logs).not.toContain("token-hash");
  });

  it("KAKAO-CALLBACK-ACQ-01: 첫 유입 쿠키가 있으면 검증한 값만 EF 본문 attribution 으로 보낸다", async () => {
    mockClaim.mockResolvedValue({ data: true, error: null });
    const { GET } = await import("../route");

    await GET(callbackRequest("c1", "hg_first_touch=v=1&utm_source=Threads&utm_medium=social&utm_campaign=c1&referrer_host=l.threads.com"));

    expect(efBody()).toEqual({
      code: "c1",
      redirect_uri: "http://localhost:3000/auth/kakao/callback",
      attribution: { utm_source: "threads", utm_medium: "social", utm_campaign: "c1", referrer_host: "l.threads.com" },
    });
  });

  it("KAKAO-CALLBACK-ACQ-02: 쿠키가 없거나 깨졌거나 규격 밖이면 attribution 없이 기존 본문 그대로, 로그인은 계속된다", async () => {
    mockClaim.mockResolvedValue({ data: true, error: null });
    const { GET } = await import("../route");

    for (const cookie of ["", "hg_first_touch=garbage", "hg_first_touch=v=2&utm_source=x"]) {
      // Response 본문은 한 번만 읽을 수 있어 반복마다 새로 만든다.
      vi.mocked(fetch).mockReset().mockImplementation(async () => new Response(
        JSON.stringify({ hashed_token: "token-hash", type: "email" }),
        { status: 200, headers: { "content-type": "application/json" } },
      ));
      const response = await GET(callbackRequest("c2", cookie));
      expect(response.headers.get("location")).toBe("http://localhost:3000/auth/kakao/pending?redirect=%2Fonboarding");
      expect(efBody()).toEqual({ code: "c2", redirect_uri: "http://localhost:3000/auth/kakao/callback" });
    }
  });

  it("KAKAO-CALLBACK-ACQ-03: URL·긴 값은 EF 로 보내지 않는다", async () => {
    mockClaim.mockResolvedValue({ data: true, error: null });
    const { GET } = await import("../route");

    await GET(callbackRequest("c3", `hg_first_touch=v=1&utm_source=${encodeURIComponent("https://x.test/?paymentKey=1")}&utm_campaign=${"a".repeat(61)}&referrer_host=ok.example.com`));

    expect(efBody().attribution).toEqual({ referrer_host: "ok.example.com" });
  });
});

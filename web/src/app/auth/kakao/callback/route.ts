// auth/kakao/callback/route.ts — 카카오 커스텀 OAuth 콜백 Route Handler
// 슬라이스 #3 실구현.
//
// 흐름:
//   카카오 → /auth/kakao/callback?code={code}&state={redirectTo}
//   ↓
//   EF `auth-kakao` 호출: code + redirect_uri → hashed_token
//   ↓
//   supabase.auth.verifyOtp({ token_hash, type: 'email' }) → 세션 쿠키 세팅
//   ↓
//   redirect → state 또는 /me
//
// state 파라미터: LoginSheet 에서 로그인 후 돌아올 경로를 인코딩 (e.g., '/onboarding')
//
// 에러 처리: 모든 실패 → /?auth_error={code} 로 리다이렉트 (dead-end 0 원칙)

import { NextRequest, NextResponse } from "next/server";
import { createRouteHandlerClient } from "@/lib/supabase/route-handler";
import { createServiceRoleClient } from "@/lib/supabase/service";
import { markAuthConversion } from "@/lib/auth/signup-mark";
import { FIRST_TOUCH_COOKIE, parseFirstTouchCookie } from "@/lib/analytics/first-touch";
import {
  KAKAO_OAUTH_NONCE_COOKIE,
  parseOAuthState,
  timingSafeEqualString,
} from "@/lib/auth/kakao-state";

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("");
}

type ClaimResult = "not_attempted" | "claimed" | "duplicate" | "error_fail_open";

function callbackDiagnostics(request: NextRequest) {
  const header = (name: string, maxLength = 180) =>
    (request.headers.get(name) ?? "").slice(0, maxLength);
  return {
    userAgent: header("user-agent", 300),
    secFetchDest: header("sec-fetch-dest"),
    secFetchMode: header("sec-fetch-mode"),
    secPurpose: header("sec-purpose"),
    requestedWith: header("x-requested-with"),
  };
}

function logCallbackResult(
  request: NextRequest,
  claimResult: ClaimResult,
  finalResponseKind: string,
  reason?: string,
) {
  console.info("[auth/kakao/callback]", JSON.stringify({
    ...callbackDiagnostics(request),
    claimResult,
    finalResponseKind,
    ...(reason ? { reason } : {}),
  }));
}

function pendingRedirect(request: NextRequest, redirectPath: string) {
  const pendingUrl = new URL("/auth/kakao/pending", request.url);
  pendingUrl.searchParams.set("redirect", redirectPath);
  return NextResponse.redirect(pendingUrl);
}

function authErrorRedirect(
  request: NextRequest,
  reason: string,
  redirectPath?: string,
) {
  const errorUrl = new URL("/", request.url);
  errorUrl.searchParams.set("auth_error", reason);
  if (redirectPath) errorUrl.searchParams.set("redirect", redirectPath);
  return NextResponse.redirect(errorUrl);
}

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const error = url.searchParams.get("error");
  const errorDescription = url.searchParams.get("error_description");
  const state = url.searchParams.get("state");

  // 보안 결함1 수정 (로그인 CSRF/세션 고정): state = nonce.path 로 파싱하고
  // httpOnly 쿠키의 nonce와 상수시간 비교로 대조한다. 대조 후(성공/실패
  // 무관) 쿠키는 항상 삭제한다 — 재사용 방지.
  const cookieNonce = request.cookies.get(KAKAO_OAUTH_NONCE_COOKIE)?.value;
  const parsedState = parseOAuthState(state);

  const nonceValid =
    !!cookieNonce &&
    !!parsedState &&
    timingSafeEqualString(cookieNonce, parsedState.nonce);

  if (!nonceValid) {
    console.warn("[auth/kakao/callback] state nonce mismatch");
    const invalidStateResponse = authErrorRedirect(request, "invalid_state");
    invalidStateResponse.cookies.delete(KAKAO_OAUTH_NONCE_COOKIE);
    logCallbackResult(request, "not_attempted", "auth_error_redirect", "invalid_state");
    return invalidStateResponse;
  }

  const redirectTo = parsedState.redirectPath;

  // 카카오가 에러를 반환한 경우 (예: 사용자 취소)
  if (error || !code) {
    const reason = error === "access_denied" ? "cancelled" : "kakao_failed";
    console.warn("[auth/kakao/callback] provider returned error", {
      reason,
      hasDescription: Boolean(errorDescription),
    });
    const errResponse = authErrorRedirect(request, reason, redirectTo);
    errResponse.cookies.delete(KAKAO_OAUTH_NONCE_COOKIE);
    logCallbackResult(request, "not_attempted", "auth_error_redirect", reason);
    return errResponse;
  }

  // ─── EF auth-kakao 호출 ───────────────────────────────────────────────────

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const appUrl = process.env.NEXT_PUBLIC_APP_URL;

  if (!supabaseUrl || !anonKey || !appUrl) {
    console.error("[auth/kakao/callback] missing env vars");
    const response = authErrorRedirect(request, "config_error", redirectTo);
    response.cookies.delete(KAKAO_OAUTH_NONCE_COOKIE);
    logCallbackResult(request, "not_attempted", "auth_error_redirect", "config_error");
    return response;
  }

  // 카카오톡 인앱 브라우저가 같은 callback을 동시에 여러 번 요청해도 EF의
  // generate_link는 한 번만 실행한다. code 원문은 저장하지 않고 SHA-256만
  // 15분 claim한다. claim 저장소 장애는 OAuth 자체를 막지 않고 경고 뒤 기존
  // 흐름을 계속한다. 중복 요청은 브라우저 세션 확인 화면에서 최종 판정한다.
  let claimResult: ClaimResult = "not_attempted";
  try {
    const codeHash = await sha256Hex(code);
    const { data: claimed, error: claimError } = await createServiceRoleClient()
      .rpc("claim_kakao_oauth_callback", { p_code_hash: codeHash });
    if (claimError) throw claimError;
    if (!claimed) {
      claimResult = "duplicate";
      const duplicateResponse = pendingRedirect(request, redirectTo);
      duplicateResponse.cookies.delete(KAKAO_OAUTH_NONCE_COOKIE);
      logCallbackResult(request, claimResult, "pending_session_check");
      return duplicateResponse;
    }
    claimResult = "claimed";
  } catch (claimError) {
    claimResult = "error_fail_open";
    console.warn("[auth/kakao/callback] callback claim unavailable; continuing", {
      errorName: claimError instanceof Error ? claimError.name : "unknown",
    });
  }

  const callbackUri = `${appUrl}/auth/kakao/callback`;
  const firstTouch = parseFirstTouchCookie(request.cookies.get(FIRST_TOUCH_COOKIE)?.value);

  let efData: { hashed_token?: string; type?: string; error?: { code: string; message: string } };

  try {
    const efResponse = await fetch(`${supabaseUrl}/functions/v1/auth-kakao`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        // anon key: auth-kakao EF는 공개 엔드포인트(🔓)
        Authorization: `Bearer ${anonKey}`,
      },
      // 첫 유입 출처(1st-party 쿠키)는 서버가 다시 검증해 새 회원일 때만 저장한다. 없거나 깨졌으면 보내지 않는다.
      body: JSON.stringify({
        code,
        redirect_uri: callbackUri,
        ...(firstTouch ? { attribution: firstTouch } : {}),
      }),
    });

    efData = await efResponse.json();

    if (!efResponse.ok) {
      const errCode = efData?.error?.code ?? "ef_error";
      console.error("[auth/kakao/callback] edge function rejected callback", {
        status: efResponse.status,
        errorCode: errCode,
      });
      const response = authErrorRedirect(request, errCode, redirectTo);
      response.cookies.delete(KAKAO_OAUTH_NONCE_COOKIE);
      logCallbackResult(request, claimResult, "auth_error_redirect", errCode);
      return response;
    }
  } catch (networkErr) {
    console.error("[auth/kakao/callback] edge function network error", {
      errorName: networkErr instanceof Error ? networkErr.name : "unknown",
    });
    const response = authErrorRedirect(request, "ef_network_error", redirectTo);
    response.cookies.delete(KAKAO_OAUTH_NONCE_COOKIE);
    logCallbackResult(request, claimResult, "auth_error_redirect", "ef_network_error");
    return response;
  }

  if (!efData?.hashed_token || !efData?.type) {
    console.error("[auth/kakao/callback] edge function response missing session token fields");
    const response = authErrorRedirect(request, "missing_token", redirectTo);
    response.cookies.delete(KAKAO_OAUTH_NONCE_COOKIE);
    logCallbackResult(request, claimResult, "auth_error_redirect", "missing_token");
    return response;
  }

  // ─── Supabase 세션 확립 ───────────────────────────────────────────────────
  // verifyOtp 로 magic link token을 세션으로 교환.
  // createRouteHandlerClient 는 response.cookies 에 직접 세팅하므로
  // redirect response 에 세션 쿠키가 포함된다.

  const successResponse = pendingRedirect(request, redirectTo);

  const supabase = createRouteHandlerClient(request, successResponse);

  const { data: verified, error: verifyError } = await supabase.auth.verifyOtp({
    token_hash: efData.hashed_token,
    type: efData.type as "email",
  });

  if (verifyError) {
    console.error("[auth/kakao/callback] session verification failed", {
      errorName: verifyError.name ?? "unknown",
    });
    const response = authErrorRedirect(request, "session_failed", redirectTo);
    response.cookies.delete(KAKAO_OAUTH_NONCE_COOKIE);
    logCallbackResult(request, claimResult, "auth_error_redirect", "session_failed");
    return response;
  }

  markAuthConversion(successResponse, verified?.user);

  // nonce는 1회용 — 성공 경로에서도 삭제(재사용 방지)
  successResponse.cookies.delete(KAKAO_OAUTH_NONCE_COOKIE);

  logCallbackResult(request, claimResult, "pending_session_check");

  // 세션 쿠키가 successResponse.cookies 에 세팅된 상태로 확인 화면에 리다이렉트
  return successResponse;
}

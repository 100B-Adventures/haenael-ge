// toss-confirm — POST: 확정 영수증 재조회 또는 서버승인 + payment DONE + cheer CONFIRMED + ledger EARN
// architecture: 토스 서버승인(paymentKey+orderId+amount) → 원장 EARN → cheer CONFIRMED 원자적.
//
// 알림(N1/N2): 받는사람 인앱 알림은 confirm_cheer_payment RPC 트랜잭션 안에서
// 먼저 생성한다. RPC 커밋 성공 뒤 member.phone이 있을 때만 notify EF를 호출하며,
// 전화번호/환경변수/발송 오류는 기존 INAPP 알림으로 강등해 결제를 깨뜨리지 않는다.

import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { withRegionHeader } from "../_shared/region.ts";
import {
  isSupportedCheerPaymentMethod,
  TossClient,
  TossConfirmError,
  TossPaymentLookupError,
} from "../_shared/toss.ts";
import { toPublicError } from "../_shared/errors.ts";
import { sendSlackAlert } from "../_shared/slack.ts";
import { dispatchCheerReceivedNotification } from "../_shared/cheer-notification.ts";
import { isAlimtalkConfigured } from "../_shared/alimtalk.ts";
import { firePay } from "../_shared/ops-event.ts";
import { serveWithGlitchTip } from "../_shared/glitchtip.ts";

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const TERMINAL_TOSS_PAYMENT_STATUSES = new Set([
  "ABORTED",
  "CANCELED",
  "EXPIRED",
]);

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: withRegionHeader(
      new Headers({ "Content-Type": "application/json", ...CORS_HEADERS }),
    ),
  });
}

function sanitizedConfirmResponse(confirm: {
  paymentKey: string;
  orderId: string;
  status: string;
  totalAmount: number;
  method: string;
  easyPay?: { provider: string; amount: number; discountAmount: number };
  approvedAt: string;
  receiptUrl?: string;
}) {
  return {
    source: "toss-confirm",
    paymentKey: confirm.paymentKey,
    orderId: confirm.orderId,
    status: confirm.status,
    totalAmount: confirm.totalAmount,
    method: confirm.method,
    easyPay: confirm.easyPay ?? null,
    approvedAt: confirm.approvedAt,
    receiptUrl: confirm.receiptUrl ?? null,
  };
}

export async function runWebCreditOperation(
  supabase: Pick<SupabaseClient, "rpc">,
  action: "BEGIN" | "CREDIT" | "CANCELED" | "RECOVERY_REQUIRED",
  orderId: string,
  payload: Record<string, unknown> = {},
) {
  return await supabase.rpc("credit_purchase", {
    p_action: action,
    p_channel: "WEB_TOSS",
    p_reference: orderId,
    p_payload: payload,
    p_secret: null,
  });
}

type ConversionLease = {
  leaseToken: string;
  eventId: string;
  expiresAt: string;
};

type ConversionDelivery =
  | { state: "leased"; lease: ConversionLease }
  | { state: "pending"; retryAt: string | null }
  | { state: "sent" }
  | { state: "unavailable" };

async function leaseBrowserConversion(
  supabase: SupabaseClient,
  orderId: string,
  paymentKey: string,
): Promise<ConversionDelivery> {
  const { data, error } = await supabase.rpc("lease_payment_conversion", {
    p_order_id: orderId,
    p_payment_key: paymentKey,
    p_lease_seconds: 300,
  });
  if (error) {
    // 분석 이벤트 lease 실패는 결제 성공을 뒤집지 않는다. 전환은 안전하게 생략한다.
    console.error("[toss-confirm] browser conversion lease failed:", error);
    return { state: "unavailable" };
  }
  const row = Array.isArray(data) ? data[0] : data;
  if (row?.delivery_state === "sent") return { state: "sent" };
  if (row?.delivery_state === "pending" && row?.eligible !== true) {
    return {
      state: "pending",
      retryAt: typeof row.expires_at === "string" ? row.expires_at : null,
    };
  }
  if (
    row?.eligible !== true || typeof row.lease_token !== "string" ||
    typeof row.event_id !== "string" || typeof row.expires_at !== "string"
  ) return { state: "unavailable" };
  return {
    state: "leased",
    lease: {
      leaseToken: row.lease_token,
      eventId: row.event_id,
      expiresAt: row.expires_at,
    },
  };
}

export async function handleTossConfirm(req: Request) {
  if (req.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: withRegionHeader(new Headers(CORS_HEADERS)),
    });
  }

  if (req.method !== "POST") {
    return json(405, {
      error: { code: "method_not_allowed" },
    });
  }

  const paymentsEnabled = Deno.env.get("PAYMENTS_ENABLED") === "true";

  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) {
    return json(401, {
      error: { code: "unauthorized" },
    });
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json(400, {
      error: { code: "invalid_json" },
    });
  }

  const paymentKey = typeof body.paymentKey === "string"
    ? body.paymentKey.trim()
    : "";
  const orderId = typeof body.orderId === "string" ? body.orderId.trim() : "";
  const action = typeof body.action === "string" ? body.action : "confirm";
  const amount = Number(body.amount);

  if (!paymentKey || !orderId) {
    return json(400, {
      error: {
        code: "validation_error",
      },
    });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceKey) {
    await sendSlackAlert({
      event: "toss_confirm_missing_env",
      severity: "critical",
      summary: "toss-confirm missing Supabase service env",
    });
    return json(503, {
      error: {
        code: "missing_supabase_env",
      },
    });
  }
  const supabase = createClient(supabaseUrl, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  if (action === "lease_conversion") {
    if (!paymentsEnabled) {
      return json(503, { error: { code: "payments_disabled" } });
    }
    const conversionDelivery = await leaseBrowserConversion(
      supabase,
      orderId,
      paymentKey,
    );
    return json(200, {
      conversionLease: conversionDelivery.state === "leased"
        ? conversionDelivery.lease
        : null,
      conversionDelivery,
    });
  }

  if (action !== "confirm" || !Number.isInteger(amount) || amount < 1000) {
    return json(400, { error: { code: "validation_error" } });
  }

  const { data: existingPayment, error: paymentLookupErr } = await supabase
    .from("payment")
    .select("id,amount_krw,status,payment_key")
    .eq("order_id", orderId)
    .single();

  // 결제가 꺼진 Preview에서도 이미 확정된 영수증만 읽을 수 있다. 신규 처리와
  // 주문 존재 여부는 계속 숨기며, paymentKey·amount가 정확한 DONE 행만 아래의
  // 기존 RPC 검증으로 보낸다.
  if (
    !paymentsEnabled && (
      paymentLookupErr || !existingPayment ||
      !["DONE", "FAILED", "CANCELED"].includes(existingPayment.status) ||
      existingPayment.amount_krw !== amount ||
      typeof existingPayment.payment_key !== "string" ||
      existingPayment.payment_key !== paymentKey
    )
  ) {
    return json(503, { error: { code: "payments_disabled" } });
  }

  if (paymentLookupErr || !existingPayment) {
    return json(404, {
      error: { code: "payment_not_found" },
    });
  }
  if (existingPayment.amount_krw !== amount) {
    return json(400, {
      error: { code: "amount_mismatch" },
    });
  }

  // 이미 보상 처리된 결제를 성공 URL 새로고침이 다시 Toss 승인 API로 보내지 않는다.
  // 브라우저에는 저장된 최종 상태만 코드로 돌려주고, 화면이 고정 문구로 안내한다.
  if (existingPayment.status === "FAILED") {
    return json(409, { error: { code: "payment_failed" } });
  }
  if (existingPayment.status === "CANCELED") {
    return json(409, { error: { code: "payment_canceled" } });
  }

  if (existingPayment.status === "DONE") {
    await runWebCreditOperation(supabase, "BEGIN", orderId, {
      payment_key: paymentKey,
      amount_krw: amount,
    });
    const { data, error } = await runWebCreditOperation(
      supabase,
      "CREDIT",
      orderId,
      {
        payment_key: paymentKey,
        amount_krw: amount,
        method: null,
        approved_at: null,
        receipt_url: null,
        raw_response: { idempotent: true },
      },
    );

    if (error || !data?.[0]) {
      // 원문은 서버 로그에만 — 클라이언트엔 화이트리스트로 매핑된 안전한 코드만.
      console.error("[toss-confirm] idempotent confirm failed:", error);
      await sendSlackAlert({
        event: "toss_confirm_idempotent_failed",
        severity: "warning",
        summary: "Idempotent replay confirm failed",
        fields: { orderId, code: error?.code ?? "unknown" },
      });
      return json(409, { error: { code: toPublicError(error?.message).code } });
    }

    // 결제 기능이 켜진 환경에서만 전환 송신을 복구한다. 비활성 Preview의 DONE
    // 경로는 영수증 읽기 전용이며 외부 송신이나 새 lease를 만들지 않는다.
    if (paymentsEnabled) firePay(orderId, amount);
    const conversionDelivery = paymentsEnabled
      ? await leaseBrowserConversion(supabase, orderId, paymentKey)
      : { state: "unavailable" as const };
    return json(200, {
      paymentId: data[0].purchase_id,
      cheerId: data[0].cheer_id,
      memberId: data[0].member_id,
      goalTitle: data[0].goal_title,
      displayName: data[0].display_name,
      idempotent: true,
      conversionLease: conversionDelivery.state === "leased"
        ? conversionDelivery.lease
        : null,
      conversionDelivery,
    });
  }

  if (!paymentsEnabled) {
    return json(503, { error: { code: "payments_disabled" } });
  }

  const tossSecretKey = Deno.env.get("TOSS_SECRET_KEY");
  if (!tossSecretKey) {
    await sendSlackAlert({
      event: "toss_confirm_missing_env",
      severity: "critical",
      summary: "toss-confirm missing TOSS_SECRET_KEY",
    });
    return json(503, {
      error: {
        code: "missing_toss_secret",
      },
    });
  }

  const toss = new TossClient(tossSecretKey);
  const { data: beginData, error: beginError } = await runWebCreditOperation(
    supabase,
    "BEGIN",
    orderId,
    { payment_key: paymentKey, amount_krw: amount },
  );
  if (beginError || !beginData?.[0]) {
    return json(409, {
      error: { code: toPublicError(beginError?.message).code },
    });
  }
  if (beginData[0].operation_status === "CANCELED") {
    return json(409, { error: { code: "payment_canceled" } });
  }
  let confirm;
  try {
    confirm = await toss.confirmPayment({ paymentKey, orderId, amount });
  } catch (e) {
    let terminal = false;
    // Toss uses HTTP 400 for both an already-approved payment and temporary
    // provider errors. Re-read the authoritative Payment before changing our
    // operation state; the HTTP status alone cannot decide whether money moved.
    if (
      e instanceof TossConfirmError &&
      e.status !== undefined &&
      e.status >= 400 &&
      e.status < 500
    ) {
      try {
        const lookedUp = await toss.getPayment(paymentKey);
        if (lookedUp.orderId === orderId) {
          if (lookedUp.status === "DONE") {
            confirm = lookedUp;
          } else if (TERMINAL_TOSS_PAYMENT_STATUSES.has(lookedUp.status)) {
            terminal = true;
          }
        }
      } catch (lookupError) {
        // A provider-confirmed absence is terminal. Authentication, rate-limit,
        // transport, 5xx, and malformed responses remain unknown and VERIFYING.
        terminal = lookupError instanceof TossPaymentLookupError &&
          lookupError.status === 404 &&
          lookupError.code === "NOT_FOUND_PAYMENT";
        if (!terminal) {
          console.error(
            "[toss-confirm] Toss payment lookup after confirm failure failed:",
            lookupError,
          );
        }
      }
    }
    if (!confirm && terminal) {
      await runWebCreditOperation(
        supabase,
        "CANCELED",
        orderId,
        { payment_key: paymentKey, amount_krw: amount },
      ).catch(() => undefined);
    }
    if (!confirm) {
      // 원문(Toss 벤더 예외 메시지)은 서버 로그에만 — 클라이언트엔 고정 공개 코드만.
      console.error("[toss-confirm] Toss confirm failed:", e);
      await sendSlackAlert({
        event: "toss_confirm_failed",
        severity: "critical",
        summary: "Toss payment confirmation failed",
      });
      return json(502, {
        error: { code: toPublicError("toss_confirm_failed").code },
      });
    }
  }

  if (confirm.status !== "DONE") {
    await runWebCreditOperation(
      supabase,
      "CANCELED",
      orderId,
      { payment_key: paymentKey, amount_krw: amount },
    ).catch(() => undefined);
    return json(400, {
      error: {
        code: "invalid_toss_status",
      },
    });
  }

  if (confirm.totalAmount !== amount) {
    let canceled = false;
    let recorded = false;
    try {
      await toss.cancelPayment(
        confirm.paymentKey,
        "해낼게 주문 금액 불일치 자동 취소",
      );
      canceled = true;
    } catch (error) {
      console.error(
        "[toss-confirm] amount-mismatch cancellation failed:",
        error,
      );
    }
    const { error: recordError } = await supabase.rpc(
      "record_payment_compensation",
      {
        p_order_id: orderId,
        p_payment_key: confirm.paymentKey,
        p_amount_krw: confirm.totalAmount,
        p_target_status: canceled ? "CANCELED" : "FAILED",
        p_detail: {
          source: "toss-confirm",
          reason: "amount_mismatch",
          expectedAmount: amount,
          confirmedAmount: confirm.totalAmount,
        },
      },
    );
    recorded = !recordError;
    await runWebCreditOperation(
      supabase,
      canceled && recorded ? "CANCELED" : "RECOVERY_REQUIRED",
      orderId,
      { payment_key: paymentKey, amount_krw: amount },
    ).catch(() => undefined);
    return json(canceled && recorded ? 400 : 502, {
      error: {
        code: canceled && recorded
          ? "amount_mismatch"
          : "manual_reconcile_required",
      },
    });
  }

  // 클라이언트 검사는 UX 경계일 뿐 보안 경계가 아니다. 토스 승인 응답이 카드나
  // provider가 확인된 간편결제가 아니면 DB·원장 반영 전에 전액취소한다.
  if (!isSupportedCheerPaymentMethod(confirm)) {
    let canceled = false;
    let cancelError: string | null = null;
    try {
      await toss.cancelPayment(
        confirm.paymentKey,
        "해낼게 응원 주문에 허용되지 않은 결제수단",
      );
      canceled = true;
    } catch (error) {
      const cancelErrorMessage = error instanceof Error
        ? error.message
        : "cancel_failed";
      cancelError = cancelErrorMessage;
      console.error(
        "[toss-confirm] unsupported-method compensation failed:",
        error,
      );
    }

    const { error: compensationRecordError } = await supabase.rpc(
      "record_payment_compensation",
      {
        p_order_id: orderId,
        p_payment_key: confirm.paymentKey,
        p_amount_krw: amount,
        p_target_status: canceled ? "CANCELED" : "FAILED",
        p_detail: {
          source: "toss-confirm",
          reason: "unsupported_payment_method",
          method: confirm.method,
          compensation: canceled
            ? "toss_cancelled"
            : "manual_reconcile_required",
          compensationError: cancelError,
        },
      },
    );
    const compensationRecorded = !compensationRecordError;

    await runWebCreditOperation(
      supabase,
      canceled && compensationRecorded ? "CANCELED" : "RECOVERY_REQUIRED",
      orderId,
      { payment_key: confirm.paymentKey, amount_krw: amount },
    ).catch(() => undefined);

    if (!canceled || !compensationRecorded) {
      await sendSlackAlert({
        event: "payment_reconcile_failed",
        severity: "critical",
        summary: "Unsupported payment method could not be safely compensated",
        fields: {
          orderId,
          amount,
          reason: "unsupported_payment_method",
          method: confirm.method,
          canceled,
          compensationRecorded,
        },
      });
      return json(502, {
        error: {
          code: "manual_reconcile_required",
        },
      });
    }
    return json(400, {
      error: {
        code: "unsupported_payment_method",
      },
    });
  }

  const confirmExtended = confirm as typeof confirm & {
    receiptUrl?: string;
    raw?: unknown;
  };
  const { data, error } = await runWebCreditOperation(
    supabase,
    "CREDIT",
    orderId,
    {
      provider_verified: true,
      payment_key: confirm.paymentKey,
      amount_krw: amount,
      method: confirm.method,
      approved_at: confirm.approvedAt,
      receipt_url: confirmExtended.receiptUrl ?? null,
      raw_response: sanitizedConfirmResponse(confirm),
    },
  );

  if (error || !data?.[0]) {
    console.error("[toss-confirm] credit_purchase failed:", error);
    await sendSlackAlert({
      event: "payment_reconcile_started",
      severity: "critical",
      summary: "Toss approved but database confirmation failed",
      fields: { orderId, amount },
    });
    let compensated = false;
    let compensationError: string | undefined;
    const compensationDetail = {
      originalErrorCode: error?.code ?? "confirm_failed",
      originalErrorMessage: error?.message ?? "결제 반영 실패",
    };
    try {
      await toss.cancelPayment(
        confirm.paymentKey,
        "해낼게 DB 반영 실패로 인한 자동 취소",
      );
      compensated = true;
    } catch (cancelErr) {
      compensationError = cancelErr instanceof Error
        ? cancelErr.message
        : "Toss cancel failed";
      console.error(
        "[toss-confirm] Toss cancel compensation failed:",
        cancelErr,
      );
    }

    const { error: recordErr } = await supabase.rpc(
      "record_payment_compensation",
      {
        p_order_id: orderId,
        p_payment_key: confirm.paymentKey,
        p_amount_krw: amount,
        p_target_status: compensated ? "CANCELED" : "FAILED",
        p_detail: {
          ...compensationDetail,
          compensation: compensated
            ? "toss_cancelled"
            : "manual_reconcile_required",
          compensationError: compensationError ?? null,
        },
      },
    );
    if (recordErr) {
      console.error("[toss-confirm] compensation audit failed:", recordErr);
    }
    await runWebCreditOperation(
      supabase,
      compensated ? "CANCELED" : "RECOVERY_REQUIRED",
      orderId,
      { payment_key: confirm.paymentKey, amount_krw: amount },
    ).catch(() => undefined);

    if (!compensated || recordErr) {
      await sendSlackAlert({
        event: "payment_manual_reconcile_required",
        severity: "critical",
        summary: "Approved payment requires manual reconciliation",
        fields: {
          orderId,
          amount,
          reason: "database_confirmation_failed",
          compensated,
          compensationRecorded: !recordErr,
        },
      });
      return json(502, {
        error: { code: "manual_reconcile_required" },
      });
    }

    return json(409, {
      error: { code: "payment_cancelled_after_confirmation_error" },
    });
  }

  // 결제 원자 트랜잭션 밖의 부가 작업. 조회/호출/발송 실패는 helper가 모두
  // 흡수하며, confirm_cheer_payment가 만든 기존 INAPP 알림과 결제 응답을 보존한다.
  const confirmed = data[0];
  // 결제 확정(DB 커밋 직후) 관제 송신. idempotency_key 가 orderId 라 웹훅 경로와 중복돼도 한 건.
  firePay(orderId, amount);
  if (confirmed.is_replay !== true) {
    await dispatchCheerReceivedNotification(
      {
        alimtalkConfigured: isAlimtalkConfigured(),
        getMemberPhone: async (memberId) => {
          const { data: member, error: phoneError } = await supabase
            .from("member")
            .select("phone")
            .eq("id", memberId)
            .maybeSingle();
          return {
            phone: typeof member?.phone === "string" ? member.phone : null,
            error: phoneError?.message,
          };
        },
        invokeNotify: async (payload) => {
          const notifyInternalToken = Deno.env.get("NOTIFY_INTERNAL_TOKEN") ??
            "";
          const { data: notifyData, error: notifyError } = await supabase
            .functions.invoke("notify", {
              headers: { "x-notify-internal-token": notifyInternalToken },
              body: payload,
            });
          return { data: notifyData, error: notifyError?.message };
        },
      },
      {
        memberId: confirmed.member_id,
        displayName: confirmed.display_name,
        goalTitle: confirmed.goal_title,
      },
    );
  }

  const conversionDelivery = await leaseBrowserConversion(
    supabase,
    orderId,
    confirm.paymentKey,
  );

  return json(200, {
    paymentId: confirmed.purchase_id,
    cheerId: confirmed.cheer_id,
    memberId: confirmed.member_id,
    goalTitle: confirmed.goal_title,
    displayName: confirmed.display_name,
    conversionLease: conversionDelivery.state === "leased"
      ? conversionDelivery.lease
      : null,
    conversionDelivery,
  });
}

if (import.meta.main) {
  serveWithGlitchTip("toss-confirm", handleTossConfirm);
}

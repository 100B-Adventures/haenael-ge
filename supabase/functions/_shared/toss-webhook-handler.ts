// toss-webhook-handler.ts — TossPayments 웹훅 순수 로직 (Deno 런타임 무관).
// toss-webhook/index.ts(Deno.serve 얇은 래퍼)에서 supabase/toss/sendSlackAlert를
// 주입받아 호출된다. fetch/Request/Response/Headers 표준 API만 사용하므로
// vitest에서 상대경로 import로 직접 요청 단위 테스트가 가능하다
// (web/src/lib/__tests__/toss-cancel.test.ts와 동일한 패턴).
//
// 리팩터링 원칙: 기존 toss-webhook/index.ts의 로직을 동작 변경 없이 그대로 옮긴다.
// (Codex 최종 재리뷰 P2 — 요청 단위 회귀테스트 부재 해소 목적, docs 근거:
// docs/qa/test-plan.md SEC-6, supabase/tests/release_v1.test.sql:71-103)

// 이 파일은 로컬 상대경로 import를 일절 쓰지 않는다(zero local imports — toss.ts와 같은 원칙).
// 이유: Deno는 상대 import에 명시적 ".ts" 확장자를 요구하지만, web/의 tsconfig(bundler
// moduleResolution, allowImportingTsExtensions 미설정)는 ".ts" 확장자 명시 import를 거부한다.
// 또한 slack.ts처럼 함수 본문에서 Deno.env.get을 쓰는 파일을 (타입 전용이라도) import하면
// web tsc 프로그램이 그 파일 전체를 풀 타입체크하며 "Cannot find name 'Deno'"로 실패한다.
// 그래서 필요한 타입(SlackAlert·TossPaymentResponse 일부)은 실제 소스(./slack.ts·./toss.ts)와
// 필드가 1:1 동일하도록 여기 로컬로 재선언한다 — 구조적 타이핑이라 index.ts에서 실제
// TossClient/sendSlackAlert를 그대로 주입해도 컴파일된다(반드시 shape을 동기화 유지할 것).
export interface SlackAlert {
  event: string;
  severity?: "info" | "warning" | "critical";
  summary: string;
  fields?: Record<string, string | number | boolean | null>;
}

/** ./toss.ts의 TossPaymentResponse와 필드 1:1 동일 (구조적 타이핑용 로컬 재선언). */
export interface TossPaymentResponse {
  paymentKey: string;
  orderId: string;
  mId?: string;
  status: string;
  totalAmount: number;
  method: string;
  easyPay?: {
    provider: string;
    amount: number;
    discountAmount: number;
  };
  approvedAt: string;
  receiptUrl?: string;
  canceledAt?: string;
}

export interface TossWebhookSupabaseClient {
  // PromiseLike(정식 Promise 아님)로 둔다 — supabase-js의 rpc()는 await 가능한
  // PostgrestFilterBuilder(thenable)를 반환하며 catch/finally를 갖지 않는다. 핸들러는
  // 이 값을 await만 하므로 PromiseLike로 충분하고, 실제 SupabaseClient가 구조적으로 대입 가능해진다(TS2322 해소).
  rpc(
    name: string,
    args: Record<string, unknown>,
  ): PromiseLike<{ data?: unknown; error: { code?: string } | null }>;
}

export interface TossWebhookTossClient {
  getPayment(paymentKey: string): Promise<TossPaymentResponse>;
  cancelPayment(paymentKey: string, cancelReason: string): Promise<unknown>;
}

export interface TossWebhookDeps {
  /** TOSS_WEBHOOK_TOKEN env 값. 미설정이면 항상 401. */
  expectedToken: string | undefined;
  /** 운영 런타임은 true. Toss secret으로 조회한 authoritative mId를 필수 대조한다. */
  requireMerchantId?: boolean;
  /** 운영 런타임은 true. 전송 ID가 없으면 상태 전이 전에 거부한다. */
  requireTransmissionId?: boolean;
  /** 미주입(undefined)이면 503 missing_server_env. */
  supabase: TossWebhookSupabaseClient | undefined;
  /** 미주입(undefined)이면 503 missing_server_env. */
  toss: TossWebhookTossClient | undefined;
  /** ./toss.ts의 단일 결제수단 판정기를 런타임에서 주입한다. */
  isSupportedCheerPaymentMethod: (
    payment: Pick<TossPaymentResponse, "method" | "easyPay">,
  ) => boolean;
  sendSlackAlert: (alert: SlackAlert) => Promise<boolean>;
  /**
   * 결제 확정(DB 커밋) 직후 관제 송신. 로컬 import 금지 규칙 때문에 index.ts 가 주입한다.
   * 던져도 결제 처리에는 영향 없다(핸들러가 삼킨다).
   */
  reportPaid?: (orderId: string, amountKrw: number) => void;
  /** Webhook-first credit must trigger the same external notification as confirm. */
  notifyCheerReceived?: (input: {
    memberId: string;
    displayName: string;
    goalTitle: string;
  }) => Promise<void>;
}

type ReceiptClaimState = "claimed" | "processed" | "in_progress";

function receiptClaimState(data: unknown): ReceiptClaimState | null {
  const value = Array.isArray(data) ? data[0] : data;
  return value === "claimed" || value === "processed" || value === "in_progress"
    ? value
    : null;
}

// ./region.ts의 withRegionHeader와 동일 동작(x-region: ap-northeast-2 핀 — architecture §2.6)을
// 로컬 import 없이 인라인한다. 이유는 상단 주석 참조.
function json(status: number, body: unknown): Response {
  const headers = new Headers({ "Content-Type": "application/json" });
  headers.set("x-region", "ap-northeast-2");
  return new Response(JSON.stringify(body), { status, headers });
}

export function constantTimeEqual(left: string, right: string): boolean {
  const encoder = new TextEncoder();
  const leftBytes = encoder.encode(left);
  const rightBytes = encoder.encode(right);
  let difference = leftBytes.length ^ rightBytes.length;
  const length = Math.max(leftBytes.length, rightBytes.length);
  for (let index = 0; index < length; index += 1) {
    difference |= (leftBytes[index] ?? 0) ^ (rightBytes[index] ?? 0);
  }
  return difference === 0;
}

export async function handleTossWebhook(
  req: Request,
  deps: TossWebhookDeps,
): Promise<Response> {
  if (req.method !== "POST") return json(405, { error: "POST only" });

  const suppliedToken =
    new URL(req.url).pathname.split("/").filter(Boolean).at(-1) ?? "";
  if (
    !deps.expectedToken ||
    !constantTimeEqual(suppliedToken, deps.expectedToken)
  ) {
    return json(401, { error: "unauthorized" });
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json(400, { error: "invalid_json" });
  }
  // req.json()은 유효한 JSON이어도 결과가 null/배열/원시값(string·number·boolean)일 수 있다.
  // 그 경우 try/catch는 안 걸리므로(파싱 자체는 성공) 아래서 body.eventType 접근 시
  // null이면 런타임 예외(unhandled → 500/워커 크래시)가, 배열·원시값이면 오토박싱으로
  // 조용히 undefined가 되어 200 ignored로 새 나간다. 둘 다 방지하는 명시 shape 가드.
  // (typeof null === "object"라 별도 === null 체크가 필수, 배열도 typeof는 "object"라
  // Array.isArray 체크가 별도로 필요 — Codex 최종 리뷰 P2 지적.)
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return json(400, { error: "invalid_payload" });
  }
  if (
    body.eventType !== "PAYMENT_STATUS_CHANGED" ||
    typeof body.data !== "object" ||
    !body.data
  ) {
    return json(200, { ignored: true });
  }

  const incoming = body.data as Record<string, unknown>;
  const paymentKey = typeof incoming.paymentKey === "string"
    ? incoming.paymentKey
    : "";
  if (!paymentKey) return json(400, { error: "payment_key_required" });

  if (!deps.supabase || !deps.toss) {
    return json(503, { error: "missing_server_env" });
  }
  const { supabase, toss, sendSlackAlert } = deps;

  const transmissionId =
    req.headers.get("tosspayments-webhook-transmission-id")?.trim() ?? "";
  if (deps.requireTransmissionId && !transmissionId) {
    return json(400, { error: "transmission_id_required" });
  }

  let claimedTransmissionId: string | null = null;
  if (transmissionId) {
    const { data, error } = await supabase.rpc("claim_toss_webhook", {
      p_transmission_id: transmissionId,
      p_event_type: String(body.eventType),
      p_payment_key: paymentKey,
    });
    const claimState = receiptClaimState(data);
    if (error || !claimState) {
      return json(503, { error: "receipt_claim_failed" });
    }
    if (claimState === "processed") {
      return json(200, { processed: true, duplicate: true });
    }
    if (claimState === "in_progress") {
      return json(409, { error: "receipt_in_progress" });
    }
    claimedTransmissionId = transmissionId;
  }

  const finish = async (response: Response): Promise<Response> => {
    if (!claimedTransmissionId) return response;

    const successful = response.status >= 200 && response.status < 300;
    const { error } = await supabase.rpc(
      successful ? "complete_toss_webhook" : "release_toss_webhook",
      { p_transmission_id: claimedTransmissionId },
    );
    if (error && successful) {
      return json(500, { error: "receipt_finalize_failed" });
    }
    return response;
  };

  let payment: TossPaymentResponse;
  try {
    payment = await toss.getPayment(paymentKey);
  } catch (error) {
    console.error("[toss-webhook] authoritative lookup failed", error);
    await sendSlackAlert({
      event: "toss_webhook_lookup_failed",
      severity: "critical",
      summary: "Could not verify Toss webhook against Toss API",
    });
    return finish(json(502, { error: "verification_failed" }));
  }

  const incomingOrderId = typeof incoming.orderId === "string"
    ? incoming.orderId
    : null;
  const incomingAmount = typeof incoming.totalAmount === "number"
    ? incoming.totalAmount
    : null;
  const incomingStatus = typeof incoming.status === "string"
    ? incoming.status
    : null;
  const incomingMerchantId = typeof incoming.mId === "string"
    ? incoming.mId
    : null;
  const identityMismatch =
    (incomingOrderId !== null && payment.orderId !== incomingOrderId) ||
    (incomingAmount !== null && payment.totalAmount !== incomingAmount) ||
    (deps.requireMerchantId &&
      (!incomingMerchantId ||
        !payment.mId ||
        payment.mId !== incomingMerchantId)) ||
    (!deps.requireMerchantId &&
      incomingMerchantId !== null &&
      payment.mId !== incomingMerchantId);
  const statusMismatch = incomingStatus !== null &&
    payment.status !== incomingStatus;

  if (
    !identityMismatch &&
    incomingStatus === "DONE" &&
    payment.status === "CANCELED"
  ) {
    const { error } = await supabase.rpc("record_payment_compensation", {
      p_order_id: payment.orderId,
      p_payment_key: payment.paymentKey,
      p_amount_krw: payment.totalAmount,
      p_target_status: "CANCELED",
      p_detail: {
        source: "toss-webhook-late-done",
        reason: "authoritative_payment_already_canceled",
        canceledAt: payment.canceledAt ?? null,
      },
    });
    if (error) {
      await sendSlackAlert({
        event: "payment_cancel_reconcile_failed",
        severity: "critical",
        summary: "Late DONE webhook could not preserve canceled payment",
        fields: { orderId: payment.orderId, code: error.code ?? "unknown" },
      });
      return finish(json(500, { error: "cancel_reconcile_failed" }));
    }
    return finish(
      json(200, {
        processed: true,
        duplicate: true,
        status: "CANCELED",
      }),
    );
  }

  if (identityMismatch || statusMismatch) {
    await sendSlackAlert({
      event: "toss_webhook_mismatch",
      severity: "critical",
      summary: "Webhook payload did not match authoritative Toss payment",
      fields: { orderId: payment.orderId },
    });
    return finish(json(400, { error: "payload_mismatch" }));
  }

  if (payment.status === "DONE") {
    if (!deps.isSupportedCheerPaymentMethod(payment)) {
      let canceled = false;
      let cancelError: string | null = null;
      try {
        await toss.cancelPayment(
          payment.paymentKey,
          "해낼게 응원 주문에 허용되지 않은 결제수단",
        );
        canceled = true;
      } catch (error) {
        cancelError = error instanceof Error ? error.message : "cancel_failed";
        console.error(
          "[toss-webhook] unsupported-method cancellation failed",
          error,
        );
      }

      const { error: compensationError } = await supabase.rpc(
        "record_payment_compensation",
        {
          p_order_id: payment.orderId,
          p_payment_key: payment.paymentKey,
          p_amount_krw: payment.totalAmount,
          p_target_status: canceled ? "CANCELED" : "FAILED",
          p_detail: {
            source: "toss-webhook",
            reason: "unsupported_payment_method",
            method: payment.method,
            compensation: canceled
              ? "toss_cancelled"
              : "manual_reconcile_required",
            compensationError: cancelError,
          },
        },
      );
      if (compensationError || !canceled) {
        await sendSlackAlert({
          event: "payment_reconcile_failed",
          severity: "critical",
          summary: "Unsupported webhook payment could not be safely canceled",
          fields: {
            orderId: payment.orderId,
            amount: payment.totalAmount,
            reason: "unsupported_payment_method",
            method: payment.method,
            compensationRecorded: !compensationError,
          },
        });
        return finish(json(500, { error: "manual_reconcile_required" }));
      }
      return finish(
        json(200, {
          processed: true,
          compensated: true,
          status: "CANCELED",
        }),
      );
    }
    const common = {
      p_channel: "WEB_TOSS",
      p_reference: payment.orderId,
      p_secret: null,
    };
    const { data: beginData, error: beginError } = await supabase.rpc(
      "credit_purchase",
      {
        ...common,
        p_action: "BEGIN",
        p_payload: {
          payment_key: payment.paymentKey,
          amount_krw: payment.totalAmount,
        },
      },
    );
    if (beginError) {
      await sendSlackAlert({
        event: "payment_reconcile_failed",
        severity: "critical",
        summary: "DONE webhook credit operation could not start",
        fields: {
          orderId: payment.orderId,
          code: beginError.code ?? "unknown",
        },
      });
      return finish(json(500, { error: "payment_reconcile_failed" }));
    }
    const beginRow = Array.isArray(beginData)
      ? beginData[0] as Record<string, unknown> | undefined
      : beginData as Record<string, unknown> | undefined;
    if (beginRow?.operation_status === "CANCELED") {
      try {
        await toss.cancelPayment(
          payment.paymentKey,
          "해낼게에서 이미 종결된 주문의 늦은 승인 자동 취소",
        );
      } catch (error) {
        await sendSlackAlert({
          event: "payment_reconcile_failed",
          severity: "critical",
          summary:
            "Canceled credit operation received DONE but provider cancellation failed",
          fields: { orderId: payment.orderId },
        });
        console.error(
          "[toss-webhook] canceled-operation compensation failed",
          error,
        );
        return finish(json(500, { error: "manual_reconcile_required" }));
      }
      const { error: compensationError } = await supabase.rpc(
        "record_payment_compensation",
        {
          p_order_id: payment.orderId,
          p_payment_key: payment.paymentKey,
          p_amount_krw: payment.totalAmount,
          p_target_status: "CANCELED",
          p_detail: {
            source: "toss-webhook",
            reason: "credit_operation_already_canceled",
          },
        },
      );
      if (compensationError) {
        return finish(json(500, { error: "cancel_reconcile_failed" }));
      }
      return finish(json(200, {
        processed: true,
        compensated: true,
        status: "CANCELED",
      }));
    }
    const { data: creditData, error } = await supabase.rpc("credit_purchase", {
      ...common,
      p_action: "CREDIT",
      p_payload: {
        provider_verified: true,
        payment_key: payment.paymentKey,
        amount_krw: payment.totalAmount,
        method: payment.method,
        approved_at: payment.approvedAt || null,
        receipt_url: payment.receiptUrl ?? null,
        raw_response: { source: "toss-webhook", status: payment.status },
      },
    });
    if (error) {
      console.error("[toss-webhook] DONE reconcile failed", error.code);
      await sendSlackAlert({
        event: "payment_reconcile_failed",
        severity: "critical",
        summary: "DONE webhook could not be reconciled",
        fields: { orderId: payment.orderId, code: error.code ?? "unknown" },
      });
      return finish(json(500, { error: "reconcile_failed" }));
    }
    try {
      deps.reportPaid?.(payment.orderId, payment.totalAmount);
    } catch (_e) {
      /* 관제 송신 실패는 웹훅 처리에 영향 없음 */
    }
    const creditRow = Array.isArray(creditData)
      ? creditData[0] as Record<string, unknown> | undefined
      : creditData as Record<string, unknown> | undefined;
    if (
      creditRow && creditRow.is_replay !== true &&
      typeof creditRow.member_id === "string" &&
      typeof creditRow.goal_title === "string" &&
      typeof creditRow.display_name === "string"
    ) {
      await deps.notifyCheerReceived?.({
        memberId: creditRow.member_id,
        displayName: creditRow.display_name,
        goalTitle: creditRow.goal_title,
      }).catch(() => undefined);
    }
  } else if (
    payment.status === "CANCELED" ||
    payment.status === "PARTIAL_CANCELED"
  ) {
    if (payment.status === "PARTIAL_CANCELED") {
      const { error } = await supabase.rpc("record_partial_cancel_review", {
        p_order_id: payment.orderId,
        p_payment_key: payment.paymentKey,
        p_amount_krw: payment.totalAmount,
        p_detail: {
          status: payment.status,
          canceledAt: payment.canceledAt ?? null,
        },
      });
      if (error) {
        return finish(json(500, { error: "partial_cancel_review_failed" }));
      }
      await sendSlackAlert({
        event: "partial_cancel_requires_review",
        severity: "critical",
        summary: "Partial cancellation is outside v1.0.0 contract",
        fields: { orderId: payment.orderId },
      });
      return finish(json(200, { processed: true, reviewRequired: true }));
    }
    const { data, error } = await supabase.rpc("reconcile_canceled_payment", {
      p_order_id: payment.orderId,
      p_payment_key: payment.paymentKey,
      p_amount_krw: payment.totalAmount,
      p_detail: {
        status: payment.status,
        canceledAt: payment.canceledAt ?? null,
      },
    });
    if (error) {
      console.error("[toss-webhook] cancellation reconcile failed", error.code);
      await sendSlackAlert({
        event: "payment_cancel_reconcile_failed",
        severity: "critical",
        summary: "Canceled payment could not be reversed",
        fields: { orderId: payment.orderId, code: error.code ?? "unknown" },
      });
      return finish(json(500, { error: "cancel_reconcile_failed" }));
    }
    // reconcile_canceled_payment(20260716120000)이 잔액부족으로 자동 원장 역산이
    // 불가능할 때 예외 대신 durable risk marker로 수렴하며 review_required=true를
    // 반환한다. 이 경우 Toss는 이미 CANCELED가 확인됐으므로 웹훅은 200으로
    // 정상 종료하되(재시도 무한반복 방지), 수동검토가 필요함을 Slack으로 알린다.
    const reconcileRow = Array.isArray(data)
      ? (data[0] as Record<string, unknown> | undefined)
      : undefined;
    if (reconcileRow?.review_required) {
      await sendSlackAlert({
        event: "payment_cancel_balance_insufficient",
        severity: "critical",
        summary:
          "Canceled payment could not be reversed — clover balance insufficient, manual reconciliation required",
        fields: { orderId: payment.orderId },
      });
      return finish(json(200, { processed: true, reviewRequired: true }));
    }
  } else {
    return finish(json(200, { ignored: true, status: payment.status }));
  }

  return finish(json(200, { processed: true, status: payment.status }));
}

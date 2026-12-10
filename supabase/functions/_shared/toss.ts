// toss.ts — TossPayments REST client.
// B2 결제 해피패스는 confirmPayment로 승인하고, 취소/환불은 다음 돈 슬라이스에서 연다.

export interface TossConfirmRequest {
  paymentKey: string;
  orderId: string;
  amount: number;
}

export interface TossConfirmResponse {
  paymentKey: string;
  orderId: string;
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
  mId?: string;
  orderName?: string;
  metadata?: Record<string, string>;
  raw?: unknown;
}

export interface TossCancelResponse {
  paymentKey: string;
  status: string;
  canceledAt?: string;
  raw?: unknown;
}

export interface TossPaymentResponse extends TossConfirmResponse {
  mId: string;
  canceledAt?: string;
}

/** 승인 결과가 확정 거절인지, 승인 응답 유실 가능성이 있는지 보존한다. */
export class TossConfirmError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = "TossConfirmError";
  }
}

export class TossPaymentLookupError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = "TossPaymentLookupError";
  }
}

const ALLOWED_EASY_PAY_PROVIDERS = new Set([
  "KAKAOPAY",
  "NAVERPAY",
  "TOSSPAY",
  "카카오페이",
  "네이버페이",
  "토스페이",
]);

function normalizeEasyPayProvider(provider: string): string {
  return provider.replace(/[\s_-]/g, "").toUpperCase();
}

/** FDD 결제 정책에 명시된 카드·카카오페이·네이버페이·토스페이만 승인한다. */
export function isSupportedCheerPaymentMethod(
  payment: Pick<TossConfirmResponse, "method" | "easyPay">,
): boolean {
  if (payment.method === "카드" || payment.method === "CARD") return true;
  if (payment.method !== "간편결제" && payment.method !== "EASY_PAY") {
    return false;
  }
  const provider = payment.easyPay?.provider.trim();
  return Boolean(
    provider &&
      ALLOWED_EASY_PAY_PROVIDERS.has(normalizeEasyPayProvider(provider)),
  );
}

function parseEasyPay(
  body: Record<string, unknown>,
): TossConfirmResponse["easyPay"] {
  if (!body.easyPay || typeof body.easyPay !== "object") return undefined;
  const easyPay = body.easyPay as Record<string, unknown>;
  const provider = typeof easyPay.provider === "string"
    ? easyPay.provider.trim()
    : "";
  if (!provider) return undefined;
  return {
    provider,
    amount: Number(easyPay.amount ?? 0),
    discountAmount: Number(easyPay.discountAmount ?? 0),
  };
}

export class TossClient {
  private readonly baseUrl = "https://api.tosspayments.com/v1";

  constructor(private readonly secretKey: string) {
    if (!secretKey) throw new Error("TOSS_SECRET_KEY is required");
  }

  private authorizationHeader(): string {
    return `Basic ${btoa(`${this.secretKey}:`)}`;
  }

  async getPayment(paymentKey: string): Promise<TossPaymentResponse> {
    const res = await fetch(
      `${this.baseUrl}/payments/${encodeURIComponent(paymentKey)}`,
      {
        headers: { Authorization: this.authorizationHeader() },
      },
    );
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new TossPaymentLookupError(
        `Toss payment lookup failed (${res.status})`,
        res.status,
        typeof body?.code === "string" ? body.code : undefined,
      );
    }
    if (body.paymentKey !== paymentKey || typeof body.orderId !== "string") {
      throw new Error("Toss payment lookup identity mismatch");
    }
    const totalAmount = Number(body.totalAmount);
    if (!Number.isInteger(totalAmount)) {
      throw new Error("Toss payment lookup amount missing");
    }
    const mId = typeof body.mId === "string" ? body.mId.trim() : "";
    if (!mId) throw new Error("Toss payment lookup mId missing");
    return {
      paymentKey,
      orderId: body.orderId,
      mId,
      status: String(body.status ?? ""),
      totalAmount,
      method: String(body.method ?? "UNKNOWN"),
      easyPay: parseEasyPay(body),
      approvedAt: typeof body.approvedAt === "string" ? body.approvedAt : "",
      receiptUrl: typeof body.receipt?.url === "string"
        ? body.receipt.url
        : undefined,
      canceledAt: Array.isArray(body.cancels) &&
          typeof body.cancels.at(-1)?.canceledAt === "string"
        ? body.cancels.at(-1).canceledAt
        : undefined,
      raw: body,
    };
  }

  async confirmPayment(req: TossConfirmRequest): Promise<TossConfirmResponse> {
    const res = await fetch(`${this.baseUrl}/payments/confirm`, {
      method: "POST",
      headers: {
        Authorization: this.authorizationHeader(),
        "Content-Type": "application/json",
      },
      body: JSON.stringify(req),
    });

    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      const message = typeof body?.message === "string"
        ? body.message
        : `Toss confirm failed (${res.status})`;
      throw new TossConfirmError(
        message,
        res.status,
        typeof body?.code === "string" ? body.code : undefined,
      );
    }

    const paymentKey = typeof body.paymentKey === "string"
      ? body.paymentKey
      : "";
    const orderId = typeof body.orderId === "string" ? body.orderId : "";
    const totalAmount = Number(body.totalAmount);
    const approvedAt = typeof body.approvedAt === "string"
      ? body.approvedAt
      : "";

    if (paymentKey !== req.paymentKey || orderId !== req.orderId) {
      throw new Error("Toss confirm response identity mismatch");
    }
    if (!Number.isInteger(totalAmount)) {
      throw new Error("Toss confirm response amount missing");
    }
    if (!approvedAt) {
      throw new Error("Toss confirm response approvedAt missing");
    }

    return {
      paymentKey,
      orderId,
      status: String(body.status ?? ""),
      totalAmount,
      method: String(body.method ?? "UNKNOWN"),
      easyPay: parseEasyPay(body),
      approvedAt,
      receiptUrl: typeof body.receipt?.url === "string"
        ? body.receipt.url
        : undefined,
      mId: typeof body.mId === "string" ? body.mId : undefined,
      orderName: typeof body.orderName === "string"
        ? body.orderName
        : undefined,
      metadata: body.metadata && typeof body.metadata === "object"
        ? Object.fromEntries(
          Object.entries(body.metadata).filter((
            entry,
          ): entry is [string, string] => typeof entry[1] === "string"),
        )
        : undefined,
      raw: body,
    };
  }

  async cancelPayment(
    paymentKey: string,
    cancelReason: string,
  ): Promise<TossCancelResponse> {
    const res = await fetch(`${this.baseUrl}/payments/${paymentKey}/cancel`, {
      method: "POST",
      headers: {
        Authorization: this.authorizationHeader(),
        "Content-Type": "application/json",
      },
      // 전액취소: cancelAmount 미지정 = 전액. (부분취소 API가 아님 — B2는 부분환불 미지원.)
      body: JSON.stringify({ cancelReason }),
    });

    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      // Toss returns this code when another callback already completed the
      // same full cancellation. Treat it as idempotent success so a later
      // compensation path cannot downgrade our CANCELED ledger to FAILED.
      if (body?.code === "ALREADY_CANCELED_PAYMENT") {
        return {
          paymentKey,
          status: "CANCELED",
          raw: body,
        };
      }
      const message = typeof body?.message === "string"
        ? body.message
        : `Toss cancel failed (${res.status})`;
      throw new Error(message);
    }

    // 응답 body의 paymentKey가 요청 paymentKey와 다르면, 우리가 취소했다고 믿는 결제가
    // 실제로는 다른 결제일 수 있다 — 보상(compensation) 무결성이 깨지므로 성공으로 간주하지 않는다.
    const responsePaymentKey = typeof body.paymentKey === "string"
      ? body.paymentKey
      : "";
    if (responsePaymentKey !== paymentKey) {
      throw new Error("Toss cancel response paymentKey mismatch");
    }

    // 토스 공식문서(Payment 객체): 취소 성공 시 status는 CANCELED(전액취소) 또는
    // PARTIAL_CANCELED(부분취소) 중 하나다. 이 클라이언트는 cancelAmount를 보내지 않는
    // 전액취소 요청만 하므로, 응답이 CANCELED가 아니면(예: 이전 부분취소 이력이 있어
    // PARTIAL_CANCELED로 응답하는 등) 실제로 전액취소가 완료된 것이 아니다 — throw해서
    // 상위(toss-confirm)가 "보상 성공"으로 잘못 처리하지 않게 한다.
    const status = typeof body.status === "string" ? body.status : "";
    if (status !== "CANCELED") {
      throw new Error(
        `Toss cancel response status is not CANCELED: ${status || "unknown"}`,
      );
    }

    return {
      paymentKey: responsePaymentKey,
      status,
      canceledAt: typeof body.canceledAt === "string"
        ? body.canceledAt
        : undefined,
      raw: body,
    };
  }
}

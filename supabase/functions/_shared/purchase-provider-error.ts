export type PurchaseProviderFailureKind =
  | "DEFINITIVE_REJECTION"
  | "PENDING"
  | "RETRYABLE";

export class PurchaseProviderError extends Error {
  constructor(
    readonly code: string,
    readonly kind: PurchaseProviderFailureKind,
    readonly httpStatus?: number,
  ) {
    super(code);
    this.name = "PurchaseProviderError";
  }
}

export function providerHttpFailure(
  code: string,
  status: number,
): PurchaseProviderError {
  // Authentication, authorization, throttling, conflicts, timeouts, and 5xx
  // can all recover without changing the purchase token. Only a syntactically
  // rejected/not-found transaction is safe to close.
  const definitive = status === 400 || status === 404 || status === 410;
  return new PurchaseProviderError(
    definitive ? code : "provider_unavailable",
    definitive ? "DEFINITIVE_REJECTION" : "RETRYABLE",
    status,
  );
}

export function unknownHttpStatus(error: unknown): number | undefined {
  if (!error || typeof error !== "object") return undefined;
  const candidate = error as {
    httpStatusCode?: unknown;
    statusCode?: unknown;
    status?: unknown;
    response?: { status?: unknown };
  };
  for (
    const value of [
      candidate.httpStatusCode,
      candidate.statusCode,
      candidate.status,
      candidate.response?.status,
    ]
  ) {
    if (typeof value === "number" && Number.isInteger(value)) return value;
  }
  return undefined;
}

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
  _code: string,
  status: number,
): PurchaseProviderError {
  // HTTP transport status is never payment proof. In particular, 404 can be
  // eventual propagation and 400 can be our malformed provider request. Only
  // a provider's signed or structured response may close a purchase.
  return new PurchaseProviderError(
    "provider_unavailable",
    "RETRYABLE",
    status,
  );
}

export function appleApiFailure(error: unknown): PurchaseProviderError {
  // App Store Server API transport and lookup failures are not signed proof
  // that the customer did not pay. Even a structured 404 may race provider
  // propagation, so only verification of the signed transaction can reject.
  return new PurchaseProviderError(
    "provider_unavailable",
    "RETRYABLE",
    unknownHttpStatus(error),
  );
}

export function signedVerificationFailure(
  retryable: boolean,
): PurchaseProviderError {
  return retryable
    ? new PurchaseProviderError("provider_unavailable", "RETRYABLE")
    : new PurchaseProviderError("invalid_receipt", "DEFINITIVE_REJECTION");
}

export function providerPurchaseState(
  state: string,
  paidStates: readonly string[],
  pendingStates: readonly string[],
  rejectedStates: readonly string[],
): "PAID" {
  if (paidStates.includes(state)) return "PAID";
  if (pendingStates.includes(state)) {
    throw new PurchaseProviderError("purchase_pending", "PENDING");
  }
  if (rejectedStates.includes(state)) {
    throw new PurchaseProviderError(
      "invalid_receipt",
      "DEFINITIVE_REJECTION",
    );
  }
  throw new PurchaseProviderError("provider_unavailable", "RETRYABLE");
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

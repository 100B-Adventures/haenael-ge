import { AppError } from "./errors";

export type CreditedStorePurchase = {
  purchase_id: number;
  status: "CREDITED";
  cheer_id: number;
  clover_amount: number;
  available_at: string;
  is_replay: boolean;
};

export type StorePurchaseResolution = CreditedStorePurchase | {
  purchase_id: number;
  status: "REFUND_PENDING" | "REFUNDED";
  resolution_method?: string | null;
  is_replay: boolean;
};

export function purchaseMatchesIntent(
  purchase: { productId: string; appAccountToken?: string | null },
  productId: string,
  provider: "APPLE" | "GOOGLE_PLAY",
  accountBinding: string,
): boolean {
  if (purchase.productId !== productId) return false;
  if (provider !== "APPLE") return true;
  return purchase.appAccountToken?.toLowerCase() === accountBinding.toLowerCase();
}

export function parseStorePurchaseResolution(
  value: unknown,
): StorePurchaseResolution {
  const candidate = value as Partial<StorePurchaseResolution> | null;
  if (
    typeof candidate?.purchase_id === "number" &&
    (candidate.status === "REFUND_PENDING" || candidate.status === "REFUNDED")
  ) {
    return {
      purchase_id: candidate.purchase_id,
      status: candidate.status,
      resolution_method: "resolution_method" in candidate
        ? candidate.resolution_method ?? null
        : null,
      is_replay: candidate.is_replay === true,
    };
  }
  if (
    candidate?.status !== "CREDITED" ||
    typeof candidate.purchase_id !== "number" ||
    typeof candidate.cheer_id !== "number" ||
    typeof candidate.clover_amount !== "number" ||
    typeof candidate.available_at !== "string"
  ) {
    throw new AppError(
      "purchase_not_verified",
      "결제 확인이 끝나지 않았어요. 앱을 다시 열면 자동으로 확인해요.",
      true,
    );
  }
  return candidate as CreditedStorePurchase;
}

export function storePurchaseResolutionError(
  value: StorePurchaseResolution,
  provider: "APPLE" | "GOOGLE_PLAY",
): AppError | null {
  if (value.status === "CREDITED") return null;
  if (value.status === "REFUNDED") {
    return new AppError(
      "purchase_refunded",
      "환불을 마쳤어요. 결제 수단에서 환불 내역을 확인해 주세요.",
    );
  }
  return new AppError(
    "purchase_refund_pending",
    provider === "APPLE"
      ? "결제는 확인했지만 응원을 넣지 못했어요. reportaproblem.apple.com에서 Apple 환불을 신청해 주세요."
      : "결제는 확인했지만 응원을 넣지 못했어요. 해낼게가 확인한 뒤 환불해 드릴게요.",
  );
}

export function requireCreditedStorePurchase(
  value: StorePurchaseResolution,
  provider: "APPLE" | "GOOGLE_PLAY",
): CreditedStorePurchase {
  const resolutionError = storePurchaseResolutionError(value, provider);
  if (resolutionError) throw resolutionError;
  return value as CreditedStorePurchase;
}

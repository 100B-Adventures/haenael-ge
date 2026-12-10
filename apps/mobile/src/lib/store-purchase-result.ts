import { AppError } from "./errors";

export type CreditedStorePurchase = {
  purchase_id: number;
  status: "CREDITED";
  cheer_id: number;
  clover_amount: number;
  available_at: string;
  is_replay: boolean;
};

export function requireCreditedStorePurchase(
  value: unknown,
): CreditedStorePurchase {
  const candidate = value as Partial<CreditedStorePurchase> | null;
  if (
    candidate?.status !== "CREDITED" ||
    typeof candidate.purchase_id !== "number" ||
    typeof candidate.cheer_id !== "number" ||
    typeof candidate.clover_amount !== "number" ||
    typeof candidate.available_at !== "string"
  ) {
    throw new AppError(
      "purchase_not_verified",
      "결제 확인이 끝나지 않았어요. 잠시 후 다시 확인해 주세요.",
      true,
    );
  }
  return candidate as CreditedStorePurchase;
}

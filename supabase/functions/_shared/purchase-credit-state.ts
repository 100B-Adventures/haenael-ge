import { PurchaseProviderError } from "./purchase-provider-error.ts";

export type PurchaseCreditAction = "CANCELED" | "RECOVERY_REQUIRED";

export function shouldVerifyProvider(operationStatus: string): boolean {
  return operationStatus !== "CREDITED";
}

export function creditFailureAction(
  providerVerified: boolean,
  creditCompleted: boolean,
  error: unknown,
): PurchaseCreditAction | null {
  if (creditCompleted) return null;
  if (
    error instanceof PurchaseProviderError &&
    error.kind === "DEFINITIVE_REJECTION"
  ) {
    return "CANCELED";
  }
  return providerVerified ? "RECOVERY_REQUIRED" : null;
}

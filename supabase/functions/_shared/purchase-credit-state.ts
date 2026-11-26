export type PurchaseCreditAction = "CANCELED" | "RECOVERY_REQUIRED";

export function shouldVerifyProvider(operationStatus: string): boolean {
  return operationStatus !== "CREDITED";
}

export function creditFailureAction(
  providerVerified: boolean,
  creditCompleted: boolean,
  message: string,
): PurchaseCreditAction | null {
  if (creditCompleted) return null;
  if (message.includes("receipt") || message.includes("mismatch")) {
    return "CANCELED";
  }
  return providerVerified ? "RECOVERY_REQUIRED" : null;
}

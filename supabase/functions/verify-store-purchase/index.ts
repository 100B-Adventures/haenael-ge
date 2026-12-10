import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import {
  creditFailureAction,
  shouldVerifyProvider,
} from "../_shared/purchase-credit-state.ts";
import {
  appleApiFailure,
  providerHttpFailure,
  providerPurchaseState,
  PurchaseProviderError,
  signedVerificationFailure,
} from "../_shared/purchase-provider-error.ts";
import { Buffer } from "node:buffer";
import { getTossOrderStatus } from "../_shared/toss-partner.ts";
import { withRegionHeader } from "../_shared/region.ts";
import { serveWithGlitchTip } from "../_shared/glitchtip.ts";

type Provider = "APPLE" | "GOOGLE_PLAY" | "TOSS_IAP";
type Environment = "SANDBOX" | "PRODUCTION";

interface PurchaseRequest {
  provider: Provider;
  intent_id: string;
  provider_transaction_id: string;
  receipt?: string;
  message?: string;
  anonymous?: boolean;
  request_key: string;
}

interface IntentRow {
  id: string;
  supporter_member_id: string;
  goal_id: number;
  provider: Provider;
  product_id: string;
  clover_amount: 1 | 3 | 5 | 10;
  account_binding: string;
  request_key: string;
  status: string;
  expires_at: string;
}

interface VerifiedPurchase {
  providerTransactionId: string;
  accountBinding: string;
  productId: string;
  environment: Environment;
  currency: string;
  grossAmountMinor: number;
  purchasedAt: string;
  alreadyRefunded?: boolean;
  googleSettlement?: {
    packageName: string;
    purchaseToken: string;
    orderId: string;
    accessToken: string;
  };
}

interface GooglePurchaseBinding {
  purchaseToken: string;
  productId: string;
  accountBinding: string;
  cloverAmount: number;
}

export function tossIapEnvironment(): Environment {
  // Apps in Toss SDK 3.x has no sandbox order API. A server-verifiable Toss order is always real.
  return "PRODUCTION";
}

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "content-type, authorization, apikey, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const REQUEST_KEY = /^[A-Za-z0-9_-]{8,128}$/;

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: withRegionHeader(
      new Headers({ "Content-Type": "application/json", ...CORS }),
    ),
  });
}

function parseRequest(value: unknown): PurchaseRequest | null {
  if (!value || typeof value !== "object") return null;
  const input = value as Record<string, unknown>;
  if (
    !["APPLE", "GOOGLE_PLAY", "TOSS_IAP"].includes(String(input.provider)) ||
    typeof input.intent_id !== "string" ||
    !/^[0-9a-f-]{36}$/i.test(input.intent_id) ||
    typeof input.provider_transaction_id !== "string" ||
    input.provider_transaction_id.length < 6 ||
    typeof input.request_key !== "string" ||
    !REQUEST_KEY.test(input.request_key) ||
    (input.receipt !== undefined && typeof input.receipt !== "string") ||
    (input.message !== undefined &&
      (typeof input.message !== "string" || input.message.length > 140))
  ) return null;
  return input as unknown as PurchaseRequest;
}

function expectedAmount(provider: Provider, cloverAmount: number): number {
  if (provider === "TOSS_IAP") {
    const configured = Number(Deno.env.get(`TOSS_IAP_PRICE_${cloverAmount}`));
    if (!Number.isInteger(configured) || configured <= 0) {
      throw new PurchaseProviderError("product_catalog_missing", "RETRYABLE");
    }
    return configured;
  }
  return 1200 * cloverAmount;
}

export function googleConsumeEndpoint(
  packageName: string,
  productId: string,
  purchaseToken: string,
): string {
  return `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${
    encodeURIComponent(packageName)
  }` +
    `/purchases/products/${encodeURIComponent(productId)}/tokens/${
      encodeURIComponent(purchaseToken)
    }:consume`;
}

export function googleRefundEndpoint(
  packageName: string,
  orderId: string,
): string {
  return `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${
    encodeURIComponent(packageName)
  }/orders/${encodeURIComponent(orderId)}:refund`;
}

export function normalizeGoogleProductPurchase(
  purchase: Record<string, unknown>,
  binding: GooglePurchaseBinding,
): VerifiedPurchase {
  const state =
    (purchase.purchaseStateContext as Record<string, unknown> | undefined)
      ?.purchaseState;
  const lines = purchase.productLineItem as
    | Array<Record<string, unknown>>
    | undefined;
  const line = lines?.find((candidate) =>
    candidate.productId === binding.productId
  );
  const account = purchase.obfuscatedExternalAccountId;
  providerPurchaseState(
    String(state ?? ""),
    ["PURCHASED"],
    ["PENDING"],
    ["CANCELLED"],
  );
  if (!line || account !== binding.accountBinding) {
    throw new PurchaseProviderError(
      "transaction_binding_mismatch",
      "DEFINITIVE_REJECTION",
    );
  }
  if (
    typeof purchase.purchaseCompletionTime !== "string" ||
    !purchase.purchaseCompletionTime
  ) {
    throw new PurchaseProviderError("provider_unavailable", "RETRYABLE");
  }
  return {
    // Google documents purchaseToken as globally unique. orderId and any client ID are display data only.
    providerTransactionId: binding.purchaseToken,
    accountBinding: account as string,
    productId: binding.productId,
    environment: purchase.testPurchaseContext &&
        typeof purchase.testPurchaseContext === "object"
      ? "SANDBOX"
      : "PRODUCTION",
    currency: "KRW",
    grossAmountMinor: expectedAmount("GOOGLE_PLAY", binding.cloverAmount),
    purchasedAt: purchase.purchaseCompletionTime,
  };
}

export async function settleGoogleConsumablePurchase(
  fetcher: typeof fetch,
  packageName: string,
  productId: string,
  purchaseToken: string,
  accessToken: string,
): Promise<void> {
  const response = await fetcher(
    googleConsumeEndpoint(packageName, productId, purchaseToken),
    {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}` },
    },
  );
  if (response.ok || response.status === 409) return;
  const errorBody = await response.text();
  if (response.status === 400 && /already.?consum/i.test(errorBody)) return;
  throw new Error("google_consume_failed");
}

export async function requestGooglePurchaseRefund(
  fetcher: typeof fetch,
  packageName: string,
  orderId: string,
  accessToken: string,
): Promise<void> {
  const response = await fetcher(googleRefundEndpoint(packageName, orderId), {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (response.ok || response.status === 409) return;
  throw providerHttpFailure("google_refund_failed", response.status);
}

function decodeBase64(value: string): Buffer {
  return Buffer.from(value, "base64");
}

async function verifyApple(
  input: PurchaseRequest,
  intent: IntentRow,
): Promise<VerifiedPurchase> {
  const privateKey = Deno.env.get("APPLE_IAP_PRIVATE_KEY");
  const keyId = Deno.env.get("APPLE_IAP_KEY_ID");
  const issuerId = Deno.env.get("APPLE_IAP_ISSUER_ID");
  const bundleId = Deno.env.get("APPLE_BUNDLE_ID");
  const roots = Deno.env.get("APPLE_ROOT_CA_BASE64");
  if (!privateKey || !keyId || !issuerId || !bundleId || !roots) {
    throw new PurchaseProviderError("provider_not_configured", "RETRYABLE");
  }
  const {
    AppStoreServerAPIClient,
    Environment,
    SignedDataVerifier,
    VerificationStatus,
  } = await import("npm:@apple/app-store-server-library@1");
  let environment = Deno.env.get("APPLE_IAP_ENVIRONMENT") === "PRODUCTION"
    ? Environment.PRODUCTION
    : Environment.SANDBOX;
  let response;
  try {
    response = await new AppStoreServerAPIClient(
      privateKey,
      keyId,
      issuerId,
      bundleId,
      environment,
    ).getTransactionInfo(input.provider_transaction_id);
  } catch (error) {
    if (
      environment === Environment.PRODUCTION &&
      error && typeof error === "object" &&
      (error as { httpStatusCode?: unknown }).httpStatusCode === 404
    ) {
      environment = Environment.SANDBOX;
      try {
        response = await new AppStoreServerAPIClient(
          privateKey,
          keyId,
          issuerId,
          bundleId,
          environment,
        ).getTransactionInfo(input.provider_transaction_id);
      } catch (sandboxError) {
        throw appleApiFailure(sandboxError);
      }
    } else {
      throw appleApiFailure(error);
    }
  }
  if (!response.signedTransactionInfo) {
    throw new PurchaseProviderError("provider_unavailable", "RETRYABLE");
  }
  const verifier = new SignedDataVerifier(
    roots.split(",").map(decodeBase64),
    true,
    environment,
    bundleId,
    Deno.env.get("APPLE_APP_ID")
      ? Number(Deno.env.get("APPLE_APP_ID"))
      : undefined,
  );
  let transaction;
  try {
    transaction = await verifier.verifyAndDecodeTransaction(
      response.signedTransactionInfo,
    );
  } catch (error) {
    const retryableStatus = (VerificationStatus as unknown as Record<
      string,
      unknown
    >).RETRYABLE_VERIFICATION_FAILURE;
    const verification = error as {
      status?: unknown;
      cause?: { name?: unknown; code?: unknown };
    };
    const transientCause = verification.cause?.name === "TypeError" ||
      ["ECONNRESET", "ETIMEDOUT", "ENOTFOUND", "EAI_AGAIN"].includes(
        String(verification.cause?.code ?? ""),
      );
    throw signedVerificationFailure(
      (retryableStatus !== undefined &&
        verification.status === retryableStatus) ||
        transientCause,
    );
  }
  if (
    transaction.transactionId !== input.provider_transaction_id ||
    transaction.productId !== intent.product_id ||
    transaction.appAccountToken !== intent.account_binding ||
    Number(transaction.quantity ?? 1) !== 1
  ) {
    throw new PurchaseProviderError(
      "transaction_binding_mismatch",
      "DEFINITIVE_REJECTION",
    );
  }
  return {
    providerTransactionId: transaction.transactionId,
    accountBinding: transaction.appAccountToken,
    productId: transaction.productId,
    environment: environment === Environment.PRODUCTION
      ? "PRODUCTION"
      : "SANDBOX",
    currency: transaction.currency ?? "KRW",
    grossAmountMinor: expectedAmount("APPLE", intent.clover_amount),
    purchasedAt: new Date(Number(transaction.purchaseDate)).toISOString(),
    alreadyRefunded: transaction.revocationDate !== undefined,
  };
}

export async function verifyGoogle(
  input: PurchaseRequest,
  intent: IntentRow,
  fetcher: typeof fetch = fetch,
): Promise<VerifiedPurchase> {
  if (!input.receipt) {
    throw new PurchaseProviderError("invalid_receipt", "DEFINITIVE_REJECTION");
  }
  const credentialsRaw = Deno.env.get("GOOGLE_PLAY_SERVICE_ACCOUNT_JSON");
  const packageName = Deno.env.get("GOOGLE_PLAY_PACKAGE_NAME");
  if (!credentialsRaw || !packageName) {
    throw new PurchaseProviderError("provider_not_configured", "RETRYABLE");
  }
  const { GoogleAuth } = await import("npm:google-auth-library@10");
  const auth = new GoogleAuth({
    credentials: JSON.parse(credentialsRaw),
    scopes: ["https://www.googleapis.com/auth/androidpublisher"],
  });
  const token = await auth.getAccessToken();
  if (!token) {
    throw new PurchaseProviderError("provider_unavailable", "RETRYABLE");
  }
  const endpoint = new URL(
    `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${
      encodeURIComponent(packageName)
    }/purchases/productsv2/tokens/${encodeURIComponent(input.receipt)}`,
  );
  const response = await fetcher(endpoint, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    throw providerHttpFailure("invalid_receipt", response.status);
  }
  const purchase = await response.json() as Record<string, unknown>;
  if (typeof purchase.orderId !== "string" || !purchase.orderId) {
    throw new PurchaseProviderError("provider_unavailable", "RETRYABLE");
  }
  return {
    ...normalizeGoogleProductPurchase(purchase, {
      purchaseToken: input.receipt,
      productId: intent.product_id,
      accountBinding: intent.account_binding,
      cloverAmount: intent.clover_amount,
    }),
    googleSettlement: {
      packageName,
      purchaseToken: input.receipt,
      orderId: purchase.orderId,
      accessToken: token,
    },
  };
}

export async function verifyToss(
  input: PurchaseRequest,
  intent: IntentRow,
): Promise<VerifiedPurchase> {
  const order = await getTossOrderStatus(input.provider_transaction_id);
  const grossAmountMinor = expectedAmount("TOSS_IAP", intent.clover_amount);
  if (order.status === "REFUNDED") {
    return {
      providerTransactionId: order.orderId,
      accountBinding: intent.account_binding,
      productId: order.sku,
      environment: tossIapEnvironment(),
      currency: "KRW",
      grossAmountMinor,
      purchasedAt: order.statusDeterminedAt,
      alreadyRefunded: true,
    };
  }
  providerPurchaseState(
    order.status,
    ["PAYMENT_COMPLETED", "PURCHASED"],
    ["ORDER_IN_PROGRESS"],
    ["FAILED", "NOT_FOUND", "MINIAPP_MISMATCH"],
  );
  if (order.sku !== intent.product_id) {
    throw new PurchaseProviderError(
      "transaction_binding_mismatch",
      "DEFINITIVE_REJECTION",
    );
  }
  return {
    providerTransactionId: order.orderId,
    accountBinding: intent.account_binding,
    productId: order.sku,
    environment: tossIapEnvironment(),
    currency: "KRW",
    grossAmountMinor,
    purchasedAt: order.statusDeterminedAt,
  };
}

async function loadIntent(
  admin: SupabaseClient,
  input: PurchaseRequest,
  memberId: string,
): Promise<IntentRow> {
  const { data, error } = await admin.from("store_purchase_intent").select("*")
    .eq("id", input.intent_id).single();
  if (error || !data) throw new Error("purchase_intent_invalid");
  const intent = data as IntentRow;
  if (
    intent.supporter_member_id !== memberId ||
    intent.provider !== input.provider
  ) {
    throw new Error("transaction_owner_mismatch");
  }
  return intent;
}

export async function runCreditOperation(
  admin: Pick<SupabaseClient, "rpc">,
  action:
    | "BEGIN"
    | "PROVIDER_VERIFIED"
    | "CREDIT"
    | "CANCELED"
    | "RECOVERY_REQUIRED",
  provider: Provider,
  intent: IntentRow,
  memberId: string,
  payload: Record<string, unknown> = {},
) {
  return await admin.rpc("credit_purchase", {
    p_action: action,
    p_channel: provider,
    p_reference: intent.id,
    p_payload: {
      verified_member_id: memberId,
      account_binding: intent.account_binding,
      request_key: intent.request_key,
      ...payload,
    },
    p_secret: null,
  });
}

export async function resolveVerifiedPurchase(
  admin: Pick<SupabaseClient, "rpc">,
  provider: Provider,
  intent: IntentRow,
  memberId: string,
  verified: VerifiedPurchase,
  input: PurchaseRequest,
) {
  return await admin.rpc("resolve_verified_store_purchase", {
    p_channel: provider,
    p_reference: intent.id,
    p_payload: {
      verified_member_id: memberId,
      account_binding: intent.account_binding,
      request_key: intent.request_key,
      provider_transaction_id: verified.providerTransactionId,
      environment: verified.environment,
      product_id: verified.productId,
      currency: verified.currency,
      gross_amount_minor: verified.grossAmountMinor,
      clover_amount: intent.clover_amount,
      message: input.message ?? "",
      is_anonymous: input.anonymous === true,
      purchased_at: verified.purchasedAt,
      provider_refunded: verified.alreadyRefunded === true,
      policy_risk: provider === "TOSS_IAP" ? "INTOSS_CASH_EQUIVALENT" : null,
    },
  });
}

export async function handleVerifyStorePurchase(
  req: Request,
): Promise<Response> {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS });
  }
  if (req.method !== "POST") {
    return json(405, { error: { code: "method_not_allowed" } });
  }
  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) {
    return json(401, { error: { code: "unauthorized" } });
  }

  let parsed: PurchaseRequest | null = null;
  try {
    parsed = parseRequest(await req.json());
  } catch {
    // handled below
  }
  if (!parsed) return json(400, { error: { code: "invalid_request" } });

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) {
    return json(503, { error: { code: "service_configuration_missing" } });
  }
  const admin = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: userData, error: userError } = await admin.auth.getUser(
    authHeader.slice(7),
  );
  if (userError || !userData.user) {
    return json(401, { error: { code: "unauthorized" } });
  }

  let intent: IntentRow | null = null;
  let creditStarted = false;
  let providerVerified = false;
  let creditCompleted = false;
  try {
    intent = await loadIntent(admin, parsed, userData.user.id);
    const begin = await runCreditOperation(
      admin,
      "BEGIN",
      parsed.provider,
      intent,
      userData.user.id,
    );
    if (begin.error || !begin.data?.[0]) {
      const startError = begin.error?.message ??
        "credit_operation_start_failed";
      if (
        !startError.includes("account_deletion_in_progress") &&
        !startError.includes("purchase_intent_invalid")
      ) {
        throw new Error(startError);
      }
    } else {
      creditStarted = true;
      const beginRow = begin.data[0];
      if (!shouldVerifyProvider(beginRow.operation_status)) {
        return json(200, {
          data: {
            purchase_id: beginRow.purchase_id,
            status: "CREDITED",
            cheer_id: beginRow.cheer_id,
            clover_amount: beginRow.clover_amount,
            available_at: beginRow.available_at,
            is_replay: true,
          },
        });
      }
    }
    const verified = parsed.provider === "APPLE"
      ? await verifyApple(parsed, intent)
      : parsed.provider === "GOOGLE_PLAY"
      ? await verifyGoogle(parsed, intent)
      : await verifyToss(parsed, intent);
    providerVerified = true;
    const { data, error } = await resolveVerifiedPurchase(
      admin,
      parsed.provider,
      intent,
      userData.user.id,
      verified,
      parsed,
    );
    if (error || !data?.[0]) {
      throw new Error(error?.message ?? "purchase_resolution_failed");
    }
    const row = data[0];
    if (row.operation_status === "REFUNDED") {
      creditCompleted = true;
      return json(200, {
        data: {
          purchase_id: row.purchase_id,
          status: "REFUNDED",
          resolution_method: row.report_status,
          is_replay: row.is_replay,
        },
      });
    }
    if (row.operation_status === "REFUND_PENDING") {
      if (verified.googleSettlement && row.report_status === "GOOGLE_API") {
        try {
          await requestGooglePurchaseRefund(
            fetch,
            verified.googleSettlement.packageName,
            verified.googleSettlement.orderId,
            verified.googleSettlement.accessToken,
          );
          await admin.rpc("mark_store_refund_attempt", {
            p_purchase_id: row.purchase_id,
            p_status: "SUBMITTED",
            p_error_code: null,
          });
        } catch (refundError) {
          await admin.rpc("mark_store_refund_attempt", {
            p_purchase_id: row.purchase_id,
            p_status: "RETRY_REQUIRED",
            p_error_code: refundError instanceof Error
              ? refundError.message
              : "google_refund_failed",
          });
        }
      }
      creditCompleted = true;
      return json(202, {
        data: {
          purchase_id: row.purchase_id,
          status: "REFUND_PENDING",
          resolution_method: row.report_status,
          is_replay: row.is_replay,
        },
      });
    }
    creditCompleted = true;
    if (verified.googleSettlement) {
      await settleGoogleConsumablePurchase(
        fetch,
        verified.googleSettlement.packageName,
        verified.productId,
        verified.googleSettlement.purchaseToken,
        verified.googleSettlement.accessToken,
      );
    }
    return json(row.is_replay ? 200 : 201, {
      data: {
        purchase_id: row.purchase_id,
        status: "CREDITED",
        cheer_id: row.cheer_id,
        clover_amount: row.clover_amount,
        available_at: row.available_at,
        is_replay: row.is_replay,
      },
    });
  } catch (error) {
    const message = error instanceof Error
      ? error.message
      : "provider_unavailable";
    if (creditStarted && intent) {
      const terminalAction = creditFailureAction(
        providerVerified,
        creditCompleted,
        error,
      );
      if (terminalAction) {
        await runCreditOperation(
          admin,
          terminalAction,
          parsed.provider,
          intent,
          userData.user.id,
        ).catch(() => undefined);
      }
    }
    const typedCode = error instanceof PurchaseProviderError
      ? error.code
      : message;
    const code = typedCode === "channel_release_disabled"
      ? "channel_release_disabled"
      : typedCode === "transaction_owner_mismatch"
      ? "transaction_owner_mismatch"
      : typedCode === "transaction_binding_mismatch"
      ? "transaction_binding_mismatch"
      : typedCode === "purchase_intent_invalid"
      ? "purchase_intent_invalid"
      : typedCode === "product_catalog_missing" ||
          typedCode === "provider_not_configured"
      ? "provider_not_configured"
      : typedCode === "invalid_receipt"
      ? "invalid_receipt"
      : typedCode === "purchase_pending"
      ? "purchase_pending"
      : "provider_unavailable";
    const status =
      code === "channel_release_disabled" || code === "provider_not_configured"
        ? 503
        : code.includes("mismatch")
        ? 409
        : code === "purchase_intent_invalid" || code === "invalid_receipt"
        ? 422
        : code === "purchase_pending"
        ? 409
        : 502;
    return json(status, { error: { code } });
  }
}

if (import.meta.main) {
  serveWithGlitchTip("verify-store-purchase", handleVerifyStorePurchase);
}

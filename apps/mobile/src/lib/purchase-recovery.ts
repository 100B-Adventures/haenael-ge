import {
  purchaseMatchesIntent,
  type StorePurchaseResolution,
} from "./store-purchase-result";

export type PurchaseQueueStorage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
};

export type PendingPurchase = {
  provider: "APPLE" | "GOOGLE_PLAY";
  intentId: string;
  accountBinding: string;
  productId: string;
  requestKey: string;
  goalId: number;
  cloverAmount: number;
  message: string;
  anonymous: boolean;
  receipt?: string;
  providerTransactionId?: string;
};

export type PendingAlternativePurchase = {
  intentId: string;
  accountBinding: string;
  requestKey: string;
  paymentKey: string;
  orderId: string;
  externalTransactionToken: string;
  message: string;
  anonymous: boolean;
};

type RecoverablePurchase = {
  productId: string;
  appAccountToken?: string | null;
  purchaseToken?: string | null;
  id: string;
  transactionId?: string | null;
};

const QUEUE_KEY = "haenael.pending-store-purchases.v1";
const ALTERNATIVE_QUEUE_KEY = "haenael.pending-alternative-purchases.v1";
let storeQueueMutation: Promise<void> = Promise.resolve();
let alternativeQueueMutation: Promise<void> = Promise.resolve();

function serializeStoreQueueMutation<T>(action: () => Promise<T>): Promise<T> {
  const result = storeQueueMutation.then(action, action);
  storeQueueMutation = result.then(() => undefined, () => undefined);
  return result;
}

function serializeAlternativeQueueMutation<T>(action: () => Promise<T>): Promise<T> {
  const result = alternativeQueueMutation.then(action, action);
  alternativeQueueMutation = result.then(() => undefined, () => undefined);
  return result;
}

async function readQueue(storage: PurchaseQueueStorage): Promise<PendingPurchase[]> {
  const raw = await storage.getItem(QUEUE_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed as PendingPurchase[] : [];
  } catch {
    return [];
  }
}

async function writeQueue(
  storage: PurchaseQueueStorage,
  queue: PendingPurchase[],
): Promise<void> {
  if (queue.length === 0) {
    await storage.removeItem(QUEUE_KEY);
    return;
  }
  await storage.setItem(QUEUE_KEY, JSON.stringify(queue));
}

async function readAlternativeQueue(
  storage: PurchaseQueueStorage,
): Promise<PendingAlternativePurchase[]> {
  const raw = await storage.getItem(ALTERNATIVE_QUEUE_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed as PendingAlternativePurchase[] : [];
  } catch {
    return [];
  }
}

async function writeAlternativeQueue(
  storage: PurchaseQueueStorage,
  queue: PendingAlternativePurchase[],
): Promise<void> {
  if (queue.length === 0) {
    await storage.removeItem(ALTERNATIVE_QUEUE_KEY);
    return;
  }
  await storage.setItem(ALTERNATIVE_QUEUE_KEY, JSON.stringify(queue));
}

export async function enqueueAlternativePurchase(
  storage: PurchaseQueueStorage,
  pending: PendingAlternativePurchase,
): Promise<void> {
  await serializeAlternativeQueueMutation(async () => {
    const queue = (await readAlternativeQueue(storage)).filter(
      (item) => item.intentId !== pending.intentId,
    );
    queue.push(pending);
    await writeAlternativeQueue(storage, queue);
  });
}

export async function removeAlternativePurchase(
  storage: PurchaseQueueStorage,
  intentId: string,
): Promise<void> {
  await serializeAlternativeQueueMutation(async () => {
    await writeAlternativeQueue(
      storage,
      (await readAlternativeQueue(storage)).filter((item) => item.intentId !== intentId),
    );
  });
}

export async function recoverAlternativePurchases(args: {
  storage: PurchaseQueueStorage;
  confirm(input: PendingAlternativePurchase): Promise<unknown>;
}): Promise<{ recovered: number; pending: number }> {
  const queue = await readAlternativeQueue(args.storage);
  let recovered = 0;
  for (const pending of queue) {
    try {
      await args.confirm(pending);
      await removeAlternativePurchase(args.storage, pending.intentId);
      recovered += 1;
    } catch { /* The original item remains for an idempotent retry. */ }
  }
  await alternativeQueueMutation;
  const pending = (await readAlternativeQueue(args.storage)).length;
  return { recovered, pending };
}

export async function enqueuePendingPurchase(
  storage: PurchaseQueueStorage,
  pending: PendingPurchase,
): Promise<void> {
  await serializeStoreQueueMutation(async () => {
    const queue = (await readQueue(storage)).filter(
      (item) => item.intentId !== pending.intentId,
    );
    queue.push(pending);
    await writeQueue(storage, queue);
  });
}

export async function attachPendingReceipt(
  storage: PurchaseQueueStorage,
  intentId: string,
  receipt: string,
  providerTransactionId: string,
): Promise<void> {
  await serializeStoreQueueMutation(async () => {
    const queue = await readQueue(storage);
    const pending = queue.find((item) => item.intentId === intentId);
    if (!pending) return;
    pending.receipt = receipt;
    pending.providerTransactionId = providerTransactionId;
    await writeQueue(storage, queue);
  });
}

export async function removePendingPurchase(
  storage: PurchaseQueueStorage,
  intentId: string,
): Promise<void> {
  await serializeStoreQueueMutation(async () => {
    await writeQueue(
      storage,
      (await readQueue(storage)).filter((item) => item.intentId !== intentId),
    );
  });
}

export async function recoverPendingPurchases(args: {
  storage: PurchaseQueueStorage;
  availablePurchases: RecoverablePurchase[];
  verify(input: {
    provider: "APPLE" | "GOOGLE_PLAY";
    intentId: string;
    productId: string;
    providerTransactionId: string;
    receipt: string;
    goalId: number;
    message: string;
    anonymous: boolean;
    requestKey: string;
  }): Promise<StorePurchaseResolution>;
  persistResolutionNotice(
    resolution: Exclude<StorePurchaseResolution, { status: "CREDITED" }>,
    provider: "APPLE" | "GOOGLE_PLAY",
  ): Promise<void>;
  finishIosTransaction(purchase: RecoverablePurchase): Promise<void>;
}): Promise<{ recovered: number; pending: number }> {
  await storeQueueMutation;
  const queue = await readQueue(args.storage);
  let recovered = 0;
  for (const pending of queue) {
    const purchase = args.availablePurchases.find(
      (candidate) => purchaseMatchesIntent(
        candidate,
        pending.productId,
        pending.provider,
        pending.accountBinding,
      ) &&
        (!pending.receipt || candidate.purchaseToken === pending.receipt),
    );
    const receipt = pending.receipt ?? purchase?.purchaseToken ?? undefined;
    const providerTransactionId = pending.providerTransactionId ??
      purchase?.transactionId ?? purchase?.id;
    if (!receipt || !providerTransactionId) {
      continue;
    }
    try {
      const resolution = await args.verify({
        provider: pending.provider,
        intentId: pending.intentId,
        productId: pending.productId,
        providerTransactionId,
        receipt,
        goalId: pending.goalId,
        message: pending.message,
        anonymous: pending.anonymous,
        requestKey: pending.requestKey,
      });
      if (resolution.status !== "CREDITED") {
        await args.persistResolutionNotice(resolution, pending.provider);
      }
      if (pending.provider === "APPLE" && purchase) {
        await args.finishIosTransaction(purchase);
      }
      await removePendingPurchase(args.storage, pending.intentId);
      recovered += 1;
    } catch {
      await attachPendingReceipt(
        args.storage,
        pending.intentId,
        receipt,
        providerTransactionId,
      );
    }
  }
  await storeQueueMutation;
  return {
    recovered,
    pending: (await readQueue(args.storage)).length,
  };
}

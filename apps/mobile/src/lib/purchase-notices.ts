export type PurchaseNoticeStorage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
};

export type PersistedPurchaseNotice = {
  id: string;
  accountId: string;
  message: string;
  createdAt: string;
};

const NOTICE_KEY = "haenael.purchase-notices.v1";
let noticeMutation: Promise<void> = Promise.resolve();

function serializeNoticeMutation<T>(action: () => Promise<T>): Promise<T> {
  const result = noticeMutation.then(action, action);
  noticeMutation = result.then(() => undefined, () => undefined);
  return result;
}

function isPurchaseNotice(value: unknown): value is PersistedPurchaseNotice {
  const notice = value as Partial<PersistedPurchaseNotice> | null;
  return typeof notice?.id === "string" &&
    typeof notice.accountId === "string" &&
    typeof notice.message === "string" &&
    typeof notice.createdAt === "string";
}

async function readAllPurchaseNotices(
  storage: PurchaseNoticeStorage,
): Promise<PersistedPurchaseNotice[]> {
  const raw = await storage.getItem(NOTICE_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isPurchaseNotice) : [];
  } catch {
    return [];
  }
}

async function writeAllPurchaseNotices(
  storage: PurchaseNoticeStorage,
  notices: PersistedPurchaseNotice[],
): Promise<void> {
  if (notices.length === 0) {
    await storage.removeItem(NOTICE_KEY);
    return;
  }
  await storage.setItem(NOTICE_KEY, JSON.stringify(notices));
}

export async function listPurchaseNotices(
  storage: PurchaseNoticeStorage,
  accountId: string,
): Promise<PersistedPurchaseNotice[]> {
  await noticeMutation;
  return (await readAllPurchaseNotices(storage)).filter(
    (notice) => notice.accountId === accountId,
  );
}

export function firstPurchaseNoticeForAccount(
  notices: PersistedPurchaseNotice[],
  accountId: string | null,
): PersistedPurchaseNotice | null {
  if (!accountId) return null;
  return notices.find((notice) => notice.accountId === accountId) ?? null;
}

export async function persistPurchaseNotice(
  storage: PurchaseNoticeStorage,
  notice: PersistedPurchaseNotice,
): Promise<void> {
  await serializeNoticeMutation(async () => {
    const notices = await readAllPurchaseNotices(storage);
    if (notices.some((item) => item.accountId === notice.accountId && item.id === notice.id)) {
      return;
    }
    notices.push(notice);
    await writeAllPurchaseNotices(storage, notices);
  });
}

export async function acknowledgePurchaseNotice(
  storage: PurchaseNoticeStorage,
  accountId: string,
  noticeId: string,
): Promise<void> {
  await serializeNoticeMutation(async () => {
    await writeAllPurchaseNotices(
      storage,
      (await readAllPurchaseNotices(storage)).filter(
        (notice) => notice.accountId !== accountId || notice.id !== noticeId,
      ),
    );
  });
}

// acquisition — 새 회원의 첫 유입 출처(utm 3값 + referrer 호스트)를 검증·정리·저장한다(2026-12-20).
//
// 보는 것: 웹 콜백이 1st-party 쿠키에서 읽어 넘긴 값. 클라이언트 값은 믿지 않고 여기서 다시 검증한다.
// 보지 않는 것: 전체 URL·경로·쿼리·토큰·이메일·전화(받아도 규격에 안 맞으면 버린다).
// 원칙: 가입 흐름을 절대 막지 않는다. 검증 실패는 그 값만 버리고, 저장 실패는 로그 한 줄만 남긴다.

export const ACQUISITION_VALUE = /^[A-Za-z0-9._-]{1,60}$/;

/** 가입 때 첫 방문과 같은 사이트로 보지 않을 호스트(자기 도메인 유입은 출처가 아니다). */
export const OWN_HOSTS = ["haenael-ge.vercel.app"];

export interface Acquisition {
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  referrerHost: string | null;
  firstSource: string;
  firstMedium: string;
}

function cleanValue(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim();
  return ACQUISITION_VALUE.test(value) ? value.toLowerCase() : null;
}

function cleanHost(raw: unknown, ownHosts: string[]): string | null {
  const value = cleanValue(raw);
  if (!value) return null;
  const host = value.replace(/^www\./, "");
  if (!host.includes(".")) return null;
  return ownHosts.includes(host) ? null : host;
}

/**
 * raw 가 객체가 아니면(쿠키 없음·측정 거부·깨진 값) null = 저장하지 않는다.
 * 객체이면 규격에 맞는 값만 남기고 first_source·first_medium 을 정한다.
 *   source = utm_source > referrer 호스트 > "direct"
 *   medium = utm_medium > (utm_source 가 있으면 "none", referrer 만 있으면 "referral") > "none"
 */
export function parseAcquisition(raw: unknown, ownHosts: string[] = OWN_HOSTS): Acquisition | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const input = raw as Record<string, unknown>;
  const utmSource = cleanValue(input.utm_source);
  const utmMedium = cleanValue(input.utm_medium);
  const utmCampaign = cleanValue(input.utm_campaign);
  const referrerHost = cleanHost(input.referrer_host, ownHosts);
  const firstSource = utmSource ?? referrerHost ?? "direct";
  const firstMedium = utmMedium ?? (!utmSource && referrerHost ? "referral" : "none");
  return { utmSource, utmMedium, utmCampaign, referrerHost, firstSource, firstMedium };
}

/** 관제 가입 이벤트 본문에 싣는 5칸. 값이 없는 칸은 싣지 않는다. */
export function signupAttributionFields(acquisition: Acquisition | null | undefined): Record<string, string> {
  if (!acquisition) return {};
  const fields: Record<string, string | null> = {
    utm_source: acquisition.utmSource,
    utm_medium: acquisition.utmMedium,
    utm_campaign: acquisition.utmCampaign,
    first_source: acquisition.firstSource,
    first_medium: acquisition.firstMedium,
  };
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (value && ACQUISITION_VALUE.test(value)) out[key] = value;
  }
  return out;
}

export type AcquisitionInsert = (row: Record<string, string | null>) => PromiseLike<{
  error: { code?: string; message?: string } | null;
}>;

/**
 * 새 회원 한 명의 출처를 한 줄 저장한다. 이미 있으면(23505) 덮지 않고 성공으로 본다.
 * 절대 throw 하지 않는다. 로그에는 값이 아니라 오류 코드만 남긴다.
 */
export async function storeAcquisition(
  insert: AcquisitionInsert,
  memberId: string,
  acquisition: Acquisition,
): Promise<boolean> {
  try {
    const { error } = await insert({
      member_id: memberId,
      utm_source: acquisition.utmSource,
      utm_medium: acquisition.utmMedium,
      utm_campaign: acquisition.utmCampaign,
      referrer_host: acquisition.referrerHost,
      first_source: acquisition.firstSource,
      first_medium: acquisition.firstMedium,
    });
    if (!error || error.code === "23505") return true;
    console.warn("[acquisition] store failed", error.code ?? "unknown");
    return false;
  } catch (e) {
    console.warn("[acquisition] store error", e instanceof Error ? e.name : "unknown");
    return false;
  }
}

export interface SignupSideEffects {
  /** 이번 요청이 새 회원을 만들었는가(기존 회원 로그인이면 false). */
  isNewMember: boolean;
  memberId: string;
  acquisition: Acquisition | null;
  insert: AcquisitionInsert;
  /** 관제 신규 가입 알림(fireSignup). */
  fireSignup: (memberId: string, acquisition: Acquisition | null) => void;
  /** 응답을 기다리지 않고 끝까지 돌릴 작업을 맡긴다(Edge 런타임의 waitUntil). */
  schedule: (task: Promise<unknown>) => void;
}

/**
 * 새 회원에게만 출처 저장과 가입 알림을 건다. 둘 다 로그인 응답 경로 밖에서 돈다(가입을 늦추거나 막지 않는다).
 * 기존 회원 로그인에는 아무것도 하지 않는다(출처를 덮지 않는다).
 */
export function runSignupSideEffects(effects: SignupSideEffects): void {
  if (!effects.isNewMember) return;
  if (effects.acquisition) {
    effects.schedule(storeAcquisition(effects.insert, effects.memberId, effects.acquisition));
  }
  effects.fireSignup(effects.memberId, effects.acquisition);
}

/** Edge 런타임의 EdgeRuntime.waitUntil. 없으면(로컬·테스트) 그냥 돌게 둔다. */
export function edgeWaitUntil(task: Promise<unknown>): void {
  // waitUntil 이 던져도(런타임 종료 중 등) 로그인은 불변이다. fireSignup 과 같은 방식으로 감싼다.
  try {
    // deno-lint-ignore no-explicit-any
    const rt = (globalThis as any).EdgeRuntime;
    if (rt && typeof rt.waitUntil === "function") rt.waitUntil(task);
  } catch (e) {
    console.warn("[acquisition] waitUntil failed", e instanceof Error ? e.name : "unknown");
  }
}

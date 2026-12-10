import { createClient } from "@/lib/supabase/client";
import {
  type AnalyticsConsent,
  getAnalyticsConsent,
  getAnalyticsConsentSource,
  setAnalyticsConsent,
} from "@/lib/analytics/consent";

export type AnalyticsConsentAccountState = {
  /** undefined = 확정 전(조회 실패). 이때는 아무것도 싣지 않는다. */
  consent: AnalyticsConsent | null | undefined;
  isAuthenticated: boolean;
};

function isAnalyticsConsent(value: unknown): value is AnalyticsConsent {
  return value === "granted" || value === "denied";
}

function isMissingSession(error: { name?: string; code?: string } | null): boolean {
  return error?.name === "AuthSessionMissingError" || error?.code === "session_not_found";
}

export function hasSupabaseBrowserConfig(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  );
}

export async function resolveAnalyticsConsentStateFromAccount(): Promise<AnalyticsConsentAccountState> {
  const localConsent = getAnalyticsConsent();
  if (!hasSupabaseBrowserConfig()) {
    return { consent: localConsent, isAuthenticated: false };
  }
  const supabase = createClient();
  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError && !isMissingSession(authError)) {
    // 로그인 여부를 못 알아냈다. 거부한 사람을 측정하지 않도록 확정 전에는 싣지 않는다(undefined).
    return { consent: localConsent === "denied" ? "denied" : undefined, isAuthenticated: false };
  }
  if (!authData.user) {
    // 비로그인: 이 브라우저에 저장된 값(거부 포함)을 그대로 따른다. 지우지 않는다(D-065).
    return { consent: localConsent, isAuthenticated: false };
  }
  const userId = authData.user.id;

  const { data: member, error: readError } = await supabase
    .from("member")
    .select("analytics_consent")
    .eq("id", userId)
    .maybeSingle();
  if (readError) {
    // 계정 값을 못 읽었다. 계정에서 거부한 회원이 측정되지 않게 확정 전에는 싣지 않는다.
    return { consent: localConsent === "denied" ? "denied" : undefined, isAuthenticated: true };
  }

  const accountConsent = isAnalyticsConsent(member?.analytics_consent) ? member.analytics_consent : null;
  // 거부가 이긴다: 이 브라우저에서 로그인 전(anon)에 방금 끈 거부는 계정의 켜짐보다 우선한다.
  // 다른 회원이 저장한 거부는 이 기기의 거부로만 따르고 이 회원의 계정에는 쓰지 않는다.
  const source = getAnalyticsConsentSource();
  const localDenyOwnedByVisitor = localConsent === "denied" && source === "anon";
  const localDenyOfOtherMember = localConsent === "denied" && source !== "anon" && source !== userId;

  if (accountConsent === "denied") {
    if (localConsent !== "denied") setAnalyticsConsent("denied", userId);
    return { consent: "denied", isAuthenticated: true };
  }
  if (localDenyOwnedByVisitor) {
    const { data: updated, error: updateError } = await supabase
      .from("member")
      .update({ analytics_consent: "denied" })
      .eq("id", userId)
      .select("analytics_consent")
      .maybeSingle();
    if (!updateError && updated?.analytics_consent === "denied") {
      setAnalyticsConsent("denied", userId);
    }
    return { consent: "denied", isAuthenticated: true };
  }
  if (localDenyOfOtherMember) return { consent: "denied", isAuthenticated: true };
  if (accountConsent === "granted") {
    if (localConsent !== "granted") setAnalyticsConsent("granted", userId);
    return { consent: "granted", isAuthenticated: true };
  }
  return { consent: localConsent, isAuthenticated: true };
}

export async function resolveAnalyticsConsentFromAccount(): Promise<AnalyticsConsent | null | undefined> {
  return (await resolveAnalyticsConsentStateFromAccount()).consent;
}

export async function persistAnalyticsConsent(consent: AnalyticsConsent): Promise<void> {
  if (!hasSupabaseBrowserConfig()) {
    setAnalyticsConsent(consent);
    return;
  }
  const supabase = createClient();
  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError && !isMissingSession(authError)) throw new Error("AUTH_LOOKUP_FAILED");

  if (authData.user) {
    const { data: updated, error: updateError } = await supabase
      .from("member")
      .update({ analytics_consent: consent })
      .eq("id", authData.user.id)
      .select("analytics_consent")
      .maybeSingle();
    if (updateError || updated?.analytics_consent !== consent) {
      throw new Error("ACCOUNT_CONSENT_SAVE_FAILED");
    }
    setAnalyticsConsent(consent, authData.user.id);
    return;
  }

  setAnalyticsConsent(consent, "anon");
}

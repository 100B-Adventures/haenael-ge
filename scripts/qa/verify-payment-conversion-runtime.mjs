#!/usr/bin/env node
// 결제 완료 화면의 GA4 purchase·payment_success 가 "실제 프로덕션 빌드에서" 나가는지 헤드리스 브라우저로 본다(2026-12-20).
//
// 보는 것: next build + next start 한 앱의 /payment/success?paymentKey=… 를 열었을 때
//   1) window.dataLayer 순서 js → consent → config → payment_success → purchase
//   2) 각 push 시점의 location.href 에 결제 키·주문번호가 없다(= config 시점 주소 정리 완료)
//   3) 분석 도구로 가는 모든 요청 URL·dataLayer 값에 결제 키가 없다
//   4) 운영 주 화면(PaymentSuccessFlow)이 그대로 남아 있고(주소만 바뀜) /payment/success 문서 요청은 1번,
//      prefetch 가 아닌 RSC 재요청은 0번(화면의 Link prefetch 는 센 대상에서 뺀다)
//   5) 실제 서버 계약대로 재방문한다: 살아 있는 lease 안에서는 conversionLease null(이벤트 0, 주소는 정리), lease 만료 뒤 재방문은
//      같은 event_id·transaction_id 로 purchase 1건
//   6) lease 가 만료돼 갱신돼도 payment_success 는 1건(M1), purchase 는 같은 id 로 재시도
//   7) 분석을 거부한 사용자는 분석 도구 요청·dataLayer 가 0
//   8) 외부로 나가려던 요청(GlitchTip 등)은 가로채고, 거기에 결제 키가 없다(DSN 을 넣은 빌드도 지원)
// 보지 않는 것: 구글·메타·클래리티 서버에 실제로 도착했는가(외부로 아무것도 보내지 않는다. 요청은 가로채 내용만 기록).
//   실결제·운영 DB·운영 함수는 부르지 않는다(toss-confirm 은 이 스크립트가 띄운 가짜 서버가 응답).
//
// 앱은 이 스크립트가 가리키는 가짜 서버 주소로 빌드돼 있어야 한다(NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:<--fake-port>,
// NEXT_PUBLIC_GA_MEASUREMENT_ID·NEXT_PUBLIC_META_PIXEL_ID·NEXT_PUBLIC_CLARITY_ID 설정). 분석 켜짐은 앱이 이미 가진 시험용 플래그
// (site-host.ts ANALYTICS_E2E_INTERCEPT_KEY)를 localStorage 로 켜서 맞춘다. 제품 코드에 시험용 구멍은 없다.
//
// GlitchTip(Sentry) DSN 을 켠 빌드도 지원한다: 빌드 때 GLITCHTIP_DSN=https://pub@glitchtip.invalid/1 (서버)·NEXT_PUBLIC_GLITCHTIP_DSN 을 주면
//   @sentry/nextjs 가 history.replaceState 를 먼저 감싼다(운영과 같은 조건). 그 호스트로 나가는 요청은 가로채 막고 내용만 기록하며(점검 3),
//   결제 키·주문번호가 그 안에 없어야 통과한다.
// 사용: node scripts/qa/verify-payment-conversion-runtime.mjs --base-url http://127.0.0.1:3100 [--fake-port 54399] [--expect pass|fail] [--json out.json]
//   종료코드: 0 = 기대대로, 1 = 기대와 다른 동작(수정 전 코드에서 pass 기대 / 고친 코드에서 fail 기대),
//             3 = 앱이 깨졌거나 환경이 빠졌다(성공 화면이 안 뜸·env 없음·큐가 비어 있음) — 이 경우는 어떤 기대로도 성공이 아니다.
//   --expect pass(기본): 모든 점검 통과. --expect fail: "수정 전" 증상 재현 = 성공 화면이 떴고 haenaelGtagPending 에 payment_success·purchase 가
//   쌓였는데 dataLayer 로 나간 것이 0 일 때만 성공.

import { createServer } from "node:http";
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
import { buildHasGaConfig, judgeDenied, judgeLiveRevisit, judgeReproduced } from "./payment-conversion-judge.mjs";

const require = createRequire(new URL("../../web/package.json", import.meta.url));
const { chromium } = require("@playwright/test");

function arg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : fallback;
}

const baseUrl = arg("base-url", "http://127.0.0.1:3100");
const fakePort = Number(arg("fake-port", "54399"));
const expectMode = arg("expect", "pass");
const jsonOut = arg("json", "");
const PAYMENT_KEY = "pk_live_SECRETKEY_0123456789";
const GOAL_SLUG = "friend-goal";
const successPath = (orderId) =>
  `/payment/success?paymentKey=${PAYMENT_KEY}&orderId=${orderId}&amount=3000&goalSlug=${GOAL_SLUG}`;

// ---------- 가짜 Supabase(실제 toss-confirm 의 lease 계약을 따른다) ----------
// 실제 서버(supabase/functions/toss-confirm/index.ts leaseBrowserConversion): lease 가 살아 있으면 conversionLease null +
// conversionDelivery pending, 만료됐거나 처음이면 새 lease(eventId 는 주문마다 고정).
const ORDER_PREFIX = "ORDER-SECRET";
const orderFor = (name) => `${ORDER_PREFIX}-${name}`;
const leaseSecondsByOrder = new Map([[orderFor("RENEW"), 2]]);
const leaseState = new Map(); // orderId -> { expiresAtMs, issued }
const eventIdFor = (orderId) => `haenael-purchase:${orderId}`;
const fakeCalls = [];
function issueLease(orderId) {
  const seconds = leaseSecondsByOrder.get(orderId) ?? 600;
  const state = leaseState.get(orderId) ?? { expiresAtMs: 0, issued: 0 };
  state.issued += 1;
  state.expiresAtMs = Date.now() + seconds * 1000;
  leaseState.set(orderId, state);
  return { leaseToken: `lease-${orderId}-${state.issued}`, eventId: eventIdFor(orderId), expiresAt: new Date(state.expiresAtMs).toISOString() };
}
function leaseOrPending(orderId) {
  const state = leaseState.get(orderId);
  if (state && state.expiresAtMs > Date.now()) {
    return { lease: null, delivery: { state: "pending", retryAt: new Date(state.expiresAtMs).toISOString() } };
  }
  const lease = issueLease(orderId);
  return { lease, delivery: { state: "leased", lease } };
}
function expireLease(orderId) {
  const state = leaseState.get(orderId);
  if (state) state.expiresAtMs = Date.now() - 1000;
}
const fake = createServer((req, res) => {
  const chunks = [];
  req.on("data", (chunk) => chunks.push(chunk));
  req.on("end", () => {
    const body = Buffer.concat(chunks).toString("utf8");
    const url = req.url ?? "";
    fakeCalls.push({ method: req.method, url: url.replace(/\?.*/, ""), action: url.includes("toss-confirm") && body ? JSON.parse(body).action ?? "confirm" : "" });
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Headers", "*");
    if (req.method === "OPTIONS") return res.end();
    if (url.includes("/functions/v1/toss-confirm")) {
      const parsed = body ? JSON.parse(body) : {};
      const { lease, delivery } = leaseOrPending(parsed.orderId);
      if (parsed.action === "lease_conversion") {
        return res.end(JSON.stringify({ conversionLease: lease, conversionDelivery: delivery }));
      }
      return res.end(JSON.stringify({ cheerId: 1, goalTitle: "친구의 목표", conversionLease: lease, conversionDelivery: delivery }));
    }
    // PaymentSuccessFlow(운영 주 화면)가 뜨도록 growthState 를 만드는 읽기(cheer_public·goal_public·get_wordmap)에 응답한다.
    const wantsObject = String(req.headers.accept ?? "").includes("pgrst.object");
    const rows = (row) => JSON.stringify(wantsObject ? row : [row]);
    if (url.includes("/rest/v1/cheer_public")) return res.end(rows({ goal_id: 7, message: "응원해요" }));
    if (url.includes("/rest/v1/goal_public")) return res.end(rows({ id: 7, slug: GOAL_SLUG, title: "친구의 목표", cover_preset_key: null, cover_public_path: null }));
    if (url.includes("/rest/v1/rpc/get_wordmap")) return res.end("[]");
    res.statusCode = 404;
    res.end(JSON.stringify({ message: "not found" }));
  });
});
await new Promise((resolve) => fake.listen(fakePort, "127.0.0.1", resolve));

// ---------- 브라우저 쪽 기록 장치(페이지 스크립트보다 먼저) ----------
function initScript({ consent }) {
  window.localStorage.setItem("haenael_analytics_e2e_intercepted_v1", "1");
  if (consent) window.localStorage.setItem("haenael_analytics_consent_v1", consent);
  window.__rec = { dataLayer: [], fbq: [], clarity: [] };
  const layer = [];
  const push = layer.push.bind(layer);
  layer.push = (...items) => {
    for (const item of items) {
      window.__rec.dataLayer.push({ args: JSON.parse(JSON.stringify(Array.from(item))), href: location.href, referrer: document.referrer });
    }
    return push(...items);
  };
  window.dataLayer = layer;
  const hook = (name, key) => {
    let current;
    Object.defineProperty(window, name, {
      configurable: true,
      get: () => current,
      set: (fn) => {
        current = typeof fn === "function"
          ? new Proxy(fn, {
            apply(target, thisArg, args) {
              window.__rec[key].push({ args: JSON.parse(JSON.stringify(args)), href: location.href });
              return Reflect.apply(target, thisArg, args);
            },
          })
          : fn;
      },
    });
  };
  hook("fbq", "fbq");
  hook("clarity", "clarity");
}

const ANALYTICS_HOST = /(?:googletagmanager\.com|google-analytics\.com|analytics\.google\.com|connect\.facebook\.net|facebook\.com|clarity\.ms)/;

// 한 번의 방문. orderId 가 같으면 가짜 서버의 lease 상태를 이어받는다(실제 서버가 주문 단위로 lease 를 갖는 것과 같다).
async function visit(browser, { consent, label, orderId, settleMs = 4_000, path = null }) {
  const context = await browser.newContext();
  const analyticsRequests = [];
  const externalRequests = []; // GlitchTip(Sentry) 등 분석 도구가 아닌 외부 호스트로 나가려던 것. 가로채고 내용만 기록한다.
  const documentRequests = [];
  const rscRequests = [];
  const prefetchRequests = [];
  await context.route("**/*", async (route) => {
    const request = route.request();
    const url = request.url();
    if (ANALYTICS_HOST.test(url)) {
      analyticsRequests.push(url);
      // 스크립트 본문은 빈 대역으로 응답한다(실제 gtag.js·fbevents.js·clarity.js 는 내려받지 않는다).
      if (request.resourceType() === "script") {
        return route.fulfill({ status: 200, contentType: "application/javascript", body: "/* local stub */" });
      }
      return route.abort();
    }
    const parsed = new URL(url);
    if (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost") {
      if (request.resourceType() === "document") documentRequests.push(parsed.pathname);
      if (parsed.searchParams.has("_rsc")) {
        // 화면에 보이는 Link 의 prefetch 도 _rsc 요청이다. 그건 "정리된 주소로 다시 받아 온 것"이 아니므로 센 대상에서 뺀다.
        const isPrefetch = request.headers()["next-router-prefetch"] !== undefined;
        (isPrefetch ? prefetchRequests : rscRequests).push(`${parsed.pathname}?_rsc`);
      }
      return route.continue();
    }
    // 그 밖의 외부 호스트(GlitchTip DSN 을 넣은 빌드의 오류 전송 등)는 나가지 못하게 막고 내용만 남긴다.
    externalRequests.push({ url, body: request.postData() ?? "" });
    return route.abort();
  });
  const page = await context.newPage();
  await page.addInitScript(initScript, { consent });
  const consoleErrors = [];
  page.on("pageerror", (error) => consoleErrors.push(String(error).slice(0, 200)));
  await page.goto(`${baseUrl}${path ?? successPath(orderId)}`, { waitUntil: "load" });
  // 정리된 주소가 라우터에 반영되고 분석이 시작될 시간을 준다(거부 사용자는 아무것도 안 일어나는 것을 같은 시간 동안 본다).
  await page.waitForTimeout(settleMs);
  const state = await page.evaluate(() => ({
    pathname: location.pathname,
    search: location.search,
    href: location.href,
    successPage: document.querySelector('[data-testid="payment-success-page"]') !== null,
    // 운영 주 화면(PaymentSuccessFlow)이면 payment-dopamine-overlay·payment-success-state 중 하나가 있다. 대체 카드는 아니다.
    mainFlow: document.querySelector('[data-testid="payment-success-state"], [data-testid="payment-dopamine-overlay"]') !== null,
    pending: (window.haenaelGtagPending ?? []).map((entry) => JSON.parse(JSON.stringify(Array.from(entry)))),
    rec: window.__rec,
  }));
  await context.close();
  return { label, orderId, analyticsRequests, externalRequests, documentRequests, rscRequests, prefetchRequests, consoleErrors, ...state };
}

const sequence = (visitResult) => visitResult.rec.dataLayer.map(({ args }) => (args[0] === "event" ? `event:${args[1]}` : args[0]));

function summarize(visitResult) {
  const events = sequence(visitResult);
  const count = (name) => events.filter((entry) => entry === name).length;
  return { events, purchase: count("event:purchase"), paymentSuccess: count("event:payment_success"), pageView: count("event:page_view") };
}
const pendingCount = (visitResult, name) =>
  visitResult.pending.filter((entry) => entry[0] === "event" && entry[1] === name).length;

const checks = [];
function check(name, ok, detail) {
  checks.push({ name, ok: Boolean(ok), detail });
}

const MAIN = orderFor("MAIN");
const RENEW = orderFor("RENEW");
const DENY = orderFor("DENY");
const browser = await chromium.launch({ headless: true });
let home;
let granted;
let revisitLive;
let revisitExpired;
let renewed;
let denied;
try {
  // 같은 빌드의 '/' 에서 gtag config 가 나와야 측정 ID 가 들어간 빌드다. 아니면 아래 결과(특히 --expect fail)를 믿을 수 없다.
  home = await visit(browser, { consent: null, label: "홈(빌드 확인)", orderId: "HOME", path: "/", settleMs: 3_000 });
  granted = await visit(browser, { consent: null, label: "기본(거부하지 않음)", orderId: MAIN });
  // 서버 계약: lease 가 살아 있는 동안의 재방문은 conversionLease null → 이벤트 없음, 주소는 그래도 정리돼야 한다.
  revisitLive = await visit(browser, { consent: null, label: "재방문(lease 유효)", orderId: MAIN });
  // lease 만료 뒤 재방문은 같은 event_id 로 새 lease.
  expireLease(MAIN);
  revisitExpired = await visit(browser, { consent: null, label: "재방문(lease 만료 뒤)", orderId: MAIN });
  // 2초 lease: 방문 중에 만료·갱신이 2번 이상 일어난다(M1: payment_success 는 1건이어야 한다).
  renewed = await visit(browser, { consent: null, label: "lease 갱신", orderId: RENEW, settleMs: 9_000 });
  denied = await visit(browser, { consent: "denied", label: "분석 거부", orderId: DENY });
} finally {
  await browser.close();
  fake.close();
}

const g = summarize(granted);
const rl = summarize(revisitLive);
const re = summarize(revisitExpired);
const rn = summarize(renewed);
const d = summarize(denied);
const allVisits = [granted, revisitLive, revisitExpired, renewed, denied];
const leaks = (visitResult) => {
  const texts = [
    ...visitResult.analyticsRequests,
    ...visitResult.externalRequests.flatMap((row) => [row.url, row.body]),
    ...visitResult.rec.dataLayer.map((row) => row.href),
    ...visitResult.rec.dataLayer.map((row) => row.referrer),
    ...visitResult.rec.fbq.map((row) => row.href),
    ...visitResult.rec.clarity.map((row) => row.href),
  ];
  const keyHits = texts.filter((text) => text.includes(PAYMENT_KEY) || text.includes("paymentKey"));
  const orderHits = [
    ...visitResult.analyticsRequests,
    ...visitResult.externalRequests.flatMap((row) => [row.url, row.body]),
    ...visitResult.rec.dataLayer.map((row) => row.href),
    ...visitResult.rec.dataLayer.map((row) => row.referrer),
  ].filter((text) => text.includes(visitResult.orderId) || text.includes("orderId="));
  const paramHits = visitResult.rec.dataLayer.filter((row) => JSON.stringify(row.args).includes(PAYMENT_KEY));
  return { keyHits, orderHits, paramHits: paramHits.length };
};

// ---------- --expect fail: "수정 전" 증상 재현 판정 ----------
// 성공 화면이 떴고, 보내려던 payment_success·purchase 가 haenaelGtagPending 에 쌓여 있고, 나간 것(dataLayer 이벤트)이 0 일 때만 재현이다.
// 앱이 깨졌거나(성공 화면 없음) 환경이 빠졌으면(큐가 비어 있음) 재현이 아니라 측정 불능이라 종료코드 3 이다.
const EXIT_BROKEN = 3;
if (!granted.successPage || !granted.mainFlow) {
  console.error(`측정 불능: 성공 화면이 뜨지 않았다(successPage=${granted.successPage}, mainFlow=${granted.mainFlow}, pathname=${granted.pathname}). 앱 또는 가짜 서버 설정을 확인한다.`);
  process.exit(EXIT_BROKEN);
}
if (!buildHasGaConfig(sequence(home))) {
  console.error(`측정 불능: 같은 빌드의 '/' 에서 gtag config 가 나오지 않았다(events=${JSON.stringify(sequence(home))}). NEXT_PUBLIC_GA_MEASUREMENT_ID 가 빌드에 들어갔는지 확인한다.`);
  process.exit(EXIT_BROKEN);
}
const queuedNothing = granted.pending.length === 0 && granted.rec.dataLayer.length === 0;
if (queuedNothing) {
  console.error("측정 불능: 큐(haenaelGtagPending)와 dataLayer 가 모두 비어 있다. NEXT_PUBLIC_GA_MEASUREMENT_ID·NEXT_PUBLIC_SUPABASE_URL 로 빌드했는지 확인한다.");
  process.exit(EXIT_BROKEN);
}

const at = (name) => g.events.indexOf(name);
const orderOk = at("js") >= 0 && at("js") < at("consent") && at("consent") < at("config") &&
  at("config") < at("event:payment_success") && at("config") < at("event:purchase");
const eventId = eventIdFor(MAIN);

check("1 기본 방문: purchase 가 dataLayer 에 정확히 1건", g.purchase === 1, g);
check("1 기본 방문: payment_success 가 정확히 1건", g.paymentSuccess === 1, g);
check("2 순서 js → consent → config → 이벤트", orderOk, g.events);
const configRow = granted.rec.dataLayer.find(({ args }) => args[0] === "config");
check("2 config 시점의 주소에 결제 키·주문번호 없음", configRow && !/paymentKey|orderId|SECRET/.test(configRow.href), configRow?.href ?? "config 없음");
for (const visitResult of allVisits) {
  const found = leaks(visitResult);
  check(`3 [${visitResult.label}] 분석·외부 요청과 dataLayer 주소·referrer 에 결제 키 0`, found.keyHits.length === 0 && found.paramHits === 0, found);
  check(`3 [${visitResult.label}] 분석·외부 요청과 주소에 주문번호 0`, found.orderHits.length === 0, found.orderHits);
}
check("4 운영 주 화면(PaymentSuccessFlow)이 남아 있고 주소는 정리됨", granted.mainFlow && granted.pathname === `/g/${GOAL_SLUG}` && granted.search === "", { pathname: granted.pathname, search: granted.search, mainFlow: granted.mainFlow });
check("4 /payment/success 문서 요청 1번", granted.documentRequests.filter((p) => p === "/payment/success").length === 1, granted.documentRequests);
check("4 prefetch 가 아닌 RSC 재요청 0번", granted.rscRequests.length === 0, { refetch: granted.rscRequests, prefetchIgnored: granted.prefetchRequests.length });
const purchaseRow = granted.rec.dataLayer.find(({ args }) => args[0] === "event" && args[1] === "purchase");
check("5 transaction_id·event_id 고정", purchaseRow?.args[2]?.transaction_id === MAIN && purchaseRow?.args[2]?.event_id === eventId, purchaseRow?.args[2]);
check("5 lease 유효 중 재방문: 전환 이벤트(payment_success·purchase) 0, 화면 유지, 주소 정리됨", judgeLiveRevisit({ events: rl.events, successPage: revisitLive.successPage, href: revisitLive.href, pathname: revisitLive.pathname, paymentKey: PAYMENT_KEY, cleanPathname: `/g/${GOAL_SLUG}` }), { events: rl.events, href: revisitLive.href });
const expiredRow = revisitExpired.rec.dataLayer.find(({ args }) => args[0] === "event" && args[1] === "purchase");
check("5 lease 만료 뒤 재방문: 같은 event_id·transaction_id 로 purchase 1건", re.purchase === 1 && expiredRow?.args[2]?.event_id === eventId && expiredRow?.args[2]?.transaction_id === MAIN, expiredRow?.args[2]);
const renewRows = renewed.rec.dataLayer.filter(({ args }) => args[0] === "event" && args[1] === "purchase");
check("6 lease 갱신이 반복돼도 payment_success 는 1건", rn.paymentSuccess === 1, rn);
check("6 갱신 재시도 purchase 는 같은 event_id·transaction_id", rn.purchase >= 2 && renewRows.every(({ args }) => args[2]?.transaction_id === RENEW && args[2]?.event_id === eventIdFor(RENEW)), { purchase: rn.purchase, ids: renewRows.map(({ args }) => args[2]?.event_id) });
check("7 거부 사용자: dataLayer 전체 0·분석 도구 요청 0", judgeDenied({ events: d.events, analyticsRequests: denied.analyticsRequests.length, fbq: denied.rec.fbq.length, clarity: denied.rec.clarity.length }), { events: d.events, requests: denied.analyticsRequests, fbq: denied.rec.fbq.length, clarity: denied.rec.clarity.length });
check("7 거부 사용자도 주소는 정리됨", !denied.href.includes(PAYMENT_KEY), denied.href);
check("페이지 오류 0", allVisits.every((v) => v.consoleErrors.length === 0), allVisits.map((v) => v.consoleErrors));

const report = {
  baseUrl,
  granted: { ...g, analyticsRequests: granted.analyticsRequests.map((u) => u.replace(/\?.*/, "?…")), externalHosts: [...new Set(allVisits.flatMap((v) => v.externalRequests.map((r) => new URL(r.url).host)))], fbq: granted.rec.fbq.map((r) => ({ call: r.args.slice(0, 2), href: r.href })), clarity: granted.rec.clarity.map((r) => ({ call: r.args.slice(0, 2), href: r.href })) },
  revisitLive: rl,
  revisitExpired: re,
  renewed: rn,
  denied: { ...d, analyticsRequests: denied.analyticsRequests.length },
  pendingQueue: { payment_success: pendingCount(granted, "payment_success"), purchase: pendingCount(granted, "purchase") },
  dataLayer: granted.rec.dataLayer.map(({ args, href }) => ({ cmd: args[0], arg: typeof args[1] === "string" ? args[1] : "date", params: args[2] ?? null, href: href.replace(/\?.*/, "?…") })),
  fakeServerCalls: fakeCalls.map(({ method, url, action }) => `${method} ${url} ${action}`.trim()),
  checks,
};
if (jsonOut) writeFileSync(jsonOut, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));

const failed = checks.filter((entry) => !entry.ok);
console.log(`\n점검 ${checks.length - failed.length}/${checks.length} 통과${failed.length ? ` · 실패: ${failed.map((entry) => entry.name).join(" | ")}` : ""}`);
if (expectMode === "fail") {
  const reproduced = judgeReproduced({ pendingPaymentSuccess: pendingCount(granted, "payment_success"), pendingPurchase: pendingCount(granted, "purchase"), sentPaymentSuccess: g.paymentSuccess, sentPurchase: g.purchase });
  process.exit(reproduced ? 0 : 1);
}
process.exit(failed.length === 0 ? 0 : 1);

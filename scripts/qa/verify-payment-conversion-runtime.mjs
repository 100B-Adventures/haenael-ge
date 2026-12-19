#!/usr/bin/env node
// 결제 완료 화면의 GA4 purchase·payment_success 가 "실제 프로덕션 빌드에서" 나가는지 헤드리스 브라우저로 본다(2026-12-20).
//
// 보는 것: next build + next start 한 앱의 /payment/success?paymentKey=… 를 열었을 때
//   1) window.dataLayer 순서 js → consent → config → payment_success → purchase
//   2) 각 push 시점의 location.href 에 결제 키·주문번호가 없다(= config 시점 주소 정리 완료)
//   3) 분석 도구로 가는 모든 요청 URL·dataLayer 값에 결제 키가 없다
//   4) 성공 화면이 그대로 남아 있고(주소만 바뀜) /payment/success 문서 요청은 1번, 정리된 주소의 RSC 재요청은 0번
//   5) 같은 주문을 다시 열어도 event_id·transaction_id 가 같다
//   6) 분석을 거부한 사용자는 분석 도구 요청·dataLayer 가 0
// 보지 않는 것: 구글·메타·클래리티 서버에 실제로 도착했는가(외부로 아무것도 보내지 않는다. 요청은 가로채 내용만 기록).
//   실결제·운영 DB·운영 함수는 부르지 않는다(toss-confirm 은 이 스크립트가 띄운 가짜 서버가 응답).
//
// 앱은 이 스크립트가 가리키는 가짜 서버 주소로 빌드돼 있어야 한다(NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:<--fake-port>,
// NEXT_PUBLIC_GA_MEASUREMENT_ID·NEXT_PUBLIC_META_PIXEL_ID·NEXT_PUBLIC_CLARITY_ID 설정). 분석 켜짐은 앱이 이미 가진 시험용 플래그
// (site-host.ts ANALYTICS_E2E_INTERCEPT_KEY)를 localStorage 로 켜서 맞춘다. 제품 코드에 시험용 구멍은 없다.
//
// 사용: node scripts/qa/verify-payment-conversion-runtime.mjs --base-url http://127.0.0.1:3100 [--fake-port 54399] [--expect pass|fail] [--json out.json]
//   --expect pass(기본): 모든 점검이 통과해야 종료코드 0. --expect fail: purchase 가 0건인 "수정 전" 상태를 재현할 때(점검 실패가 정상).

import { createServer } from "node:http";
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";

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
const ORDER_ID = "ORDER-SECRET-0123456789";
const GOAL_SLUG = "friend-goal";
const EVENT_ID = `haenael-purchase:${ORDER_ID}`;
const SUCCESS_PATH =
  `/payment/success?paymentKey=${PAYMENT_KEY}&orderId=${ORDER_ID}&amount=3000&goalSlug=${GOAL_SLUG}`;

// ---------- 가짜 Supabase(toss-confirm 만 의미 있게 응답) ----------
const fakeCalls = [];
const fake = createServer((req, res) => {
  const chunks = [];
  req.on("data", (chunk) => chunks.push(chunk));
  req.on("end", () => {
    const body = Buffer.concat(chunks).toString("utf8");
    fakeCalls.push({ method: req.method, url: req.url, body: body ? JSON.parse(body.replaceAll(PAYMENT_KEY, "<KEY>")) : null });
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Headers", "*");
    if (req.method === "OPTIONS") return res.end();
    if (req.url?.includes("/functions/v1/toss-confirm")) {
      const lease = {
        leaseToken: `lease-${fakeCalls.length}`,
        eventId: EVENT_ID,
        expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
      };
      const parsed = body ? JSON.parse(body) : {};
      if (parsed.action === "lease_conversion") {
        return res.end(JSON.stringify({ conversionDelivery: { state: "leased", lease } }));
      }
      return res.end(JSON.stringify({ cheerId: 1, goalTitle: "친구의 목표", conversionLease: lease }));
    }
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

async function visit(browser, { consent, label }) {
  const context = await browser.newContext();
  const analyticsRequests = [];
  const documentRequests = [];
  const rscRequests = [];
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
      if (parsed.searchParams.has("_rsc")) rscRequests.push(`${parsed.pathname}?_rsc`);
      return route.continue();
    }
    return route.abort();
  });
  const page = await context.newPage();
  await page.addInitScript(initScript, { consent });
  const consoleErrors = [];
  page.on("pageerror", (error) => consoleErrors.push(String(error).slice(0, 200)));
  await page.goto(`${baseUrl}${SUCCESS_PATH}`, { waitUntil: "load" });
  // 정리된 주소가 라우터에 반영되고 분석이 시작될 시간을 준다(거부 사용자는 아무것도 안 일어나는 것을 같은 시간 동안 본다).
  await page.waitForTimeout(4_000);
  const state = await page.evaluate(() => ({
    pathname: location.pathname,
    search: location.search,
    href: location.href,
    successPage: document.querySelector('[data-testid="payment-success-page"]') !== null,
    rec: window.__rec,
  }));
  await context.close();
  return { label, analyticsRequests, documentRequests, rscRequests, consoleErrors, ...state };
}

const sequence = (visitResult) => visitResult.rec.dataLayer.map(({ args }) => (args[0] === "event" ? `event:${args[1]}` : args[0]));

function summarize(visitResult) {
  const events = sequence(visitResult);
  const count = (name) => events.filter((entry) => entry === name).length;
  return { events, purchase: count("event:purchase"), paymentSuccess: count("event:payment_success"), pageView: count("event:page_view") };
}

const checks = [];
function check(name, ok, detail) {
  checks.push({ name, ok: Boolean(ok), detail });
}

const browser = await chromium.launch({ headless: true });
let granted;
let again;
let denied;
try {
  granted = await visit(browser, { consent: null, label: "기본(거부하지 않음)" });
  again = await visit(browser, { consent: null, label: "같은 주문 재방문" });
  denied = await visit(browser, { consent: "denied", label: "분석 거부" });
} finally {
  await browser.close();
  fake.close();
}

const g = summarize(granted);
const a = summarize(again);
const d = summarize(denied);
const leaks = (visitResult) => {
  const texts = [
    ...visitResult.analyticsRequests,
    ...visitResult.rec.dataLayer.map((row) => row.href),
    ...visitResult.rec.dataLayer.map((row) => row.referrer),
    ...visitResult.rec.fbq.map((row) => row.href),
    ...visitResult.rec.clarity.map((row) => row.href),
  ];
  const keyHits = texts.filter((text) => text.includes(PAYMENT_KEY) || text.includes("paymentKey"));
  const orderHits = texts.filter((text) => text.includes(ORDER_ID) || text.includes("orderId="));
  const paramHits = visitResult.rec.dataLayer
    .filter((row) => JSON.stringify(row.args).includes(PAYMENT_KEY));
  return { keyHits, orderHits, paramHits: paramHits.length };
};
const gl = leaks(granted);

const at = (name) => g.events.indexOf(name);
const orderOk = at("js") >= 0 && at("js") < at("consent") && at("consent") < at("config") &&
  at("config") < at("event:payment_success") && at("config") < at("event:purchase");

check("1 기본 방문: purchase 가 dataLayer 에 정확히 1건", g.purchase === 1, g);
check("1 기본 방문: payment_success 가 정확히 1건", g.paymentSuccess === 1, g);
check("2 순서 js → consent → config → 이벤트", orderOk, g.events);
const configRow = granted.rec.dataLayer.find(({ args }) => args[0] === "config");
check("2 config 시점의 주소에 결제 키·주문번호 없음", configRow && !/paymentKey|orderId|SECRET/.test(configRow.href), configRow?.href ?? "config 없음");
check("3 분석 도구 요청·dataLayer 주소·referrer 에 결제 키 0", gl.keyHits.length === 0 && gl.paramHits === 0, gl);
check("3 분석 도구 요청·주소에 주문번호 0(transaction_id 파라미터는 제외)", gl.orderHits.length === 0, gl.orderHits);
check("4 성공 화면이 남아 있고 주소는 정리됨", granted.successPage && granted.pathname === `/g/${GOAL_SLUG}` && granted.search === "", { pathname: granted.pathname, search: granted.search, successPage: granted.successPage });
check("4 /payment/success 문서 요청 1번", granted.documentRequests.filter((p) => p === "/payment/success").length === 1, granted.documentRequests);
check("4 정리된 주소로의 RSC 재요청 0번", granted.rscRequests.length === 0, granted.rscRequests);
const purchaseRow = granted.rec.dataLayer.find(({ args }) => args[0] === "event" && args[1] === "purchase");
check("5 transaction_id·event_id 고정", purchaseRow?.args[2]?.transaction_id === ORDER_ID && purchaseRow?.args[2]?.event_id === EVENT_ID, purchaseRow?.args[2]);
const againRow = again.rec.dataLayer.find(({ args }) => args[0] === "event" && args[1] === "purchase");
check("5 재방문도 같은 event_id·transaction_id 1건", a.purchase === 1 && againRow?.args[2]?.event_id === EVENT_ID && againRow?.args[2]?.transaction_id === ORDER_ID, againRow?.args[2]);
check("6 거부 사용자: dataLayer 0·분석 도구 요청 0", d.events.length === 0 && denied.analyticsRequests.length === 0 && denied.rec.fbq.length === 0 && denied.rec.clarity.length === 0, { events: d.events, requests: denied.analyticsRequests, fbq: denied.rec.fbq.length, clarity: denied.rec.clarity.length });
check("6 거부 사용자도 주소는 정리됨", !denied.href.includes(PAYMENT_KEY), denied.href);
check("페이지 오류 0", [granted, again, denied].every((v) => v.consoleErrors.length === 0), [granted, again, denied].map((v) => v.consoleErrors));

const report = {
  baseUrl,
  granted: { ...g, analyticsRequests: granted.analyticsRequests.map((u) => u.replace(/\?.*/, "?…")), fbq: granted.rec.fbq.map((r) => ({ call: r.args.slice(0, 2), href: r.href })), clarity: granted.rec.clarity.map((r) => ({ call: r.args.slice(0, 2), href: r.href })) },
  again: a,
  denied: { ...d, analyticsRequests: denied.analyticsRequests.length },
  dataLayer: granted.rec.dataLayer.map(({ args, href }) => ({ cmd: args[0], arg: typeof args[1] === "string" ? args[1] : "date", params: args[2] ?? null, href: href.replace(/\?.*/, "?…") })),
  fakeServerCalls: fakeCalls.map(({ method, url, body }) => `${method} ${url} ${body?.action ?? ""}`.trim()),
  checks,
};
if (jsonOut) writeFileSync(jsonOut, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));

const failed = checks.filter((entry) => !entry.ok);
console.log(`\n점검 ${checks.length - failed.length}/${checks.length} 통과${failed.length ? ` · 실패: ${failed.map((entry) => entry.name).join(" | ")}` : ""}`);
if (expectMode === "fail") process.exit(g.purchase === 0 && failed.length > 0 ? 0 : 1);
process.exit(failed.length === 0 ? 0 : 1);

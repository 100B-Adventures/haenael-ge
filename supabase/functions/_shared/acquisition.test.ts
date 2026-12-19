import { assertEquals } from "jsr:@std/assert@1";
import { type Acquisition, parseAcquisition, edgeWaitUntil, runSignupSideEffects, signupAttributionFields, storeAcquisition } from "./acquisition.ts";

Deno.test("ACQ-01 utm 이 있으면 utm 이 first_source·first_medium 이 된다", () => {
  const a = parseAcquisition({ utm_source: "Threads", utm_medium: "social", utm_campaign: "haenaelge-paid-2.4.7", referrer_host: "l.threads.com" });
  assertEquals(a, {
    utmSource: "threads", utmMedium: "social", utmCampaign: "haenaelge-paid-2.4.7",
    referrerHost: "l.threads.com", firstSource: "threads", firstMedium: "social",
  });
});

Deno.test("ACQ-02 utm 이 없고 referrer 만 있으면 호스트와 referral", () => {
  const a = parseAcquisition({ referrer_host: "www.Naver.com" });
  assertEquals(a?.firstSource, "naver.com");
  assertEquals(a?.firstMedium, "referral");
  assertEquals(a?.utmSource, null);
});

Deno.test("ACQ-03 아무 것도 없으면 direct / none, 객체가 아니면 null(저장 안 함)", () => {
  const empty = parseAcquisition({});
  assertEquals(empty?.firstSource, "direct");
  assertEquals(empty?.firstMedium, "none");
  assertEquals(parseAcquisition(null), null);
  assertEquals(parseAcquisition(undefined), null);
  assertEquals(parseAcquisition("utm_source=x"), null);
  assertEquals(parseAcquisition(["threads"]), null);
});

Deno.test("ACQ-04 규격 밖 값(URL·공백·61자·숫자 아님 타입)은 그 값만 버린다", () => {
  const a = parseAcquisition({
    utm_source: "https://evil.example/?paymentKey=abc",
    utm_medium: "a b",
    utm_campaign: "x".repeat(61),
    referrer_host: "kauth.kakao.com/oauth?code=1",
  });
  assertEquals(a?.utmSource, null);
  assertEquals(a?.utmMedium, null);
  assertEquals(a?.utmCampaign, null);
  assertEquals(a?.referrerHost, null);
  assertEquals(a?.firstSource, "direct");
  assertEquals(parseAcquisition({ utm_source: 123 })?.utmSource, null);
  // 60자는 통과
  assertEquals(parseAcquisition({ utm_source: "y".repeat(60) })?.utmSource, "y".repeat(60));
});

Deno.test("ACQ-05 자기 도메인 referrer 는 출처가 아니다", () => {
  const a = parseAcquisition({ referrer_host: "haenael-ge.vercel.app" });
  assertEquals(a?.referrerHost, null);
  assertEquals(a?.firstSource, "direct");
});

Deno.test("ACQ-06 utm_source 만 있으면 medium 은 none, referrer 가 있어도 referral 로 덮지 않는다", () => {
  const a = parseAcquisition({ utm_source: "newsletter", referrer_host: "mail.google.com" });
  assertEquals(a?.firstSource, "newsletter");
  assertEquals(a?.firstMedium, "none");
});

Deno.test("ACQ-07 관제 이벤트 5칸은 값이 있는 것만 싣는다", () => {
  const a = parseAcquisition({ utm_source: "threads", utm_medium: "social" });
  assertEquals(signupAttributionFields(a), {
    utm_source: "threads", utm_medium: "social", first_source: "threads", first_medium: "social",
  });
  assertEquals(signupAttributionFields(null), {});
  assertEquals(signupAttributionFields(undefined), {});
});

Deno.test("ACQ-08 저장: 새 회원 한 줄을 넣는다", async () => {
  const rows: Record<string, string | null>[] = [];
  const ok = await storeAcquisition(
    (row) => { rows.push(row); return Promise.resolve({ error: null }); },
    "member-1",
    parseAcquisition({ utm_source: "threads" })!,
  );
  assertEquals(ok, true);
  assertEquals(rows.length, 1);
  assertEquals(rows[0].member_id, "member-1");
  assertEquals(rows[0].first_source, "threads");
  assertEquals(Object.keys(rows[0]).sort(), [
    "first_medium", "first_source", "member_id", "referrer_host", "utm_campaign", "utm_medium", "utm_source",
  ]);
});

Deno.test("ACQ-09 저장: 이미 있으면(23505) 덮지 않고 성공, 다른 오류·예외는 false 이고 throw 하지 않는다", async () => {
  const acq = parseAcquisition({})!;
  assertEquals(await storeAcquisition(() => Promise.resolve({ error: { code: "23505" } }), "m", acq), true);
  assertEquals(await storeAcquisition(() => Promise.resolve({ error: { code: "42501" } }), "m", acq), false);
  assertEquals(await storeAcquisition(() => Promise.reject(new Error("db down")), "m", acq), false);
  assertEquals(await storeAcquisition(() => { throw new Error("sync boom"); }, "m", acq), false);
});

Deno.test("ACQ-10 저장 실패 로그에 값이 남지 않는다", async () => {
  const logs: string[] = [];
  const original = console.warn;
  console.warn = (...args: unknown[]) => logs.push(args.join(" "));
  try {
    await storeAcquisition(
      () => Promise.resolve({ error: { code: "XX000", message: "bad utm_source=threads" } }),
      "member-secret",
      parseAcquisition({ utm_source: "threads" })!,
    );
  } finally {
    console.warn = original;
  }
  const text = logs.join("\n");
  assertEquals(text.includes("threads"), false);
  assertEquals(text.includes("member-secret"), false);
});

Deno.test("ACQ-SE-01 새 회원이면 출처 저장은 waitUntil 에 맡기고 가입 알림에 출처를 넘긴다", async () => {
  const inserted: Record<string, string | null>[] = [];
  const scheduled: Promise<unknown>[] = [];
  const fired: { memberId: string; acquisition: Acquisition | null }[] = [];
  const acquisition = parseAcquisition({ utm_source: "threads", utm_medium: "social" });
  runSignupSideEffects({
    isNewMember: true,
    memberId: "member-new",
    acquisition,
    insert: (row) => {
      inserted.push(row);
      return Promise.resolve({ error: null });
    },
    fireSignup: (memberId, acq) => fired.push({ memberId, acquisition: acq }),
    schedule: (task) => scheduled.push(task),
  });
  // 저장은 호출 시점에 await 되지 않고 schedule 로 넘어갔다(응답 경로를 막지 않는다).
  assertEquals(scheduled.length, 1);
  await Promise.all(scheduled);
  assertEquals(inserted.length, 1);
  assertEquals(inserted[0].member_id, "member-new");
  assertEquals(inserted[0].first_source, "threads");
  assertEquals(fired.length, 1);
  assertEquals(fired[0].acquisition?.firstSource, "threads");
});

Deno.test("ACQ-SE-02 기존 회원 로그인에는 저장도 알림도 하지 않는다", () => {
  let inserts = 0;
  let fires = 0;
  let scheduled = 0;
  runSignupSideEffects({
    isNewMember: false,
    memberId: "member-old",
    acquisition: parseAcquisition({ utm_source: "threads" }),
    insert: () => {
      inserts += 1;
      return Promise.resolve({ error: null });
    },
    fireSignup: () => {
      fires += 1;
    },
    schedule: () => {
      scheduled += 1;
    },
  });
  assertEquals([inserts, fires, scheduled], [0, 0, 0]);
});

Deno.test("ACQ-SE-03 출처가 없거나 규격 밖이면 저장하지 않고 가입 알림만 나간다", () => {
  let scheduled = 0;
  let fires = 0;
  runSignupSideEffects({
    isNewMember: true,
    memberId: "member-new",
    acquisition: parseAcquisition("not-an-object"),
    insert: () => Promise.resolve({ error: null }),
    fireSignup: () => {
      fires += 1;
    },
    schedule: () => {
      scheduled += 1;
    },
  });
  assertEquals([scheduled, fires], [0, 1]);
});

Deno.test("ACQ-SE-04 저장이 실패해도 던지지 않는다(가입 불변)", async () => {
  const scheduled: Promise<unknown>[] = [];
  runSignupSideEffects({
    isNewMember: true,
    memberId: "member-new",
    acquisition: parseAcquisition({ utm_source: "threads" }),
    insert: () => Promise.reject(new Error("db down")),
    fireSignup: () => {},
    schedule: (task) => scheduled.push(task),
  });
  assertEquals(await Promise.all(scheduled), [false]);
});

Deno.test("ACQ-SE-05 waitUntil 이 던져도 edgeWaitUntil 은 던지지 않는다(로그인 불변)", () => {
  // deno-lint-ignore no-explicit-any
  const g = globalThis as any;
  const before = g.EdgeRuntime;
  g.EdgeRuntime = { waitUntil: () => { throw new Error("runtime shutting down"); } };
  try {
    edgeWaitUntil(Promise.resolve());
  } finally {
    g.EdgeRuntime = before;
  }
});

Deno.test("ACQ-SE-06 EdgeRuntime 이 없으면 아무 일도 하지 않는다", () => {
  edgeWaitUntil(Promise.resolve());
});

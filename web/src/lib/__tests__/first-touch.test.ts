import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ANALYTICS_CONSENT_KEY } from "@/lib/analytics/consent";
import {
  captureFirstTouch,
  clearFirstTouch,
  extractFirstTouch,
  FIRST_TOUCH_COOKIE,
  FIRST_TOUCH_MAX_AGE_SECONDS,
  parseFirstTouchCookie,
  serializeFirstTouch,
} from "@/lib/analytics/first-touch";
import { INTERNAL_MARKER_KEY } from "@/lib/analytics/internal-marker";

const OWN = ["haenael-ge.vercel.app", "localhost"];

function cookieValue(): string | null {
  const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${FIRST_TOUCH_COOKIE}=([^;]*)`));
  return match ? match[1] : null;
}

function setLocation(path: string) {
  window.history.replaceState(null, "", path);
}

function setReferrer(value: string) {
  Object.defineProperty(document, "referrer", { value, configurable: true });
}

beforeEach(() => {
  window.localStorage.clear();
  clearFirstTouch();
  document.cookie = `${INTERNAL_MARKER_KEY}=; Path=/; Max-Age=0`;
  setReferrer("");
  setLocation("/");
});

afterEach(() => {
  clearFirstTouch();
});

describe("extractFirstTouch", () => {
  it("FT-01 utm 3값과 referrer 호스트만 뽑고 소문자·www 제거", () => {
    expect(extractFirstTouch("?utm_source=Threads&utm_medium=social&utm_campaign=haenaelge-paid-2.4.7&x=1", "https://www.L.Threads.com/post/123?token=secret#frag", OWN))
      .toEqual({ utm_source: "threads", utm_medium: "social", utm_campaign: "haenaelge-paid-2.4.7", referrer_host: "l.threads.com" });
  });

  it("FT-02 규격 밖 값(URL·공백·61자)은 버리고 전체 URL·경로·쿼리는 어디에도 남지 않는다", () => {
    const touch = extractFirstTouch(
      `?utm_source=${encodeURIComponent("https://evil.test/?paymentKey=pk")}&utm_medium=a%20b&utm_campaign=${"c".repeat(61)}`,
      "https://news.example.com/a/b?invite=tok",
      OWN,
    );
    expect(touch).toEqual({ referrer_host: "news.example.com" });
    expect(JSON.stringify(touch)).not.toMatch(/paymentKey|invite|tok|\//);
  });

  it("FT-03 자기 도메인·잘못된 referrer 는 제외", () => {
    expect(extractFirstTouch("", "https://haenael-ge.vercel.app/g/x?y=1", OWN)).toEqual({});
    expect(extractFirstTouch("", "not a url", OWN)).toEqual({});
    expect(extractFirstTouch("", "", OWN)).toEqual({});
  });
});

describe("쿠키 직렬화", () => {
  it("FT-04 직렬화한 값은 다시 읽히고, 규격 밖·깨진·다른 버전은 null", () => {
    const raw = serializeFirstTouch({ utm_source: "threads", referrer_host: "l.threads.com" });
    expect(raw).toBe("v=1&utm_source=threads&referrer_host=l.threads.com");
    expect(parseFirstTouchCookie(raw)).toEqual({ utm_source: "threads", referrer_host: "l.threads.com" });
    expect(parseFirstTouchCookie("v=1")).toEqual({});
    expect(parseFirstTouchCookie("")).toBeNull();
    expect(parseFirstTouchCookie(undefined)).toBeNull();
    expect(parseFirstTouchCookie("utm_source=threads")).toBeNull();
    expect(parseFirstTouchCookie("v=2&utm_source=threads")).toBeNull();
    expect(parseFirstTouchCookie("v=1&utm_source=%27%3B%20drop")).toEqual({});
    expect(parseFirstTouchCookie(`v=1&utm_medium=${"m".repeat(61)}`)).toEqual({});
  });
});

describe("captureFirstTouch", () => {
  it("FT-05 첫 방문이면 저장하고 90일 쿠키다", () => {
    setLocation("/?utm_source=threads&utm_medium=social");
    setReferrer("https://l.threads.com/x?y=1");
    expect(captureFirstTouch()).toBe("stored");
    expect(parseFirstTouchCookie(cookieValue())).toEqual({ utm_source: "threads", utm_medium: "social", referrer_host: "l.threads.com" });
    expect(FIRST_TOUCH_MAX_AGE_SECONDS).toBe(7_776_000);
  });

  it("FT-06 이미 있으면 덮지 않는다(두 번째 방문 utm 은 무시)", () => {
    setLocation("/?utm_source=threads");
    expect(captureFirstTouch()).toBe("stored");
    setLocation("/?utm_source=instagram&utm_campaign=later");
    setReferrer("https://other.example.com/");
    expect(captureFirstTouch()).toBe("exists");
    expect(parseFirstTouchCookie(cookieValue())).toEqual({ utm_source: "threads" });
  });

  it("FT-07 utm·referrer 가 없는 직접 방문도 첫 방문으로 기록한다(나중 utm 이 첫 유입이 되지 않게)", () => {
    expect(captureFirstTouch()).toBe("stored");
    expect(parseFirstTouchCookie(cookieValue())).toEqual({});
    setLocation("/?utm_source=ads");
    expect(captureFirstTouch()).toBe("exists");
    expect(parseFirstTouchCookie(cookieValue())).toEqual({});
  });

  it("FT-08 분석을 거부한 사람에게는 저장하지 않고, 있던 값도 지운다", () => {
    setLocation("/?utm_source=threads");
    expect(captureFirstTouch()).toBe("stored");
    window.localStorage.setItem(ANALYTICS_CONSENT_KEY, "denied");
    setLocation("/?utm_source=other");
    expect(captureFirstTouch()).toBe("denied");
    expect(cookieValue()).toBeNull();
    expect(captureFirstTouch()).toBe("denied");
    expect(cookieValue()).toBeNull();
  });

  it("FT-09 내부 표식 브라우저(?internal=1)에는 저장하지 않는다", () => {
    setLocation("/?utm_source=threads&internal=1");
    expect(captureFirstTouch()).toBe("internal");
    expect(cookieValue()).toBeNull();
  });

  it("FT-10 결제 키가 든 주소여도 쿠키에는 utm·호스트 외에 아무것도 없다", () => {
    setLocation("/payment/success?paymentKey=pk_SECRET&orderId=ORDER-9&utm_source=ads");
    setReferrer("https://pay.toss.im/checkout?token=zzz");
    captureFirstTouch();
    const raw = cookieValue() ?? "";
    expect(raw).toBe("v=1&utm_source=ads&referrer_host=pay.toss.im");
    expect(raw).not.toMatch(/pk_|ORDER|token|zzz|paymentKey/i);
  });
});

import { afterEach, expect, test } from "bun:test";

import { ApiError } from "../src/errors";
import { assertLocalDatabaseUrl } from "../src/reset";
import {
  addDays,
  dateKeyInTimeZone,
  dayBoundsUtc,
  dayDifference,
  dayKeyFromMs,
  isValidDayString,
  resolveAppTimezone,
} from "../src/time";
import {
  canonicalJson,
  randomId,
  randomPairCode,
  randomToken,
  requestHash,
  safeEqual,
  sha256,
} from "../src/util";
import { validateDayAndOffset } from "../src/validation";
import { createWxGateway } from "../src/wx";

test("time helpers handle day keys and timezone boundaries", () => {
  expect(isValidDayString("2026-12-20")).toBe(true);
  expect(isValidDayString("2026-02-30")).toBe(false);
  expect(isValidDayString("2026-1-1")).toBe(false);
  expect(isValidDayString(20261220)).toBe(false);

  expect(dayKeyFromMs(Date.UTC(2026, 11, 20, 4, 0, 0), 480)).toBe("2026-12-20");
  expect(dayKeyFromMs(Date.UTC(2026, 11, 20, 16, 30, 0), 480)).toBe("2026-12-21");
  expect(addDays("2026-12-20", 1)).toBe("2026-12-21");
  expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  expect(dayDifference("2026-12-13", "2026-12-20")).toBe(-7);
  expect(dayDifference("2026-12-21", "2026-12-20")).toBe(1);

  const bounds = dayBoundsUtc("2026-12-20", "Asia/Shanghai");
  expect(bounds.start.toISOString()).toBe("2026-12-19T16:00:00.000Z");
  expect(bounds.end.toISOString()).toBe("2026-12-20T16:00:00.000Z");
  expect(dateKeyInTimeZone(new Date("2026-12-20T16:30:00.000Z"), "Asia/Shanghai")).toBe(
    "2026-12-21",
  );
  expect(dateKeyInTimeZone(new Date("2026-12-20T15:59:59.000Z"), "Asia/Shanghai")).toBe(
    "2026-12-20",
  );
  if (process.env.APP_TIMEZONE === undefined) {
    expect(resolveAppTimezone()).toBe("Asia/Shanghai");
  }
});

test("day validation accepts a seven-day backfill and one-day clock skew", () => {
  const now = new Date(Date.UTC(2026, 11, 20, 4, 0, 0));
  const accepted = validateDayAndOffset({ day: "2026-12-20", utcOffsetMinutes: 480 }, now);
  expect(accepted.expectedDay).toBe("2026-12-20");
  expect(validateDayAndOffset({ day: "2026-12-13", utcOffsetMinutes: 480 }, now).day).toBe(
    "2026-12-13",
  );
  expect(validateDayAndOffset({ day: "2026-12-21", utcOffsetMinutes: 480 }, now).day).toBe(
    "2026-12-21",
  );
  for (const badDay of ["2026-12-12", "2026-12-22"]) {
    expect(() => validateDayAndOffset({ day: badDay, utcOffsetMinutes: 480 }, now)).toThrow(
      ApiError,
    );
    try {
      validateDayAndOffset({ day: badDay, utcOffsetMinutes: 480 }, now);
    } catch (error) {
      const apiError = error as ApiError;
      expect(apiError.status).toBe(409);
      expect(apiError.code).toBe("DAY_OUT_OF_RANGE");
      expect(apiError.extra?.serverTime).toBe(now.toISOString());
    }
  }
  expect(() => validateDayAndOffset({ day: "2026-12-20", utcOffsetMinutes: 900 }, now)).toThrow(
    ApiError,
  );
  expect(() => validateDayAndOffset({ day: "bad", utcOffsetMinutes: 480 }, now)).toThrow(ApiError);
});

test("util helpers generate ids and stable request hashes", () => {
  expect(randomId("par")).toMatch(/^par_[0-9a-f]{32}$/);
  expect(randomToken("qps")).toMatch(/^qps_[A-Za-z0-9_-]+$/);
  expect(randomPairCode()).toMatch(/^\d{6}$/);
  expect(sha256("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  expect(safeEqual("secret", "secret")).toBe(true);
  expect(safeEqual("secret", "secreu")).toBe(false);
  expect(canonicalJson({ b: 1, a: { d: 2, c: 3 } })).toBe('{"a":{"c":3,"d":2},"b":1}');
  expect(canonicalJson({ a: 1, b: undefined })).toBe('{"a":1}');
  expect(requestHash("post", "/api/family", { b: 1, a: 2 })).toBe(
    requestHash("POST", "/api/family", { a: 2, b: 1 }),
  );
  expect(requestHash("POST", "/api/family", { a: 2 })).not.toBe(
    requestHash("POST", "/api/family", { a: 3 }),
  );
});

test("database reset only targets loopback hosts", () => {
  expect(() =>
    assertLocalDatabaseUrl("postgres://quizpause:quizpause_local@127.0.0.1:5439/quizpause"),
  ).not.toThrow();
  expect(() =>
    assertLocalDatabaseUrl("postgres://quizpause:quizpause_local@localhost:5439/quizpause"),
  ).not.toThrow();
  expect(() =>
    assertLocalDatabaseUrl("postgres://quizpause:quizpause_local@[::1]:5439/quizpause"),
  ).not.toThrow();
  expect(() =>
    assertLocalDatabaseUrl("postgres://quizpause:quizpause_local@db.example.com:5432/quizpause"),
  ).toThrow(/non-local/u);
  expect(() => assertLocalDatabaseUrl("not a database url")).toThrow(/Invalid DATABASE_URL/u);
});

test("canonicalJson keeps key order, undefined filtering and JSON escaping stable", () => {
  expect(canonicalJson(null)).toBe("null");
  expect(canonicalJson(undefined)).toBe("null");
  expect(canonicalJson(0)).toBe("0");
  expect(canonicalJson(false)).toBe("false");
  expect(canonicalJson('a"b\\c\n')).toBe('"a\\"b\\\\c\\n"');
  expect(canonicalJson([])).toBe("[]");
  expect(canonicalJson({})).toBe("{}");
  expect(canonicalJson([1, undefined, 2, { z: 1, a: undefined, y: 2 }])).toBe(
    '[1,null,2,{"y":2,"z":1}]',
  );
  expect(canonicalJson({ "2": 1, "10": 2, a: 3, A: 4, _: 5 })).toBe(
    '{"10":2,"2":1,"A":4,"_":5,"a":3}',
  );
  expect(canonicalJson({ nested: { b: undefined, a: 1 }, list: [] })).toBe(
    '{"list":[],"nested":{"a":1}}',
  );
  expect(canonicalJson({ a: null, b: false, c: 0 })).toBe('{"a":null,"b":false,"c":0}');
  expect(canonicalJson({ a: "中文", b: [true, null] })).toBe('{"a":"中文","b":[true,null]}');
});

const realFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = realFetch;
});

function jsonResponse(payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

test("wx gateway fails clearly when appid or secret is missing", async () => {
  const gateway = createWxGateway({});
  try {
    await gateway.codeToSession("code-1");
    expect.unreachable();
  } catch (error) {
    const apiError = error as ApiError;
    expect(apiError.status).toBe(503);
    expect(apiError.code).toBe("WX_NOT_CONFIGURED");
  }
});

test("wx gateway maps code2session results and errors", async () => {
  const gateway = createWxGateway({ WX_APPID: "wx-app", WX_APPSECRET: "wx-secret" });
  let requestedUrl = "";
  const stubFetch = (payload: unknown) =>
    ((input: unknown) => {
      requestedUrl = String(input);
      return Promise.resolve(jsonResponse(payload));
    }) as unknown as typeof fetch;

  globalThis.fetch = stubFetch({ errcode: 40029, errmsg: "invalid code" });
  try {
    await gateway.codeToSession("code-2");
    expect.unreachable();
  } catch (error) {
    const apiError = error as ApiError;
    expect(apiError.status).toBe(401);
    expect(apiError.code).toBe("WX_CODE_INVALID");
  }

  globalThis.fetch = stubFetch({ errcode: 45011, errmsg: "freq limit" });
  try {
    await gateway.codeToSession("code-3");
    expect.unreachable();
  } catch (error) {
    const apiError = error as ApiError;
    expect(apiError.status).toBe(429);
    expect(apiError.code).toBe("RATE_LIMITED");
  }

  globalThis.fetch = stubFetch({ errcode: 500, errmsg: "busy" });
  try {
    await gateway.codeToSession("code-4");
    expect.unreachable();
  } catch (error) {
    const apiError = error as ApiError;
    expect(apiError.status).toBe(502);
    expect(apiError.code).toBe("WX_UPSTREAM_ERROR");
    expect(apiError.details).toEqual({ errcode: 500, errmsg: "busy" });
  }

  globalThis.fetch = stubFetch({ session_key: "k" });
  try {
    await gateway.codeToSession("code-5");
    expect.unreachable();
  } catch (error) {
    const apiError = error as ApiError;
    expect(apiError.status).toBe(502);
    expect(apiError.code).toBe("WX_UPSTREAM_ERROR");
  }

  globalThis.fetch = stubFetch({ openid: "openid-1" });
  const session = await gateway.codeToSession("code-6");
  expect(session).toEqual({ openid: "openid-1" });
  expect(requestedUrl).toContain("https://api.weixin.qq.com/sns/jscode2session");
  expect(requestedUrl).toContain("appid=wx-app");
  expect(requestedUrl).toContain("secret=wx-secret");
  expect(requestedUrl).toContain("js_code=code-6");
  expect(requestedUrl).toContain("grant_type=authorization_code");

  globalThis.fetch = (() => Promise.reject(new Error("network down"))) as unknown as typeof fetch;
  try {
    await gateway.codeToSession("code-7");
    expect.unreachable();
  } catch (error) {
    const apiError = error as ApiError;
    expect(apiError.status).toBe(502);
    expect(apiError.code).toBe("WX_UPSTREAM_ERROR");
  }
});

test("local event hub scopes notifications per device", async () => {
  const { createEventHub } = await import("../src/events");
  const hub = createEventHub("");
  let hits = 0;
  const off = hub.subscribe("dev_a", () => {
    hits += 1;
  });
  hub.publish("dev_b", "config");
  expect(hits).toBe(0);
  hub.publish("dev_a", "config");
  expect(hits).toBe(1);
  off();
  hub.publish("dev_a", "config");
  expect(hits).toBe(1);
  hub.close();
});

test("event hub falls back to local wakeups when VALKEY_URL is invalid", async () => {
  const { createEventHub } = await import("../src/events");
  const hub = createEventHub("http://127.0.0.1:6380");
  let hits = 0;
  const off = hub.subscribe("dev_bad", () => {
    hits += 1;
  });
  hub.publish("dev_bad", "config");
  expect(hits).toBe(1);
  off();
  hub.close();
});

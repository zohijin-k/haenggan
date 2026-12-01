import { beforeEach, describe, expect, it } from "vitest";
import { MAX_ATTEMPTS, WINDOW_MS, clientIp, recordAttempt, resetRateLimits } from "./rateLimit";

beforeEach(() => resetRateLimits());

describe("recordAttempt", () => {
  it("15분 안에 10번까지 허용하고 11번째부터 남은 초를 준다", () => {
    const t0 = 1_000_000;
    for (let i = 0; i < MAX_ATTEMPTS; i++) expect(recordAttempt("k", t0 + i * 1000)).toBeNull();
    expect(recordAttempt("k", t0 + 10_000)).toBe(Math.ceil((WINDOW_MS - 10_000) / 1000));
  });

  it("가장 오래된 시도가 15분을 넘기면 다시 허용한다", () => {
    const t0 = 1_000_000;
    for (let i = 0; i < MAX_ATTEMPTS; i++) recordAttempt("k", t0);
    expect(recordAttempt("k", t0 + WINDOW_MS - 1)).not.toBeNull();
    expect(recordAttempt("k", t0 + WINDOW_MS)).toBeNull();
  });

  it("열쇠마다 따로 센다", () => {
    for (let i = 0; i < MAX_ATTEMPTS; i++) recordAttempt("a");
    expect(recordAttempt("a")).not.toBeNull();
    expect(recordAttempt("b")).toBeNull();
  });
});

describe("clientIp", () => {
  const req = (xff?: string) => new Request("http://x.test/", { headers: xff ? { "x-forwarded-for": xff } : {} });

  it("TRUST_PROXY가 아니면 X-Forwarded-For를 믿지 않는다", () => {
    expect(clientIp(req("1.2.3.4"), false)).toBe("direct");
    expect(clientIp(req(), false)).toBe("direct");
  });
  it("TRUST_PROXY면 X-Forwarded-For의 첫 값을 쓴다", () => {
    expect(clientIp(req("1.2.3.4, 10.0.0.1"), true)).toBe("1.2.3.4");
    expect(clientIp(req(), true)).toBe("unknown");
  });
});

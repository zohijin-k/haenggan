import { describe, expect, it } from "vitest";
import { newSessionToken, sha256Hex, signSessionToken, verifySessionCookie } from "./sessionToken";

const SECRET = "unit-test-secret-0123456789abcdef0123";

describe("sessionToken", () => {
  it("토큰은 43자 base64url이고 매번 다르다", () => {
    const a = newSessionToken();
    const b = newSessionToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a).not.toBe(b);
  });

  it("서명한 값은 검증을 통과하고 토큰을 돌려준다", async () => {
    const token = newSessionToken();
    expect(await verifySessionCookie(await signSessionToken(token, SECRET), SECRET)).toBe(token);
  });

  it("서명을 바꾸거나 다른 키로 서명하면 거절한다", async () => {
    const token = newSessionToken();
    const signed = await signSessionToken(token, SECRET);
    const flipped = signed.slice(0, -1) + (signed.endsWith("A") ? "B" : "A");
    expect(await verifySessionCookie(flipped, SECRET)).toBeNull();
    expect(await verifySessionCookie(await signSessionToken(token, SECRET + "x"), SECRET)).toBeNull();
  });

  it("형식이 틀린 값은 거절한다", async () => {
    for (const v of [undefined, null, "", "abc", ".sig", "short.sig", `${"a".repeat(43)}`]) {
      expect(await verifySessionCookie(v, SECRET)).toBeNull();
    }
  });

  it("sha256Hex는 64자 hex", async () => {
    expect(await sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
});

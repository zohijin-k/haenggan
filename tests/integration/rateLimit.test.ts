import { afterEach, describe, expect, it } from "vitest";
import { POST as loginPOST } from "@/app/api/auth/login/route";
import { POST as signupPOST } from "@/app/api/auth/signup/route";
import { PASSWORD, body, signupAs } from "./helpers";

function loginReq(email: string, password: string, xff?: string) {
  const headers = new Headers({ "content-type": "application/json" });
  if (xff) headers.set("x-forwarded-for", xff);
  return new Request("http://haenggan.test/api/auth/login", { method: "POST", headers, body: JSON.stringify({ email, password }) });
}

afterEach(() => {
  delete process.env.TRUST_PROXY;
});

describe("로그인 횟수 제한 (IP+이메일, 15분에 10회)", () => {
  it("10번까지는 평소대로, 11번째는 429와 Retry-After, 맞는 비밀번호여도 막는다", async () => {
    await signupAs("victim@example.com");
    for (let i = 0; i < 10; i++) expect((await loginPOST(loginReq("victim@example.com", "wrong-password"))).status).toBe(401);
    const blocked = await loginPOST(loginReq("victim@example.com", PASSWORD));
    expect(blocked.status).toBe(429);
    expect((await body(blocked)).error).toEqual({ code: "RATE_LIMITED", message: "잠시 후 다시 시도해 주세요." });
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(800);
    expect(blocked.headers.get("set-cookie")).toBeNull();
  });

  it("다른 이메일은 따로 센다", async () => {
    await signupAs("other@example.com");
    for (let i = 0; i < 10; i++) await loginPOST(loginReq("victim@example.com", "wrong-password"));
    expect((await loginPOST(loginReq("other@example.com", PASSWORD))).status).toBe(200);
  });

  it("이메일 대소문자·공백을 바꿔도 같은 열쇠로 센다", async () => {
    for (let i = 0; i < 10; i++) await loginPOST(loginReq(i % 2 ? " Victim@Example.com " : "victim@example.com", "x-password"));
    expect((await loginPOST(loginReq("VICTIM@example.com", "x-password"))).status).toBe(429);
  });

  it("TRUST_PROXY=false(기본)면 X-Forwarded-For를 바꿔 보내도 제한을 피할 수 없다", async () => {
    for (let i = 0; i < 10; i++) await loginPOST(loginReq("victim@example.com", "wrong-password", `10.0.0.${i}`));
    expect((await loginPOST(loginReq("victim@example.com", "wrong-password", "10.0.0.99"))).status).toBe(429);
  });

  it("TRUST_PROXY=true면 X-Forwarded-For의 IP마다 따로 센다", async () => {
    process.env.TRUST_PROXY = "true";
    for (let i = 0; i < 10; i++) await loginPOST(loginReq("victim@example.com", "wrong-password", "203.0.113.1"));
    expect((await loginPOST(loginReq("victim@example.com", "wrong-password", "203.0.113.1, 10.0.0.1"))).status).toBe(429);
    expect((await loginPOST(loginReq("victim@example.com", "wrong-password", "203.0.113.2"))).status).toBe(401);
  });
});

describe("회원가입 횟수 제한", () => {
  it("같은 이메일로 11번째 가입 시도는 429", async () => {
    const signup = () =>
      signupPOST(new Request("http://haenggan.test/api/auth/signup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "dup@example.com", password: "short" }),
      }));
    for (let i = 0; i < 10; i++) expect((await signup()).status).toBe(400);
    expect((await signup()).status).toBe(429);
  });
});

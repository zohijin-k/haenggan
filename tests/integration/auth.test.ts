import { eq, sql } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";
import { POST as signupPOST } from "@/app/api/auth/signup/route";
import { POST as loginPOST } from "@/app/api/auth/login/route";
import { POST as logoutPOST } from "@/app/api/auth/logout/route";
import { GET as meGET, PATCH as mePATCH } from "@/app/api/auth/me/route";
import { getDb } from "@/server/db/client";
import { authSessions, users } from "@/server/db/schema";
import { PASSWORD, body, cookieOf, request, signupAs } from "./helpers";

const signup = (b: unknown) => signupPOST(request("POST", "/api/auth/signup", { body: b }));
const login = (b: unknown) => loginPOST(request("POST", "/api/auth/login", { body: b }));
const me = (cookie?: string) => meGET(request("GET", "/api/auth/me", { cookie }));
const patchMe = (cookie: string | undefined, b: unknown) => mePATCH(request("PATCH", "/api/auth/me", { cookie, body: b }));

afterEach(() => {
  process.env.COOKIE_SECURE = "false";
});

describe("회원가입", () => {
  it("이메일·비밀번호로 가입하면 201과 30일짜리 httpOnly 세션 쿠키를 준다", async () => {
    const res = await signup({ email: "  Reader@Example.COM ", password: PASSWORD });
    expect(res.status).toBe(201);
    const { user } = await body(res);
    expect(user).toEqual({ id: expect.any(String), email: "reader@example.com", noteFont: "gaegu" });

    const setCookie = res.headers.get("set-cookie")!;
    expect(setCookie).toMatch(/^hg_session=[A-Za-z0-9_-]{43}\.[A-Za-z0-9_-]+;/);
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=Lax");
    expect(setCookie).toContain(`Max-Age=${60 * 60 * 24 * 30}`);
    expect(setCookie).not.toContain("Secure");
  });

  it("비밀번호는 bcrypt 해시로만 저장하고 응답에 넣지 않는다", async () => {
    const res = await signup({ email: "hash@example.com", password: PASSWORD });
    const json = await res.text();
    expect(json).not.toContain("password");
    const [row] = await getDb().select().from(users).where(eq(users.email, "hash@example.com"));
    expect(row.passwordHash).not.toBe(PASSWORD);
    expect(row.passwordHash).toMatch(/^\$2[aby]\$\d{2}\$/);
  });

  it("세션 토큰 원문은 DB에 없고 sha256만 있다", async () => {
    const { cookie } = await signupAs("token@example.com");
    const token = cookie.split("=")[1].split(".")[0];
    const rows = await getDb().select().from(authSessions);
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toMatch(/^[0-9a-f]{64}$/);
    expect(rows[0].id).not.toContain(token);
  });

  it("COOKIE_SECURE=true면 Secure를 붙인다", async () => {
    process.env.COOKIE_SECURE = "true";
    const res = await signup({ email: "secure@example.com", password: PASSWORD });
    expect(res.headers.get("set-cookie")).toContain("Secure");
  });

  it("대소문자만 다른 같은 이메일은 409", async () => {
    await signupAs("dup@example.com");
    const res = await signup({ email: "DUP@example.com", password: PASSWORD });
    expect(res.status).toBe(409);
    expect((await body(res)).error).toEqual({ code: "EMAIL_TAKEN", message: "이미 가입한 이메일이에요." });
  });

  it("같은 이메일로 동시에 가입하면 하나만 성공한다", async () => {
    const results = await Promise.all(
      Array.from({ length: 5 }, () => signup({ email: "race@example.com", password: PASSWORD }))
    );
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409, 409, 409]);
    const rows = await getDb().select().from(users).where(eq(users.email, "race@example.com"));
    expect(rows).toHaveLength(1);
  });

  it.each([
    ["이메일 없음", { password: PASSWORD }, "EMAIL_REQUIRED"],
    ["이메일 형식 틀림", { email: "not-an-email", password: PASSWORD }, "EMAIL_INVALID"],
    ["비밀번호 7자", { email: "a@example.com", password: "1234567" }, "PASSWORD_TOO_SHORT"],
    ["비밀번호 72바이트 초과(한글 25자=75바이트)", { email: "a@example.com", password: "가".repeat(25) }, "PASSWORD_TOO_LONG"],
    ["비밀번호가 문자열 아님", { email: "a@example.com", password: 12345678 }, "PASSWORD_TOO_SHORT"],
  ])("잘못된 입력은 400: %s", async (_, input, code) => {
    const res = await signup(input);
    expect(res.status).toBe(400);
    expect((await body(res)).error.code).toBe(code);
    expect(await getDb().select().from(users)).toEqual([]);
  });

  it("JSON이 아닌 본문은 400", async () => {
    const res = await signupPOST(request("POST", "/api/auth/signup", { rawBody: "{nope" }));
    expect(res.status).toBe(400);
    expect((await body(res)).error.code).toBe("INVALID_JSON");
  });
});

describe("로그인", () => {
  it("맞는 비밀번호면 200과 새 세션 쿠키", async () => {
    await signupAs("login@example.com");
    const res = await login({ email: "LOGIN@example.com", password: PASSWORD });
    expect(res.status).toBe(200);
    const meRes = await me(cookieOf(res));
    expect((await body(meRes)).user.email).toBe("login@example.com");
  });

  it("틀린 비밀번호와 없는 이메일은 같은 401 메시지", async () => {
    await signupAs("login@example.com");
    const wrong = await login({ email: "login@example.com", password: "wrong password" });
    const unknown = await login({ email: "nobody@example.com", password: PASSWORD });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect((await body(wrong)).error).toEqual((await body(unknown)).error);
    expect(wrong.headers.get("set-cookie")).toBeNull();
  });

  it("빈 값은 400", async () => {
    const res = await login({ email: "", password: "" });
    expect(res.status).toBe(400);
  });
});

describe("세션 확인 (GET /api/auth/me)", () => {
  it("쿠키가 없으면 401", async () => {
    const res = await me();
    expect(res.status).toBe(401);
    expect((await body(res)).error.code).toBe("UNAUTHENTICATED");
  });

  it("서명을 바꾼 쿠키는 401", async () => {
    const { cookie } = await signupAs("tamper@example.com");
    const tampered = cookie.slice(0, -2) + (cookie.endsWith("AA") ? "BB" : "AA");
    expect((await me(tampered)).status).toBe(401);
  });

  it("만료된 세션은 401", async () => {
    const { cookie } = await signupAs("expired@example.com");
    await getDb().execute(sql`update auth_sessions set expires_at = now() - interval '1 second'`);
    expect((await me(cookie)).status).toBe(401);
  });

  it("로그아웃하면 서버에서 세션이 지워져 같은 쿠키로 다시 들어올 수 없다", async () => {
    const { cookie } = await signupAs("logout@example.com");
    expect((await me(cookie)).status).toBe(200);
    const res = await logoutPOST(request("POST", "/api/auth/logout", { cookie }));
    expect(res.status).toBe(204);
    expect(res.headers.get("set-cookie")).toContain("Max-Age=0");
    expect((await me(cookie)).status).toBe(401);
    expect(await getDb().select().from(authSessions)).toEqual([]);
  });

  it("로그아웃은 다른 기기의 세션을 건드리지 않는다", async () => {
    const { cookie: first } = await signupAs("two@example.com");
    const second = cookieOf(await login({ email: "two@example.com", password: PASSWORD }));
    await logoutPOST(request("POST", "/api/auth/logout", { cookie: first }));
    expect((await me(first)).status).toBe(401);
    expect((await me(second)).status).toBe(200);
  });
});

describe("메모 글씨체 (PATCH /api/auth/me)", () => {
  it("본인 글씨체를 바꾸면 이후 조회에도 남는다", async () => {
    const { cookie } = await signupAs("font@example.com");
    const res = await patchMe(cookie, { noteFont: "nanum-pen" });
    expect(res.status).toBe(200);
    expect((await body(res)).user.noteFont).toBe("nanum-pen");
    expect((await body(await me(cookie))).user.noteFont).toBe("nanum-pen");
  });

  it("목록에 없는 글씨체는 400이고 값이 바뀌지 않는다", async () => {
    const { cookie } = await signupAs("font@example.com");
    const res = await patchMe(cookie, { noteFont: "comic-sans" });
    expect(res.status).toBe(400);
    expect((await body(res)).error.code).toBe("NOTE_FONT_INVALID");
    expect((await body(await me(cookie))).user.noteFont).toBe("gaegu");
  });

  it("로그인하지 않으면 401", async () => {
    expect((await patchMe(undefined, { noteFont: "gowun" })).status).toBe(401);
  });

  it("남의 설정은 바꿀 수 없다: 본문에 다른 사람 id를 넣어도 내 설정만 바뀐다", async () => {
    const a = await signupAs("a@example.com");
    const b = await signupAs("b@example.com");
    const res = await patchMe(a.cookie, { noteFont: "gowun", userId: b.user.id, id: b.user.id, email: b.user.email });
    expect(res.status).toBe(200);
    expect((await body(res)).user).toMatchObject({ id: a.user.id, noteFont: "gowun" });
    expect((await body(await me(b.cookie))).user.noteFont).toBe("gaegu");
  });
});

import { getDb } from "@/server/db/client";
import { handle, json, readJson } from "@/server/http";
import { limitAuthAttempt } from "@/server/rateLimit";
import { createSession } from "@/server/auth/session";
import { signup } from "@/server/services/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// 회원가입은 이메일·비밀번호만 받는다. 계정과 첫 세션을 한 트랜잭션에서 만든다.
export const POST = handle(async (request: Request) => {
  const body = await readJson(request);
  limitAuthAttempt(request, "signup", body.email);
  const { user, cookie } = await getDb().transaction(async (tx) => {
    const user = await signup(tx, body);
    return { user, cookie: await createSession(tx, user.id) };
  });
  return json({ user }, { status: 201, headers: { "set-cookie": cookie } });
});

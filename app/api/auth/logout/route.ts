import { getDb } from "@/server/db/client";
import { handle } from "@/server/http";
import { clearSessionCookie, destroySession, sessionCookieFromRequest } from "@/server/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// 서버의 세션 행을 지운다. 같은 쿠키를 다시 보내도 더는 통하지 않는다.
export const POST = handle(async (request: Request) => {
  await destroySession(getDb(), sessionCookieFromRequest(request));
  return new Response(null, { status: 204, headers: { "set-cookie": clearSessionCookie(), "cache-control": "no-store" } });
});

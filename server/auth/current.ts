// 서버 컴포넌트(페이지)에서 지금 로그인한 사용자를 읽는다. 라우트 핸들러는 requireUser(request)를 쓴다.
import { cookies } from "next/headers";
import { getDb } from "../db/client";
import { SESSION_COOKIE } from "../../lib/sessionToken";
import { userFromSessionCookie, type SessionUser } from "./session";

export async function currentUser(): Promise<SessionUser | null> {
  const value = cookies().get(SESSION_COOKIE)?.value;
  if (!value) return null;
  return userFromSessionCookie(getDb(), value);
}

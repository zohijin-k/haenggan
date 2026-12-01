// 로그인 세션: DB의 auth_sessions 행 + 서명된 httpOnly 쿠키. 설계는 docs/design.md 10절.
import { and, eq, gt, lte } from "drizzle-orm";
import type { DbOrTx } from "../db/client";
import { authSessions, users } from "../db/schema";
import { cookieSecure, sessionSecret } from "../env";
import { unauthorized } from "../http";
import {
  SESSION_COOKIE,
  SESSION_MAX_AGE_SECONDS,
  newSessionToken,
  sha256Hex,
  signSessionToken,
  verifySessionCookie,
} from "../../lib/sessionToken";

export type SessionUser = { id: string; email: string; noteFont: string };

function cookieAttributes(maxAge: number, expires: Date): string {
  const parts = ["Path=/", "HttpOnly", "SameSite=Lax", `Max-Age=${maxAge}`, `Expires=${expires.toUTCString()}`];
  if (cookieSecure()) parts.push("Secure");
  return parts.join("; ");
}

// 세션 행을 만들고 Set-Cookie 헤더 값을 돌려준다.
export async function createSession(db: DbOrTx, userId: string): Promise<string> {
  const token = newSessionToken();
  const expiresAt = new Date(Date.now() + SESSION_MAX_AGE_SECONDS * 1000);
  await db.insert(authSessions).values({ id: await sha256Hex(token), userId, expiresAt });
  const value = await signSessionToken(token, sessionSecret());
  return `${SESSION_COOKIE}=${value}; ${cookieAttributes(SESSION_MAX_AGE_SECONDS, expiresAt)}`;
}

export function clearSessionCookie(): string {
  return `${SESSION_COOKIE}=; ${cookieAttributes(0, new Date(0))}`;
}

export function sessionCookieFromRequest(request: Request): string | undefined {
  const header = request.headers.get("cookie");
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq > 0 && part.slice(0, eq).trim() === SESSION_COOKIE) return part.slice(eq + 1).trim();
  }
  return undefined;
}

async function sessionIdFromCookie(value: string | undefined): Promise<string | null> {
  const token = await verifySessionCookie(value, sessionSecret());
  return token ? sha256Hex(token) : null;
}

export async function userFromSessionCookie(db: DbOrTx, value: string | undefined): Promise<SessionUser | null> {
  const id = await sessionIdFromCookie(value);
  if (!id) return null;
  const [row] = await db
    .select({ id: users.id, email: users.email, noteFont: users.noteFont })
    .from(authSessions)
    .innerJoin(users, eq(users.id, authSessions.userId))
    .where(and(eq(authSessions.id, id), gt(authSessions.expiresAt, new Date())))
    .limit(1);
  return row ?? null;
}

export async function requireUser(db: DbOrTx, request: Request): Promise<SessionUser> {
  const user = await userFromSessionCookie(db, sessionCookieFromRequest(request));
  if (!user) throw unauthorized();
  return user;
}

export async function destroySession(db: DbOrTx, value: string | undefined): Promise<void> {
  const id = await sessionIdFromCookie(value);
  if (id) await db.delete(authSessions).where(eq(authSessions.id, id));
}

export async function deleteExpiredSessions(db: DbOrTx, userId: string): Promise<void> {
  await db.delete(authSessions).where(and(eq(authSessions.userId, userId), lte(authSessions.expiresAt, new Date())));
}

import { getDb } from "@/server/db/client";
import { handle, json, readJson } from "@/server/http";
import { limitAuthAttempt } from "@/server/rateLimit";
import { createSession } from "@/server/auth/session";
import { login } from "@/server/services/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = handle(async (request: Request) => {
  const body = await readJson(request);
  limitAuthAttempt(request, "login", body.email);
  const db = getDb();
  const user = await login(db, body);
  const cookie = await createSession(db, user.id);
  return json({ user }, { headers: { "set-cookie": cookie } });
});

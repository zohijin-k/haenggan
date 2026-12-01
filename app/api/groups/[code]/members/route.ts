import { getDb } from "@/server/db/client";
import { handle, json, readJson } from "@/server/http";
import { requireUser } from "@/server/auth/session";
import { joinGroup } from "@/server/services/members";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: { code: string } };

// 참가 {nickname, color?}
export const POST = handle(async (request: Request, { params }: Ctx) => {
  const db = getDb();
  const user = await requireUser(db, request);
  return json({ membership: await joinGroup(db, user.id, params.code, await readJson(request)) }, { status: 201 });
});

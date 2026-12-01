import { getDb } from "@/server/db/client";
import { handle, json, readJson } from "@/server/http";
import { requireUser } from "@/server/auth/session";
import { changeStatus } from "@/server/services/groups";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: { code: string } };

// 상태 전이 {to: "READING" | "FINISHED", version}. 방장만.
export const POST = handle(async (request: Request, { params }: Ctx) => {
  const db = getDb();
  const user = await requireUser(db, request);
  return json({ group: await changeStatus(db, user.id, params.code, await readJson(request)) });
});

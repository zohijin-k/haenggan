import { getDb } from "@/server/db/client";
import { handle, json, readJson } from "@/server/http";
import { requireUser } from "@/server/auth/session";
import { updateProgress } from "@/server/services/reading";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: { code: string } };

// 진행 위치 {cfi, percentage}. 서버가 앞으로 갈 때만 저장한다.
export const PUT = handle(async (request: Request, { params }: Ctx) => {
  const db = getDb();
  const user = await requireUser(db, request);
  return json(await updateProgress(db, user.id, params.code, await readJson(request)));
});

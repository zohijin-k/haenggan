import { getDb } from "@/server/db/client";
import { handle, json, readJson } from "@/server/http";
import { requireUser } from "@/server/auth/session";
import { deleteHighlight, updateHighlight } from "@/server/services/reading";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: { code: string; id: string } };

// 메모 고치기 {note}. 작성자, 완독 전. 익명 밑줄은 누구도 못 고친다(403).
export const PATCH = handle(async (request: Request, { params }: Ctx) => {
  const db = getDb();
  const user = await requireUser(db, request);
  return json({ highlight: await updateHighlight(db, user.id, params.code, params.id, await readJson(request)) });
});

export const DELETE = handle(async (request: Request, { params }: Ctx) => {
  const db = getDb();
  const user = await requireUser(db, request);
  await deleteHighlight(db, user.id, params.code, params.id);
  return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
});
